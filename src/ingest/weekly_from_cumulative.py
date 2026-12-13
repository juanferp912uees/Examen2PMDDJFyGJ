"""Convierte acumulados anuales por provincia (gacetas MSP) en casos semanales.

Entrada : data/normalized/<enfermedad>_acumulado.csv  (year, epi_week, province, cum_total, published, ...)
Salida  : data/normalized/<enfermedad>_semanal.csv    (year, epi_week, province, cases, method)

Reglas (se documentan en el informe):
- Si hay varias gacetas para el mismo (año, SE) se usa la publicada más tarde.
- cases(SE) = acumulado(SE) - acumulado(SE anterior disponible).
- Si faltan gacetas intermedias, la diferencia se reparte en partes iguales entre las semanas
  faltantes (method = "interpolado"); las semanas con gaceta propia son method = "diferencia".
- Si el acumulado baja (revisión del MSP) el caso semanal se fija en 0 (method = "revision").
- Las semanas anteriores a la primera gaceta del año no se rellenan (quedan vacías).
"""

from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--disease", default="lepto")
    ap.add_argument("--dir", type=Path, default=Path("data/normalized"))
    a = ap.parse_args()
    src = a.dir / f"{a.disease}_acumulado.csv"
    best: dict[tuple, dict] = {}
    for r in csv.DictReader(src.open(encoding="utf-8-sig")):
        k = (int(r["year"]), int(r["epi_week"]), r["province"])
        if k not in best or r["published"] >= best[k]["published"]:
            best[k] = r
    series: dict[tuple, dict[int, int]] = defaultdict(dict)
    for (y, w, p), r in best.items():
        series[(y, p)][w] = int(r["cum_total"])
    out = []
    for (y, p), s in sorted(series.items()):
        weeks = sorted(s)
        for prev, cur in zip(weeks, weeks[1:]):
            delta = s[cur] - s[prev]
            gap = cur - prev
            if delta < 0:
                for w in range(prev + 1, cur + 1):
                    out.append((y, w, p, 0, "revision"))
            elif gap == 1:
                out.append((y, cur, p, delta, "diferencia"))
            else:
                base, rest = divmod(delta, gap)
                for i, w in enumerate(range(prev + 1, cur + 1)):
                    out.append((y, w, p, base + (1 if i < rest else 0), "interpolado"))
    dest = a.dir / f"{a.disease}_semanal.csv"
    with dest.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["year", "epi_week", "province", "cases", "method"])
        w.writerows(out)
    by_year = defaultdict(lambda: [0, 0])
    for y, wk, p, c, m in out:
        by_year[y][0] += 1
        by_year[y][1] += m == "diferencia"
    for y in sorted(by_year):
        print(y, f"{by_year[y][0]} filas provincia-semana, {by_year[y][1]} con gaceta propia")
    print(f"Guardado {dest}")


if __name__ == "__main__":
    main()
