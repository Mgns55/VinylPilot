"use strict";
// VinylPilot motion: the record as a real, heavy thing. Everything here is decoration -
// it never touches the audio, never delays a tap, and does nothing with "reduce motion" on.
// Loaded before app.js; app.js calls the functions below.

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE_OUT = "cubic-bezier(.2,.7,.2,1)", EASE_IO = "cubic-bezier(.5,0,.2,1)", EASE_SPRING = "cubic-bezier(.3,1.25,.45,1)";
const el$ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const canMove = (el) => !reducedMotion && !!el && el.getClientRects().length > 0 && document.visibilityState === "visible";

// ---------- platters: speed eases towards the target, so they run up and run down ----------
const RPM33 = 200;  // degrees per second at 33 1/3
class Platter {
  constructor(faces, seen) { this.faces = new Set(faces); this.seen = seen; this.a = 0; this.v = 0; this.want = 0; this.k = 1.6; this.held = false; }
  turn(want, k) { this.want = want; if (k) this.k = k; spinLoop.start(); }
  step(dt) {
    if (!this.held) { this.v += (this.want - this.v) * Math.min(1, dt * this.k); this.a = (this.a + this.v * dt) % 360; }
    for (const f of this.faces) f.style.transform = `rotate(${this.a.toFixed(2)}deg)`;
    if (!this.held && !this.want && Math.abs(this.v) < 1) { this.v = 0; return false; }
    return true;
  }
}
const spinLoop = {
  raf: null, last: 0, all: [],
  start() { if (!this.raf && !reducedMotion) { this.last = 0; this.raf = requestAnimationFrame((t) => this.run(t)); } },
  run(now) {
    const dt = Math.min(.05, (now - (this.last || now)) / 1000);
    this.last = now;
    let busy = false;
    for (const p of this.all) if (p.seen()) busy = p.step(dt) || busy;
    this.raf = busy ? requestAnimationFrame((t) => this.run(t)) : null;
  },
};
const mainDisc = new Platter([el$("np-disc"), el$("tt-platter")], () => tab === "overview" || (tab === "system" && sub === "status"));
const updateDisc = new Platter([el$("up-disc")], () => tab === "system" && sub === "update");
spinLoop.all.push(mainDisc, updateDisc);

// ---------- tonearm: rests beside the record, swings in, then follows the side inwards ----------
const ARM = { rest: -16, start: 0, end: 13 };
const TT_ARM = { rest: 0, start: 24, end: 36 };
const SIDE_S = 1320;  // a side lasts about 22 min; the real groove position is not known
function swing(id, deg, ms, ease = EASE_IO) {
  const g = el$(id);
  g.style.transition = `transform ${ms}ms ${ease}`;
  g.style.transform = `rotate(${deg.toFixed(2)}deg)`;
}
const armPlace = (range, on, p) => (on ? range.start + (range.end - range.start) * p : range.rest);
let playing = null, playedS = 0, rpm = 1, armBusyUntil = 0, swapping = false;

function placeArms(ms, ease) {
  const p = Math.min(1, playedS / SIDE_S);
  if (!swapping) swing("arm-move", armPlace(ARM, playing, p), ms, ease);
  swing("tt-arm", armPlace(TT_ARM, playing, p), ms, ease);
}
function motionPlaying(on, seconds) {
  playedS = seconds || 0;
  if (on !== playing) {
    const first = playing === null;
    playing = on;
    if (first && on) mainDisc.v = RPM33;           // page opened while a record plays: already at speed
    mainDisc.turn(on ? RPM33 * rpm : 0, on ? 1.6 : .9);
    armBusyUntil = performance.now() + 1100;
    placeArms(first ? 0 : on ? 1000 : 800, on ? EASE_SPRING : EASE_IO);
  } else if (on && performance.now() > armBusyUntil) placeArms(2000, "linear");
}

