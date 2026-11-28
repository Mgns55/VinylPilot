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
  return d ? `${d} T ${h} h` : h ? `${h} h ${m} min` : `${m} min ${s % 60} s`;
}
function flash(el, text, ok = true) {
  el.textContent = text; el.style.color = ok ? "var(--ok)" : "var(--bad)";
  clearTimeout(el._t); el._t = setTimeout(() => (el.textContent = ""), 5000);
}
function kv(el, rows) {
  el.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const yes = (b, t = "verbunden", f = "getrennt") => b ? `<span class="good">${t}</span>` : `<span class="badtxt">${f}</span>`;

const TARGET_TEXT = {
  ready: "bereit",
  missing: "Ordner fehlt – Netzlaufwerk einrichten (siehe Anleitung)",
  not_mounted: "Synology-Freigabe ist nicht eingebunden",
  read_only: "Freigabe ist schreibgeschützt",
};
const targetText = (r) => TARGET_TEXT[r.target_status] || r.target_status;

// ---------- tabs ----------
// Four main areas; Diagnose and Update live under System. Old links (#diag, #update) still work.
const SUBS = ["status", "diag", "update"];
let sub = "status";
function show(name) {
  if (SUBS.includes(name) && name !== "status") { sub = name; name = "system"; }
  tab = name;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("hidden", s.id !== `tab-${name}`));
  if (name === "system") showSub(sub, false);
  history.replaceState(null, "", `#${name === "system" && sub !== "status" ? sub : name}`);
  syncLive();
  if (name === "settings") fillSettings(true);
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function showSub(name, push = true) {
  sub = name;
  document.querySelectorAll("#subtabs button").forEach((b) => b.classList.toggle("active", b.dataset.sub === name));
  document.querySelectorAll(".sub").forEach((s) => s.classList.toggle("hidden", s.id !== `sub-${name}`));
  if (push) history.replaceState(null, "", `#${name === "status" ? "system" : name}`);
  if (name === "diag") loadDiagnostics();
  if (name === "status") loadTurntable();
  if (name === "update") loadUpdate();
}
const tap = () => navigator.vibrate?.(8);  // a light tick where supported (Android)
document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { tap(); show(b.dataset.tab); }));
document.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => { tap(); showSub(b.dataset.sub); }));
$("chips").addEventListener("click", (ev) => { const li = ev.target.closest("[data-go]"); if (li) { tap(); show(li.dataset.go); } });
document.querySelectorAll("[data-goto]").forEach((b) => {
  b.addEventListener("click", () => show(b.dataset.goto));
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(b.dataset.goto); } });
});

// ---------- status polling ----------
async function poll() {
  try {
    state = await api("/api/core/status");
    $("health").className = "health ok";
    const h = state.record_playing ? "spielt" : state.turntable.connected ? "Plattenspieler an" : "bereit";
    $("health-text").textContent = h; $("health").title = h;
    render();
  } catch (e) {
    $("health").className = "health bad";
    $("health-text").textContent = "Dienst nicht erreichbar";
    setPlaying(false);
  }
}
function startPolling() {
  clearInterval(pollTimer);
  poll();
  pollTimer = setInterval(() => document.visibilityState === "visible" && poll(), 2000);
}

