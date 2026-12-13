"""What VinylPilot has digitised so far: a small ledger on the SD card.

One JSON line per saved track. The share may hold other music too, so the ledger -
not a scan of the share - is the source of truth. It survives restarts and updates
and costs a few hundred bytes per track.

On first use the ledger is seeded once from the share: FLAC files that look like
VinylPilot's own (``NN - Title.flac``, tagged ``ENCODED_BY=VinylPilot``, or written
since VinylPilot's first release and found in ``Unbekannt/``) - see ``bootstrap``.
"""

from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

ENCODED_BY = "VinylPilot"
FIRST_RELEASE = time.mktime((2026, 11, 22, 0, 0, 0, 0, 0, -1))  # nothing older can be ours
_TRACK_FILE = re.compile(r"^\d+ - .+\.(flac|wav)$")


def _key(entry: dict[str, Any]) -> tuple[str, str]:
    artist = entry.get("album_artist") or entry.get("artist") or ""
    return (str(artist).casefold(), str(entry.get("album") or "").casefold())


class Library:
    def __init__(self, path: Path, base_dir: Path) -> None:
        self.path = path
        self.base_dir = base_dir
        self.entries: list[dict[str, Any]] = []
        self.skipped_total = 0
        self._lock = threading.Lock()
        self._stats: dict[str, Any] | None = None
        self.load()

    # ---- storage ----
    def load(self) -> None:
        entries, skipped = [], 0
        try:
            for line in self.path.read_text().splitlines():
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if e.get("type") == "skipped":
                    skipped += int(e.get("n", 1))
                else:
                    entries.append(e)
        except FileNotFoundError:
            pass
        except OSError as err:
            logger.warning("Cannot read library ledger: %s", err)
        with self._lock:
            self.entries, self.skipped_total, self._stats = entries, skipped, None

    @property
    def exists(self) -> bool:
        return self.path.exists()

    def _append(self, obj: dict[str, Any]) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path, "a") as f:
                f.write(json.dumps(obj, ensure_ascii=False) + "\n")
        except OSError as err:
            logger.warning("Cannot write library ledger: %s", err)

    def _rewrite(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(tmp, "w") as f:
                for e in self.entries:
                    f.write(json.dumps(e, ensure_ascii=False) + "\n")
                if self.skipped_total:
                    f.write(json.dumps({"type": "skipped", "n": self.skipped_total}) + "\n")
            os.replace(tmp, self.path)
        except OSError as err:
            logger.warning("Cannot write library ledger: %s", err)

    def add(self, *, path: str, title: str | None, artist: str | None, album: str | None,
            seconds: float, size: int, cover: str | None = None, year: str | None = None) -> None:
        entry = {"path": path, "title": title, "artist": artist, "album": album, "year": year,
                 "seconds": round(seconds, 1), "bytes": size, "cover": cover, "saved_at": round(time.time(), 2)}
        with self._lock:
            self.entries.append(entry)
            self._stats = None
        self._append(entry)

    def add_skipped(self) -> None:
        with self._lock:
            self.skipped_total += 1
            self._stats = None
        self._append({"type": "skipped", "n": 1})

    def update(self, old_path: str, /, **changes: Any) -> None:
        with self._lock:
            for e in self.entries:
                if e.get("path") == old_path:
                    e.update(changes)
            self._stats = None
            self._rewrite()

    def remove(self, path: str) -> None:
        with self._lock:
            self.entries = [e for e in self.entries if e.get("path") != path]
            self._stats = None
            self._rewrite()

    def prune_missing(self) -> int:
        """Forget tracks whose file has been deleted or moved away on the share."""
        keep = [e for e in self.entries if (self.base_dir / e["path"]).exists()]
        gone = len(self.entries) - len(keep)
        if gone and len(self.entries) > 5 and gone > len(self.entries) / 2:
            # More than half gone at once: rather a share problem (wrong folder, half
            # mounted) than deliberate deletion. Keep the statistics.
            logger.warning("Library: %d of %d tracks not found on the share; statistics kept",
                           gone, len(self.entries))
            return 0
        if gone:
            with self._lock:
                self.entries, self._stats = keep, None
                self._rewrite()
            logger.info("Library: %d deleted track(s) removed from the statistics", gone)
        return gone

    # ---- seeding from the share (once) ----
    def bootstrap(self) -> int:
        found: list[dict[str, Any]] = []
        for root, dirs, files in os.walk(self.base_dir):
            dirs[:] = [d for d in dirs if not d.startswith(".") and not d.startswith("@")]
            for name in files:
                if not _TRACK_FILE.match(name) or not name.endswith(".flac"):
                    continue
                f = Path(root) / name
                try:
                    st = f.stat()
                except OSError:
                    continue
                if st.st_mtime < FIRST_RELEASE:
                    continue
                info = _flac_info(f)
                if info is None:
                    continue
                ours = info["tags"].get("ENCODED_BY") == ENCODED_BY or "Unbekannt" in f.parts \
                    or (f.parent / "cover.jpg").exists()
                if not ours:
                    continue
                t = info["tags"]
                found.append({
                    "path": str(f.relative_to(self.base_dir)), "title": t.get("TITLE"),
                    "artist": t.get("ALBUMARTIST") or t.get("ARTIST"), "album": t.get("ALBUM"),
                    "year": t.get("DATE"), "seconds": info["seconds"], "bytes": st.st_size,
                    "cover": None, "saved_at": int(st.st_mtime),
                })
        found.sort(key=lambda e: e["saved_at"])
        with self._lock:
            self.entries = found + self.entries
            self._stats = None
            self._rewrite()
        logger.info("Library: %d previously digitised track(s) found on the share", len(found))
        return len(found)

    # ---- statistics ----
    def stats(self) -> dict[str, Any]:
        with self._lock:
            if self._stats is not None:
                return self._stats
            entries = list(self.entries)
        known = [e for e in entries if e.get("artist") and e.get("album") and e.get("artist") != "Unbekannt"]
        albums: dict[tuple[str, str], dict[str, Any]] = {}
        for e in known:
            a = albums.setdefault(_key(e), {"artist": e.get("album_artist") or e["artist"], "album": e["album"], "year": e.get("year"),
                                            "tracks": 0, "seconds": 0.0, "cover": None, "last": 0,
                                            "dir": str(Path(e["path"]).parent)})
            a["tracks"] += 1
            a["seconds"] += e.get("seconds") or 0
            a["last"] = max(a["last"], e.get("saved_at") or 0)
            a["cover"] = e.get("cover") or a["cover"]
            a["dir"] = str(Path(e["path"]).parent)
        recent = sorted(albums.values(), key=lambda a: a["last"], reverse=True)[:3]
        artists = {_key(e)[0] for e in known}
        month_start = time.mktime(time.localtime()[:2] + (1, 0, 0, 0, 0, 0, -1))
        stats = {
            "tracks": len(entries),
            "albums": len(albums),
            "artists": len(artists),
            "hours": round(sum(e.get("seconds") or 0 for e in entries) / 3600, 1),
            "gigabytes": round(sum(e.get("bytes") or 0 for e in entries) / 1e9, 2),
            "unknown": len(entries) - len(known),
            "skipped": self.skipped_total,
            "this_month": sum(1 for e in entries if (e.get("saved_at") or 0) >= month_start),
            "since": min((e.get("saved_at") or 0 for e in entries), default=None),
            "last_saved": max((e.get("saved_at") or 0 for e in entries), default=None),
            "recent_albums": [{k: a[k] for k in ("artist", "album", "year", "tracks", "cover", "last", "dir")} for a in recent],
        }
        with self._lock:
            self._stats = stats
        return stats


def _flac_info(path: Path) -> dict[str, Any] | None:
    try:
        out = subprocess.run(
            ["metaflac", "--show-total-samples", "--show-sample-rate", "--export-tags-to=-", str(path)],
            capture_output=True, text=True, timeout=10).stdout.splitlines()
    except (OSError, subprocess.TimeoutExpired):
        return None
    if len(out) < 2:
        return None
    try:
        samples, rate = int(out[0]), int(out[1])
    except ValueError:
        return None
    tags: dict[str, str] = {}
    for line in out[2:]:
        k, _, v = line.partition("=")
        tags.setdefault(k.upper(), v)
    return {"seconds": round(samples / rate, 1) if rate else 0.0, "tags": tags}
