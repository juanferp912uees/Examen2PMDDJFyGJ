"""Une casos, lluvia, agua Sentinel-1 y riesgo del modelo en web/data/weekly.json para el dashboard 3D.

Salida: {"weeks": [{"year":2026,"week":44,"label":"SE 44 · 2026"}, ...],
         "provinces": {"AZUAY": {"dengue":[...], "leptospirosis":[...], "rain":[...], "water":[...],
                                 "risk_dengue":[...], "risk_leptospirosis":[...]}}, "water_p95": x, "cut": "..."}
Uso (raíz del repo): python src/etl/export_weekly.py --weeks 52
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--weeks", type=int, default=52)
    ap.add_argument("--risk", type=Path, default=Path("data/output/risk_history.json"))
    ap.add_argument("--out", type=Path, default=Path("web/data/weekly.json"))
    a = ap.parse_args()
    n = Path("data/normalized")
    casos = pd.read_csv(n / "casos.csv", encoding="utf-8-sig")
    clima = pd.read_csv(n / "clima.csv", encoding="utf-8-sig")
    agua = pd.read_csv(n / "agua.csv", encoding="utf-8-sig")
    dengue = casos[casos.disease == "dengue"]
    ymax = int(dengue.year.max())
    wmax = int(dengue[dengue.year == ymax].groupby("province").epi_week.max().median())
    grid = (clima[["year", "epi_week"]].drop_duplicates())
    grid = grid[(grid.year < ymax) | ((grid.year == ymax) & (grid.epi_week <= wmax))]
    grid = grid.sort_values(["year", "epi_week"]).tail(a.weeks).reset_index(drop=True)
    keys = list(zip(grid.year, grid.epi_week))
    risk = json.loads(a.risk.read_text(encoding="utf-8")) if a.risk.exists() else {}

    def series(df, col, prov):
        s = df[df.province == prov].set_index(["year", "epi_week"])[col]
        s = s[~s.index.duplicated()]
        return [None if (k not in s.index or pd.isna(s[k])) else round(float(s[k]), 2) for k in keys]

    provs = sorted(set(clima.province) | set(casos.province))
    out = {}
    for p in provs:
        o = {"dengue": series(dengue, "cases", p),
             "leptospirosis": series(casos[casos.disease == "leptospirosis"], "cases", p),
             "rain": series(clima, "rain_mm", p), "water": series(agua, "water_area_pct", p)}
        for d in ("dengue", "leptospirosis"):
            r = risk.get(f"{d}|{p}", {})
            o[f"risk_{d}"] = [r.get(f"{y}-{w}", [None])[0] for y, w in keys]
        out[p] = o
    water = agua.water_area_pct.dropna()
    payload = {"weeks": [{"year": int(y), "week": int(w), "label": f"SE {int(w)} · {int(y)}"} for y, w in keys],
               "provinces": out, "water_p95": round(float(water.quantile(0.95)), 3),
               "rain_p95": round(float(clima.rain_mm.quantile(0.95)), 1),
               "cut": "2026-11-18 (gaceta ETV 45, SE 44)"}
    a.out.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(len(out), "provincias,", len(keys), "semanas ->", a.out)


if __name__ == "__main__":
    main()
