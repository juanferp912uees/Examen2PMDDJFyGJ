"""Shared helpers for province names and the public map reference."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path


def province_key(value: str) -> str:
    plain = unicodedata.normalize("NFKD", str(value or ""))
    plain = "".join(char for char in plain if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", "", plain.lower())


def province_points(project_root: Path) -> list[dict[str, object]]:
    """Read representative points from the bundled Natural Earth province map."""
    map_path = project_root / "web" / "data" / "provincias-ecuador.geojson"
    geojson = json.loads(map_path.read_text(encoding="utf-8"))
    rows = []
    for feature in geojson.get("features", []):
        properties = feature.get("properties") or {}
        name = properties.get("name")
        latitude = properties.get("latitude")
        longitude = properties.get("longitude")
        if name is None or latitude is None or longitude is None:
            continue
        rows.append(
            {
                "province": str(name),
                "province_key": province_key(str(name)),
                "latitude": float(latitude),
                "longitude": float(longitude),
            }
        )
    if len(rows) < 20:
        raise ValueError(f"Solo se encontraron {len(rows)} provincias en {map_path}")
    return rows
