import asyncio
import shutil
import subprocess
import time

import pytest

from vinylpilot import albums
from vinylpilot.library import Library
from vinylpilot.recorder import Recorder

CHUNK = b"\x10\x00\x10\x00" * 960
needs_flac = pytest.mark.skipif(not shutil.which("metaflac"), reason="flac not installed")


def test_album_artist_and_grouping():
    assert albums.album_artist(["Daft Punk", "Daft Punk & Julian Casablancas",
                                "Daft Punk feat. Pharrell Williams"]) == "Daft Punk"
    assert albums.album_artist(["Simon & Garfunkel"] * 3) == "Simon & Garfunkel"
    assert albums.album_artist(["Daft Punk & Julian Casablancas"]) == "Daft Punk & Julian Casablancas"
    assert albums.album_artist(["Miu", "Bee Gees"]) == albums.VARIOUS
    assert albums.group_key("Daft Punk & Julian Casablancas", "Random Access Memories") == \
        albums.group_key("Daft Punk", "Random Access Memories (10th Anniversary Edition)")
    assert albums.group_key("The Rolling Stones", "Aftermath (US Version)") == \
        albums.group_key("The Rolling Stones", "Aftermath")


def _flac(path, **tags):
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["flac", "-s", "-f", "--force-raw-format", "--endian=little", "--sign=signed", "--channels=2",
                    "--bps=16", "--sample-rate=48000", "-o", str(path), "-"], input=b"\0" * 19200, check=True)
    subprocess.run(["metaflac", *[f"--set-tag={k}={v}" for k, v in tags.items()], str(path)], check=True)


def _tags(path):
    out = subprocess.run(["metaflac", "--export-tags-to=-", str(path)], capture_output=True, text=True).stdout
    return dict(line.split("=", 1) for line in out.splitlines())


@needs_flac
def test_consolidate_merges_a_split_album(tmp_path):
    lib = Library(tmp_path / ".s" / "l.jsonl", tmp_path)
    rows = [("Daft Punk", "Random Access Memories", "01 - Give Life Back to Music.flac"),
            ("Daft Punk & Julian Casablancas", "Random Access Memories", "01 - Instant Crush.flac"),
            ("Daft Punk & Pharrell Williams", "Random Access Memories", "01 - Lose Yourself to Dance.flac")]
    for artist, album, name in rows:
        p = tmp_path / artist / album / name
        _flac(p, TITLE=name[5:-5], ARTIST=artist, ALBUMARTIST=artist, ALBUM=album, TRACKNUMBER="1")
        lib.add(path=str(p.relative_to(tmp_path)), title=name[5:-5], artist=artist, album=album, seconds=1, size=1)
        time.sleep(0.02)
    (tmp_path / "Daft Punk & Julian Casablancas" / "Random Access Memories" / "cover.jpg").write_bytes(b"j")
    assert albums.consolidate(tmp_path, lib, "Daft Punk", "Random Access Memories") == 3
    folder = tmp_path / "Daft Punk" / "Random Access Memories"
    names = sorted(f.name for f in folder.iterdir())
    assert names == ["01 - Give Life Back to Music.flac", "02 - Instant Crush.flac",
                     "03 - Lose Yourself to Dance.flac", "cover.jpg"], names
    assert not (tmp_path / "Daft Punk & Julian Casablancas").exists()
    t = _tags(folder / "02 - Instant Crush.flac")
    assert t["ALBUMARTIST"] == "Daft Punk" and t["ARTIST"] == "Daft Punk & Julian Casablancas"
    assert t["ALBUM"] == "Random Access Memories" and t["TRACKNUMBER"] == "2"
    st = lib.stats()
    assert st["albums"] == 1 and st["artists"] == 1 and st["recent_albums"][0]["tracks"] == 3


@needs_flac
def test_tidy_moves_incomplete_tracks_to_hidden_trash(tmp_path):
    lib = Library(tmp_path / ".s" / "l.jsonl", tmp_path)
    p = tmp_path / "Unbekannt" / "Wiederhergestellt 2026-11-27" / "01 - Instant Crush (unvollständig).flac"
    _flac(p, TITLE="Instant Crush (unvollständig)", ARTIST="Daft Punk", ALBUM="Wiederhergestellt 2026-11-27")
    lib.add(path=str(p.relative_to(tmp_path)), title="Instant Crush (unvollständig)", artist="Daft Punk",
            album="Wiederhergestellt 2026-11-27", seconds=1, size=1)
    other = tmp_path / "Unbekannt" / "Wiederhergestellt 2026-11-28" / "01 - Track 01.flac"
    _flac(other, TITLE="Track 01")
    result = albums.tidy(tmp_path, lib)
    assert result["trashed"] == 2 and lib.stats()["tracks"] == 0
    assert not p.exists() and not other.exists()
    assert (tmp_path / albums.TRASH / "Unbekannt" / "Wiederhergestellt 2026-11-27" / p.name).exists()


def _rec(tmp_path, monkeypatch, **kw):
    rec = Recorder(tmp_path, 48000, 0.02, gap_db=-55, gap_min_s=0.1, min_track_s=0.2, fmt="wav",
                   min_keep_s=0.1, **kw)
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start()
    return rec


async def _settle(rec):
    for _ in range(100):
        await asyncio.sleep(0.05)
        if not rec._jobs:
            return


def _music(rec, n=15, db=-30.0):
    for _ in range(n):
        rec.feed(CHUNK, db, True)


async def test_track_stopped_mid_song_is_dropped(tmp_path, monkeypatch):
    rec = _rec(tmp_path, monkeypatch)
    _music(rec)
    rec.set_track_meta({"title": "A", "artist": "X", "album": "Y", "sampled_from": time.time()})
    rec.stop()
    await _settle(rec)
    assert not [p for p in tmp_path.rglob("*.wav") if ".vinylpilot-tmp" not in str(p)]


async def test_track_that_began_mid_song_is_dropped(tmp_path, monkeypatch):
    rec = _rec(tmp_path, monkeypatch)
    _music(rec)
    rec.set_track_meta({"title": "A", "artist": "X", "album": "Y", "sampled_from": time.time(), "offset": 95.0})
    _music(rec)
    rec.feed(CHUNK, -120.0, False)
    await _settle(rec)
    assert not [p for p in tmp_path.rglob("*.wav") if ".vinylpilot-tmp" not in str(p)]


async def test_false_pause_inside_a_song_is_joined_again(tmp_path, monkeypatch):
    rec = _rec(tmp_path, monkeypatch)
    _music(rec)
    rec.set_track_meta({"title": "Bolero", "artist": "Ravel", "album": "Orchestral", "key": "7",
                        "sampled_from": time.time()})
    _music(rec, 10, -70.0)                     # very quiet passage looks like a pause
    _music(rec)
    rec.set_track_meta({"title": "Bolero", "artist": "Ravel", "album": "Orchestral", "key": "7",
                        "sampled_from": time.time(), "offset": 300.0})
    _music(rec)
    rec.feed(CHUNK, -120.0, False)
    await _settle(rec)
    files = [p for p in tmp_path.rglob("*.wav") if ".vinylpilot-tmp" not in str(p)]
    assert [f.name for f in files] == ["01 - Bolero.wav"], files
    import wave
    with wave.open(str(files[0])) as w:
        assert w.getnframes() == (15 + 10 + 15 + 15) * 960
