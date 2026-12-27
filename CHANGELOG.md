# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

## [0.6.0] – 2026-12-27
### Added
- **The record behaves like a real one.** The platter runs up and coasts to a stop, the tonearm follows the side inwards (estimated from the playing time), and when another album is recognised the old record slides out and the new one comes in. Titles roll instead of jumping.
- **Scratching:** turn the record with a finger or the mouse; it keeps its momentum and finds its way back to 33⅓. The music is not affected.
- Digitising: a finished track flies into the collection counter, a new album drops onto the shelf.
- The record travels along when switching between Overview and System; the turntable drawing shows the current cover and moves its arm.
- The update plays as a record side, with the remaining time next to it and a tick at the end.
- Every dock icon moves once when tapped.
- A handful of hidden extras. Find them yourself.
- Status API: `record_playing_s`, the playing time of the current side.
### Changed
- On touch screens a finger now turns the record instead of tilting it.
- Scripts and styles are requested per version, so browsers never mix old and new files after an update.
- All motion is decoration only and switched off when the system asks for reduced motion.

## [0.5.0] – 2026-12-23
### Added
- The web interface speaks **English** as well as German: Settings → Language (Sprache). The choice is stored on the Pi, so every phone and browser follows it; until the first status arrives, the browser language is used. Turntable specifications (Sony PS-HX500) are available in English too.
- New setting `language` (`de` | `en`).
### Changed
- README rewritten in English, with the logo and screenshots of the four areas.
### Fixed
- Cards made of rows (Settings, System → Diagnostics/Update) had no gap to the next card and overlapped it.

## [0.4.7] – 2026-12-23
### Fixed
- Übersicht: the parked tonearm was cut off at the right edge in Safari (iPhone). The record now sits slightly left of centre and the arm rests upright beside it, fully inside the picture; the level ring follows the record.

## [0.4.6] – 2026-12-23
### Changed – web interface redesign (same colours, same features)
- Übersicht: the record lies on a platter with its cover as the label; the tonearm swings onto the record when it plays and parks beside it when it stops; the live level runs as a bronze ring round the record. The six status pills became one status line that only names problems (Music Assistant or Home Assistant disconnected); a "Rec" badge leads to Digitalisieren. The 3D tilt stays.
- The large logo only on Übersicht; the other areas get a plain page title on phones.
- Digitalisieren: one card for the recording state with the record side as a strip (one segment per track, the current one glowing), the auto switch as a single row, saved/skipped files folded away, the collection as two big numbers, small facts and a scrollable shelf of covers. The long explanation and the empty "–" rows are gone.
- Einstellungen: sensitivity and pause threshold are sliders drawn over the live level, so the needle noise is visible while setting them. Every change applies at once (no Speichern button), with a short "Gespeichert" note. Grouped cards for Nadel, format and connections.
- System: the turntable drawn as a picture (platter turns while playing, LED when connected), technical data folded away, CPU/memory/temperature/Wi-Fi as tiles (temperature and Wi-Fi turn amber/red when poor), Diagnose and Update as rows instead of sub-tabs. The version is shown in the Update row; the page footer was removed.

## [0.4.5] – 2026-12-13
### Changed – only complete tracks, one album per record
- Incomplete tracks are no longer saved: audio left over by a crash or restart is dropped (no more "Wiederhergestellt …" albums), a track interrupted by stopping the recording is dropped, and a track that began mid-song (Shazam reports how far into the song the sample was) is dropped.
- A quiet passage mistaken for a pause no longer cuts a song in two: if Shazam hears the same song again, the audio is joined back while it is still in the delay line.
- One record = one album in music libraries. Tracks are grouped by album title and lead artist, so "Daft Punk" and "Daft Punk & Julian Casablancas" (or "Aftermath" and "Aftermath (US Version)") land in one folder with one ALBUMARTIST and ALBUM; ARTIST keeps the full track artist. Track numbers continue across the album.
- One-off clean-up on first start: incomplete tracks of earlier versions are moved to the hidden folder `.vinylpilot-papierkorb` on the share (nothing is deleted), and every digitised album is made consistent (folder, album artist, album title, track numbers).
- The "next album" mode compares lead artists, so a featured artist no longer ends the album early.

