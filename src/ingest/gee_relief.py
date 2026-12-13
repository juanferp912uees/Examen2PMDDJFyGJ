"""Relieve (SRTM) y máscara de agua Sentinel-1 de Ecuador continental como imágenes para el mapa 3D.

dem.png   : elevación en metros codificada en R (byte alto) y G (byte bajo).
water.png : fracción de agua (VH < umbral dB) en la mediana de las últimas semanas, 0-255 en R.
proj.json : bbox lon/lat de las imágenes y ajuste afín lon/lat -> coordenadas del GeoJSON del dashboard.
Uso: python -W ignore src/ingest/gee_relief.py --project <id> --start 2026-09-14 --end 2026-11-09
"""

from __future__ import annotations

import argparse
import io
import json
import re
import unicodedata
from pathlib import Path

import ee
import numpy as np
import requests
from PIL import Image

BBOX = (-81.25, -5.1, -74.9, 1.55)  # lon0, lat0, lon1, lat1
W, H = 1100, 1150


def key(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in s if not unicodedata.combining(c)).lower())


def fetch(img: ee.Image, region, bands, name: str, out: Path) -> Image.Image:
    url = img.getThumbURL({"region": region, "dimensions": f"{W}x{H}", "format": "png",
                           "bands": bands, "min": 0, "max": 255})
    r = requests.get(url, timeout=300)
    if r.status_code != 200:
        print(r.text[:600])
    r.raise_for_status()
    im = Image.open(io.BytesIO(r.content)).convert("RGB")
    im.save(out / name)
    print(name, im.size)
    return im


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--project", required=True)
    ap.add_argument("--start", default="2026-11-02")
    ap.add_argument("--end", default="2026-11-16")
    ap.add_argument("--vh", type=float, default=-22.0)
    ap.add_argument("--geojson", type=Path, default=Path("web/data/provincias-ecuador.geojson"))
    ap.add_argument("--out", type=Path, default=Path("web/data"))
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    region = ee.Geometry.Rectangle(list(BBOX), proj="EPSG:4326", geodesic=False)

    srtm = ee.Image("USGS/SRTMGL1_003").select("elevation")
    dem = srtm.reduceResolution(ee.Reducer.mean(), maxPixels=2048).unmask(0).max(0).clamp(0, 6500).round()  # promedio: evita picos de muestreo
    enc = ee.Image.cat([dem.divide(256).floor(), dem.mod(256), ee.Image.constant(0)]).toUint8().rename(["r", "g", "b"])
    fetch(enc, region, ["r", "g", "b"], "dem.png", a.out)

    radar = (ee.ImageCollection("COPERNICUS/S1_GRD").filterBounds(region).filterDate(a.start, a.end)
             .filter(ee.Filter.eq("instrumentMode", "IW"))
             .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VH")).select("VH"))
    print("imágenes Sentinel-1:", radar.size().getInfo())
    wm = radar.median().lt(a.vh).selfMask().unmask(0).toFloat()
    wenc = wm.multiply(255).round().toUint8().rename("r")
    wimg = ee.Image.cat([wenc, wenc, wenc]).rename(["r", "g", "b"])
    # por teselas: Earth Engine rechaza el cálculo de todo el país de una vez
    NX, NY = 4, 4
    full = Image.new("RGB", (W, H))
    lon0, lat0, lon1, lat1 = BBOX
    for i in range(NX):
        for j in range(NY):
            x0, x1 = i * W // NX, (i + 1) * W // NX
            y0, y1 = j * H // NY, (j + 1) * H // NY
            reg = ee.Geometry.Rectangle([lon0 + (lon1 - lon0) * x0 / W, lat1 - (lat1 - lat0) * y1 / H,
                                         lon0 + (lon1 - lon0) * x1 / W, lat1 - (lat1 - lat0) * y0 / H],
                                        proj="EPSG:4326", geodesic=False)
            for attempt in range(4):
                try:
                    url = wimg.getThumbURL({"region": reg, "dimensions": f"{x1 - x0}x{y1 - y0}", "format": "png",
                                            "bands": ["r", "g", "b"], "min": 0, "max": 255})
                    r = requests.get(url, timeout=300)
                    r.raise_for_status()
                    full.paste(Image.open(io.BytesIO(r.content)).convert("RGB"), (x0, y0))
                    break
                except Exception as exc:  # noqa: BLE001
                    print("reintento tesela", i, j, str(exc)[:80])
            print("tesela", i, j, flush=True)
    full.save(a.out / "water.png")

    # ajuste afín lon/lat -> x,y del GeoJSON con los límites de cada provincia (GAUL vs GeoJSON)
    gaul = ee.FeatureCollection("FAO/GAUL/2015/level1").filter(ee.Filter.eq("ADM0_NAME", "Ecuador"))
    gb = {}
    for f in gaul.map(lambda f: f.set("bb", f.geometry().bounds(1).coordinates())).getInfo()["features"]:
        ring = f["properties"]["bb"][0]
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        gb[key(f["properties"]["ADM1_NAME"])] = (min(xs), max(xs), min(ys), max(ys))
    geo = json.loads(a.geojson.read_text(encoding="utf-8"))
    lons, xs_obs, lats, ys_obs = [], [], [], []
    for f in geo["features"]:
        n = f["properties"].get("name")
        if not n or not f["geometry"]["type"].endswith("Polygon"):
            continue
        k = key(n).replace("caar", "canar")
        k = "santodomingodelostsachilas" if k.startswith("santodomingo") else k
        k2 = next((g for g in gb if g == k or g.startswith(k[:8])), None)
        if not k2 or k.startswith("galapagos"):
            continue
        xs, ys = [], []
        def walk2(c):
            if isinstance(c[0], (int, float)):
                xs.append(c[0]); ys.append(c[1])
            else:
                for i in c: walk2(i)
        walk2(f["geometry"]["coordinates"])
        lo0, lo1, la0, la1 = gb[k2]
        for lon, x in ((lo0, min(xs)), (lo1, max(xs))):
            lons.append(lon); xs_obs.append(x)
        for lat, y in ((la0, min(ys)), (la1, max(ys))):
            lats.append(lat); ys_obs.append(y)
    sx = np.polyfit(lons, xs_obs, 1); sy = np.polyfit(lats, ys_obs, 1)
    out = {"bbox": BBOX, "size": [W, H], "x_of_lon": sx.tolist(), "y_of_lat": sy.tolist(),
           "vh": a.vh, "start": a.start, "end": a.end,
           "x_resid_rms": float(np.sqrt(((np.polyval(sx, lons) - xs_obs) ** 2).mean())),
           "y_resid_rms": float(np.sqrt(((np.polyval(sy, lats) - ys_obs) ** 2).mean()))}
    (a.out / "proj.json").write_text(json.dumps(out), encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
