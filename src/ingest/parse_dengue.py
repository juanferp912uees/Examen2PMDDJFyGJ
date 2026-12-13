"""Extrae de las gacetas de vectores (ETV/dengue) del MSP los casos de dengue por provincia y semana.

La tabla por provincia trae `PROVINCIA | tasas SE 1-(n-1) | casos SE 1-(n-1) | tasas SE n | casos SE n | tasa total | total`.
Cada celda de casos agrupa tres cifras (dengue sin signos de alarma, con signos de alarma, grave).
Casos de la semana = suma de las cifras enteras de la celda «SE n» (antepenúltima celda de la fila).
El acumulado (última celda) se guarda para validar: acumulado previo + semana = total.
Salida: data/normalized/dengue_semanal_gacetas.csv
"""

from __future__ import annotations

import argparse
import csv
import re
from pathlib import Path

import pdfplumber

from parse_lepto import canon  # noqa: E402  (mismas provincias canónicas)


def ints(cell: str | None) -> list[int]:
    """Cifras enteras de una celda (descarta tasas con coma decimal)."""
    out = []
    for tok in (cell or "").replace("\n", " ").split():
        if "," in tok:
            continue
        t = tok.replace(".", "")
        if t.isdigit():
            out.append(int(t))
    return out


def parse(pdf_path: Path) -> list[dict]:
    rows = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            txt = (page.extract_text() or "").upper()
            if "PROVINCIA" not in txt or "MANAB" not in txt:
                continue
            for tb in page.extract_tables():
                for r in tb:
                    if not r or not r[0]:
                        continue
                    prov = canon(r[0].replace("\n", " "))
                    cells = list(r[1:])
                    while cells and not (cells[-1] or "").strip():
                        cells.pop()  # quita celdas vacías al final
                    if not prov or len(cells) != 6:  # tasas/casos SE 1-(n-1), tasas/casos SE n, tasa total, total
                        continue
                    wk, total = ints(cells[-3]), ints(cells[-1])
                    prev = ints(cells[1])
                    if len(wk) < 1 or not total:
                        continue
                    rows.append({"province": prov, "cases": sum(wk), "cum_prev": sum(prev), "cum_total": total[-1]})
            if rows:
                break
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pdf", nargs="+", type=Path)
    a = ap.parse_args()
    for p in a.pdf:
        r = parse(p)
        print(p.name, len(r), sum(x["cases"] for x in r), sorted(r, key=lambda x: -x["cases"])[:3])


if __name__ == "__main__":
    main()
