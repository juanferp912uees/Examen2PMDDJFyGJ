"""Lluvia CHIRPS y agua superficial Sentinel-1 por provincia y semana (Earth Engine, salida local).

Equivale a gee/export_weekly_features.js pero corre desde Python y guarda un CSV local
(sin pasar por Drive). Límites: FAO GAUL nivel 1 (incluido en Earth Engine).
Semana = ISO (lunes a domingo); se convierte a semana epidemiológica en merge_climate.
Agua = % de píxeles con VH < umbral dB en la mediana semanal (umbral inicial, documentar).
Uso: python src/ingest/gee_weekly.py --project <id> --start 2020-01-01 --end 2026-12-05
"""

from __future__ import annotations

import argparse
import csv
import time
from datetime import date, timedelta
from pathlib import Path

import ee

NAMES = {"Santo Domingo de los Tsachilas": "SANTO DOMINGO"}


def monday_on_or_before(d: date) -> date:
    return d - timedelta(days=d.weekday())


def week_row(provs: ee.FeatureCollection, start: date, vh: float) -> list[dict]:
    s, e = ee.Date(start.isoformat()), ee.Date((start + timedelta(days=7)).isoformat())
    rain = (ee.ImageCollection("UCSB-CHG/CHIRPS/DAILY").filterDate(s, e)
            .select("precipitation").sum().rename("rain_mm"))
    radar = (ee.ImageCollection("COPERNICUS/S1_GRD").filterBounds(provs).filterDate(s, e)
             .filter(ee.Filter.eq("instrumentMode", "IW"))
             .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VH"))
             .select("VH"))
    water = radar.median().lt(vh).rename("water")
    img = rain.addBands(water)
    out = img.reduceRegions(
        collection=provs,
        reducer=ee.Reducer.mean(),
        scale=1000,  # 1 km: suficiente para % por provincia y mucho más rápido que 30 m
        tileScale=4,
    )
    feats = out.getInfo()["features"]
    n = radar.size().getInfo()
    rows = []
    for f in feats:
        p = f["properties"]
        name = NAMES.get(p["ADM1_NAME"], p["ADM1_NAME"]).upper()
        if name == "ZONA NO DELIMITADA":
            continue
        w = p.get("water")
        rows.append({
            "week_start": start.isoformat(),
            "province": name,
            "rain_mm": round(p["rain_mm"], 2) if p.get("rain_mm") is not None else "",
            "water_area_pct": round(w * 100, 3) if (w is not None and n > 0) else "",
            "sentinel1_images": n,
        })
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--project", required=True)
    ap.add_argument("--start", default="2020-01-01")
    ap.add_argument("--end", default="2026-12-05")
    ap.add_argument("--vh", type=float, default=-22.0)
    ap.add_argument("--out", type=Path, default=Path("data/raw/gee_weekly.csv"))
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    provs = (ee.FeatureCollection("FAO/GAUL/2015/level1")
             .filter(ee.Filter.eq("ADM0_NAME", "Ecuador")).select(["ADM1_NAME"]))
    a.out.parent.mkdir(parents=True, exist_ok=True)
    done: set[str] = set()
    if a.out.exists():
        done = {r["week_start"] for r in csv.DictReader(a.out.open(encoding="utf-8-sig"))}
    fields = ["week_start", "province", "rain_mm", "water_area_pct", "sentinel1_images"]
    new = not a.out.exists()
    d, end = monday_on_or_before(date.fromisoformat(a.start)), date.fromisoformat(a.end)
    with a.out.open("a", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        if new:
            w.writeheader()
        while d <= end:
            if d.isoformat() not in done:
                for attempt in range(4):
                    try:
                        w.writerows(week_row(provs, d, a.vh))
                        f.flush()
                        break
                    except Exception as exc:  # noqa: BLE001
                        if attempt == 3:
                            print("ERR", d, exc)
                        time.sleep(5 * (attempt + 1))
                print("OK", d, flush=True)
            d += timedelta(days=7)


if __name__ == "__main__":
    main()
