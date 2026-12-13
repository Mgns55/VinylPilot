"""One album = one folder = one ALBUMARTIST/ALBUM pair.

Shazam names the *track* artist ("Daft Punk & Julian Casablancas", "… feat. …") and
sometimes a variant of the album title ("Aftermath (UK Version)"). Music libraries
(Navidrome, Plex, Apple Music …) group albums by ALBUMARTIST + ALBUM, so one record
would turn into several albums. Here the tracks of a record are grouped by album title
and lead artist, and every track of the group gets the same album artist, album title
and folder.

All functions are synchronous (run them in a thread) and only touch files that
VinylPilot itself wrote, as listed in the library ledger.
"""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .library import Library

logger = logging.getLogger(__name__)

TRASH = ".vinylpilot-papierkorb"   # hidden: library scanners skip it
VARIOUS = "Verschiedene Interpreten"
_FEATURING = re.compile(r"\s+(?:feat\.?|featuring|ft\.?|with|mit|x|vs\.?)\s+.*$", re.I)
_JOINERS = re.compile(r"\s*(?:&|,|\+|\band\b|\bund\b)\s*", re.I)


def norm(text: str) -> str:
    """Comparable album/artist name: case, brackets, remaster notes and punctuation ignored."""
    plain = re.sub(r"[^a-z0-9äöüß]+", "", text.lower())
    text = re.sub(r"[\(\[].*?[\)\]]", " ", text.lower())
    text = re.sub(r"\b(remaster(ed)?|deluxe|edition|version|expanded|anniversary|\d{4})\b", " ", text)
    return re.sub(r"[^a-z0-9äöüß]+", "", text) or plain  # e.g. an album called "1989"


def safe(text: str) -> str:
    text = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "", text).strip().strip(".")
    return text[:120] or "Unknown"


def strip_featuring(artist: str) -> str:
    return _FEATURING.sub("", artist).strip() or artist.strip()


def lead_artist(artist: str) -> str:
    """'Daft Punk & Julian Casablancas' -> 'Daft Punk' (only for grouping, never for naming)."""
    return _JOINERS.split(strip_featuring(artist), maxsplit=1)[0].strip() or artist


def group_key(artist: str, album: str) -> tuple[str, str]:
    return norm(lead_artist(artist)), norm(album)


def album_artist(artists: list[str]) -> str:
    """The album artist of a set of track artists: their common beginning, word by word.

    ['Daft Punk', 'Daft Punk & Julian Casablancas'] -> 'Daft Punk';
    ['Simon & Garfunkel'] * 3 -> 'Simon & Garfunkel'; unrelated artists -> 'Verschiedene Interpreten'.
    """
    names = [strip_featuring(a) for a in artists if a]
    if not names:
        return VARIOUS
    words = [n.split() for n in names]
    common: list[str] = []
    for column in zip(*words):
        if len({w.casefold() for w in column}) != 1:
            break
        common.append(column[0])
    result = " ".join(common).rstrip(" &,+-").strip()
    if result.casefold() in ("", "the", "and", "und"):
        return VARIOUS
    return result


def _is_unknown(entry: dict[str, Any]) -> bool:
    return not entry.get("album") or entry.get("artist") in (None, "", "Unbekannt") \
        or str(entry.get("path", "")).startswith("Unbekannt/")


def find_group(library: Library, artist: str, album: str) -> list[dict[str, Any]]:
    key = group_key(artist, album)
    return [e for e in library.entries
            if not _is_unknown(e) and group_key(e.get("artist") or "", e.get("album") or "") == key]


def album_dir(base: Path, library: Library | None, artist: str, album: str) -> Path:
    """Folder for a new track of this album: the group's folder if it already exists."""
    if library is not None:
        group = find_group(library, artist, album)
        if group:
            return (base / group[-1]["path"]).parent
    artist_dir = base / safe(strip_featuring(artist))
    if artist_dir.is_dir():  # e.g. 'Aftermath (Remastered)' already there for 'Aftermath'
        for d in artist_dir.iterdir():
            if d.is_dir() and norm(d.name) == norm(album):
                return d
    return artist_dir / safe(album)


