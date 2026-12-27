"""VinylPilot core service entry point (MVP)."""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import logging
import os
import signal
import time
from pathlib import Path
from typing import Any

from aiosendspin.models.types import AudioCodec

from . import __version__
from .capture import ArecordCapture
from .devices import list_usb_capture_devices, resolve_device
from . import settings as settings_mod
from . import system
from .api import API_PORT, CoreApi, LiveLevels
from .levels import LevelMeter, SignalDetector
from .mqtt import MqttPublisher, MqttSettings, Status
from .recognition import TrackRecognizer
from .record_worker import RecorderClient
from .settings import RECORDINGS_DIR
from .stylus import StylusCounter
from .sendspin_source import LISTEN_PORT, SendspinSource

logger = logging.getLogger("vinylpilot")


def _default_state_dir() -> Path:
    # systemd sets STATE_DIRECTORY when the unit uses StateDirectory=
    if env := os.environ.get("STATE_DIRECTORY"):
        return Path(env)
    base = os.environ.get("XDG_STATE_HOME") or str(Path.home() / ".local" / "state")
    return Path(base) / "vinylpilot"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="vinylpilot", description="USB turntable → Music Assistant")
    p.add_argument("--device", default="auto", help="ALSA capture device, e.g. hw:CARD=PSHX500,DEV=0 (default: auto)")
    p.add_argument("--rate", type=int, default=48000, help="sample rate in Hz (default: 48000)")
    p.add_argument("--codec", choices=["pcm", "flac"], default="flac",
                   help="stream codec (default: flac, ~40%% less Wi-Fi traffic; falls back to pcm "
                        "if Music Assistant does not accept it)")
    p.add_argument("--name", default="VinylPilot", help="name shown in Music Assistant")
    p.add_argument("--server-url", help="connect to this server instead of waiting for discovery, e.g. ws://192.168.1.10:8927/sendspin")
    p.add_argument("--port", type=int, default=LISTEN_PORT, help=f"listen port (default: {LISTEN_PORT})")
    p.add_argument("--threshold", type=float, default=-65.0, help="signal threshold in dBFS RMS (default: -65)")
    p.add_argument("--activation", type=float, default=1.0, help="seconds above threshold before 'playing' (default: 1)")
    p.add_argument("--idle-end", type=float, default=180.0,
                   help="end the stream to Music Assistant after this much silence (s)")
    p.add_argument("--hold", type=float, default=10.0, help="seconds below threshold before 'stopped' (default: 10)")
    p.add_argument("--mqtt-host", help="MQTT broker; enables Home Assistant integration")
    p.add_argument("--mqtt-port", type=int, default=1883)
    p.add_argument("--mqtt-user", help="MQTT username (password via VINYLPILOT_MQTT_PASSWORD)")
    p.add_argument("--recognize", choices=["off", "shazam"], default="off",
                   help="identify the playing track (shazam: unofficial API, needs internet)")
    p.add_argument("--gap-threshold", type=float, default=-55.0,
                   help="level below which a pause between tracks is assumed (default: -55 dBFS)")
    p.add_argument("--recordings-dir", type=Path, default=RECORDINGS_DIR,
                   help=f"mounted network share for recordings (default: {RECORDINGS_DIR})")
    p.add_argument("--api-port", type=int, default=API_PORT, help="local control API port (127.0.0.1)")
    p.add_argument("--show-levels", action="store_true", help="log input levels once per second")
    p.add_argument("--list-devices", action="store_true", help="list USB capture devices and exit")
    p.add_argument("--state-dir", type=Path, default=_default_state_dir(), help="where identity and pairing are stored")
    p.add_argument("-v", "--verbose", action="store_true")
    p.add_argument("--version", action="version", version=__version__)
    return p.parse_args(argv)


