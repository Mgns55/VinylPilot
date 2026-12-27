"use strict";
// VinylPilot web UI. Plain JS, no framework. Polls status only while visible and
// opens the live-level WebSocket only while the overview tab is shown.

const $ = (id) => document.getElementById(id);
let state = null;
let lastRecActive = false;
let tab = "overview";
let ws = null;
let pollTimer = null;

// ---------- helpers ----------
async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });
const fmt = (v, d = 0, unit = "") => (v === null || v === undefined || Number.isNaN(v)) ? "–" : `${Number(v).toFixed(d)}${unit}`;
function duration(s) {
  s = Math.max(0, Math.floor(s));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? L("{d} T {h} h", { d, h }) : h ? `${h} h ${m} min` : `${m} min ${s % 60} s`;
}
function flash(el, text, ok = true) {
  el.textContent = text; el.style.color = ok ? "var(--ok)" : "var(--bad)";
  clearTimeout(el._t); el._t = setTimeout(() => (el.textContent = ""), 5000);
}
function kv(el, rows) {
  el.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const yes = (b, t = "verbunden", f = "getrennt") => b ? `<span class="good">${L(t)}</span>` : `<span class="badtxt">${L(f)}</span>`;

const TARGET_TEXT = {
  ready: "bereit",
  missing: "Ordner fehlt – Netzlaufwerk einrichten (siehe Anleitung)",
  not_mounted: "Synology-Freigabe ist nicht eingebunden",
  read_only: "Freigabe ist schreibgeschützt",
};
const targetText = (r) => L(TARGET_TEXT[r.target_status] || r.target_status);

// ---------- tabs ----------
// Four main areas; Diagnose and Update live under System. Old links (#diag, #update) still work.
const SUBS = ["status", "diag", "update"];
let sub = "status";
let started = false;
const TITLES = { overview: "", record: "Digitalisieren", settings: "Einstellungen", system: "System" };
function show(name) {
  const was = tab, wasSub = sub, again = started;
  if (SUBS.includes(name) && name !== "status") { sub = name; name = "system"; }
  else if (name === "system" && tab !== "system") sub = "status";
  // overview <-> system: the record itself moves over to its new place
  const travels = again && (was === "overview" ? name === "system" && sub === "status" : was === "system" && wasSub === "status" && name === "overview");
  const from = travels ? travelFrom(was) : null;
  document.body.classList.toggle("travels", !!from);
  tab = name;
  document.body.className = document.body.className.replace(/\btab-\S+/g, "").trim() + ` tab-${name}`;
  $("page-title").textContent = L(TITLES[name] || "");
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("hidden", s.id !== `tab-${name}`));
  if (name === "system") showSub(sub, false);
  history.replaceState(null, "", `#${name === "system" && sub !== "status" ? sub : name}`);
  syncLive();
  if (name === "settings") fillSettings(true);
  window.scrollTo({ top: 0, behavior: was === name ? "smooth" : "instant" });
  if (from) travelTo(name, from); else if (was !== name) traveller?.end();
  spinLoop.start();
  if (again) dockIcon(name);
  started = true;
}
function showSub(name, push = true) {
  sub = name;
  document.querySelectorAll(".sub").forEach((s) => s.classList.toggle("hidden", s.id !== `sub-${name}`));
  if (push) history.replaceState(null, "", `#${name === "status" ? "system" : name}`);
  if (name === "diag") loadDiagnostics();
  if (name === "status") { loadTurntable(); loadUpdate(); }
  if (push) window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "update") loadUpdate();
  if (push) traveller?.end();
  spinLoop.start();
}
const tap = () => navigator.vibrate?.(8);  // a light tick where supported (Android)
document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { tap(); show(b.dataset.tab); }));
document.querySelectorAll("[data-sub]").forEach((b) => {
  b.addEventListener("click", () => { tap(); showSub(b.dataset.sub); });
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showSub(b.dataset.sub); } });
});
document.querySelectorAll("[data-goto]").forEach((b) => {
  b.addEventListener("click", () => show(b.dataset.goto));
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(b.dataset.goto); } });
});

// ---------- status polling ----------
async function poll() {
  try {
    state = await api("/api/core/status");
    $("health").className = "health ok";
    const h = L(state.record_playing ? "spielt" : state.turntable.connected ? "Plattenspieler an" : "bereit");
    $("health-text").textContent = h; $("health").title = h;
    render();
  } catch (e) {
    $("health").className = "health bad";
    $("health-text").textContent = L("Dienst nicht erreichbar");
    setPlaying(false);
  }
}
function startPolling() {
  clearInterval(pollTimer);
  poll();
  pollTimer = setInterval(() => document.visibilityState === "visible" && poll(), 2000);
}