// ---------- a different record: arm up, old one out, new one in ----------
async function swapRecord(apply) {
  const disc = el$("np-disc");
  if (swapping || !canMove(disc)) return apply();
  swapping = true;
  try {
    swing("arm-move", ARM.rest, 420);
    await wait(380);
    const old = disc.cloneNode(true);
    old.removeAttribute("id");
    old.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    disc.after(old);
    apply();
    old.animate([{ translate: "0 0", rotate: "0deg", scale: 1 }, { scale: 1.05, offset: .25 }, { translate: "-135% 0", rotate: "-50deg", scale: .96 }],
      { duration: 620, easing: "cubic-bezier(.5,0,.8,.6)", fill: "forwards" });
    disc.animate([{ translate: "150% 0", rotate: "60deg", scale: .96 }, { translate: "0 0", rotate: "0deg", scale: 1 }],
      { duration: 760, delay: 240, easing: EASE_SPRING, fill: "backwards" });
    mainDisc.v = 0;
    setTimeout(() => old.remove(), 640);
    await wait(960);
  } finally {
    swapping = false;
    armBusyUntil = performance.now() + 800;
    placeArms(700);
    spinLoop.start();
  }
}

// ---------- text and numbers roll instead of jumping ----------
function roll(el, text, { out = 180, into = 380, dist = 60 } = {}) {
  text = String(text);
  if (el._text === text) return;
  const first = el._text === undefined;
  el._text = text;
  if (first || !canMove(el)) { el.textContent = text; return; }
  el.parentNode.querySelectorAll(`.roll-out[data-of="${el.id}"]`).forEach((g) => g.remove());
  const g = el.cloneNode(true);
  g.removeAttribute("id"); g.classList.add("roll-out"); g.dataset.of = el.id; g.setAttribute("aria-hidden", "true");
  Object.assign(g.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px` });
  el.parentNode.append(g);
  g.animate([{ transform: "none", opacity: 1 }, { transform: `translateY(-${dist}%)`, opacity: 0 }], { duration: out, easing: "ease-in", fill: "forwards" });
  setTimeout(() => g.remove(), out);
  el.textContent = text;
  el.animate([{ transform: `translateY(${dist + 10}%)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: into, delay: out / 2, easing: EASE_OUT, fill: "backwards" });
}

// ---------- digitising: a finished track flies into the collection, a new album onto the shelf ----------
function fly(node, from, to, ms, mid = {}, end = {}) {
  Object.assign(node.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: 0, zIndex: 4, pointerEvents: "none" });
  node.setAttribute("aria-hidden", "true");
  document.body.append(node);
  const dx = to.left + to.width / 2 - from.left - from.width / 2, dy = to.top + to.height / 2 - from.top - from.height / 2;
  node.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-10px) scale(.85)", offset: .25, ...mid }, { transform: `translate(${dx}px, ${dy}px) scale(.12, .3)`, opacity: .7, ...end }],
    { duration: ms, easing: EASE_IO, fill: "forwards" });
  setTimeout(() => node.remove(), ms);
}
/* returns how long the counter should wait before it rolls */
function flyTrack(counter) {
  const strip = el$("rec-strip"), done = strip.children[strip.children.length - 2] || strip.children[0] || el$("rec-state");
  if (!canMove(counter) || !canMove(done)) return 0;
  const a = done.getBoundingClientRect(), chip = document.createElement("div");
  chip.className = "chip";
  fly(chip, { left: a.left, top: a.top, width: Math.min(72, a.width), height: Math.min(36, a.height) }, counter.getBoundingClientRect(), 620);
  return 560;
}
const shelfPlaces = (shelf) => new Map([...shelf.querySelectorAll("li[data-dir]")].map((li) => [li.dataset.dir, li.getBoundingClientRect().left]));
function shelve(shelf, before, delay = 0) {
  if (!before.size || !canMove(shelf)) return;
  for (const li of shelf.querySelectorAll("li[data-dir]")) {
    const old = before.get(li.dataset.dir), now = li.getBoundingClientRect().left;
    if (old !== undefined) {
      if (Math.abs(old - now) > 1) li.animate([{ transform: `translateX(${old - now}px)` }, { transform: "none" }], { duration: 480, delay, easing: EASE_SPRING, fill: "backwards" });
      continue;
    }
    const art = li.querySelector(".art"), r = art.getBoundingClientRect(), c = art.cloneNode(true);
    c.classList.add("art-fly");
    Object.assign(c.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    c.setAttribute("aria-hidden", "true");
    document.body.append(c);
    c.animate([{ transform: "translateY(-210px) scale(1.4) rotate(-8deg)", opacity: 0 }, { opacity: 1, offset: .3 }, { transform: "none", opacity: 1 }], { duration: 760, delay, easing: EASE_SPRING, fill: "both" });
    art.style.visibility = "hidden";
    setTimeout(() => { art.style.visibility = ""; c.remove(); }, delay + 770);
    li.querySelectorAll(".t, .s").forEach((t) => t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: delay + 420, fill: "backwards" }));
  }
}

