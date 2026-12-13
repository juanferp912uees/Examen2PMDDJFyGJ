"""Digitaliza los gráficos «Casos de dengue en <provincia>, histórico 2021-2026 por semana» de una gaceta ETV.

Cada gráfico es vectorial: una curva por año con un punto por semana epidemiológica. La altura del punto se
convierte en casos con una escala por gráfico, calibrada de dos formas independientes:
  1) etiquetas numéricas impresas sobre los puntos (mediana de (cero - y) / valor);
  2) total acumulado 2026 de la tabla por provincia de la misma gaceta (validación).
Salida: data/normalized/dengue_semanal_graficos.csv  (year, epi_week, province, disease, cases, source_cut)
"""

from __future__ import annotations

import argparse
import csv
import re
import statistics
from pathlib import Path

import pdfplumber

from parse_dengue import parse as parse_table
from parse_lepto import canon


GLOBAL_CMAP: dict = {}


def is_color(c) -> bool:
    return isinstance(c, (tuple, list)) and len(c) == 3 and not all(v == 0 for v in c)


def key(c) -> tuple:
    return tuple(round(v, 3) for v in c)


def charts(page) -> list[tuple[str, float, float, float, float]]:
    """(provincia, x0, x1, top, bottom) de cada gráfico; hay filas con dos gráficos lado a lado."""
    words = page.extract_words()
    heads = []
    for i in range(len(words) - 3):
        if [w["text"] for w in words[i:i + 4]] == ["Casos", "de", "dengue", "en"]:
            toks = []
            for w in words[i + 4:i + 14]:
                t = w["text"]
                if t.startswith("hist") or t == "y":
                    break
                toks.append(t.rstrip(","))
                if t.endswith(","):
                    break
            name = canon(" ".join(toks).strip())
            if name:
                heads.append({"name": name, "x": words[i]["x0"], "top": words[i]["top"]})
    out = []
    for h in heads:
        below = [o for o in heads if abs(o["x"] - h["x"]) < 120 and o["top"] > h["top"] + 20]
        bottom = min((o["top"] for o in below), default=page.height)
        right = [o for o in heads if abs(o["top"] - h["top"]) < 10 and o["x"] > h["x"] + 120]
        x1 = min((o["x"] for o in right), default=page.width) - 5
        out.append((h["name"], max(0.0, h["x"] - 10), x1, h["top"], bottom))
    return out