// switch the whole interface; the choice is stored on the Pi, so every device follows it
function applyLang(next) {
  if (!setLang(next)) return;
  nf = new Intl.NumberFormat(locale());
  $("page-title").textContent = L(TITLES[tab] || "");
  if (state) render();
  if (tab === "system") { if (sub === "status") loadTurntable(); if (sub === "diag") loadDiagnostics(); loadUpdate(); }
  document.querySelectorAll("#settings-form input[type=range]").forEach(showSlider);
}

function render() {
  const s = state;
  if (s.settings.language && s.settings.language !== lang) return applyLang(s.settings.language);
  // one status line: what the record does right now, plus only the problems
  const rec = s.recording, recNow = rec.active && s.record_playing;
  const problems = [];
  if (!s.music_assistant) problems.push(L("Music Assistant getrennt"));
  if (s.mqtt.enabled && !s.mqtt.connected) problems.push(L("Home Assistant getrennt"));
  let line, cls;
  if (!s.turntable.connected) { line = "Plattenspieler aus"; cls = ""; }
  else if (s.record_playing) { line = s.streaming ? "Streamt" : "Platte läuft"; cls = "live"; }
  else { line = "Bereit – Platte auflegen"; cls = "ok"; }
  if (problems.length) { line = problems.join(" · "); cls = "warn"; }
  $("statusline").className = `statusline ${cls}`;
  $("sl-text").textContent = problems.length ? line : L(line);
  const slr = $("sl-rec");
  slr.classList.toggle("hidden", !rec.active);
  slr.classList.toggle("live", recNow);
  slr.textContent = recNow ? "Rec" : L("Rec bereit");
  slr.title = L(recNow ? "Nimmt auf – zum Digitalisieren" : "Aufnahme bereit – zum Digitalisieren");

  // now playing
  const np = s.now_playing;
  roll($("np-title"), np?.title || L(s.record_playing ? "Platte läuft" : s.turntable.connected ? "Keine Wiedergabe" : "Plattenspieler aus"));
  roll($("np-artist"), np ? [np.artist, np.album].filter(Boolean).join(" · ")
    : s.record_playing && !s.settings.recognize ? L("Titelerkennung ist aus") : "");
  // another album than before = another record on the platter; the next song of the same album is not
  const album = np?.album || null;
  const changed = !!album && lastAlbum !== undefined && album !== lastAlbum && s.record_playing;
  if (album || lastAlbum === undefined) lastAlbum = album;
  setCover(np?.cover || null, changed);
  setPlaying(s.record_playing, s.record_playing_s);
  if (!ws) setVu(s.levels.rms, null);

  // stylus
  const st = s.stylus, ratio = st.hours / st.life_h;
  $("stylus-hours").textContent = st.hours < 10 ? st.hours.toFixed(1).replace(".", ",") : Math.round(st.hours);
  $("stylus-ring").style.strokeDasharray = `${Math.min(100, ratio * 100)} 100`;
  $("stylus-ring").setAttribute("class", "val" + (ratio >= 1 ? " bad" : ratio >= .85 ? " warn" : ""));
  $("stylus-since").textContent = L("eingesetzt am {d}", { d: new Date(st.since * 1000).toLocaleDateString(locale()) });

  // recording: one hero card - state, album, the side as a strip of saved tracks
  const r = s.recording;
  const auto = s.settings.auto_record;
  // armed is not the same as recording: only a playing record is actually being recorded
  const recording = r.active && s.record_playing;
  $("rec-state").innerHTML = recording ? L("Nimmt auf")
    : r.active ? L("Bereit")
    : r.target_ready ? L("Aus") : `<span class="badtxt">${L("Synology nicht bereit")}</span>`;
  $("rec-album").textContent = !r.target_ready && !r.active ? targetText(r)
    : recording ? (r.album || L(s.settings.recognize ? "Album wird erkannt …" : "Platte läuft"))
    : L(r.active ? "Platte auflegen und Nadel aufsetzen"
    : auto ? "Automatik wartet auf die Synology-Freigabe" : "Automatik oder nächstes Album starten");
  const n = recording && r.track ? r.track : 0;
  $("rec-track").classList.toggle("hidden", !n);
  $("rec-track").textContent = n ? L("Lied {n}", { n }) : "";
  const strip = $("rec-strip");
  strip.className = "strip" + (recording ? "" : r.active ? " wait" : " off");
  const want = n ? n : 0;
  if (strip.children.length !== want) {
    strip.innerHTML = Array.from({ length: want }, (_, i) => `<i class="${i === want - 1 ? "now" : ""}" title="${L("Lied {n}", { n: i + 1 })}"></i>`).join("");
  }
  const files = r.finished.length;
  $("rec-mode").textContent = !r.active ? (auto ? L("Automatik an") : "")
    : r.continuous || auto ? L("alle Alben, dauerhaft") : r.mode === "album" ? L("nächstes Album · {t}", { t: duration(r.elapsed_s) }) : L("alle Alben");
  $("rec-target").textContent = r.target_ready ? `${(r.format || s.settings.recording_format || "flac").toUpperCase()} · Synology` : "";
  $("rec-target").title = r.target;
  $("rec-album-btn").classList.toggle("hidden", r.active || auto);
  $("rec-album-btn").disabled = !r.target_ready;
  if (!$("rec-stop").classList.contains("confirm")) $("rec-stop").textContent = L(auto ? "Automatik ausschalten" : "Aufnahme beenden");
  if (document.activeElement !== $("rec-auto")) $("rec-auto").checked = auto;
  // only say something when it matters
  $("rec-hint").classList.toggle("hidden", s.settings.recognize);
  $("rec-hint").textContent = L("Titelerkennung ist aus: Dateien heißen „Track 01“ …, Doppelte werden nicht erkannt. Einschalten unter Einstellungen.");
  if (!r.active && r.stop_reason === "album_done" && lastRecActive) flash($("rec-msg"), L("Album fertig digitalisiert."));
  lastRecActive = r.active;
  $("rec-skipped-wrap").classList.toggle("hidden", !r.skipped.length);
  $("rec-session").classList.toggle("hidden", !files && !r.skipped.length);
  $("rec-count").textContent = files + (r.skipped.length ? ` · ${L("{n} übersprungen", { n: r.skipped.length })}` : "");
  $("rec-skipped").innerHTML = r.skipped.slice().reverse().map((x) => `<li class="muted">${esc(x)}</li>`).join("");
  $("rec-stop").classList.toggle("hidden", !r.active);
  if (r.error) flash($("rec-msg"), r.error, false);
  $("rec-files").innerHTML = r.finished.slice().reverse().map((x) => `<li>${esc(x)}</li>`).join("");
  renderLibrary(r.library);

  // system
  const y = s.system;
  const cards = [
    ["CPU", fmt(y.cpu, 0), "%"], ["Speicher", fmt(y.memory, 0), "%"],
    ["Temperatur", fmt(y.temperature, 1), "°C"], ["WLAN", fmt(y.wifi_rssi, 0), "dBm"],
  ];
  const lvl = (l, v) => l === "Temperatur" ? (v >= 75 ? " bad" : v >= 65 ? " warn" : "") : l === "WLAN" ? (v <= -78 ? " bad" : v <= -70 ? " warn" : "") : "";
  $("sys-cards").innerHTML = cards.map(([l, v, u], i) => `<div class="stat"><div class="label">${L(l)}</div><div class="value${lvl(l, [y.cpu, y.memory, y.temperature, y.wifi_rssi][i])}">${v}<small> ${u}</small></div></div>`).join("");
  $("tt-led").classList.toggle("on", s.turntable.connected);
  kv($("sys-kv"), [
    [L("VinylPilot-Speicher"), fmt(y.process_memory, 0, " MB")],
    [L("Laufzeit Pi"), y.boot_time ? duration(Date.now() / 1000 - y.boot_time) : "–"],
    [L("Laufzeit Dienst"), duration(Date.now() / 1000 - s.started_at)],
  ]);
  $("conn-list").innerHTML = [
    ["Music Assistant", yes(s.music_assistant)],
    ["Home Assistant (MQTT)", s.mqtt.enabled ? `${yes(s.mqtt.connected)}${s.mqtt.host ? `<small class="muted"> · ${esc(s.mqtt.host)}</small>` : ""}` : L("nicht eingerichtet")],
  ].map(([k, v]) => `<div class="li"><span class="t">${k}</span><span class="v">${v}</span></div>`).join("");
  fillSettings(false);
}

