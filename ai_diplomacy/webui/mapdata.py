"""Static map metadata for the web client.

Everything the browser needs to draw and interact with the standard map is
derived here once, server-side, from the engine's own sources of truth:

- ``diplomacy/maps/svg/standard.svg`` — the board artwork; its ``jdipNS``
  metadata block carries per-province unit placement coordinates.
- ``diplomacy.engine.map.Map`` — province types, adjacency, supply centres,
  home centres.
- ``diplomacy/maps/standard_coords.json`` — clean display names.

The client never re-implements rules; it only renders what this module and
the live game feed it.
"""

from __future__ import annotations

import functools
import json
import os
import re
from typing import Dict

from diplomacy.engine.map import Map

_PROVINCE_BLOCK_RE = re.compile(
    r'<jdipNS:PROVINCE\s+name="(?P<name>[^"]+)"\s*>(?P<body>.*?)</jdipNS:PROVINCE>',
    re.DOTALL,
)
_UNIT_RE = re.compile(r'<jdipNS:UNIT\s+x="(?P<x>[\d.]+)"\s+y="(?P<y>[\d.]+)"')
_DISLODGED_RE = re.compile(r'<jdipNS:DISLODGED_UNIT\s+x="(?P<x>[\d.]+)"\s+y="(?P<y>[\d.]+)"')
_VIEWBOX_RE = re.compile(r'viewBox="([\d.\s-]+)"')


def standard_map() -> Map:
    return Map("standard")


def svg_path() -> str:
    return standard_map().svg_path


def _display_names() -> Dict[str, str]:
    """Province abbreviation -> pretty display name."""
    names: Dict[str, str] = {}

    coords_file = os.path.join(os.path.dirname(svg_path()), "..", "standard_coords.json")
    try:
        with open(os.path.normpath(coords_file), "r", encoding="utf-8") as handle:
            data = json.load(handle)
        for abbr, info in (data.get("provinces") or {}).items():
            name = (info or {}).get("name")
            if name:
                names[abbr.upper()] = str(name)
    except (OSError, ValueError):
        pass

    # Fall back to the engine's alias table for anything missing.
    game_map = standard_map()
    for full_name, abbr in game_map.loc_name.items():
        key = abbr.upper()
        if key not in names and re.fullmatch(r"[A-Z .'-]+", full_name or ""):
            names[key] = " ".join(part.capitalize() for part in full_name.split())
    return names


@functools.lru_cache(maxsize=1)
def get_map_meta() -> dict:
    """Build the full map metadata payload (cached)."""
    game_map = standard_map()

    with open(svg_path(), "r", encoding="utf-8") as handle:
        svg_text = handle.read()

    coords: Dict[str, dict] = {}
    for block in _PROVINCE_BLOCK_RE.finditer(svg_text):
        name = block.group("name").upper()
        body = block.group("body")
        entry: Dict[str, list] = {}
        unit = _UNIT_RE.search(body)
        if unit:
            entry["unit"] = [float(unit.group("x")), float(unit.group("y"))]
        dislodged = _DISLODGED_RE.search(body)
        if dislodged:
            entry["dislodged"] = [float(dislodged.group("x")), float(dislodged.group("y"))]
        if entry:
            coords[name] = entry

    viewbox = [0.0, 0.0, 1835.0, 1360.0]
    viewbox_match = _VIEWBOX_RE.search(svg_text)
    if viewbox_match:
        parts = viewbox_match.group(1).split()
        if len(parts) == 4:
            viewbox = [float(value) for value in parts]

    display_names = _display_names()

    provinces: Dict[str, dict] = {}
    for loc in game_map.locs:
        upper = loc.upper()
        base = upper.split("/")[0]
        provinces[upper] = {
            "name": display_names.get(upper, display_names.get(base, upper.title())),
            "type": game_map.area_type(upper) or "LAND",
            "is_supply_center": base in game_map.scs,
            "coords": coords.get(upper) or coords.get(base) or {},
            "adjacent": sorted({adj.upper() for adj in game_map.abut_list(upper, incl_no_coast=True)}),
        }

    return {
        "map_name": "standard",
        "viewbox": viewbox,
        "powers": list(game_map.powers),
        "victory_centers": (game_map.victory or [18])[0],
        "supply_centers": sorted(game_map.scs),
        "home_centers": {power: sorted(homes) for power, homes in game_map.homes.items() if power != "UNOWNED"},
        "provinces": provinces,
    }