function render() {
  const s = state;
  // chips
  // [label, short label for phones, on]
  const chips = [
    ["Plattenspieler", "Spieler", s.turntable.connected], ["Platte läuft", "Platte", s.record_playing],
    ["Streaming", "Stream", s.streaming], ["Music Assistant", "MA", s.music_assistant],
  ];
  if (s.mqtt.enabled) chips.push(["Home Assistant", "HA", s.mqtt.connected]);
  const rec = s.recording, recNow = rec.active && s.record_playing;
  chips.push([recNow ? "Nimmt auf" : rec.active ? "Aufnahme bereit" : "Aufnahme aus", "Rec", rec.active, recNow ? "rec" : "", "record"]);
  $("chips").innerHTML = chips.map(([t, short, on, extra = "", go = ""]) =>
    `<li class="${on ? "on" : ""} ${extra}" title="${t}"${go ? ` data-go="${go}" role="button" tabindex="0"` : ""}><span class="long">${t}</span><span class="short">${short}</span></li>`).join("");

  // now playing
  const np = s.now_playing;
  $("np-title").textContent = np?.title || (s.record_playing ? "Platte läuft" : "Keine Wiedergabe");
  $("np-artist").textContent = np?.artist || (s.record_playing && !s.settings.recognize ? "Titelerkennung ist aus" : "");
  $("np-album").textContent = np?.album || "";
  $("np-eyebrow").textContent = s.record_playing ? "Läuft gerade" : s.turntable.connected ? "Bereit" : "Plattenspieler aus";
  setCover(np?.cover || null);
  // the record slides out of its sleeve and turns at 33 1/3 rpm
  $("np-disc").classList.toggle("spin", s.record_playing);
  setPlaying(s.record_playing);
  const f = s.format;
  $("fmt").textContent = `${f.sample_rate / 1000} kHz · ${f.bit_depth} Bit · ${f.channels === 2 ? "Stereo" : f.channels + " Kanäle"} · ${f.codec.toUpperCase()}`;
  if (!ws) setVu(s.levels.rms, null);

  // stylus
  const st = s.stylus, ratio = st.hours / st.life_h;
  $("stylus-hours").textContent = st.hours < 10 ? st.hours.toFixed(1).replace(".", ",") : Math.round(st.hours);
  $("stylus-life").textContent = Math.round(st.life_h);
  $("stylus-ring").style.strokeDasharray = `${Math.min(100, ratio * 100)} 100`;
  $("stylus-ring").setAttribute("class", "val" + (ratio >= 1 ? " bad" : ratio >= .85 ? " warn" : ""));
  $("stylus-since").textContent = `seit ${new Date(st.since * 1000).toLocaleDateString("de-DE")}`;

  // recording
  const r = s.recording;
  // armed is not the same as recording: only a playing record is actually being recorded
  const recording = r.active && s.record_playing;
  $("rec-target").textContent = r.target;
  $("rec-state").innerHTML = recording ? `<span class="good">nimmt auf</span>`
    : r.active ? "bereit, wartet auf eine Platte"
    : r.target_ready ? "aus" : `<span class="badtxt">${esc(targetText(r))}</span>`;
  $("rec-elapsed").textContent = r.active && !r.continuous ? duration(r.elapsed_s) : "–";
  $("rec-track").textContent = recording && r.track ? `Lied ${r.track}${r.track_title ? " · " + r.track_title : ""}` : "–";
  $("rec-recognize").innerHTML = s.settings.recognize ? "an (Dateien werden benannt)" : `aus <span class="muted">(Dateien heißen „Track 01“ …)</span>`;
  const auto = s.settings.auto_record;
  $("rec-album-btn").classList.toggle("hidden", r.active || auto);
  $("rec-album-btn").disabled = !r.target_ready;
  if (!$("rec-stop").classList.contains("confirm")) $("rec-stop").textContent = auto ? "Automatik ausschalten" : "Aufnahme beenden";
  if (document.activeElement !== $("rec-auto")) $("rec-auto").checked = auto;
  $("rec-mode").textContent = auto ? (r.active ? "automatisch, dauerhaft" : "automatisch – wartet auf die Synology-Freigabe")
    : r.active ? (r.mode === "album" ? "nächstes Album, hält danach an" : "alle Alben") : "–";
  $("rec-album").textContent = r.album || (r.active && r.mode === "album" ? "wird erkannt …" : "–");
  $("rec-hint").textContent = s.settings.recognize
    ? "„Nächstes Album“ endet, sobald eine andere Platte erkannt wird oder 5 Minuten keine Musik kommt."
    : "Titelerkennung ist aus: keine Duplikatprüfung, Dateien heißen „Track 01“ …, und „Nächstes Album“ endet erst nach 5 Minuten Pause. Einschalten unter Einstellungen.";
  if (!r.active && r.stop_reason === "album_done" && lastRecActive) flash($("rec-msg"), "Album fertig digitalisiert.");
  lastRecActive = r.active;
  $("rec-skipped-wrap").classList.toggle("hidden", !r.skipped.length);
  $("rec-session").classList.toggle("hidden", !r.finished.length && !r.skipped.length);
  $("rec-skipped").innerHTML = r.skipped.slice().reverse().map((n) => `<li class="muted">${esc(n)}</li>`).join("");
  $("rec-stop").classList.toggle("hidden", !r.active);
  if (r.error) flash($("rec-msg"), r.error, false);
  $("rec-files").innerHTML = r.finished.length
    ? r.finished.slice().reverse().map((n) => `<li>${esc(n)}</li>`).join("")
    : `<li class="muted">Seit dem letzten Start noch nichts.</li>`;
  renderLibrary(r.library);

  // system
  const y = s.system;
  const cards = [
    ["CPU", fmt(y.cpu, 0), "%"], ["Arbeitsspeicher", fmt(y.memory, 0), "%"],
    ["Temperatur", fmt(y.temperature, 1), "°C"], ["WLAN", fmt(y.wifi_rssi, 0), "dBm"],
  ];
  $("sys-cards").innerHTML = cards.map(([l, v, u]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}<small> ${u}</small></div></div>`).join("");
  kv($("sys-kv"), [
    ["VinylPilot-Speicher", fmt(y.process_memory, 0, " MB")],
    ["Laufzeit Pi", y.boot_time ? duration(Date.now() / 1000 - y.boot_time) : "–"],
    ["Laufzeit Dienst", duration(Date.now() / 1000 - s.started_at)],
    ["Version", esc(s.version)],
  ]);
  kv($("conn-kv"), [
    ["Music Assistant", yes(s.music_assistant)],
    ["MQTT", s.mqtt.enabled ? `${yes(s.mqtt.connected)} · ${esc(s.mqtt.host)}` : "nicht eingerichtet"],
  ]);
  fillSettings(false);
}

// ---------- library statistics ----------
const nf = new Intl.NumberFormat("de-DE");
const ago = (t) => {
  const d = Math.floor((Date.now() / 1000 - t) / 86400);
  return d <= 0 ? "heute" : d === 1 ? "gestern" : d < 7 ? `vor ${d} Tagen` : new Date(t * 1000).toLocaleDateString("de-DE");
};
let libKey = "";
function renderLibrary(L) {
  if (!L) return;
  const key = JSON.stringify(L);
  if (key === libKey) return;
  libKey = key;
  const hours = L.hours >= 10 ? Math.round(L.hours) : L.hours.toFixed(1).replace(".", ",");
  const gb = L.gigabytes >= 10 ? Math.round(L.gigabytes) : L.gigabytes.toFixed(1).replace(".", ",");
  const tiles = [
    [nf.format(L.tracks), "", "Titel", true], [nf.format(L.albums), "", "Alben", true],
    [nf.format(L.artists), "", "Interpreten"], [hours, "h", "Spielzeit"], [gb, "GB", "auf der Synology"],
    [nf.format(L.this_month), "", "Titel diesen Monat"],
  ];
  if (L.unknown) tiles.push([nf.format(L.unknown), "", "ohne Titel"]);
  if (L.skipped) tiles.push([nf.format(L.skipped), "", "Doppelte übersprungen"]);
  $("lib-tiles").innerHTML = tiles.map(([v, u, l, hero]) =>
    `<div class="lib-tile${hero ? " hero" : ""}"><div class="v">${v}${u ? `<small>${u}</small>` : ""}</div><div class="l">${l}</div></div>`).join("");
  $("lib-since").textContent = L.since ? `seit ${new Date(L.since * 1000).toLocaleDateString("de-DE")}` : "";
  $("lib-recent").innerHTML = L.recent_albums.length ? L.recent_albums.map((a) => {
    const src = a.cover || `/api/cover?dir=${encodeURIComponent(a.dir)}`;
    // the monogram sleeve stays visible behind the cover if the cover cannot be loaded
    return `<li><div class="art" style="background-image:url('${esc(src).replace(/'/g, "%27")}'), url('/static/monogram.svg')"></div>
      <div><div class="t">${esc(a.album)}</div><div class="s">${esc(a.artist)}${a.year ? " · " + esc(a.year) : ""}</div>
      <div class="s">${a.tracks} Titel · ${ago(a.last)}</div></div></li>`;
  }).join("") : `<li class="muted">Noch keine erkannten Alben.</li>`;
}

// ---------- cover, sleeve and the album's colour behind the page ----------
let currentCover;
function setCover(url) {
  if (url === currentCover) return;
  currentCover = url;
  const sleeve = $("sleeve"), img = $("np-cover");
  if (!url) {
    sleeve.classList.remove("has-cover"); img.removeAttribute("src");
    $("stage-bg").classList.remove("on"); $("ambient").classList.remove("on");
    return;
  }
  const pre = new Image();
  pre.onload = () => {
    if (currentCover !== url) return;
    img.src = url; sleeve.classList.add("has-cover");
    const bg = `url("${url.replace(/"/g, "%22")}")`;
    $("stage-bg").style.backgroundImage = bg; $("ambient").style.backgroundImage = bg;
    $("stage-bg").classList.add("on"); $("ambient").classList.add("on");
  };
  pre.onerror = () => { if (currentCover === url) { currentCover = undefined; setCover(null); } };
  pre.src = url;
}