// ---------- library statistics ----------
let nf = new Intl.NumberFormat(locale());
const ago = (t) => {
  const d = Math.floor((Date.now() / 1000 - t) / 86400);
  return d <= 0 ? L("heute") : d === 1 ? L("gestern") : d < 7 ? L("vor {n} Tagen", { n: d }) : new Date(t * 1000).toLocaleDateString(locale());
};
let libKey = "";
let libTracks = null;
const tr = (...a) => L(...a);
function renderLibrary(L) {
  if (!L) return;
  const key = lang + JSON.stringify(L);
  if (key === libKey) return;
  libKey = key;
  const dec = lang === "de" ? "," : ".";
  const hours = L.hours >= 10 ? Math.round(L.hours) : L.hours.toFixed(1).replace(".", dec);
  const gb = L.gigabytes >= 10 ? Math.round(L.gigabytes) : L.gigabytes.toFixed(1).replace(".", dec);
  if (!$("lib-n0")) $("lib-big").innerHTML = [0, 1].map((i) => `<div><div class="v"><span id="lib-n${i}"></span></div><div class="l" id="lib-l${i}"></div></div>`).join("");
  // a finished track flies into the counter, which rolls when it lands
  const landed = libTracks !== null && L.tracks > libTracks ? flyTrack($("lib-n0")) : 0;
  libTracks = L.tracks;
  [[L.tracks, "Titel"], [L.albums, "Alben"]].forEach(([v, l], i) => {
    $(`lib-l${i}`).textContent = tr(l);
    setTimeout(() => roll($(`lib-n${i}`), nf.format(v), { out: 300, into: 420, dist: 100 }), landed);
  });
  const tiles = [
    [nf.format(L.artists), "", "Interpreten"], [hours, "h", "Spielzeit"], [gb, "GB", "auf der Synology"],
    [nf.format(L.this_month), "", "diesen Monat"],
  ];
  if (L.unknown) tiles.push([nf.format(L.unknown), "", "ohne Titel"]);
  if (L.skipped) tiles.push([nf.format(L.skipped), "", "Doppelte übersprungen"]);
  $("lib-tiles").innerHTML = tiles.map(([v, u, l]) =>
    `<div class="lib-tile"><div class="v">${v}${u ? `<small>${u}</small>` : ""}</div><div class="l">${tr(l)}</div></div>`).join("");
  $("lib-since").textContent = L.since ? tr("seit {d}", { d: new Date(L.since * 1000).toLocaleDateString(locale(), { month: "short", year: "numeric" }) }) : "";
  const places = shelfPlaces($("lib-recent"));
  $("lib-recent").innerHTML = L.recent_albums.length ? L.recent_albums.map((a) => {
    const src = a.cover || `/api/cover?dir=${encodeURIComponent(a.dir)}`;
    // the monogram sleeve stays visible behind the cover if the cover cannot be loaded
    return `<li data-dir="${esc(a.dir)}" title="${esc(a.album)} – ${esc(a.artist)}${a.year ? " (" + esc(a.year) + ")" : ""} · ${tr("{n} Titel", { n: a.tracks })} · ${ago(a.last)}"><div class="art" style="background-image:url('${esc(src).replace(/'/g, "%27")}'), url('/static/monogram.svg')"></div>
      <div class="t">${esc(a.album)}</div><div class="s">${esc(a.artist)}</div>
</li>`;
  }).join("") : `<li class="muted">${tr("Noch keine erkannten Alben.")}</li>`;
  shelve($("lib-recent"), places, landed);
}

