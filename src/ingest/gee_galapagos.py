"""Relieve SRTM de Galápagos para el mapa 3D, con ajuste afín al recuadro insular del GeoJSON.

Salida: web/data/dem_gal.png (elevación en R*256+G) y web/data/proj_gal.json.
Uso: python -W ignore src/ingest/gee_galapagos.py --project <id>
"""

from __future__ import annotations

import argparse
import io
import json
from pathlib import Path

import ee
import numpy as np
import requests
from PIL import Image

BBOX = (-92.1, -1.55, -88.85, 1.75)
W, H = 1000, 1015


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--project", required=True)
    ap.add_argument("--geojson", type=Path, default=Path("web/data/provincias-ecuador.geojson"))
    ap.add_argument("--out", type=Path, default=Path("web/data"))
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    region = ee.Geometry.Rectangle(list(BBOX), proj="EPSG:4326", geodesic=False)
    srtm = ee.Image("USGS/SRTMGL1_003").select("elevation")
    dem = srtm.reduceResolution(ee.Reducer.mean(), maxPixels=2048).unmask(0).max(0).clamp(0, 6500).round()
    enc = ee.Image.cat([dem.divide(256).floor(), dem.mod(256), ee.Image.constant(0)]).toUint8().rename(["r", "g", "b"])
    url = enc.getThumbURL({"region": region, "dimensions": f"{W}x{H}", "format": "png", "bands": ["r", "g", "b"], "min": 0, "max": 255})
    r = requests.get(url, timeout=300); r.raise_for_status()
    Image.open(io.BytesIO(r.content)).convert("RGB").save(a.out / "dem_gal.png")

    gal = (ee.FeatureCollection("FAO/GAUL/2015/level1").filter(ee.Filter.eq("ADM0_NAME", "Ecuador"))
           .filter(ee.Filter.stringContains("ADM1_NAME", "Galap")))
    ring = gal.geometry().bounds(1).coordinates().getInfo()[0]
    lo0, lo1 = min(p[0] for p in ring), max(p[0] for p in ring)
    la0, la1 = min(p[1] for p in ring), max(p[1] for p in ring)
    geo = json.loads(a.geojson.read_text(encoding="utf-8"))
    f = next(f for f in geo["features"] if (f["properties"].get("name") or "").lower().startswith("galap"))
    xs, ys = [], []
    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for i in c: walk(i)
    walk(f["geometry"]["coordinates"])
    ax = (max(xs) - min(xs)) / (lo1 - lo0); bx = min(xs) - ax * lo0
    ay = (max(ys) - min(ys)) / (la1 - la0); by = min(ys) - ay * la0
    out = {"bbox": BBOX, "size": [W, H], "x_of_lon": [ax, bx], "y_of_lat": [ay, by], "gaul_bounds": [lo0, la0, lo1, la1]}
    (a.out / "proj_gal.json").write_text(json.dumps(out), encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