def _set_tags(path: Path, tags: dict[str, str]) -> bool:
    cmd = ["metaflac"]
    cmd += [f"--remove-tag={k}" for k in tags]
    cmd += [f"--set-tag={k}={v}" for k, v in tags.items() if v]
    cmd.append(str(path))
    try:
        return subprocess.run(cmd, capture_output=True, timeout=60).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def _free_name(folder: Path, name: str) -> Path:
    """Keep the file name; if its track number is taken, give it the next free one."""
    numbers = [int(m.group(1)) for f in folder.iterdir() if (m := re.match(r"(\d+) - ", f.name))]
    own = re.match(r"(\d+) - ", name)
    if own and int(own.group(1)) not in numbers:
        return folder / name
    title = re.sub(r"^\d+ - ", "", name)
    return folder / f"{max(numbers, default=0) + 1:02d} - {title}"


def _prune_empty(folder: Path, base: Path) -> None:
    """Remove folders left empty (or holding only cover.jpg) after a move."""
    for d in (folder, folder.parent):
        if d == base or base not in d.parents:
            return
        try:
            rest = [f for f in d.iterdir() if f.name not in ("cover.jpg", ".DS_Store")]
            if rest:
                return
            for f in d.iterdir():
                f.unlink()
            d.rmdir()
        except OSError:
            return


def consolidate(base: Path, library: Library, artist: str, album: str) -> int:
    """Give every track of this album the same album artist, title and folder.

    Returns the number of files changed.
    """
    group = find_group(library, artist, album)
    if not group:
        return 0
    group.sort(key=lambda e: e.get("saved_at") or 0)
    the_artist = album_artist([e.get("artist") or "" for e in group])
    the_album = group[0]["album"]  # the first name the record was recognised under
    target_dir = base / safe(the_artist) / safe(the_album)
    changed = 0
    for e in group:
        src = base / e["path"]
        if not src.exists():
            continue
        dst = src
        if src.parent != target_dir:
            target_dir.mkdir(parents=True, exist_ok=True)
            dst = _free_name(target_dir, src.name)
            cover = src.parent / "cover.jpg"
            shutil.move(str(src), str(dst))  # same share: a rename
            if cover.exists() and not (target_dir / "cover.jpg").exists():
                shutil.move(str(cover), str(target_dir / "cover.jpg"))
            _prune_empty(src.parent, base)
        if e.get("album_artist") != the_artist or e.get("album") != the_album or dst != src:
            if dst.suffix == ".flac":
                number = re.match(r"(\d+) - ", dst.name)
                tags = {"ALBUMARTIST": the_artist, "ALBUM": the_album}
                if number:
                    tags["TRACKNUMBER"] = str(int(number.group(1)))
                _set_tags(dst, tags)
            library.update(e["path"], path=str(dst.relative_to(base)), album_artist=the_artist, album=the_album)
            changed += 1
    if changed:
        logger.info("Album '%s' – '%s': %d file(s) made consistent", the_artist, the_album, changed)
    return changed


def tidy(base: Path, library: Library) -> dict[str, int]:
    """One-off clean-up of what earlier versions left behind.

    - Incomplete tracks recovered after crashes ('Wiederhergestellt …', '(unvollständig)')
      go to the hidden folder ``.vinylpilot-papierkorb`` on the share - nothing is deleted.
    - Every recognised album is made consistent (see ``consolidate``).
    """
    trash = base / TRASH
    moved = 0
    for e in list(library.entries):
        partial = "(unvollständig)" in str(e.get("title") or "") or "/Wiederhergestellt " in "/" + e["path"]
        if not partial:
            continue
        src = base / e["path"]
        if src.exists():
            dst = trash / e["path"]
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst))
            _prune_empty(src.parent, base)
            moved += 1
        library.remove(e["path"])
    # recovered folders from before the ledger existed
    unknown = base / "Unbekannt"
    if unknown.is_dir():
        for d in unknown.iterdir():
            if d.is_dir() and d.name.startswith("Wiederhergestellt "):
                dst = trash / "Unbekannt" / d.name
                dst.parent.mkdir(parents=True, exist_ok=True)
                moved += sum(1 for _ in d.glob("*.flac"))
                shutil.move(str(d), str(dst))
    seen: set[tuple[str, str]] = set()
    merged = 0
    for e in list(library.entries):
        if _is_unknown(e):
            continue
        key = group_key(e.get("artist") or "", e.get("album") or "")
        if key in seen:
            continue
        seen.add(key)
        merged += consolidate(base, library, e["artist"], e["album"])
    if moved or merged:
        logger.info("Tidy: %d incomplete track(s) moved to %s, %d file(s) made consistent", moved, TRASH, merged)
    return {"trashed": moved, "consistent": merged}