// ---------- cover, sleeve and the album's colour behind the page ----------
let currentCover, lastAlbum;
function setCover(url, newRecord = false) {
  if (url === currentCover) return;
  currentCover = url;
  const sleeve = $("label"), img = $("np-cover");
  const put = (apply) => (newRecord ? swapRecord(apply) : apply());
  if (!url) {
    put(() => {
      sleeve.classList.remove("has-cover"); img.removeAttribute("src"); $("tt-cover").removeAttribute("href");
      $("stage-bg").classList.remove("on"); $("ambient").classList.remove("on");
    });
    return;
  }
  const pre = new Image();
  pre.onload = () => {
    if (currentCover !== url) return;
    put(() => { if (currentCover === url) { img.src = url; sleeve.classList.add("has-cover"); $("tt-cover").setAttribute("href", url); } });
    const bg = `url("${url.replace(/"/g, "%22")}")`;
    $("stage-bg").style.backgroundImage = bg; $("ambient").style.backgroundImage = bg;
    $("stage-bg").classList.add("on"); $("ambient").classList.add("on");
  };
  pre.onerror = () => { if (currentCover === url) { currentCover = undefined; setCover(null); } };
  pre.src = url;
}

// ---------- 3D: the record leans towards the mouse; a finger turns it instead (motion.js) ----------
function tilt3d() {
  const deck = $("deck"), tilt = $("tilt");
  if (!deck || reducedMotion) return;
  let raf = null, want = [0, 0];
  const apply = () => {
    raf = null;
    const [x, y] = want;  // -1 .. 1
    tilt.style.setProperty("--ry", `${(x * 12).toFixed(2)}deg`);
    tilt.style.setProperty("--rx", `${(-y * 9).toFixed(2)}deg`);
    tilt.style.setProperty("--gx", `${(50 + x * 45).toFixed(1)}%`);
    tilt.style.setProperty("--gy", `${(50 + y * 45).toFixed(1)}%`);
  };
  const aim = (ev) => {
    const r = deck.getBoundingClientRect();
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    want = [clamp(((ev.clientX - r.left) / r.width) * 2 - 1), clamp(((ev.clientY - r.top) / r.height) * 2 - 1)];
    raf ||= requestAnimationFrame(apply);
  };
  const release = () => {
    tilt.classList.remove("held");
    want = [0, 0]; tilt.style.removeProperty("--gx"); tilt.style.removeProperty("--gy");
    raf ||= requestAnimationFrame(apply);
  };
  deck.addEventListener("pointermove", (ev) => { if (ev.pointerType === "mouse" && !mainDisc.held) { tilt.classList.add("held"); aim(ev); } });
  deck.addEventListener("pointerleave", release);
}

