"use strict";
// VinylPilot web UI language. German is the source text; other languages map from it.
// Static text in index.html is translated by walking the DOM, dynamic text goes through L().
// Placeholders: L("vor {n} Tagen", { n: 3 }).

const LANGS = { de: "Deutsch", en: "English" };

const EN = {
  // navigation and titles
  "Übersicht": "Overview", "Digitalisieren": "Digitise", "Einstellungen": "Settings", "System": "System",
  "Bereiche": "Sections", "‹ System": "‹ System", "Diagnose": "Diagnostics", "Update": "Update",
  // overview
  "verbinde …": "connecting …", "spielt": "playing", "Plattenspieler an": "turntable on", "bereit": "ready",
  "Dienst nicht erreichbar": "Service unreachable",
  "Music Assistant getrennt": "Music Assistant disconnected", "Home Assistant getrennt": "Home Assistant disconnected",
  "Plattenspieler aus": "Turntable off", "Streamt": "Streaming", "Platte läuft": "Record playing",
  "Bereit – Platte auflegen": "Ready – put on a record", "Rec bereit": "Rec ready",
  "Nimmt auf – zum Digitalisieren": "Recording – go to Digitise", "Aufnahme bereit – zum Digitalisieren": "Recording armed – go to Digitise",
  "Keine Wiedergabe": "Nothing playing", "Titelerkennung ist aus": "Track recognition is off",
  // digitise
  "Nimmt auf": "Recording", "Bereit": "Ready", "Aus": "Off", "Synology nicht bereit": "Synology not ready",
  "Album wird erkannt …": "Recognising album …", "Platte auflegen und Nadel aufsetzen": "Put on a record and lower the needle",
  "Automatik wartet auf die Synology-Freigabe": "Auto mode is waiting for the Synology share",
  "Automatik oder nächstes Album starten": "Switch on auto mode or record the next album",
  "Lied {n}": "Track {n}", "Automatik an": "Auto mode on", "alle Alben, dauerhaft": "all albums, permanently",
  "nächstes Album · {t}": "next album · {t}", "alle Alben": "all albums",
  "Alle Alben automatisch": "Record every album", "Nächstes Album aufzeichnen": "Record next album",
  "Hält nach dem Album automatisch an": "Stops automatically after the album",
  "Aufnahme beenden": "Stop recording", "Automatik ausschalten": "Turn off auto mode",
  "Titelerkennung ist aus: Dateien heißen „Track 01“ …, Doppelte werden nicht erkannt. Einschalten unter Einstellungen.":
    "Track recognition is off: files are named “Track 01” …, duplicates are not detected. Turn it on in Settings.",
  "Album fertig digitalisiert.": "Album digitised.",
  "Bereit. Jetzt die Nadel aufsetzen.": "Ready. Lower the needle now.",
  "Automatische Aufzeichnung ist an.": "Automatic recording is on.", "Automatische Aufzeichnung ist aus.": "Automatic recording is off.",
  "Wirklich beenden?": "Really stop?",
  "Aufnahme beendet. Die letzten Dateien werden noch umgewandelt.": "Recording stopped. The last files are still being converted.",
  "Seit dem Start gespeichert": "Saved since start", "{n} übersprungen": "{n} skipped",
  "Übersprungen, schon vorhanden": "Skipped, already there",
  "Sammlung": "Collection", "seit {d}": "since {d}", "Titel": "Tracks", "Alben": "Albums", "Interpreten": "Artists",
  "Spielzeit": "Playing time", "auf der Synology": "on the Synology", "diesen Monat": "this month",
  "ohne Titel": "untitled", "Doppelte übersprungen": "duplicates skipped",
  "Zuletzt digitalisiert": "Recently digitised", "Noch keine Alben.": "No albums yet.",
  "Noch keine erkannten Alben.": "No recognised albums yet.",
  "heute": "today", "gestern": "yesterday", "vor {n} Tagen": "{n} days ago", "{n} Titel": "{n} tracks",
  "Ordner fehlt – Netzlaufwerk einrichten (siehe Anleitung)": "Folder missing – set up the network share (see guide)",
  "Synology-Freigabe ist nicht eingebunden": "Synology share is not mounted",
  "Freigabe ist schreibgeschützt": "Share is read-only",
  // settings
  "Plattenerkennung": "Record detection", "Empfindlichkeit": "Sensitivity", "Erkennungsschwelle": "Detection threshold",
  "Rauschen": "Noise", "Musik": "Music", "Pausen zwischen Liedern": "Pauses between tracks", "Pausen-Schwelle": "Pause threshold",
  "leiser = Pause": "quieter = pause", "Heller Balken = Live-Pegel": "Light bar = live level",
  "Nachlaufzeit": "Hold time", "Titel mit Shazam erkennen": "Recognise tracks with Shazam", "braucht Internet": "needs internet",
  "Nadel": "Stylus", "Neue Nadel eingesetzt": "New stylus fitted", "Wirklich auf 0 setzen?": "Really reset to 0?",
  "eingesetzt am {d}": "fitted on {d}", "Lebensdauer der Nadel": "Stylus life", "Aufnahmeformat": "Recording format",
  "Sprache": "Language",
  "Verbindungen": "Connections", "verbunden": "connected", "getrennt": "disconnected", "nicht eingerichtet": "not set up",
  "Einstellbar in /etc/default/vinylpilot und /etc/vinylpilot/secrets.env": "Set in /etc/default/vinylpilot and /etc/vinylpilot/secrets.env",
  "Gespeichert": "Saved", "Erlaubt: {a} bis {b}": "Allowed: {a} to {b}",
  // system
  "Kein Plattenspieler erkannt": "No turntable detected",
  "Plattenspieler einschalten und per USB verbinden – dann erscheinen hier seine Daten.": "Switch the turntable on and connect it via USB – its details appear here.",
  "Für dieses Modell sind keine Daten hinterlegt.": "No details are stored for this model.",
  "ausgeschaltet": "switched off", "Technische Daten": "Specifications",
  "Erkannt als": "Detected as", "Bietet per USB": "Offers over USB", "VinylPilot nutzt": "VinylPilot uses",
  "Kanäle": "channels",
  "CPU": "CPU", "Speicher": "Memory", "Temperatur": "Temperature", "WLAN": "Wi-Fi",
  "VinylPilot-Speicher": "VinylPilot memory", "Laufzeit Pi": "Pi uptime", "Laufzeit Dienst": "Service uptime",
  "USB-Geräte": "USB devices", "Aufnahmegeräte (ALSA)": "Capture devices (ALSA)", "Netzwerk & Dienste": "Network & services",
  "Letzte WLAN-Ausfälle": "Recent Wi-Fi outages", "Protokoll": "Log", "Aktualisieren": "Refresh",
  "keine": "none", "Kein USB-Aufnahmegerät gefunden. Ist der Plattenspieler eingeschaltet?": "No USB capture device found. Is the turntable on?",
  "erreichbar": "reachable", "nicht erreichbar": "unreachable", "kein Netz": "no network",
  "Stream-Hänger": "Stream stalls", "{n} seit Start": "{n} since start", "{n} Pakete verworfen": "{n} packets dropped",
  "WLAN-Wächter": "Wi-Fi watchdog", "keine Eingriffe": "no interventions",
  "Installiert": "Installed", "Neueste Version": "Latest version", "Jetzt aktualisieren": "Update now",
  "Nach Updates suchen": "Check for updates", "Update läuft": "Updating",
  "VinylPilot startet dabei neu, eine laufende Wiedergabe stockt kurz.": "VinylPilot restarts during the update; playback pauses briefly.",
  "GitHub nicht erreichbar": "GitHub unreachable", "{v} verfügbar": "{v} available", "aktuell": "up to date",
  "{v} · aktuell": "{v} · up to date",
  "Dienste starten neu …": "Services restarting …", "Dienst nicht erreichbar …": "Service unreachable …",
  "gleich": "soon", "Update läuft: neue Version laden und installieren": "Updating: downloading and installing the new version",
  "dauert etwas länger als üblich (z. B. neue Bibliotheken)": "taking a little longer than usual (e.g. new libraries)",
  "Seite lädt neu …": "Reloading page …", "Bitte das Protokoll prüfen": "Please check the log",
  "Suche …": "Checking …", "Wirklich aktualisieren?": "Really update?",
  "Fertig": "Done", "Fehler": "Error",
  // hidden extras
  "Hier spricht Ihr Pilot. Reiseflughöhe: 33⅓.": "This is your pilot speaking. Cruising altitude: 33⅓.",
  "Rückwärts gehört: keine geheimen Botschaften gefunden.": "Played backwards: no secret messages found.",
  "{n} U/min. Alles wieder normal.": "{n} rpm. Back to normal.",
  "{n} U/min. Nur fürs Auge, die Musik bleibt, wie sie ist.": "{n} rpm. Just for show, the music stays as it is.",
  "{n} U/min. Bitte festhalten.": "{n} rpm. Please hold on.",
  "Nachtflug über Neo-Wuppertal.": "Night flight over Neo Wuppertal.",
  "Die Katze fährt mit.": "The cat is along for the ride.", "Besetzt. Hier schläft jetzt jemand.": "Taken. Someone is sleeping here now.",
  // durations
  "{d} T {h} h": "{d} d {h} h",
};
const DICTS = { en: EN };