// ---------- 3D: tilt the sleeve and record towards the finger / mouse ----------
function tilt3d() {
  const deck = $("deck"), tilt = $("tilt");
  if (!deck || reducedMotion) return;
  let held = false, raf = null, want = [0, 0];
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
    held = false; tilt.classList.remove("held");
    want = [0, 0]; tilt.style.removeProperty("--gx"); tilt.style.removeProperty("--gy");
    raf ||= requestAnimationFrame(apply);
  };
  deck.addEventListener("pointerdown", (ev) => { held = true; tilt.classList.add("held"); aim(ev); tap(); });
  deck.addEventListener("pointermove", (ev) => { if (held || ev.pointerType === "mouse") { tilt.classList.add("held"); aim(ev); } });
  ["pointerup", "pointercancel", "pointerleave"].forEach((t) => deck.addEventListener(t, release));
}

// ---------- logo: the groove arc turns at 33 1/3 rpm while a record plays ----------
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let logoSpinning = false;
function setPlaying(on) {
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
  meterRaf = busy ? requestAnimationFrame(drawVu) : null;
  if (!busy) meterLast = 0;
}
function syncLive() {
  const want = tab === "overview" && document.visibilityState === "visible";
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
      btn.dataset.label = btn.textContent; btn.textContent = label; btn.classList.add("confirm");
      btn._t = setTimeout(() => { btn.textContent = btn.dataset.label; btn.classList.remove("confirm"); }, 4000);
      return;
    }
    clearTimeout(btn._t); btn.textContent = btn.dataset.label; btn.classList.remove("confirm");
    await action();
  });
}
twoStep($("stylus-reset"), "Wirklich auf 0 setzen?", async () => { await post("/api/core/action/stylus_reset"); poll(); });
async function startRecording(mode) {
  try { await post("/api/core/action/record_start", { mode }); flash($("rec-msg"), "Bereit. Jetzt die Nadel aufsetzen."); }
  catch (e) { flash($("rec-msg"), e.message, false); }
  poll();
}
$("rec-album-btn").addEventListener("click", () => startRecording("album"));
$("rec-auto").addEventListener("change", async (ev) => {
  try {
    await post("/api/core/action/settings", { auto_record: ev.target.checked });
    flash($("rec-msg"), ev.target.checked ? "Automatische Aufzeichnung ist an." : "Automatische Aufzeichnung ist aus.");
  } catch (e) { flash($("rec-msg"), e.message, false); ev.target.checked = !ev.target.checked; }
  poll();
});
twoStep($("rec-stop"), "Wirklich beenden?", async () => {
  try { await post("/api/core/action/record_stop"); flash($("rec-msg"), "Aufnahme beendet. Die letzten Dateien werden noch umgewandelt."); }
  catch (e) { flash($("rec-msg"), e.message, false); }
  poll();
});

