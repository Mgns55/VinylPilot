import asyncio
import time

from vinylpilot.recorder import Recorder

CHUNK = b"\x10\x00\x10\x00" * 960  # 20 ms stereo


async def test_splits_tracks_and_names_from_recognition(tmp_path, monkeypatch):
    rec = Recorder(tmp_path, 48000, 0.02, gap_db=-55, gap_min_s=0.1, min_track_s=0.2, fmt="wav",
                   min_keep_s=0.1)
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start()
    for _ in range(15):                      # track 1: 0.3 s music
        rec.feed(CHUNK, -30.0, True)
    rec.set_track_meta({"title": "Teardrop", "artist": "Massive Attack", "album": "Mezzanine",
                        "sampled_from": time.time()})
    for _ in range(10):                      # 0.2 s gap
        rec.feed(CHUNK, -70.0, True)
    for _ in range(15):                      # track 2 (same album)
        rec.feed(CHUNK, -30.0, True)
    rec.set_track_meta({"title": "Inertia Creeps", "artist": "Massive Attack", "album": "Mezzanine",
                        "sampled_from": time.time()})
    for _ in range(10):
        rec.feed(CHUNK, -70.0, True)
    for _ in range(15):                      # track 3: not recognised
        rec.feed(CHUNK, -30.0, True)
    rec.stop()
    for _ in range(100):
        await asyncio.sleep(0.05)
        if len(rec.finished) == 3:
            break
    await asyncio.sleep(1.5)  # tmp cleanup
    files = sorted(str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*.wav"))
    assert files[:2] == ["Massive Attack/Mezzanine/01 - Teardrop.wav",
                         "Massive Attack/Mezzanine/02 - Inertia Creeps.wav"], files
    assert files[2].startswith("Unbekannt/Vinyl ") and files[2].endswith("/01 - Track 01.wav"), files
    leftovers = [p.name for p in (tmp_path / ".vinylpilot-tmp").iterdir()]
    assert leftovers == [".ndignore"], leftovers


async def test_refuses_without_mounted_share(tmp_path):
    rec = Recorder(tmp_path, 48000, 0.02)
    try:
        rec.start()
    except RuntimeError as err:
        assert "not_mounted" in str(err)
    else:
        raise AssertionError("expected RuntimeError")


def _meta(title, album="Mezzanine", artist="Massive Attack"):
    return {"title": title, "artist": artist, "album": album, "sampled_from": time.time()}


def _play(rec, n=15, db=-30.0):
    for _ in range(n):
        rec.feed(CHUNK, db, True)


async def _settle(rec):
    for _ in range(100):
        await asyncio.sleep(0.05)
        if not rec._jobs:
            return


async def test_next_album_mode_stops_at_new_album_and_skips_duplicates(tmp_path, monkeypatch):
    # an earlier session already digitised "Teardrop" (folder name with a remaster note)
    old = tmp_path / "Massive Attack" / "Mezzanine (Remastered)"
    old.mkdir(parents=True)
    (old / "01 - Teardrop.flac").write_bytes(b"x")

    rec = Recorder(tmp_path, 48000, 0.02, gap_db=-55, gap_min_s=0.1, min_track_s=0.2, fmt="wav",
                   min_keep_s=0.1)
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start("album")
    _play(rec)
    rec.set_track_meta(_meta("Teardrop"))            # duplicate -> skipped
    _play(rec, 10, -70.0)
    _play(rec)
    rec.set_track_meta(_meta("Inertia Creeps"))      # new -> kept, same folder, number 02
    _play(rec, 10, -70.0)
    _play(rec)
    rec.set_track_meta(_meta("Paranoid Android", album="OK Computer", artist="Radiohead"))
    assert not rec.active and rec.stop_reason == "album_done"
    await _settle(rec)
    files = sorted(str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*.*") if ".vinylpilot-tmp" not in str(p))
    assert files == ["Massive Attack/Mezzanine (Remastered)/01 - Teardrop.flac",
                     "Massive Attack/Mezzanine (Remastered)/02 - Inertia Creeps.wav"], files
    assert rec.skipped == ["Massive Attack/Mezzanine (Remastered)/01 - Teardrop.flac"]


async def test_album_mode_ends_after_long_silence(tmp_path, monkeypatch):
    rec = Recorder(tmp_path, 48000, 0.02, min_keep_s=0.1, fmt="wav", album_end_silence_s=0.2)
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start("album")
    _play(rec)
    for _ in range(15):
        rec.feed(CHUNK, -90.0, False)
    assert not rec.active and rec.stop_reason == "album_done"
    await _settle(rec)


async def test_continuous_mode_survives_long_pauses(tmp_path, monkeypatch):
    rec = Recorder(tmp_path, 48000, 0.02, min_keep_s=0.1, fmt="wav", auto_stop_silence_s=0.2)
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start("all", continuous=True)
    _play(rec)
    for _ in range(50):                      # 1 s of silence, far beyond auto_stop_silence_s
        rec.feed(CHUNK, -90.0, False)
    assert rec.active
    rec.stop()
    await _settle(rec)


import shutil
import subprocess

import pytest


@pytest.mark.skipif(not shutil.which("flac"), reason="flac not installed")
async def test_flac_appears_atomically_with_tags(tmp_path, monkeypatch):
    rec = Recorder(tmp_path, 48000, 0.02, min_keep_s=0.1, fmt="flac")
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start()
    for _ in range(15):
        rec.feed(CHUNK, -30.0, True)
    rec.stop()
    for _ in range(100):
        await asyncio.sleep(0.05)
        if rec.finished:
            break
    out = tmp_path / rec.finished[0]
    assert out.suffix == ".flac" and out.parent.parent.name == "Unbekannt"
    assert not list(out.parent.glob("*.wav"))
    if shutil.which("metaflac"):
        tags = subprocess.run(["metaflac", "--export-tags-to=-", str(out)],
                              capture_output=True, text=True).stdout
        assert "ARTIST=Unbekannt" in tags and f"ALBUM={out.parent.name}" in tags


async def test_recovers_tracks_left_by_a_crash(tmp_path, monkeypatch):
    import json
    import wave as _wave
    orphan = tmp_path / ".vinylpilot-tmp" / "Vinyl 2026-11-26 21-26"
    orphan.mkdir(parents=True)
    wav = orphan / "01 - recording.wav"
    with _wave.open(str(wav), "wb") as w:   # header written, then the power goes
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(1000)
        w.writeframesraw(b"\x01\x00" * 2 * 1000 * 40)  # 40 s at 1 kHz
        w._file.flush()
        hdr = wav.read_bytes()
        w._datawritten = w._datalength  # suppress the header patch on close
    wav.write_bytes(hdr[:40] + b"\x00\x00\x00\x00" + hdr[44:])  # data size 0, as after a crash
    (orphan / "01 - recording.json").write_text(json.dumps({"title": "Dark Place", "artist": "Miu", "album": "Watercolours"}))
    (orphan / "02 - recording.wav").write_bytes(hdr[:44] + b"\x00" * 400)  # too short: dropped

    rec = Recorder(tmp_path, 1000, 0.02, fmt="wav")
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    rec.start()
    for _ in range(100):
        await asyncio.sleep(0.05)
        if not orphan.exists():
            break
    files = [str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*.wav") if ".vinylpilot-tmp" not in str(p)]
    assert files == ["Unbekannt/Wiederhergestellt 2026-11-26/01 - Dark Place (unvollständig).wav"], files
    with _wave.open(str(tmp_path / files[0])) as w:
        assert w.getnframes() == 40000
    assert not orphan.exists()
    rec.stop()


async def test_splits_by_recognition_when_there_is_no_pause(tmp_path, monkeypatch):
    """Segued tracks / noisy run-in groove: Shazam's title change triggers the cut."""
    import wave as _wave
    rate = 1000
    chunk = b"\x10\x00\x10\x00" * 20   # 20 ms at 1 kHz
    rec = Recorder(tmp_path, rate, 0.02, min_track_s=1.0, min_keep_s=0.1, fmt="wav")
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    clock = [1000.0]
    monkeypatch.setattr("vinylpilot.recorder.time.time", lambda: clock[0])
    rec.start()

    async def play(seconds, db):
        for i in range(int(seconds / 0.02)):
            rec.feed(chunk, db, True)
            clock[0] += 0.02
            if i % 100 == 0:
                await asyncio.sleep(0.005)  # let the writer thread drain its queue

    await play(20, -30.0)                         # song A
    rec.set_track_meta({"title": "Song A", "artist": "X", "album": "Y", "sampled_from": 1000.0})
    await play(20, -30.0)
    await play(1, -45.0)                                # short, shallow dip at 40-41 s: no gap
    await play(30, -30.0)                         # song B
    rec.set_track_meta({"title": "Song B", "artist": "X", "album": "Y", "sampled_from": 1050.0})
    await play(10, -30.0)
    rec.stop()
    for _ in range(100):
        await asyncio.sleep(0.05)
        if len(rec.finished) == 2:
            break
    files = sorted(tmp_path.rglob("X/Y/*.wav"))
    assert [f.name for f in files] == ["01 - Song A.wav", "02 - Song B.wav"], files
    lengths = [_wave.open(str(f)).getnframes() / rate for f in files]
    assert 39.5 <= lengths[0] <= 41.5 and 39 <= lengths[1] <= 41.5, lengths


@pytest.mark.skipif(not shutil.which("metaflac"), reason="flac not installed")
async def test_live_flac_split_by_recognition_keeps_exact_lengths(tmp_path, monkeypatch):
    rate = 48000
    chunk = b"\x10\x00\x10\x00" * 960
    from vinylpilot.library import Library
    rec = Recorder(tmp_path, rate, 0.02, min_track_s=1.0, min_keep_s=0.1, fmt="flac", delay_s=30,
                   library=Library(tmp_path / ".state" / "l.jsonl", tmp_path))
    monkeypatch.setattr(rec, "target_ready", lambda: (True, "ready"))
    clock = [1000.0]
    monkeypatch.setattr("vinylpilot.recorder.time.time", lambda: clock[0])
    rec.start()

    async def play(seconds, db):
        for i in range(int(round(seconds / 0.02))):
            rec.feed(chunk, db, True)
            clock[0] += 0.02
            if i % 200 == 0:
                await asyncio.sleep(0)

    await play(10, -30.0)
    rec.set_track_meta({"title": "A", "artist": "X", "album": "Y", "sampled_from": 1000.0})
    await play(5, -30.0)
    await play(0.5, -44.0)      # segue: quietest point at 15 s
    await play(10, -30.0)
    rec.set_track_meta({"title": "B", "artist": "X", "album": "Y", "sampled_from": 1020.0})
    await play(5, -30.0)
    rec.feed(b"", -120.0, False)   # side ends
    rec.stop()
    for _ in range(200):
        await asyncio.sleep(0.05)
        if len(rec.finished) == 2:
            break
    files = sorted((tmp_path / "X" / "Y").glob("*.flac"))
    assert [f.name for f in files] == ["01 - A.flac", "02 - B.flac"], files
    samples = [int(subprocess.run(["metaflac", "--show-total-samples", str(f)], capture_output=True,
                                  text=True).stdout) for f in files]
    assert samples[0] + samples[1] == int(30.5 * rate)
    assert abs(samples[0] / rate - 15.0) <= 0.5, samples
    tags = subprocess.run(["metaflac", "--export-tags-to=-", str(files[1])], capture_output=True, text=True).stdout
    assert "TITLE=B" in tags and "TRACKNUMBER=2" in tags and "ENCODED_BY=VinylPilot" in tags
    lib = rec.library.stats()
    assert lib["tracks"] == 2 and lib["albums"] == 1 and lib["recent_albums"][0]["tracks"] == 2
