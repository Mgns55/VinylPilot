<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/svg/logo-horizontal-dark.svg">
    <img alt="VinylPilot — Analog music. Digital sound." src="assets/brand/svg/logo-horizontal-light.svg" width="480">
  </picture>
</p>

<p align="center"><b>Nordparklab · Audio Systems</b></p>

<p align="center">
  <img src="docs/screenshots/overview.jpg" width="200" alt="Overview: the record on its platter, the tonearm on the record, the live level as a ring">
  <img src="docs/screenshots/digitise.jpg" width="200" alt="Digitise: recording state, the record side as a strip, collection statistics">
  <img src="docs/screenshots/settings.jpg" width="200" alt="Settings: detection sliders drawn over the live level, stylus hours">
  <img src="docs/screenshots/system.jpg" width="200" alt="System: the detected turntable, Pi health, diagnostics and updates">
</p>

---

**VinylPilot** turns a Raspberry Pi into a network streamer for USB turntables. Put on a record and it plays
in every room through [Music Assistant](https://www.music-assistant.io/), and, if you like, it is digitised
to your NAS at the same time, one properly tagged FLAC file per track.

## Features

- **Stream vinyl to any speaker.** VinylPilot captures the turntable's USB audio and publishes it to Music Assistant
  as a native **Sendspin live input** (lossless FLAC, 48 kHz / 16-bit). Music Assistant starts playback automatically
  when the needle drops, on any player or group: Sonos, AirPlay, Chromecast and more.
- **Knows when a record plays.** Level detection with adjustable threshold and hold time reports record
  start and stop, so playback starts and ends by itself.
- **Recognises tracks.** Optional Shazam lookup shows title, artist, album and cover in the web interface
  and in Home Assistant.
- **Digitises your collection.** Records to an SMB share (e.g. a Synology), one file per track, named and tagged
  (`Artist/Album/01 - Title.flac`). Tracks already digitised are skipped, partial tracks are dropped,
  and every record ends up as one album in Navidrome, Plex or Jellyfin.
- **Home Assistant.** MQTT discovery: record playing, streaming, now playing with cover, levels, stylus hours,
  detection settings and Pi health.
- **Web interface.** At `http://vinylpilot.local`: now playing with a spinning record, live levels, digitising,
  collection statistics, stylus hours, settings, diagnostics and one-click updates. Works as a home-screen app
  on phones. **English and German.**
- **Built to run unattended.** systemd services, hardware and Wi-Fi watchdogs, journal in RAM, safe updates.

## How it works

```
USB turntable ──USB──▶ Raspberry Pi (VinylPilot) ──Sendspin──▶ Music Assistant ──▶ any player / group
                              │
                              ├── SMB ──▶ NAS (FLAC per track)
                              └── MQTT ──▶ Home Assistant
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Requirements

- **Raspberry Pi 3B / 3B+ or newer** (recommended). A Zero 2 W runs VinylPilot too, but its Wi-Fi proved
  unreliable under constant streaming.
- Raspberry Pi OS Lite (64-bit, Trixie or newer, Python ≥ 3.12)
- Music Assistant ≥ 2.10 with the **Sendspin** provider enabled
- A USB turntable or USB phono preamp that is a class-compliant USB audio device
- Optional: an SMB share for digitising, an MQTT broker for Home Assistant

## Install

Flash Raspberry Pi OS Lite with hostname `vinylpilot`, Wi-Fi and SSH enabled, then:

```bash
ssh <user>@vinylpilot.local
curl -fsSL https://raw.githubusercontent.com/Mgns55/VinylPilot/main/scripts/install.sh | sudo bash
```

Open `http://vinylpilot.local`. VinylPilot appears in Music Assistant as a new Sendspin input. The language can be
changed under **Settings → Language**.

- Setup details: [docs/zero2w-setup.md](docs/zero2w-setup.md)
- Web interface and digitising to a NAS: [docs/web-interface.md](docs/web-interface.md)
- Home Assistant: [docs/home-assistant.md](docs/home-assistant.md)

Updates: **System → Update** in the web interface, or re-run the install command.

## Tested hardware

| Device | Status |
|---|---|
| Sony PS-HX500 | ✅ In daily use for streaming and digitising (Pi 3B); USB capture verified at 16/24/32-bit, 44.1–352.8 kHz |

Other class-compliant USB turntables should work. Reports are welcome.

## Status

In daily use. See [CHANGELOG.md](CHANGELOG.md) and [docs/ROADMAP.md](docs/ROADMAP.md).

## License

Apache License 2.0, see [LICENSE](LICENSE). Brand assets in `assets/brand/` are part of the VinylPilot identity;
no trademark clearance has been performed.
