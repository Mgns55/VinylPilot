from vinylpilot.devices import list_usb_capture_devices

CARDS = """ 0 [vc4hdmi0       ]: vc4-hdmi - vc4-hdmi-0
                      vc4-hdmi-0
 2 [PSHX500        ]: USB-Audio - PS-HX500
                      Sony Corporation PS-HX500 at usb-xhci-hcd.1-1, high speed
"""


def test_finds_ps_hx500(tmp_path):
    (tmp_path / "cards").write_text(CARDS)
    (tmp_path / "card2").mkdir()
    (tmp_path / "card2" / "stream0").write_text("Sony PS-HX500\n\nCapture:\n  Status: Stop\n")
    devices = list_usb_capture_devices(tmp_path)
    assert len(devices) == 1
    assert devices[0].alsa_name == "hw:CARD=PSHX500,DEV=0"
    assert devices[0].name == "PS-HX500"


def test_ignores_playback_only(tmp_path):
    (tmp_path / "cards").write_text(CARDS)
    (tmp_path / "card2").mkdir()
    (tmp_path / "card2" / "stream0").write_text("Playback:\n")
    assert list_usb_capture_devices(tmp_path) == []


def test_capture_details_and_model_facts(tmp_path):
    from vinylpilot.devices import CaptureDevice, capture_details
    from vinylpilot.turntables import lookup

    card = tmp_path / "asound" / "card2"
    card.mkdir(parents=True)
    (card / "usbid").write_text("054c:0b8c\n")
    (card / "stream0").write_text(
        "Sony PS-HX500 at usb-3f980000.usb-1.1, full speed : USB Audio\n\n"
        "Capture:\n  Status: Stop\n  Interface 2\n    Altset 1\n    Format: S16_LE\n    Channels: 2\n"
        "    Rates: 44100, 48000\n  Interface 2\n    Altset 2\n    Format: S24_3LE\n    Channels: 2\n"
        "    Rates: 96000, 192000\n")
    usbdev = tmp_path / "usb" / "1-1"
    (usbdev / "1-1:1.0").mkdir(parents=True)
    (usbdev / "manufacturer").write_text("Sony\n")
    (usbdev / "product").write_text("PS-HX500\n")
    (usbdev / "speed").write_text("12\n")
    sys_sound = tmp_path / "sound" / "card2"
    sys_sound.mkdir(parents=True)
    (sys_sound / "device").symlink_to(usbdev / "1-1:1.0")
    d = capture_details(CaptureDevice(2, "PSHX500", "PS-HX500"), tmp_path / "asound", tmp_path / "sound")
    assert d["manufacturer"] == "Sony" and d["product"] == "PS-HX500" and d["usb_id"] == "054c:0b8c"
    assert d["bits"] == [16, 24] and d["rates"] == [44100, 48000, 96000, 192000] and d["channels"] == [2]
    assert d["usb_speed"] == "USB 1.1 Full Speed"
    m = lookup(d["product"])
    assert m["model"] == "Sony PS-HX500" and any(k == "Antrieb" for k, _ in m["facts"])
    assert lookup("Behringer UFO202") is None