let lang = (() => {
  try { const s = localStorage.getItem("vp-lang"); if (s && LANGS[s]) return s; } catch (_) { /* private mode */ }
  return (navigator.language || "de").toLowerCase().startsWith("de") ? "de" : "en";
})();
const locale = () => (lang === "en" ? "en-GB" : "de-DE");

function L(text, vars) {
  let out = (DICTS[lang] && DICTS[lang][text]) || text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}

// static text: remember each node's German original so we can switch back and forth
const ORIGINAL = new WeakMap();
function translateStatic(root = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && !n.parentElement.closest("script, style, svg, [data-noi18n]")) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!ORIGINAL.has(n)) {
      const key = n.nodeValue.trim();
      if (!key || !(key in EN)) continue;
      ORIGINAL.set(n, n.nodeValue);
    }
    const orig = ORIGINAL.get(n), key = orig.trim();
    n.nodeValue = orig.replace(key, L(key));
  }
  for (const el of root.querySelectorAll("[title], [aria-label]")) {
    for (const attr of ["title", "aria-label"]) {
      if (!el.hasAttribute(attr)) continue;
      const data = `i18n${attr === "title" ? "Title" : "Label"}`;
      if (!(data in el.dataset)) { if (!(el.getAttribute(attr) in EN)) continue; el.dataset[data] = el.getAttribute(attr); }
      el.setAttribute(attr, L(el.dataset[data]));
    }
  }
  document.documentElement.lang = lang;
}

function setLang(next) {
  if (!LANGS[next] || next === lang) return false;
  lang = next;
  try { localStorage.setItem("vp-lang", lang); } catch (_) { /* private mode */ }
  translateStatic();
  return true;
}