## [0.4.4] – 2026-11-28
### Added
- System → Status shows the turntable: what it reports over USB (maker, product, USB id and speed, the bit depths, sample rates and channels it offers) next to what VinylPilot uses, and - for known models - technical data and tips. Stays visible (marked "ausgeschaltet") while the turntable is off.
- `turntables.py`: a small model database, starting with the Sony PS-HX500 (published specifications and reviews).

## [0.4.3] – 2026-11-28
### Changed
- Overview fits on one phone screen: stage and level meters only. Recording is a "Rec" status pill (bronze: armed, red and pulsing: recording; tap to open Digitalisieren).
- The stylus card moved to Einstellungen.
- Digitalisieren: controls on top, the session list only when something was saved, the collection statistics at the bottom.

## [0.4.2] – 2026-11-28
### Fixed
- Web interface: an armed recording is no longer shown as "Aufzeichnung läuft" while the turntable is off. It now reads "Automatik an · wartet auf eine Platte" (or "Wartet auf das nächste Album"), and "Nimmt auf" only while a record actually plays. The session timer is not shown for the permanent setting.
- Stylus hours use a decimal comma.

## [0.4.1] – 2026-11-28
### Added
- 3D stage: sleeve and record tilt towards the finger (phone) or the mouse (computer) and spring back when released; the sleeve's highlight follows the tilt, the record sits deeper in space than the sleeve, and both float gently on their own. Vertical swipes still scroll the page. Off with "reduce motion".
  (Tilting the phone itself would need HTTPS: browsers only hand motion sensor data to encrypted pages.)

## [0.4.0] – 2026-11-28
### Added – statistics of the digitised collection
- VinylPilot keeps a ledger of every track it digitises (`/var/lib/vinylpilot/library.jsonl`, a few hundred bytes per track; survives restarts and updates). The share may hold other music too, so the ledger, not a scan, is the source of truth.
- Digitalisieren shows "Deine digitalisierte Sammlung": tracks, albums, artists, playing time, space on the share, tracks this month, tracks without title, duplicates skipped - and the last three digitised albums with cover, year, track count and date. The overview card shows tracks and albums too.
- On first start the ledger is seeded once from the share with tracks VinylPilot wrote before 0.4 (FLAC files named `NN - Title.flac`, written since 22 Nov 2026, in `Unbekannt/` or in an album folder with `cover.jpg`).
- Deleted files drop out of the statistics on the next start (unless more than half are missing at once - then the share is probably not mounted correctly and the statistics are kept).
- New tracks are tagged `ENCODED_BY=VinylPilot`.
- Web: `/api/cover?dir=…` serves an album's `cover.jpg` from the share.

### Changed
- "Gespeichert" is now "Seit dem letzten Start gespeichert" - it only ever listed the current session.

## [0.3.6] – 2026-11-28
### Changed
- Status is a single LED in the top-right corner (green: ready, bronze and breathing: playing, red: service unreachable); the text remains as tooltip and for screen readers.
- The page top is exactly the theme colour and the album glow fades out towards the top, so there is no seam below the browser bar.
- "Now playing" no longer repeats the turntable name; only the audio format is shown.