// ---------- the record travels between overview and system ----------
function discBox(name) {
  if (name === "overview") return el$("np-disc").parentNode.getBoundingClientRect();
  const m = el$("tt-panel").querySelector(".tt-art svg").getScreenCTM(), size = 128 * m.a / .922;  // vinyl.svg keeps a small margin
  return { left: m.e + 140 * m.a - size / 2, top: m.f + 90 * m.d - size / 2, width: size, height: size };
}
let traveller = null;
function travelFrom(name) {
  if (!canMove(name === "overview" ? el$("np-disc") : el$("tt-panel"))) return null;
  return traveller ? traveller.node.getBoundingClientRect() : discBox(name);
}
function travelTo(name, from) {
  if (traveller) traveller.end();
  const target = name === "overview" ? el$("np-disc") : el$("tt-platter");
  if (!from || !canMove(target)) return;
  const to = discBox(name), node = document.createElement("div"), face = el$("np-disc").cloneNode(true);
  node.className = "traveller"; node.setAttribute("aria-hidden", "true");
  face.removeAttribute("id"); face.style.visibility = "";
  face.querySelectorAll("[id]").forEach((n) => { n.classList.add(n.id); n.removeAttribute("id"); });
  Object.assign(node.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
  const pin = document.createElement("span");
  pin.className = "spindle";
  node.append(face, pin); document.body.append(node);
  if (playing) { swing("arm-move", ARM.rest, 0); swing("tt-arm", TT_ARM.rest, 0); armBusyUntil = performance.now() + 1100; }  // comes back once the record has landed
  mainDisc.faces.add(face);
  target.style.visibility = "hidden";
  const k = from.width / to.width;
  node.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${k})` }, { transform: "none" }], { duration: 520, easing: EASE_SPRING });
  traveller = { node, end() { clearTimeout(this.t); mainDisc.faces.delete(face); node.remove(); target.style.visibility = ""; traveller = null; if (playing) placeArms(520, EASE_SPRING); } };
  traveller.t = setTimeout(() => traveller?.end(), 520);
  spinLoop.start();
}

// ---------- scratching: the record follows the finger and keeps its momentum ----------
function scratching() {
  const plate = el$("np-disc").parentNode;
  if (reducedMotion) return;
  let last = null, at = 0, back = 0, told = false, taps = 0, tapAt = 0, onLabel = false;
  const polar = (e) => {
    const r = plate.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    return { deg: Math.atan2(y, x) * 180 / Math.PI, r: Math.hypot(x, y) / (r.width / 2) };
  };
  plate.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const p = polar(e);
    onLabel = p.r < .36;
    if (onLabel) return;
    plate.setPointerCapture(e.pointerId);
    plate.classList.add("held");
    mainDisc.held = true; mainDisc.v = 0;
    last = p.deg; at = e.timeStamp; back = 0; told = false;
    spinLoop.start(); tap();
  });
  plate.addEventListener("pointermove", (e) => {
    if (last === null) return;
    const now = polar(e).deg, d = (now - last + 540) % 360 - 180, dt = Math.max(1, e.timeStamp - at) / 1000;
    last = now; at = e.timeStamp;
    mainDisc.a += d;
    mainDisc.v = mainDisc.v * .6 + Math.max(-1500, Math.min(1500, d / dt)) * .4;
    back = Math.min(0, back + d);
    if (back < -900 && !told) { told = true; egg.backwards(); }
  });
  const let_go = () => {
    if (last === null) return;
    if (performance.now() - at > 120) mainDisc.v = 0;  // held still before letting go
    last = null; mainDisc.held = false; plate.classList.remove("held"); spinLoop.start();
  };
  ["pointerup", "pointercancel"].forEach((t) => plate.addEventListener(t, let_go));
  plate.addEventListener("pointerup", (e) => {  // double tap on the label
    if (!onLabel) return;
    taps = e.timeStamp - tapAt < 380 ? taps + 1 : 1; tapAt = e.timeStamp;
    if (taps === 2) { taps = 0; egg.speed(); }
  });
}

// ---------- dock: each icon does what it stands for, once per tap ----------
const DOCK = {
  overview: (s) => s.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 760, easing: EASE_OUT }),
  record(s) {
    s.querySelector(".i-arrow").animate([{ transform: "none", opacity: 1 }, { transform: "translateY(5px)", opacity: 0, offset: .28 }, { transform: "translateY(-9px)", opacity: 0, offset: .3 },
      { transform: "translateY(2px)", opacity: 1, offset: .72 }, { transform: "none", opacity: 1 }], { duration: 620, easing: "ease-in-out" });
    s.querySelector(".i-tray").animate([{ transform: "none" }, { transform: "none", offset: .62 }, { transform: "translateY(1.6px)", offset: .76 }, { transform: "none" }], { duration: 680, easing: "ease-out" });
  },
  settings(s) {
    const rows = [[16, 6, -7], [10, 12, 6], [18, 18, -9]], line = s.querySelector(".i-lines"), knobs = s.querySelectorAll("circle");
    const draw = (p) => {
      line.setAttribute("d", rows.map(([x, y, d], i) => {
        const q = Math.max(0, Math.min(1, p * 1.3 - i * .15)), k = x + d * Math.sin(q * Math.PI) ** 1.2;
        knobs[i].setAttribute("cx", k.toFixed(2));
        return (k - 2 > 5 ? `M5 ${y}H${(k - 2).toFixed(2)}` : "") + (k + 2 < 19 ? `M${(k + 2).toFixed(2)} ${y}H19` : "");
      }).join(""));
    };
    const t0 = performance.now(), run = {};
    s._run = run;
    const step = (now) => { if (s._run !== run) return; const p = Math.max(0, Math.min(1, (now - t0) / 720)); draw(p); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  },
  system: (s) => s.querySelector("path").animate([{ strokeDasharray: "0 1", strokeDashoffset: 0 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], { duration: 720, easing: EASE_IO }),
};
function dockIcon(name) {
  const svg = document.querySelector(`.tabs [data-tab=${name}] svg`);
  if (!canMove(svg)) return;
  svg.getAnimations({ subtree: true }).forEach((a) => a instanceof CSSTransition || a.cancel());
  DOCK[name]?.(svg);
}

// ---------- update as a record side ----------
const updateSide = {
  start() { el$("up-tick").classList.remove("on"); updateDisc.turn(RPM33, 1.8); this.placed = false; },
  progress(p) {
    const pos = armPlace(ARM, true, Math.min(1, p));
    swing("up-arm", pos, this.placed ? 1000 : 900, this.placed ? "linear" : EASE_SPRING);
    this.placed = true;
  },
  done(ok) { swing("up-arm", ARM.rest, 600); updateDisc.turn(0, 1.6); el$("up-tick").classList.toggle("on", ok); },
};

// ---------- a few things nobody asked for ----------
function say(text) {
  const t = el$("egg-toast");
  t.textContent = text; t.classList.add("on");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 3600);
}
const SPEEDS = [[1, "33⅓"], [1.35, "45"], [2.34, "78"]];
const egg = {
  taps(el, n, run) {
    let c = 0, t = 0;
    el?.addEventListener("click", (e) => { c = e.timeStamp - t < 600 ? c + 1 : 1; t = e.timeStamp; if (c === n) { c = 0; tap(); run(); } });
  },
  pilot() {
    if (document.querySelector(".plane")) return;
    const text = L("Hier spricht Ihr Pilot. Reiseflughöhe: 33⅓.");
    if (reducedMotion) return say(text);
    const p = document.createElement("div");
    p.className = "plane"; p.setAttribute("role", "status");
    p.innerHTML = `<span class="banner"></span><i></i><svg viewBox="0 0 72 40" aria-hidden="true">
      <path d="M8 20 3 7h7l8 10z" fill="#A77B4D"/><path d="M6 20c8-7 34-9 48-6 7 2 10 5 10 8s-4 6-11 6H22C13 28 8 25 6 20z" fill="#F7F4F0"/>
      <path d="M36 14c2-5 11-5 14 0z" fill="#251F23"/><rect x="24" y="21" width="24" height="5" rx="2.5" fill="#C9996A"/>
      <path d="M36 28v5M36 33h6" stroke="#C4BBC0" stroke-width="1.6"/><circle cx="42" cy="34" r="3.4" fill="#141112"/><circle cx="42" cy="34" r="1.2" fill="#C9996A"/>
      <ellipse class="prop" cx="66" cy="22" rx="1.8" ry="12" fill="#C4BBC0"/></svg>`;
    p.querySelector(".banner").textContent = text;
    document.body.append(p);
    const w = p.offsetWidth, end = window.innerWidth;
    p.animate([{ transform: `translate(${-w}px, 26px) rotate(-3deg)` }, { transform: `translate(${(end - w) * .3 - w * .35}px, 0) rotate(1deg)`, offset: .35 },
      { transform: `translate(${(end - w) * .7 + w * .1}px, 14px) rotate(-1deg)`, offset: .65 }, { transform: `translate(${end + 10}px, -18px) rotate(-4deg)` }], { duration: 7500, easing: "linear" });
    setTimeout(() => p.remove(), 7500);
  },
  backwards: () => say(L("Rückwärts gehört: keine geheimen Botschaften gefunden.")),
  speed() {
    const i = (SPEEDS.findIndex(([f]) => f === rpm) + 1) % SPEEDS.length;
    rpm = SPEEDS[i][0];
    if (playing) mainDisc.turn(RPM33 * rpm, 1.6);
    tap();
    say(L(["{n} U/min. Alles wieder normal.", "{n} U/min. Nur fürs Auge, die Musik bleibt, wie sie ist.", "{n} U/min. Bitte festhalten."][i], { n: SPEEDS[i][1] }));
  },
  neon() {
    const root = document.documentElement;
    root.classList.add("neon");
    say(L("Nachtflug über Neo-Wuppertal."));
    clearTimeout(this._n); this._n = setTimeout(() => root.classList.remove("neon"), 20000);
  },
  cat() {
    const c = el$("tt-cat");
    clearTimeout(this._c);
    const leave = () => {
      if (!c.classList.contains("on")) return;
      const done = () => c.classList.remove("on");
      if (reducedMotion) return done();
      c.firstElementChild.animate([{ transform: "none", opacity: 1 }, { transform: "translate(0px, -26px) scale(1.15)", opacity: 1, offset: .4 }, { transform: "translate(0px, -90px) scale(.9)", opacity: 0 }], { duration: 460, easing: "ease-in" }).onfinish = done;
    };
    if (c.classList.contains("on")) return leave();
    c.classList.add("on");
    say(L(playing ? "Die Katze fährt mit." : "Besetzt. Hier schläft jetzt jemand."));
    if (!reducedMotion) c.firstElementChild.animate([{ transform: "translate(0px, -90px) scale(.9)", opacity: 0 }, { transform: "translate(0px, -34px) scale(1.18)", opacity: 1, offset: .5 }, { transform: "translate(0px, 2px) scale(1.04, .92)", offset: .8 }, { transform: "none", opacity: 1 }], { duration: 640, easing: "ease-in-out" });
    this._c = setTimeout(leave, 20000);
  },
};
function hideEggs() {
  egg.taps(document.querySelector(".logo"), 5, () => egg.pilot());
  egg.taps(el$("health"), 5, () => egg.neon());
  const art = document.querySelector(".tt-art");
  let t = null, x = 0, y = 0;
  const stop = () => clearTimeout(t);
  art.addEventListener("pointerdown", (e) => { x = e.clientX; y = e.clientY; stop(); t = setTimeout(() => { tap(); egg.cat(); }, 650); });
  art.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach((n) => art.addEventListener(n, stop));
  art.addEventListener("contextmenu", (e) => e.preventDefault());
}
function startMotion() { scratching(); hideEggs(); }
