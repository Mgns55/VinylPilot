"""Facts about known turntables, shown in the web interface (System).

Matched against the USB card / product name. Values are the manufacturer's published
specifications and established reviews; add more models here.
"""

from __future__ import annotations

import re
from typing import Any

MODELS: list[dict[str, Any]] = [
    {
        "match": r"PS-?HX500",
        "model": "Sony PS-HX500",
        "tagline": "Plattenspieler mit Hi-Res-Aufnahme",
        "facts": [
            ("Erschienen", "2016"),
            ("Antrieb", "Riemenantrieb, vollmanuell"),
            ("Geschwindigkeiten", "33⅓ und 45 U/min, elektronisch umschaltbar"),
            ("Gleichlauf", "unter 0,25 % (Wow & Flutter)"),
            ("Drehzahlabweichung", "±1,5 %"),
            ("Plattenteller", "Aluminium-Druckguss mit dicker Gummimatte"),
            ("Tonarm", "gerade, integrierte Headshell (nicht abnehmbar), Standard-Halbzoll-Befestigung"),
            ("Tonabnehmer", "Moving Magnet (MM), Auflagekraft 3,0 g"),
            ("Rauschabstand", "über 50 dB (mit mitgeliefertem Tonabnehmer)"),
            ("Ausgänge", "Cinch (Phono oder Line, Phono-Vorverstärker eingebaut), USB Typ B"),
            ("A/D-Wandler", "PCM bis 192 kHz / 24 Bit, DSD 2,8 und 5,6 MHz (DSD nur mit Sonys Software)"),
            ("Zarge", "schwere MDF-Zarge gegen Resonanzen"),
            ("Maße / Gewicht", "ca. 43 × 10 × 37 cm (B × H × T), 5,4 kg"),
        ],
        "tips": [
            "VinylPilot nimmt mit 48 kHz / 16 Bit auf – dieselbe Qualität, die Music Assistant streamt.",
            "Der Antriebsriemen ist ein Verschleißteil; leiert er aus, steigen die Gleichlaufschwankungen.",
            "Für Line- statt Phono-Ausgang gibt es auf der Rückseite einen Umschalter (für den USB-Betrieb egal).",
        ],
        "en": {
            "tagline": "Turntable with hi-res recording",
            "facts": [
                ("Released", "2016"),
                ("Drive", "belt drive, fully manual"),
                ("Speeds", "33⅓ and 45 rpm, switched electronically"),
                ("Wow & flutter", "below 0.25 %"),
                ("Speed deviation", "±1.5 %"),
                ("Platter", "die-cast aluminium with a thick rubber mat"),
                ("Tonearm", "straight, integrated headshell (not removable), standard half-inch mount"),
                ("Cartridge", "moving magnet (MM), tracking force 3.0 g"),
                ("Signal-to-noise", "over 50 dB (with the supplied cartridge)"),
                ("Outputs", "RCA (phono or line, phono preamp built in), USB type B"),
                ("A/D converter", "PCM up to 192 kHz / 24 bit, DSD 2.8 and 5.6 MHz (DSD only with Sony's software)"),
                ("Plinth", "heavy MDF plinth against resonance"),
                ("Size / weight", "approx. 43 × 10 × 37 cm (W × H × D), 5.4 kg"),
            ],
            "tips": [
                "VinylPilot records at 48 kHz / 16 bit – the same quality Music Assistant streams.",
                "The drive belt wears out; once it stretches, wow and flutter increase.",
                "A switch on the back selects line instead of phono output (irrelevant for USB).",
            ],
        },
    },
]


def lookup(*names: str) -> dict[str, Any] | None:
    for model in MODELS:
        if any(n and re.search(model["match"], n, re.I) for n in names):
            return {k: v for k, v in model.items() if k != "match"}
    return None