## [0.3.5] – 2026-11-28
### Changed – redesigned web interface
- Larger logo (cropped artwork), status as a small dot next to it.
- "Now playing" stage: the cover as a record sleeve, the record slides out and turns while playing; the album's colours glow softly behind the stage and the page. Without a cover: a dark sleeve with the VP monogram.
- Phone: app-style tab bar at the bottom with four areas (Übersicht, Digitalisieren, Einstellungen, System); Diagnose and Update are sub-tabs of System (old #diag/#update links still work). Desktop: pill navigation in the header.
- Installable as an app (web manifest, standalone, iOS home screen).
- Calmer surfaces: fewer borders, soft gradients, subtle grain; tabular figures.
- Segmented bronze level meters with analogue-style slow release and peak hold; stylus wear and update countdown as rings; tactile button feedback; clearer disabled state.

## [0.3.4] – 2026-11-28
### Fixed
- "Ghost record": VinylPilot now ends its stream to Music Assistant when the turntable is switched off, and after 3 minutes of silence (`--idle-end`). Before, a Live Input started by hand in Music Assistant stayed "playing" on a dead stream - Music Assistant kept poking the speakers (Sonos flapping between playing and idle) and showed the turntable as the source although the speakers had long moved on. Music Assistant only auto-stops inputs it started itself. A new start from the server (autostart when the needle goes down, or Play in Music Assistant) opens a fresh stream.

## [0.3.3] – 2026-11-27
### Changed
- Mobile layout of the web interface: larger logo; all six tabs visible as a 3 x 2 segmented control; status pills in one line with short labels (Spieler, Platte, Stream, MA, HA); record/cover centred at up to 300 px with centred track info; full-width buttons; key/value lists stacked; safe-area padding for iPhones.

## [0.3.2] – 2026-11-27
### Changed
- Wi-Fi watchdog: when the Wi-Fi chip has dropped off its SDIO bus (`wlan0` gone - seen on the Zero 2 W, no driver reload can revive it), reboot after 2 minutes instead of 10.
- Recorder delay line 120 s instead of 150 s (~6 MB less memory).

## [0.3.1] – 2026-11-27
### Changed
- Web interface: the input display shows just the two level bars (with peak marker); the waveform, dB values and scale are gone. The core no longer computes waveform data.

## [0.3.0] – 2026-11-27
### Changed – digitising rebuilt for the Zero's Wi-Fi
- The recorder runs in its own process (nice 10). Nothing it does - share hiccups, encoding, tagging - can stall the live stream; if it cannot keep up, recording audio is dropped (counted), never streaming audio.
- Tracks are encoded to FLAC **while they play** and written straight to the share at a steady ~0.9 Mbit/s. No WAV files, no copying, splitting or re-encoding afterwards; finishing a track writes tags into the FLAC padding and renames it on the share.
- The last 150 s of audio stay in RAM (~29 MB) before they are written, so Shazam-driven cuts are made in memory.
- The live stream to Music Assistant uses FLAC by default (~40 % less Wi-Fi traffic); automatic fallback to PCM.
- systemd: `KillMode=mixed`, `TimeoutStopSec=25`, so the recorder can finish the current track on restart.

## [0.2.7] – 2026-11-27
### Fixed
- Removed the stream-clock re-alignment for short delays: every re-alignment was an audible jump (logs showed several per minute). Timestamps now follow the audio clock strictly; only a jump of more than 10 s re-anchors.
- Closing a recorded track no longer blocks the audio loop for up to 5 s when the network share is slow (source of the "Audio loop delayed by 3991 ms").
- Track numbering on the share is looked up off the audio loop.

## [0.2.6] – 2026-11-27
### Fixed
- ~1 s dropouts every 90 s: each Shazam lookup started a new Python process, and that burst stalled the audio loop for up to a second (logged as "Audio loop delayed by 948 ms"; no network stalls). The recognition worker now starts once per record and stays running, at nice 19 and idle I/O priority.
- arecord's output pipe is enlarged to 1 MiB (~5 s), so a busy moment can no longer make capture overrun and lose samples.
- Stream timestamps are only re-aligned when the audio clock and the wall clock stay apart for 2 s (real sample loss or drift), not while a short backlog is worked off - the 0.2.5 re-anchoring itself caused an audible jump.
- No more bogus "Audio loop delayed by 4261331 ms" after waiting for the turntable.

### Added
- "Slow audio step" warning when processing a single chunk takes over 100 ms.

## [0.2.5] – 2026-11-27
### Fixed
- Short dropouts on the speakers: stream timestamps now follow the audio clock (sample count) instead of the moment a chunk was processed, so any processing delay no longer produces overlapping or compressed timestamps at the receiver.
- Streaming runs in its own task behind a 2 s queue; a stalled Wi-Fi send no longer blocks capture, detection or recording.
- ALSA capture buffer raised from 200 to 500 ms.

### Added
- Network send stalls and audio-loop delays are logged and counted (Diagnose → "Stream-Hänger").

## [0.2.4] – 2026-11-27
### Fixed
- Tracks are also split when Shazam recognises a new song but no pause was found (segued albums, short or noisy gaps). The cut is placed at the quietest moment between the last sample of the old song and the first sample of the new one.
- Recognition re-checks every 90 s instead of 180 s, so short songs are not missed between checks.

## [0.2.3] – 2026-11-27
### Fixed
- Track splitting on real vinyl: pauses are now detected relative to the music's own level (20 dB below it, or below the gap threshold, whichever is higher). With the fixed −55 dBFS threshold the surface noise between tracks was too loud, so whole sides ended up in one file.
- Tracks interrupted by a crash or power cut are recovered on the next start into `Unbekannt/Wiederhergestellt <date>` (title kept, marked "unvollständig"); orphaned temp folders are cleaned up.
- WAV files are written without a header update per chunk (less SMB traffic over Wi-Fi).

### Added
- The Wi-Fi watchdog stores a snapshot (throttling/undervoltage flags, Wi-Fi driver messages, memory) in `/var/lib/vinylpilot/netfail.log` before each action, so the cause survives the reboot. Shown under Diagnose → "Letzte WLAN-Ausfälle".

## [0.2.2] – 2026-11-24
### Changed
- FLAC files are encoded in the hidden temp folder and moved into the album folder in one step, so Navidrome and other library scanners never pick up half-written files.
- `.vinylpilot-tmp` gets a `.ndignore` file.
- Unrecognised tracks are tagged `Unbekannt` / `Vinyl YYYY-MM-DD` so a day's unknown tracks show up as one album.

## [0.2.1] - 2026-11-24
### Changed
- 'Alle Alben aufzeichnen' is now a permanent setting (switch in Digitalisieren and Einstellungen):
  every record is digitised, also after long pauses, restarts and NAS outages; stopping by hand
  switches it off. Unrecognised tracks are grouped per day.

## [0.2.0] - 2026-11-24
### Added
- Digitising modes: 'Nächstes Album aufzeichnen' (stops when another album is recognised or after
  5 min without music) and 'Alle Alben aufzeichnen'
- Duplicate check: tracks already digitised (same artist/album/title, also from earlier sessions)
  are skipped; album folders are matched ignoring case, brackets and remaster notes
- Version scheme 0.2.x, the patch number increases with every update
### Fixed
- Cover image shows the VinylPilot icon when nothing is recognised instead of an empty URL
  (Home Assistant logged image errors)
- Fast shutdown: MQTT, Sendspin and a running Shazam lookup are stopped within a few seconds;
  systemd TimeoutStopSec=15 (a restart previously hung for 90 s before SIGKILL)
- Startup no longer waits for the turntable: Music Assistant and MQTT come up even when the
  turntable is off; capture finds the USB device on its own

### Added
- Update countdown in the web interface: estimate from the previous update's duration (75 s default),
  progress bar, 'takes longer' state, automatic page reload when the new version is up
- Digitising: one folder per album (`Artist/Album`), continuous numbering, embedded cover + cover.jpg,
  year and genre tags
- Web: logo groove turns at 33⅓ rpm while a record plays; spinning record as empty cover
  (also used as the Home Assistant cover placeholder)
- Web interface on port 80 (separate service): dashboard with live VU meters and waveform,
  now playing, stylus hours, digitising to a Synology share, settings, diagnostics, logs,
  one-click update (polkit-restricted), optional password
- Digitising: per-track files split at pauses, Shazam naming/tags, FLAC conversion, NAS setup script
- Stylus hour counter (web + MQTT sensor and reset button)
- Runtime settings (threshold, hold, gap, Shazam, stylus life, format) saved on the Pi
- Network watchdog (Wi-Fi toggle → driver reload → reboot) and hardware watchdog for the Zero 2 W
- Optional track recognition via the unofficial Shazam API (`--recognize shazam`): Now playing
  sensor and cover image in Home Assistant; lookups at record start, after track gaps, every 3 min
- A vanished USB input now counts as 'no signal', so Music Assistant autostart works again
- Optional MQTT with Home Assistant Discovery: availability (last will), turntable/record/streaming/MA
  binary sensors, levels, system metrics, threshold and hold as numbers
- systemd service, installer/updater for Raspberry Pi OS, root-only secrets file
- Waits for the USB turntable at startup instead of exiting
- MVP core: ALSA capture via arecord with auto-detection and reconnect, level meter, signal detector,
  Sendspin source client (pairing, streaming, signal reporting), CLI
- Unit tests and an end-to-end test against a real Sendspin server
- Project scaffold: README, architecture proposal, roadmap, hardware validation guide
- Brand assets
- Apache-2.0 license
