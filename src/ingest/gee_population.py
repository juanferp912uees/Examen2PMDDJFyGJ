"""Densidad de población por provincia (hab/km²) = WorldPop 2020 (suma por provincia) / área FAO GAUL.

Alternativa abierta al dato del INEC: sirve para la variable `population_density` del ETL.
Salida: data/normalized/poblacion.csv (province, population_density, population, area_km2)
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

import ee

NAMES = {"Santo Domingo de los Tsachilas": "SANTO DOMINGO"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--project", required=True)
    ap.add_argument("--out", type=Path, default=Path("data/normalized/poblacion.csv"))
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    provs = (ee.FeatureCollection("FAO/GAUL/2015/level1")
             .filter(ee.Filter.eq("ADM0_NAME", "Ecuador")).select(["ADM1_NAME"]))
    pop = (ee.ImageCollection("WorldPop/GP/100m/pop").filter(ee.Filter.eq("country", "ECU"))
           .filter(ee.Filter.eq("year", 2020)).mosaic().rename("pop"))
    out = pop.reduceRegions(collection=provs, reducer=ee.Reducer.sum(), scale=100, tileScale=16).getInfo()
    rows = []
    for f in out["features"]:
        name = NAMES.get(f["properties"]["ADM1_NAME"], f["properties"]["ADM1_NAME"]).upper()
        if name == "ZONA NO DELIMITADA":
            continue
        area = ee.Feature(ee.FeatureCollection(provs).filter(ee.Filter.eq("ADM1_NAME", f["properties"]["ADM1_NAME"])).first()).geometry().area(100).divide(1e6).getInfo()
        p = f["properties"].get("sum") or 0
        rows.append({"province": name, "population_density": round(p / area, 3), "population": round(p), "area_km2": round(area, 1)})
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with a.out.open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["province", "population_density", "population", "area_km2"])
        w.writeheader()
        w.writerows(rows)
    print(len(rows), "provincias ->", a.out)
    for r in sorted(rows, key=lambda r: -r["population_density"])[:5]:
        print(r)


if __name__ == "__main__":
    main()
