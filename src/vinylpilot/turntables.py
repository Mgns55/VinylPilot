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
    },
]


def lookup(*names: str) -> dict[str, Any] | None:
    for model in MODELS:
        if any(n and re.search(model["match"], n, re.I) for n in names):
            return {k: v for k, v in model.items() if k != "match"}
    return None