def week_axis(words) -> tuple[float, float] | None:
    """x del punto de la semana 1 y separación entre semanas, desde la fila de números del eje."""
    rows = {}
    for w in words:
        if w["text"].isdigit():
            rows.setdefault(round(w["top"]), []).append((w["x0"] + w["x1"]) / 2)
    best = max(rows.values(), key=len, default=[])
    if len(best) < 15:
        return None
    best = sorted(best)
    diffs = sorted(b - a for a, b in zip(best, best[1:]))
    d = diffs[len(diffs) // 2]
    return best[0], (d / 2 if len(best) <= 31 else d)  # ≤31 rótulos = el eje rotula una semana de cada dos


def digitize(page, name, x0, x1, top, bottom, total_2026):
    c = page.crop((x0, top - 1, x1, bottom - 1))
    words = c.extract_words()
    years = [w for w in words if re.fullmatch(r"20\d\d", w["text"])]
    swatches = [r for r in c.rects if r["x1"] - r["x0"] < 15 and is_color(r.get("non_stroking_color"))]
    cmap = {}
    for s in swatches:
        cand = [w for w in years if abs(w["top"] - s["top"]) < 6 and w["x0"] >= s["x1"] - 1]
        if cand:
            cmap[key(s["non_stroking_color"])] = int(min(cand, key=lambda w: w["x0"] - s["x1"])["text"])
    if len(cmap) >= 6:
        GLOBAL_CMAP.update(cmap)
    elif GLOBAL_CMAP:
        cmap = dict(GLOBAL_CMAP)  # los colores por año son los mismos en todos los gráficos de la gaceta
    ax = week_axis(words)
    if not ax or len(cmap) < 3:
        return None
    wx1, dx = ax
    pts_by_year: dict[int, list[tuple[float, float]]] = {y: [] for y in cmap.values()}
    for cv in c.curves + c.lines:
        col = cv.get("stroking_color")
        if is_color(col) and key(col) in cmap and len(cv["pts"]) >= 2:
            pts_by_year[cmap[key(col)]].extend(cv["pts"])
    allp = [p for pts in pts_by_year.values() for p in pts]
    if not allp:
        return None
    max_y = max(p[1] for p in allp)
    hl = sorted(l["top"] for l in c.lines if abs(l["top"] - l["bottom"]) < 0.5 and l["x1"] - l["x0"] > 200)
    y0 = next((t for t in hl if t >= max_y - 0.05), max_y)
    ks = []
    for w in words:
        if not (w["text"].isdigit() and int(w["text"]) >= 10 and w["top"] < y0 - 3):
            continue
        xc, val = (w["x0"] + w["x1"]) / 2, int(w["text"])
        best = None
        for px, py in allp:
            d = py - w["bottom"]
            if abs(px - xc) <= 5 and -3 <= d <= 9 and (best is None or abs(d) < best[0]):
                best = (abs(d), py)
        if best and y0 - best[1] > 1:
            ks.append((y0 - best[1]) / val)
    k_lab = statistics.median(ks) if len(ks) >= 3 else None
    series = {}
    for yr, pts in pts_by_year.items():
        wk = {}
        for px, py in pts:
            wnum = round((px - wx1) / dx) + 1
            if 1 <= wnum <= 53:
                wk[wnum] = y0 - py  # altura sobre el cero (en puntos del PDF)
        series[yr] = wk
    s26 = sum(series.get(2026, {}).values())
    k_tot = s26 / total_2026 if total_2026 else None
    return {"series": series, "k_lab": k_lab, "k_tot": k_tot, "n_lab": len(ks)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--cut", default="")
    ap.add_argument("--out", type=Path, default=Path("data/normalized/dengue_semanal_graficos.csv"))
    ap.add_argument("--check", action="store_true", help="solo imprime la validación por provincia")
    a = ap.parse_args()
    totals = {r["province"]: r["cum_total"] for r in parse_table(a.pdf)}
    rows = []
    with pdfplumber.open(a.pdf) as pdf:
        for page in pdf.pages:
            for name, x0, x1, top, bottom in charts(page):
                d = digitize(page, name, x0, x1, top, bottom, totals.get(name))
                if not d:
                    print("SIN GRÁFICO", name)
                    continue
                k = d["k_tot"] or d["k_lab"]
                ratio = (d["k_lab"] / d["k_tot"]) if d["k_lab"] and d["k_tot"] else None
                print(f"{name:18s} k_lab={d['k_lab'] and round(d['k_lab'],4)} k_tot={d['k_tot'] and round(d['k_tot'],4)} "
                      f"ratio={ratio and round(ratio,3)} etiquetas={d['n_lab']} años={sorted(d['series'])}")
                if not k:
                    continue
                last26 = max(d["series"].get(2026, {}) or [0])
                empty = [y for y in range(2021, 2026) if not d["series"].get(y)]
                if len(empty) >= 3:  # curvas con color distinto al de la leyenda: no se inventan ceros
                    print("  aviso: años sin curva legible, se descartan:", empty)
                    d["series"] = {y: w for y, w in d["series"].items() if y not in empty}
                for yr, wk in d["series"].items():
                    top_week = last26 if yr == 2026 else 52
                    for wnum in range(1, top_week + 1):
                        rows.append({"year": yr, "epi_week": wnum, "province": name, "disease": "dengue",
                                     "cases": max(0, round(wk.get(wnum, 0) / k)), "source_cut": a.cut})
    if not a.check:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        with a.out.open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["year", "epi_week", "province", "disease", "cases", "source_cut"])
            w.writeheader()
            w.writerows(rows)
        print(len(rows), "filas ->", a.out)


if __name__ == "__main__":
    main()