// ---------- logo: the groove arc turns at 33 1/3 rpm while a record plays ----------
let logoSpinning = false;
function setPlaying(on, seconds) {
  motionPlaying(on, seconds);
  document.body.classList.toggle("playing", on);
  const spin = $("vp-spin");
  if (!spin || reducedMotion || on === logoSpinning) return;
  logoSpinning = on;
  try { on ? spin.beginElement() : spin.endElement(); } catch (_) { /* SMIL unsupported */ }
}

// ---------- live levels: fast attack, slow release, peak hold - like an analogue meter ----------
const DB_MIN = -60;
const pct = (db) => Math.max(0, Math.min(100, (db - DB_MIN) / -DB_MIN * 100));
const meter = [0, 1].map(() => ({ target: DB_MIN, shown: DB_MIN, peak: DB_MIN, peakAt: 0 }));
let meterRaf = null, meterLast = 0;
function setVu(rms, peak) {
  meter.forEach((m, i) => {
    m.target = rms[i];
    const p = peak ? peak[i] : rms[i];
    if (p >= m.peak) { m.peak = p; m.peakAt = performance.now(); }
  });
  if (!meterRaf) meterRaf = requestAnimationFrame(drawVu);
}
function drawVu(now) {
  const dt = Math.min(0.1, (now - (meterLast || now)) / 1000);
  meterLast = now;
  let busy = false;
  meter.forEach((m, i) => {
    m.shown = m.target > m.shown ? m.target : Math.max(m.target, m.shown - 26 * dt);  // 26 dB/s release
    if (now - m.peakAt > 1200) m.peak = Math.max(m.shown, m.peak - 18 * dt);         // hold 1.2 s, then fall
    const el = $(`vu-${["l", "r"][i]}`);
    el.querySelector(".fill").style.clipPath = `inset(0 ${100 - pct(m.shown)}% 0 0)`;
    const pk = el.querySelector(".peak");
    pk.style.left = `calc(${pct(m.peak)}% - 5px)`;
    pk.classList.toggle("on", m.peak > DB_MIN + 3);
    busy ||= m.shown > m.target + .05 || m.peak > m.shown + .05;
  });
  const avg = (meter[0].shown + meter[1].shown) / 2;
  $("level-ring").style.strokeDasharray = `${pct(avg).toFixed(1)} 100`;
  for (const name of ["threshold_db", "gap_db"]) {
    const el = $(`lv-${name}`), inp = $("settings-form").elements[name];
    const lo = Number(inp.min), hi = Number(inp.max);
    el.style.width = `${Math.max(0, Math.min(100, (avg - lo) / (hi - lo) * 100)).toFixed(1)}%`;
  }
  meterRaf = busy ? requestAnimationFrame(drawVu) : null;
  if (!busy) meterLast = 0;
}
function syncLive() {
  const want = (tab === "overview" || tab === "settings") && document.visibilityState === "visible";
  if (want && !ws) {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/core/ws`);
    ws.onmessage = (ev) => {
      const f = JSON.parse(ev.data);
      setVu(f.rms, f.peak);
    };
    ws.onclose = () => { ws = null; setTimeout(syncLive, 3000); };
  } else if (!want && ws) {
    ws.onclose = null; ws.close(); ws = null;
  }
}
document.addEventListener("visibilitychange", () => { syncLive(); if (document.visibilityState === "visible") poll(); });

// ---------- actions ----------
function twoStep(btn, label, action) {
  btn.addEventListener("click", async () => {
    if (!btn.classList.contains("confirm")) {
      btn.dataset.label = btn.textContent; btn.textContent = typeof label === "function" ? label() : label; btn.classList.add("confirm");
      btn._t = setTimeout(() => { btn.textContent = btn.dataset.label; btn.classList.remove("confirm"); }, 4000);
      return;
    }
    clearTimeout(btn._t); btn.textContent = btn.dataset.label; btn.classList.remove("confirm");
    await action();
  });
}
twoStep($("stylus-reset"), () => L("Wirklich auf 0 setzen?"), async () => { await post("/api/core/action/stylus_reset"); poll(); });
async function startRecording(mode) {
  try { await post("/api/core/action/record_start", { mode }); flash($("rec-msg"), L("Bereit. Jetzt die Nadel aufsetzen.")); }
  catch (e) { flash($("rec-msg"), e.message, false); }
  poll();
}
$("rec-album-btn").addEventListener("click", () => startRecording("album"));
$("rec-auto").addEventListener("change", async (ev) => {
  try {
    await post("/api/core/action/settings", { auto_record: ev.target.checked });
    flash($("rec-msg"), L(ev.target.checked ? "Automatische Aufzeichnung ist an." : "Automatische Aufzeichnung ist aus."));
  } catch (e) { flash($("rec-msg"), e.message, false); ev.target.checked = !ev.target.checked; }
  poll();
});
twoStep($("rec-stop"), () => L("Wirklich beenden?"), async () => {
  try { await post("/api/core/action/record_stop"); flash($("rec-msg"), L("Aufnahme beendet. Die letzten Dateien werden noch umgewandelt.")); }
  catch (e) { flash($("rec-msg"), e.message, false); }
  poll();
});

// ---------- settings: every change applies at once ----------
const dbText = (v) => `${String(Math.round(v)).replace("-", "−")} dBFS`;
function showSlider(el) {
  const lo = Number(el.min), hi = Number(el.max);
  el.style.setProperty("--fill", `${((el.value - lo) / (hi - lo) * 100).toFixed(1)}%`);
  $(`out-${el.name}`).textContent = dbText(el.value);
}
let editing = null;
function fillSettings(force) {
  if (!state) return;
  const f = $("settings-form"), s = state.settings;
  for (const [k, v] of Object.entries(s)) {
    const el = f.elements[k];
    if (!el || (!force && el === editing)) continue;
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
    if (el.type === "range") showSlider(el);
  }
}
function toast(text, ok = true) {
  const t = $("settings-msg");
  t.textContent = text; t.style.color = ok ? "" : "var(--bad)"; t.classList.add("on");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 1800);
}
const form = $("settings-form");
form.addEventListener("submit", (ev) => ev.preventDefault());
form.addEventListener("focusin", (ev) => (editing = ev.target));
form.addEventListener("focusout", () => (editing = null));
form.addEventListener("input", (ev) => { if (ev.target.type === "range") { editing = ev.target; showSlider(ev.target); } });
form.addEventListener("change", async (ev) => {
  const el = ev.target;
  if (!el.name) return;
  const value = el.type === "checkbox" ? el.checked : (el.type === "number" || el.type === "range") ? Number(el.value) : el.value;
  if (el.type === "number" && (Number.isNaN(value) || value < Number(el.min) || value > Number(el.max))) {
    toast(L("Erlaubt: {a} bis {b}", { a: el.min, b: el.max }), false); fillSettings(true); return;
  }
  try {
    const r = await post("/api/core/action/settings", { [el.name]: value });
    if (el.name === "language") applyLang(value);
    if (r.changed?.length) { tap(); toast(L("Gespeichert")); }
    if (el.type === "range") editing = null;
    poll();
  } catch (e) { toast(e.message, false); fillSettings(true); }
});

// ---------- turntable details (System -> Status) ----------
const khz = (r) => (r / 1000).toLocaleString(locale()) + " kHz";
async function loadTurntable() {
  try {
    const d = await api("/api/diagnostics");
    const t = d.turntable;
    if (!t) {
      $("tt-model").textContent = L("Kein Plattenspieler erkannt");
      $("tt-tagline").textContent = L("Plattenspieler einschalten und per USB verbinden – dann erscheinen hier seine Daten.");
      $("tt-state").textContent = ""; $("tt-more").classList.add("hidden");
      return;
    }
    const m = t.model && (t.model[lang] ? { ...t.model, ...t.model[lang] } : t.model);
    $("tt-model").textContent = m ? m.model : (t.product || t.name);
    $("tt-tagline").textContent = m ? m.tagline : L("Für dieses Modell sind keine Daten hinterlegt.");
    $("tt-more").classList.remove("hidden");
    const fmt = state?.format;
    $("tt-state").innerHTML = t.connected
      ? `<span class="good">${L("verbunden")}</span> · USB${fmt ? ` · ${khz(fmt.sample_rate)} / ${fmt.bit_depth} Bit` : ""}` : L("ausgeschaltet");
    kv($("tt-usb"), [
      [L("Erkannt als"), esc([t.manufacturer, t.product || t.name].filter(Boolean).join(" "))],
      ["USB", esc([t.usb_id, t.usb_speed].filter(Boolean).join(" · ")) || "–"],
      [L("Bietet per USB"), [t.bits.length ? t.bits.join(" / ") + " Bit" : "", t.rates.map(khz).join(", "),
        t.channels.includes(2) ? "Stereo" : t.channels.join(", ") + " " + L("Kanäle")].filter(Boolean).join(" · ")],
      [L("VinylPilot nutzt"), fmt ? `${khz(fmt.sample_rate)} · ${fmt.bit_depth} Bit · Stereo` : "–"],
      ["ALSA", esc(`hw:CARD=${t.card_id}`)],
    ]);
    $("tt-facts-wrap").classList.toggle("hidden", !m);
    if (m) {
      kv($("tt-facts"), m.facts.map(([k, v]) => [esc(k), esc(v)]));
      $("tt-tips").innerHTML = m.tips.map((x) => `<li>${esc(x)}</li>`).join("");
    }
  } catch (e) { $("tt-model").textContent = "–"; $("tt-tagline").textContent = e.message; }
}

// ---------- diagnostics ----------
async function loadDiagnostics() {
  try {
    const d = await api("/api/diagnostics");
    $("diag-usb").innerHTML = d.usb.map((u) => `<li><span class="id">${esc(u.id)}</span>${esc(u.name)}</li>`).join("") || `<li class="muted">${L("keine")}</li>`;
    $("diag-alsa").innerHTML = d.alsa.map((a) => `<li><span class="id">card ${a.card}</span>${esc(a.name)} <span class="muted small">${esc(a.device)}</span></li>`).join("")
      || `<li class="muted">${L("Kein USB-Aufnahmegerät gefunden. Ist der Plattenspieler eingeschaltet?")}</li>`;
    const s = state || { music_assistant: false, mqtt: { enabled: false } };
    kv($("diag-net"), [
      ["Hostname", esc(d.hostname) + ".local"],
      ["Router", d.network.gateway ? `${esc(d.network.gateway)} · ${yes(d.network.gateway_reachable, "erreichbar", "nicht erreichbar")}` : yes(false, "", "kein Netz")],
      ["Music Assistant", yes(s.music_assistant)],
      ["MQTT", s.mqtt.enabled ? yes(s.mqtt.connected) : L("nicht eingerichtet")],
      [L("Stream-Hänger"), s.stream ? (s.stream.stalls ? L("{n} seit Start", { n: s.stream.stalls }) + (s.stream.dropped ? ` · ${L("{n} Pakete verworfen", { n: s.stream.dropped })}` : "") : L("keine")) : "–"],
      [L("WLAN-Wächter"), d.network.netwatch.length ? d.network.netwatch.map(esc).join("<br>") : L("keine Eingriffe")],
    ]);
    $("netfail-panel").hidden = !(d.netfail && d.netfail.length);
    if (d.netfail && d.netfail.length) $("netfail").textContent = d.netfail.join("\n");
  } catch (e) { $("diag-net").textContent = e.message; }
  loadLogs();
}
async function loadLogs() {
  try { const r = await api("/api/logs?lines=150"); $("logs").textContent = r.lines.join("\n"); $("logs").scrollTop = 1e9; }
  catch (e) { $("logs").textContent = e.message; }
}
$("logs-load").addEventListener("click", loadLogs);

// ---------- update ----------
let updatePoll = null;
let updateRun = null; // {start, estimate, sawRunning, timer}
const mmss = (s) => `${s < 0 ? "+" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(Math.round(s)) % 60).padStart(2, "0")}`;

async function loadUpdate(refresh = false) {
  try {
    const u = await api(`/api/update${refresh ? "?refresh=1" : ""}`);
    $("up-current").textContent = `${u.version} (${u.commit || "?"}${u.commit_date ? ", " + u.commit_date : ""})`;
    $("up-latest").innerHTML = !u.check_ok ? `<span class="badtxt">${L("GitHub nicht erreichbar")}</span>`
      : u.update_available ? `<span class="good">${L("{v} verfügbar", { v: esc(u.latest) })}</span>` : L("aktuell");
    $("update-badge").classList.toggle("hidden", !u.update_available);
    $("update-badge-2").classList.toggle("hidden", !u.update_available);
    $("up-row").textContent = u.update_available ? L("{v} verfügbar", { v: u.latest }) : L("{v} · aktuell", { v: u.version });
    $("up-run").disabled = u.running || !!updateRun;
    $("up-log").textContent = u.log.join("\n");
    if (updateRun) {
      if (u.running) updateRun.sawRunning = true;
      else if (updateRun.sawRunning || Date.now() - updateRun.start > 8000) return finishUpdate(true);
      clearTimeout(updatePoll); updatePoll = setTimeout(() => loadUpdate(), 2000);
    } else if (u.running) {
      startCountdown(u.estimate_s); // e.g. page reloaded while an update runs
    }
    return u;
  } catch (e) {
    // the web service itself restarts near the end of an update: keep trying
    if (updateRun) { updateRun.restarting = true; $("up-phase").textContent = L("Dienste starten neu …"); }
    else $("up-msg").textContent = L("Dienst nicht erreichbar …");
    clearTimeout(updatePoll); updatePoll = setTimeout(() => loadUpdate(true), 2000);
  }
}

function startCountdown(estimate) {
  if (updateRun) return;
  updateRun = { start: Date.now(), estimate: estimate || 75, sawRunning: false };
  updateSide.start();
  $("up-progress").classList.remove("hidden");
  $("up-run").disabled = true;
  $("up-msg").textContent = "";
  const tick = () => {
    const elapsed = (Date.now() - updateRun.start) / 1000, left = updateRun.estimate - elapsed;
    $("up-remaining").textContent = left > 0 ? mmss(left) : L("gleich");
    updateSide.progress(elapsed / updateRun.estimate);
    $("up-ring").style.strokeDasharray = `${Math.min(97, elapsed / updateRun.estimate * 100)} 100`;
    if (!updateRun.restarting) {
      $("up-phase").textContent = L(left > 0 ? "Update läuft: neue Version laden und installieren"
        : "dauert etwas länger als üblich (z. B. neue Bibliotheken)");
    }
  };
  tick();
  updateRun.timer = setInterval(tick, 1000);
}

function finishUpdate(ok) {
  clearInterval(updateRun?.timer);
  updateRun = null;
  $("up-ring").style.strokeDasharray = "100 100";
  $("up-remaining").textContent = L(ok ? "Fertig" : "Fehler");
  updateSide.done(ok);
  $("up-phase").textContent = L(ok ? "Seite lädt neu …" : "Bitte das Protokoll prüfen");
  if (ok) setTimeout(() => location.reload(), 2500);
}

$("up-check").addEventListener("click", async () => { $("up-msg").textContent = L("Suche …"); await loadUpdate(true); $("up-msg").textContent = ""; });
twoStep($("up-run"), () => L("Wirklich aktualisieren?"), async () => {
  try {
    const info = await api("/api/update");
    await post("/api/update");
    startCountdown(info.estimate_s);
    clearTimeout(updatePoll); updatePoll = setTimeout(() => loadUpdate(), 2000);
  } catch (e) { flash($("up-msg"), e.message, false); }
});

// ---------- start ----------
translateStatic();
tilt3d();
startMotion();
startPolling();
const TABS = ["overview", "record", "system", "settings", "diag", "update"];
const initial = (location.hash || "").slice(1);
show(TABS.includes(initial) ? initial : "overview");
setTimeout(() => loadUpdate(), 4000); // badge if an update is available
