"""Une las fuentes extraídas en los CSV normalizados que consume el ETL de Spark.

casos.csv   : dengue (gráficos de la gaceta ETV) + leptospirosis (tabla «SE n» de las gacetas zoonóticas)
clima.csv   : lluvia CHIRPS zonal (Earth Engine) + temperatura/humedad Open-Meteo (ERA5)
agua.csv    : % de píxeles con agua según Sentinel-1 VH (Earth Engine)
Semana: ISO (lunes-domingo). El MSP usa semana epidemiológica (domingo-sábado): desfase de 1 día, documentado.
"""
from __future__ import annotations

import csv
import glob
from datetime import date
from pathlib import Path

from parse_lepto import canon

N = Path("data/normalized")
R = Path("data/raw")


def rd(path):
    return csv.DictReader(open(path, encoding="utf-8-sig", newline=""))


def wr(path, fields, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(path, len(rows), "filas")


def main() -> None:
    cases = []
    for r in rd(N / "dengue_semanal_graficos.csv"):
        cases.append({k: r[k] for k in ("year", "epi_week", "province", "disease", "cases", "source_cut")})
    best = {}
    for r in rd(N / "lepto_acumulado.csv"):
        k = (r["year"], r["epi_week"], r["province"])
        if k not in best or r["published"] >= best[k]["published"]:
            best[k] = r
    for (y, w, p), r in sorted(best.items()):
        cases.append({"year": y, "epi_week": w, "province": p, "disease": "leptospirosis",
                      "cases": r["cases"], "source_cut": f"{r['published']} ({r['source_file']})"})
    wr(N / "casos.csv", ["year", "epi_week", "province", "disease", "cases", "source_cut"], cases)

    om = {}
    for r in rd(R / "clima_openmeteo_weekly.csv"):
        p = canon(r["province"])
        if p:
            om[(p, int(r["year"]), int(r["epi_week"]))] = r
    clima, agua = [], []
    for f in sorted(glob.glob(str(R / "gee_20*.csv"))):
        for r in rd(f):
            iso = date.fromisoformat(r["week_start"]).isocalendar()
            p = r["province"]
            k = (p, iso[0], iso[1])
            o = om.get(k, {})
            clima.append({"year": iso[0], "epi_week": iso[1], "province": p, "rain_mm": r["rain_mm"],
                          "temp_mean_c": o.get("temp_mean_c", ""), "humidity_mean_pct": o.get("humidity_mean_pct", "")})
            if r["water_area_pct"] != "":
                agua.append({"year": iso[0], "epi_week": iso[1], "province": p, "water_area_pct": r["water_area_pct"]})
    wr(N / "clima.csv", ["year", "epi_week", "province", "rain_mm", "temp_mean_c", "humidity_mean_pct"], clima)
    wr(N / "agua.csv", ["year", "epi_week", "province", "water_area_pct"], agua)


if __name__ == "__main__":
    main()
