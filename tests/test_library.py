import os
import shutil
import subprocess
import time

import pytest

from vinylpilot.library import Library


def test_stats_recent_albums_and_persistence(tmp_path):
    lib = Library(tmp_path / "state" / "library.jsonl", tmp_path)
    for i, (artist, album) in enumerate([("Daft Punk", "RAM"), ("Daft Punk", "RAM"), ("Miu", "Watercolours"),
                                         ("The Rolling Stones", "Aftermath"), ("Unbekannt", "Vinyl 2026-11-28")]):
        lib.add(path=f"{artist}/{album}/{i:02d} - t.flac", title=f"t{i}", artist=artist, album=album,
                seconds=200, size=30_000_000, cover=None)
        time.sleep(0.01)
    lib.add_skipped()
    st = lib.stats()
    assert st["tracks"] == 5 and st["albums"] == 3 and st["artists"] == 3
    assert st["unknown"] == 1 and st["skipped"] == 1 and st["hours"] == round(1000 / 3600, 1)
    assert [a["album"] for a in st["recent_albums"]][0] in ("Aftermath",)  # newest first
    assert st["recent_albums"][0]["dir"] == "The Rolling Stones/Aftermath"
    again = Library(tmp_path / "state" / "library.jsonl", tmp_path)   # survives a restart
    assert again.stats()["tracks"] == 5 and again.stats()["skipped"] == 1


def test_prune_removes_deleted_but_not_on_mass_loss(tmp_path):
    lib = Library(tmp_path / "l.jsonl", tmp_path)
    for i in range(8):
        f = tmp_path / "A" / "B" / f"{i:02d} - x.flac"
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"x")
        lib.add(path=str(f.relative_to(tmp_path)), title="x", artist="A", album="B", seconds=1, size=1)
    (tmp_path / "A" / "B" / "00 - x.flac").unlink()
    assert lib.prune_missing() == 1 and lib.stats()["tracks"] == 7
    shutil.rmtree(tmp_path / "A")              # share empty / wrong folder: keep the stats
    assert lib.prune_missing() == 0 and lib.stats()["tracks"] == 7


@pytest.mark.skipif(not shutil.which("metaflac"), reason="flac not installed")
def test_bootstrap_finds_own_files_only(tmp_path):
    def make(rel, tags, old=False):
        f = tmp_path / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["flac", "-s", "-f", "--force-raw-format", "--endian=little", "--sign=signed",
                        "--channels=2", "--bps=16", "--sample-rate=48000", "-o", str(f), "-"],
                       input=b"\x00" * 4 * 48000 * 2, check=True)
        subprocess.run(["metaflac", *[f"--set-tag={k}={v}" for k, v in tags.items()], str(f)], check=True)
        if old:
            os.utime(f, (time.time() - 400 * 86400,) * 2)
        return f
    make("Daft Punk/RAM/01 - Give Life Back to Music.flac", {"TITLE": "Give Life Back to Music", "ARTIST": "Daft Punk", "ALBUM": "RAM"})
    (tmp_path / "Daft Punk/RAM/cover.jpg").write_bytes(b"jpg")
    make("Unbekannt/Vinyl 2026-11-26/01 - Track 01.flac", {"TITLE": "Track 01", "ARTIST": "Unbekannt", "ALBUM": "Vinyl 2026-11-26"})
    make("Other/Old/01 - Old rip.flac", {"TITLE": "Old rip", "ARTIST": "Other", "ALBUM": "Old"}, old=True)
    make("Other/New/Song.flac", {"TITLE": "Song", "ARTIST": "Other", "ALBUM": "New"})
    lib = Library(tmp_path / ".state" / "l.jsonl", tmp_path)
    assert lib.bootstrap() == 2
    st = lib.stats()
    assert st["tracks"] == 2 and st["albums"] == 1 and st["unknown"] == 1 and st["hours"] == 0.0
    assert lib.exists
