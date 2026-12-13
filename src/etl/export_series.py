"""Exporta la serie semanal real (casos de dengue y lepto + lluvia) por provincia para el gráfico del dashboard.

Lee data/normalized/{casos,clima}.csv y escribe web/data/series.json:
{ "AZUAY": [{"label": "SE 20", "rain_mm": 31.2, "dengue_cases": 12, "leptospirosis_cases": 3}, ...], "ECUADOR": [...] }
Uso (desde la raíz del repo): python src/etl/export_series.py --weeks 26
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--casos", type=Path, default=Path("data/normalized/casos.csv"))
    ap.add_argument("--clima", type=Path, default=Path("data/normalized/clima.csv"))
    ap.add_argument("--out", type=Path, default=Path("web/data/series.json"))
    ap.add_argument("--weeks", type=int, default=26)
    a = ap.parse_args()

    casos = pd.read_csv(a.casos, encoding="utf-8-sig")
    clima = pd.read_csv(a.clima, encoding="utf-8-sig")
    wide = casos.pivot_table(index=["year", "epi_week", "province"], columns="disease",
                             values="cases", aggfunc="sum").reset_index()
    for c in ("dengue", "leptospirosis"):
        if c not in wide:
            wide[c] = None
    df = wide.merge(clima[["year", "epi_week", "province", "rain_mm"]], on=["year", "epi_week", "province"], how="left")

    d = df.dropna(subset=["dengue"])
    ymax = int(d["year"].max())
    wmax = int(d[d["year"] == ymax].groupby("province")["epi_week"].max().median())  # corte de la gaceta de dengue
    df = df[(df["year"] < ymax) | ((df["year"] == ymax) & (df["epi_week"] <= wmax))]

    nacional = df.groupby(["year", "epi_week"], as_index=False).agg(
        dengue=("dengue", "sum"), leptospirosis=("leptospirosis", "sum"), rain_mm=("rain_mm", "mean"))
    nacional["province"] = "ECUADOR"
    df = pd.concat([df, nacional], ignore_index=True)

    out = {}
    for prov, g in df.groupby("province"):
        g = g.sort_values(["year", "epi_week"]).tail(a.weeks)
        out[prov] = [
            {"label": f"SE {int(r.epi_week)}", "year": int(r.year),
             "rain_mm": None if pd.isna(r.rain_mm) else round(float(r.rain_mm), 1),
             "dengue_cases": None if pd.isna(r.dengue) else int(r.dengue),
             "leptospirosis_cases": None if pd.isna(r.leptospirosis) else int(r.leptospirosis)}
            for r in g.itertuples()
        ]
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(len(out), "series ->", a.out)


if __name__ == "__main__":
    main()