async def run(args: argparse.Namespace) -> None:
    # Never block startup on the turntable: Music Assistant and MQTT must come up even
    # when the turntable is switched off. Capture finds the device on its own.
    def resolve() -> str | None:
        try:
            return resolve_device(args.device)[0]
        except LookupError:
            return None

    device = args.device
    logger.info("VinylPilot %s — input: %s", __version__, device)
    started_at = time.time()

    settings_file = args.state_dir / "settings.json"
    cfg = settings_mod.load(settings_file, settings_mod.Settings(
        threshold_db=args.threshold, hold_s=args.hold, gap_db=args.gap_threshold,
        recognize=args.recognize == "shazam"))
    stylus = StylusCounter(args.state_dir / "stylus.json")

    capture = ArecordCapture(device, args.rate, resolve=resolve if args.device == "auto" else None)
    meter = LevelMeter(window_chunks=max(1, int(0.5 / capture.chunk_s)))  # 0.5 s window
    detector = SignalDetector(cfg.threshold_db, args.activation, cfg.hold_s)
    status = Status(turntable_name="", threshold_db=cfg.threshold_db, hold_s=cfg.hold_s)
    live = LiveLevels()
    # Digitising runs in its own process: nothing it does can stall the live stream.
    recorder = RecorderClient(args.recordings_dir, args.rate, capture.chunk_s,
                              gap_db=cfg.gap_db, fmt=cfg.recording_format,
                              ledger=args.state_dir / "library.jsonl")
    await recorder.start()
    source = SendspinSource(
        name=args.name,
        state_dir=args.state_dir,
        sample_rate=args.rate,
        codec=_stream_codec(args.codec),
        server_url=args.server_url,
        port=args.port,
    )
    await source.start()

    def on_track(track: dict | None) -> None:
        status.now_playing = track
        recorder.set_track_meta(track)
        status.changed.set()

    recognizer = TrackRecognizer(args.rate, capture.chunk_s, on_track, gap_db=cfg.gap_db)
    if cfg.recognize:
        logger.info("Track recognition enabled (Shazam)")

    def apply_settings(data: dict) -> dict:
        changed = cfg.update(data)
        detector.threshold_db = status.threshold_db = cfg.threshold_db
        detector.hold_s = status.hold_s = cfg.hold_s
        recognizer.gap_db = recorder.gap_db = cfg.gap_db
        recorder.fmt = cfg.recording_format
        if "recognize" in changed and not cfg.recognize:
            recognizer.reset()
        if "auto_record" in changed:
            if cfg.auto_record:
                if recorder.active and not recorder.continuous:
                    recorder.stop("switched_to_auto")
                ensure_auto_recording(force_log=True)
            elif recorder.active and recorder.continuous:
                recorder.stop("auto_off")
        if changed:
            settings_mod.save(settings_file, cfg)
            logger.info("Settings changed: %s", ", ".join(changed))
            status.changed.set()
        return {"changed": changed, "settings": cfg.to_dict()}

    def reset_stylus(_data: dict) -> dict:
        stylus.reset()
        status.changed.set()
        return {}

    auto_state = {"warned": False}

    stalls = {"count": 0, "dropped": 0, "last_log": 0.0}  # network send stalls (see sender)

    async def _arm_auto(force_log: bool) -> None:
        try:
            await recorder.start_recording("all", continuous=True)
            auto_state["warned"] = False
        except (RuntimeError, TimeoutError) as err:
            if force_log or not auto_state["warned"]:
                logger.warning("Automatic recording waiting for the network share: %s", err)
                auto_state["warned"] = True
        finally:
            auto_state["busy"] = False

    def ensure_auto_recording(force_log: bool = False) -> None:
        """Keep the permanent recording armed (also after restarts and NAS outages)."""
        if not cfg.auto_record or recorder.active or auto_state.get("busy"):
            return
        auto_state["busy"] = True
        asyncio.get_running_loop().create_task(_arm_auto(force_log))

    async def start_recording(data: dict) -> dict:
        if cfg.auto_record:
            raise RuntimeError("automatic recording is on")
        await recorder.start_recording(str(data.get("mode", "all")))
        return {"recording": recorder.status()}

    def stop_recording(_data: dict) -> dict:
        if cfg.auto_record:
            apply_settings({"auto_record": False})  # stopping by hand switches the automatic mode off
        else:
            recorder.stop()
        return {"recording": recorder.status()}

    def get_status() -> dict:
        boot = system.boot_time()
        return {
            "version": __version__,
            "name": args.name,
            "started_at": started_at,
            "turntable": {"connected": capture.running, "device": capture.device,
                          "name": status.turntable_name},
            "format": {"sample_rate": args.rate, "bit_depth": 16, "channels": 2, "codec": args.codec},
            "record_playing": detector.present,
            "record_playing_s": round(detector.present_s, 1),
            "streaming": source.streaming,
            "music_assistant": source.connected,
            "mqtt": {"enabled": bool(args.mqtt_host), "host": args.mqtt_host,
                     "connected": publisher.connected if publisher else False},
            "levels": {"rms": [status.level_left, status.level_right]},
            "now_playing": status.now_playing,
            "settings": cfg.to_dict(),
            "stylus": {"hours": round(stylus.hours, 2), "life_h": cfg.stylus_life_h, "since": stylus.since},
            "recording": recorder.status(),
            "stream": {"stalls": stalls["count"], "dropped": stalls["dropped"]},
            "system": {
                "cpu": cpu.percent(), "memory": system.memory_used_percent(),
                "process_memory": system.process_rss_mb(), "temperature": system.cpu_temperature(),
                "wifi_rssi": system.wifi_rssi(), "boot_time": boot,
            },
        }

    cpu = system.CpuMeter()
    tasks: list[asyncio.Task[None]] = []
    publisher: MqttPublisher | None = None
    api = CoreApi(get_status, {
        "settings": apply_settings,
        "stylus_reset": reset_stylus,
        "record_start": start_recording,
        "record_stop": stop_recording,
    }, live, port=args.api_port)
    try:
        await api.start()
    except OSError as err:
        logger.warning("Control API unavailable: %s", err)

    if args.mqtt_host:
        publisher = MqttPublisher(
            MqttSettings(
                host=args.mqtt_host,
                port=args.mqtt_port,
                username=args.mqtt_user,
                password=os.environ.get("VINYLPILOT_MQTT_PASSWORD") or None,
            ),
            status,
            name=args.name,
            on_threshold=lambda v: apply_settings({"threshold_db": v}),
            on_hold=lambda v: apply_settings({"hold_s": v}),
            on_stylus_reset=lambda: reset_stylus({}),
            stylus_hours=lambda: round(stylus.hours, 2),
        )
        tasks.append(asyncio.create_task(publisher.run()))

    ensure_auto_recording()
    chunk_us = int(capture.chunk_s * 1_000_000)
    last_report = 0.0
    last_auto_check = 0.0
    loop = asyncio.get_running_loop()

    # Streaming runs in its own task behind a small queue: a Wi-Fi hiccup that delays a
    # send must never stall capture (arecord would overrun), detection or recording.
    send_q: asyncio.Queue[tuple[bytes, int | None]] = asyncio.Queue(maxsize=100)  # 2 s

    END = -1  # queue marker: end the stream to Music Assistant

    async def sender() -> None:
        while True:
            pcm, ts = await send_q.get()
            if ts == END:
                await source.end_stream(pcm.decode())
                continue
            t0 = loop.time()
            try:
                await source.feed(pcm, ts)
            except Exception:  # noqa: BLE001 - capture and detection keep running
                logger.exception("Unexpected error while streaming; continuing")
            took = loop.time() - t0
            if took > 0.15:
                stalls["count"] += 1
                if loop.time() - stalls["last_log"] > 10:
                    stalls["last_log"] = loop.time()
                    logger.warning("Network send stalled for %d ms (Wi-Fi?) – %d stalls so far",
                                   took * 1000, stalls["count"])

    sender_task = loop.create_task(sender())

    # Timestamps follow the audio clock (sample count), not the time a chunk happened to be
    # processed: after any delay the receiver still gets a gap-free, evenly spaced stream.
    clock = {"anchor": None, "samples": 0}

    def capture_ts() -> int | None:
        now_us = source.now_us()
        if now_us is None:
            return None
        est = now_us - chunk_us  # first sample of this chunk was captured about one chunk ago
        if clock["anchor"] is None:
            clock["anchor"], clock["samples"] = est, 0
        ts = clock["anchor"] + clock["samples"] * 1_000_000 // args.rate
        # Only a gross mismatch (clock jump, capture restarted unnoticed) re-anchors; every
        # re-anchor is an audible jump, so short delays are deliberately left alone.
        if abs(est - ts) > 10_000_000:
            logger.info("Stream clock re-aligned by %d ms", (est - ts) // 1000)
            clock["anchor"], clock["samples"] = est, 0
            ts = est
        clock["samples"] += capture.chunk_frames
        return ts

    idle: dict[str, Any] = {"since": None, "ended": False}
    last_chunk = loop.time()
    try:
        async for pcm in capture.chunks():
            gap = loop.time() - last_chunk
            last_chunk = loop.time()
            if pcm and gap > 0.25 and clock["anchor"] is not None:
                logger.warning("Audio loop delayed by %d ms", gap * 1000)
            if not pcm:
                clock["anchor"] = None
                # Turntable vanished (USB unplugged, powered down): that is "no record playing".
                if detector.reset():
                    logger.info("Record stopped (input lost)")
                    await source.set_signal(False)
                if source.streaming and not send_q.full():
                    send_q.put_nowait((b"turntable off", END))
                idle["since"], idle["ended"] = None, True
                recorder.feed(b"", -120.0, False)
                if cfg.recognize:
                    recognizer.feed(b"", -120.0, False)
                status.turntable_connected = status.record_playing = False
                status.changed.set()
                continue
            if not status.turntable_name:
                status.turntable_name = _card_name(capture.device)
            t_iter = loop.time()
            ts = capture_ts()
            levels = meter.process(pcm)
            if detector.update(meter.window_rms_db, capture.chunk_s):
                logger.info("Record %s", "playing" if detector.present else "stopped")
                await source.set_signal(detector.present)
            if send_q.full():
                send_q.get_nowait()  # network stuck for 2 s: drop the oldest chunk
                stalls["dropped"] += 1
            send_q.put_nowait((pcm, ts))
            # Long silence with the stream still open (e.g. started by hand in Music
            # Assistant, which only auto-stops inputs it started itself): end it once.
            if detector.present:
                idle["since"], idle["ended"] = None, False
            elif idle["since"] is None:
                idle["since"] = loop.time()
            elif (not idle["ended"] and source.streaming
                  and loop.time() - idle["since"] >= args.idle_end):
                idle["ended"] = True
                if not send_q.full():
                    send_q.put_nowait((b"%d s silence" % args.idle_end, END))
            if detector.present:
                stylus.add(capture.chunk_s)
            if cfg.recognize:
                recognizer.feed(pcm, meter.window_rms_db, detector.present)
            recorder.feed(pcm, meter.window_rms_db, detector.present)
            live.feed(pcm, (levels.rms_left, levels.rms_right), (levels.peak_left, levels.peak_right))
            _update_status(status, capture, source, detector, levels)
            if loop.time() - t_iter > 0.1:
                logger.warning("Slow audio step: %d ms", (loop.time() - t_iter) * 1000)
            if cfg.auto_record and not recorder.active and loop.time() - last_auto_check >= 30:
                last_auto_check = loop.time()
                ensure_auto_recording()
            if args.show_levels and loop.time() - last_report >= 1.0:
                last_report = loop.time()
                logger.info(
                    "L %6.1f  R %6.1f dBFS RMS | peak L %6.1f R %6.1f | window %6.1f | %s | %s",
                    levels.rms_left, levels.rms_right, levels.peak_left, levels.peak_right,
                    meter.window_rms_db,
                    "PLAYING" if detector.present else "idle",
                    "streaming" if source.streaming else "not streaming",
                )
    finally:
        # Shut down quickly: every step is bounded so systemd never has to SIGKILL us.
        stylus.save()
        recognizer.close()
        await recorder.close(timeout=10)  # finishes the current track
        sender_task.cancel()
        for task in tasks:
            task.cancel()
        try:
            await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), 3)
        except TimeoutError:
            logger.warning("MQTT did not stop in time")
        for name, coro in (("API", api.stop()), ("Sendspin", source.stop())):
            try:
                await asyncio.wait_for(coro, 3)
            except (TimeoutError, Exception) as err:  # noqa: BLE001
                logger.warning("%s did not stop cleanly: %s", name, err or "timeout")
        logger.info("Stopped")