// ---------- settings ----------
let settingsDirty = false;
$("settings-form").addEventListener("input", () => (settingsDirty = true));
function fillSettings(force) {
  if (!state || (settingsDirty && !force)) return;
  const f = $("settings-form"), s = state.settings;
  for (const [k, v] of Object.entries(s)) {
    const el = f.elements[k];
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
  }
  settingsDirty = false;
}
$("settings-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target, body = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    body[el.name] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value;
  }
  try {
    const r = await post("/api/core/action/settings", body);
    settingsDirty = false;
    flash($("settings-msg"), r.changed.length ? "Gespeichert." : "Keine Änderungen.");
    poll();
  } catch (e) { flash($("settings-msg"), e.message, false); }
});

// ---------- turntable details (System -> Status) ----------
const khz = (r) => (r / 1000).toLocaleString("de-DE") + " kHz";
async function loadTurntable() {
  try {
    const d = await api("/api/diagnostics");
    const t = d.turntable;
    if (!t) {
      $("tt-model").textContent = "Kein Plattenspieler erkannt";
      $("tt-tagline").textContent = "Plattenspieler einschalten und per USB verbinden – dann erscheinen hier seine Daten.";
      $("tt-state").textContent = ""; kv($("tt-usb"), []); $("tt-facts-wrap").classList.add("hidden");
      return;
    }
    const m = t.model;
    $("tt-model").textContent = m ? m.model : (t.product || t.name);
    $("tt-tagline").textContent = m ? m.tagline : "Für dieses Modell sind keine technischen Daten hinterlegt.";
    $("tt-state").innerHTML = t.connected ? `<span class="good">verbunden</span>` : "ausgeschaltet";
    const fmt = state?.format;
    kv($("tt-usb"), [
      ["Erkannt als", esc([t.manufacturer, t.product || t.name].filter(Boolean).join(" "))],
      ["USB", esc([t.usb_id, t.usb_speed].filter(Boolean).join(" · ")) || "–"],
      ["Bietet per USB", [t.bits.length ? t.bits.join(" / ") + " Bit" : "", t.rates.map(khz).join(", "),
        t.channels.includes(2) ? "Stereo" : t.channels.join(", ") + " Kanäle"].filter(Boolean).join(" · ")],
      ["VinylPilot nutzt", fmt ? `${khz(fmt.sample_rate)} · ${fmt.bit_depth} Bit · Stereo` : "–"],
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
    $("diag-usb").innerHTML = d.usb.map((u) => `<li><span class="id">${esc(u.id)}</span>${esc(u.name)}</li>`).join("") || `<li class="muted">keine</li>`;
    $("diag-alsa").innerHTML = d.alsa.map((a) => `<li><span class="id">card ${a.card}</span>${esc(a.name)} <span class="muted small">${esc(a.device)}</span></li>`).join("")
      || `<li class="muted">Kein USB-Aufnahmegerät gefunden. Ist der Plattenspieler eingeschaltet?</li>`;
    const s = state || { music_assistant: false, mqtt: { enabled: false } };
    kv($("diag-net"), [
      ["Hostname", esc(d.hostname) + ".local"],
      ["Router", d.network.gateway ? `${esc(d.network.gateway)} · ${yes(d.network.gateway_reachable, "erreichbar", "nicht erreichbar")}` : yes(false, "", "kein Netz")],
      ["Music Assistant", yes(s.music_assistant)],
      ["MQTT", s.mqtt.enabled ? yes(s.mqtt.connected) : "nicht eingerichtet"],
      ["Stream-Hänger", s.stream ? (s.stream.stalls ? `${s.stream.stalls} seit Start` + (s.stream.dropped ? ` · ${s.stream.dropped} Pakete verworfen` : "") : "keine") : "–"],
      ["WLAN-Wächter", d.network.netwatch.length ? d.network.netwatch.map(esc).join("<br>") : "keine Eingriffe"],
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
    $("up-latest").innerHTML = !u.check_ok ? `<span class="badtxt">GitHub nicht erreichbar</span>`
      : u.update_available ? `<span class="good">${esc(u.latest)} verfügbar</span>` : "aktuell";
    $("update-badge").classList.toggle("hidden", !u.update_available);
    $("update-badge-2").classList.toggle("hidden", !u.update_available);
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
    if (updateRun) { updateRun.restarting = true; $("up-phase").textContent = "Dienste starten neu …"; }
    else $("up-msg").textContent = "Dienst nicht erreichbar …";
    clearTimeout(updatePoll); updatePoll = setTimeout(() => loadUpdate(true), 2000);
  }
}

function startCountdown(estimate) {
  if (updateRun) return;
  updateRun = { start: Date.now(), estimate: estimate || 75, sawRunning: false };
  $("up-progress").classList.remove("hidden");
  $("up-run").disabled = true;
  $("up-msg").textContent = "";
  const tick = () => {
    const elapsed = (Date.now() - updateRun.start) / 1000, left = updateRun.estimate - elapsed;
    $("up-remaining").textContent = left > 0 ? mmss(left) : "gleich";
    $("up-ring").style.strokeDasharray = `${Math.min(97, elapsed / updateRun.estimate * 100)} 100`;
    if (!updateRun.restarting) {
      $("up-phase").textContent = left > 0 ? "Update läuft: neue Version laden und installieren"
        : "dauert etwas länger als üblich (z. B. neue Bibliotheken)";
    }
  };
  tick();
  updateRun.timer = setInterval(tick, 1000);
}

function finishUpdate(ok) {
  clearInterval(updateRun?.timer);
  updateRun = null;
  $("up-ring").style.strokeDasharray = "100 100";
  $("up-remaining").textContent = ok ? "✓" : "!";
  $("up-phase").textContent = ok ? "Seite lädt neu …" : "Bitte das Protokoll prüfen";
  if (ok) setTimeout(() => location.reload(), 2500);
}

$("up-check").addEventListener("click", async () => { $("up-msg").textContent = "Suche …"; await loadUpdate(true); $("up-msg").textContent = ""; });
twoStep($("up-run"), "Wirklich aktualisieren?", async () => {
  try {
    const info = await api("/api/update");
    await post("/api/update");
    startCountdown(info.estimate_s);
    clearTimeout(updatePoll); updatePoll = setTimeout(() => loadUpdate(), 2000);
  } catch (e) { flash($("up-msg"), e.message, false); }
});

// ---------- start ----------
tilt3d();
startPolling();
const TABS = ["overview", "record", "system", "settings", "diag", "update"];
const initial = (location.hash || "").slice(1);
show(TABS.includes(initial) ? initial : "overview");
setTimeout(() => loadUpdate(), 4000); // badge if an update is available
