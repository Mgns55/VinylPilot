"""Discovery of ALSA USB capture devices via /proc/asound (no extra dependencies)."""

from __future__ import annotations

import contextlib
import re
from dataclasses import dataclass
from pathlib import Path

ASOUND = Path("/proc/asound")

# " 2 [PSHX500        ]: USB-Audio - PS-HX500"
_CARD_RE = re.compile(r"^\s*(\d+)\s+\[(\S+)\s*\]:\s+(\S+)\s+-\s+(.*)$")


@dataclass(frozen=True)
class CaptureDevice:
    """A USB audio card that offers a capture stream."""

    index: int
    card_id: str
    name: str

    @property
    def alsa_name(self) -> str:
        """Stable ALSA name; survives card renumbering after replugging."""
        return f"hw:CARD={self.card_id},DEV=0"


def list_usb_capture_devices(asound: Path = ASOUND) -> list[CaptureDevice]:
    """Return USB audio cards that have a capture stream."""
    cards_file = asound / "cards"
    try:
        lines = cards_file.read_text().splitlines()
    except OSError:
        return []
    devices: list[CaptureDevice] = []
    for line in lines:
        match = _CARD_RE.match(line)
        if not match:
            continue
        index, card_id, driver, name = match.groups()
        if driver != "USB-Audio":
            continue
        stream = asound / f"card{index}" / "stream0"
        try:
            if "Capture:" not in stream.read_text():
                continue
        except OSError:
            continue
        devices.append(CaptureDevice(int(index), card_id, name.strip()))
    return devices


def resolve_device(device: str) -> tuple[str, str]:
    """Resolve ``auto`` to the first USB capture card.

    Returns the ALSA device name and a human-readable label.
    Raises LookupError when ``auto`` finds nothing.
    """
    if device != "auto":
        return device, device
    found = list_usb_capture_devices()
    if not found:
        raise LookupError("No USB audio capture device found")
    first = found[0]
    return first.alsa_name, first.name


def _read(path: Path) -> str:
    try:
        return path.read_text().strip()
    except OSError:
        return ""


def capture_details(dev: CaptureDevice, asound: Path = ASOUND, sys_sound: Path = Path("/sys/class/sound")) -> dict:
    """What the turntable reports about itself over USB: maker, product, USB id and speed,
    and the capture formats, rates and channels it offers."""
    card = asound / f"card{dev.index}"
    formats: set[str] = set()
    rates: set[int] = set()
    channels: set[int] = set()
    section = ""
    for line in _read(card / "stream0").splitlines():
        s = line.strip()
        if s.endswith(":") and s[:-1] in ("Playback", "Capture"):
            section = s[:-1]
            continue
        if section != "Capture":
            continue
        if s.startswith("Format:"):
            formats.update(f.strip() for f in s[7:].split(","))
        elif s.startswith("Channels:"):
            with contextlib.suppress(ValueError):
                channels.add(int(s[9:]))
        elif s.startswith("Rates:"):
            for r in s[6:].split(","):
                r = r.strip()
                if r.isdigit():
                    rates.add(int(r))
                elif "-" in r:  # continuous range "8000 - 192000"
                    lo, _, hi = r.partition("-")
                    with contextlib.suppress(ValueError):
                        rates.update({int(lo), int(hi.split()[0])})
    usb = (sys_sound / f"card{dev.index}" / "device").resolve().parent  # interface -> device
    speed = _read(usb / "speed")
    bits = sorted({int(m.group(1)) for f in formats if (m := re.search(r"(\d+)", f))})
    return {
        "name": dev.name,
        "card_id": dev.card_id,
        "manufacturer": _read(usb / "manufacturer"),
        "product": _read(usb / "product"),
        "usb_id": _read(card / "usbid"),
        "usb_speed": {"1.5": "USB 1.1 Low Speed", "12": "USB 1.1 Full Speed", "480": "USB 2.0 High Speed",
                      "5000": "USB 3.0"}.get(speed, f"{speed} Mbit/s" if speed else ""),
        "formats": sorted(formats),
        "bits": bits,
        "rates": sorted(rates),
        "channels": sorted(channels),
    }