def _stream_codec(name: str) -> AudioCodec:
    if name == "flac":
        try:
            from aiosendspin.audio.codecs import flac_encoder_available

            if flac_encoder_available():
                return AudioCodec.FLAC
        except ImportError:
            pass
        logger.warning("FLAC encoder (PyAV) not available; streaming uncompressed PCM")
        return AudioCodec.PCM
    return AudioCodec(name)


def _card_name(device: str) -> str:
    for d in list_usb_capture_devices():
        if d.alsa_name == device or device.endswith(d.card_id):
            return d.name
    return device


def _update_status(status: Status, capture, source, detector, levels) -> None:  # noqa: ANN001
    new = (capture.running, detector.present, source.streaming, source.connected)
    old = (status.turntable_connected, status.record_playing, status.streaming, status.server_connected)
    status.level_left, status.level_right = levels.rms_left, levels.rms_right
    if new != old:
        (status.turntable_connected, status.record_playing,
         status.streaming, status.server_connected) = new
        status.changed.set()


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    if not args.verbose:
        logging.getLogger("aiosendspin").setLevel(logging.WARNING)

    if args.list_devices:
        devices = list_usb_capture_devices()
        if not devices:
            print("No USB capture devices found.")
        for d in devices:
            print(f"card {d.index}: {d.name}  ->  {d.alsa_name}")
        return

    async def _main() -> None:
        task = asyncio.current_task()
        assert task is not None
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(NotImplementedError):
                loop.add_signal_handler(sig, task.cancel)
        with contextlib.suppress(asyncio.CancelledError):
            await run(args)

    try:
        asyncio.run(_main())
    except LookupError as err:
        raise SystemExit(f"error: {err}") from None


if __name__ == "__main__":
    main()
