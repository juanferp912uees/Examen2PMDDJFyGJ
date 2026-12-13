"""Extrae de las gacetas zoonóticas del MSP el acumulado anual de leptospirosis por provincia.

Cada gaceta trae la tabla `Prov.Domic | SE 1-(n-1) | SE n | Total`. Se toma la columna Total
(acumulado del año hasta la SE n, tal como se reportó ese día) y luego se obtienen los casos
semanales por diferencia entre gacetas consecutivas (ver build_weekly.py).
Salida: data/normalized/lepto_acumulado.csv  (year, epi_week, province, cum_total, source_file, published)
"""

from __future__ import annotations

import argparse
import csv
import re
import subprocess
import unicodedata
from pathlib import Path

PROVS = [
    "AZUAY", "BOLIVAR", "CANAR", "CARCHI", "CHIMBORAZO", "COTOPAXI", "EL ORO", "ESMERALDAS",
    "GALAPAGOS", "GUAYAS", "IMBABURA", "LOJA", "LOS RIOS", "MANABI", "MORONA SANTIAGO", "NAPO",
    "ORELLANA", "PASTAZA", "PICHINCHA", "SANTA ELENA", "SANTO DOMINGO", "SUCUMBIOS",
    "TUNGURAHUA", "ZAMORA CHINCHIPE",
]


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()
    return re.sub(r"[^A-Z ]", " ", s).strip()


def canon(name: str) -> str | None:
    n = re.sub(r"\s+", " ", norm(name))
    if n.startswith("SANTO DOMINGO"):
        return "SANTO DOMINGO"
    if n.startswith("ZAMORA"):
        return "ZAMORA CHINCHIPE"
    for p in PROVS:
        if n == p:
            return p
    return None


def num(tok: str) -> int:
    return int(re.sub(r"[.,]", "", tok))


def text_of(pdf: Path) -> str:
    out = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True).stdout
    return out.decode("utf-8", "ignore") if b"\xc3" in out[:5000] else out.decode("latin1", "ignore")


def parse(pdf: Path, published: str) -> list[dict]:
    t = text_of(pdf)
    pages = [p for p in t.split("\f") if re.search(r"leptospir", p, re.I) and re.search(r"Prov\.?\s*Domic", p, re.I)]
    if not pages:
        return []
    t = pages[0]
    lines = t.splitlines()
    hi = next((i for i, l in enumerate(lines) if re.search(r"Prov\.?\s*Domic", l, re.I)), None)
    if hi is None:
        return []
    hdr = lines[hi]
    # semana actual = último número tras un "SE" del encabezado
    ses = re.findall(r"SE\s*(?:\d+\s*(?:a|-)\s*(?:SE\s*)?)?(\d+)", hdr)
    if not ses:
        return []
    week = int(ses[-1]) if len(ses) == 1 else int(ses[1] if re.search(r"Total", hdr) else ses[-1])
    fm = re.search(r"SE[-_ ]*(?:\d{1,2}[-_ ]+)?(\d{1,2})(?!\d)", pdf.name)
    if fm:  # el nombre del archivo es más fiable que el encabezado (algunos PDF repiten la SE anterior)
        week = int(fm.group(1))
    m = re.search(r"ECUADOR\s*(20\d\d)", t)
    fy = re.search(r"(20\d\d)", pdf.name)
    year = int(m.group(1)) if m else (int(fy.group(1)) if fy else int(published[:4]))
    tot = re.search(r"Total", hdr)
    limit = (tot.end() + 6) if tot else 95
    # posiciones de las columnas «SE 1-(n-1)», «SE n» y «Total» según el encabezado
    starts = [x.start() for x in re.finditer(r"SE|Total", hdr)]
    if len(starts) < 3:
        return []
    c0, c1, c2 = starts[-3:]
    rows = []
    for l in lines[hi + 1 : hi + 40]:
        mm = re.match(r"^\s*([A-Za-zÁÉÍÓÚÑáéíóúñ .]+?)\s{2,}\d", l[: limit + 1])
        if not mm:
            if re.match(r"^\s*Total", l):
                break
            continue
        prov = canon(mm.group(1).rstrip(". "))
        if not prov:
            continue
        cols = {0: 0, 1: 0, 2: 0}
        seen = set()
        for nm in re.finditer(r"\d[\d.,]*", l[mm.end() - 1 : limit + 1]):
            pos = mm.end() - 1 + nm.start()
            k = min((abs(pos - c0), 0), (abs(pos - c1), 1), (abs(pos - c2), 2))[1]
            if k not in seen and abs(pos - (c0, c1, c2)[k]) <= 12:
                cols[k] = num(nm.group(0))
                seen.add(k)
        # casos de la semana = columna «SE n» (vacía = 0), leída por posición dentro del mismo PDF
        rows.append({"year": year, "epi_week": week, "province": prov, "cum_prev": cols[0],
                     "cum_total": cols[2], "cases": cols[1]})
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--raw", type=Path, default=Path("data/raw/msp"))
    ap.add_argument("--out", type=Path, default=Path("data/normalized/lepto_acumulado.csv"))
    a = ap.parse_args()
    man = {r["file"]: r for r in csv.DictReader((a.raw / "manifest_descargas.csv").open(encoding="utf-8-sig"))}
    out, bad = [], []
    for pdf in sorted((a.raw / "leptospirosis").glob("*.pdf")):
        pub = man.get(pdf.name, {}).get("published", "2000-01-01")
        rows = parse(pdf, pub)
        if len(rows) < 10:
            bad.append((pdf.name, len(rows)))
            continue
        for r in rows:
            out.append({**r, "source_file": pdf.name, "published": pub})
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with a.out.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["year", "epi_week", "province", "cum_prev", "cum_total", "cases", "source_file", "published"])
        w.writeheader()
        w.writerows(out)
    files = {(r["year"], r["epi_week"]) for r in out}
    print(f"{len(out)} filas, {len(files)} (año, SE) distintos; {len(bad)} PDF sin tabla válida")
    for y in sorted({y for y, _ in files}):
        print(y, sorted(w for yy, w in files if yy == y))


if __name__ == "__main__":
    main()
