"""Descarga las gacetas PDF del MSP (dengue y leptospirosis) usando la API de medios de WordPress.

Guarda los PDF en data/raw/msp/<dengue|leptospirosis|otros>/ y un manifiesto
(data/raw/msp/manifest_descargas.csv) con URL, fecha de publicación y fecha de descarga
(la fecha de corte de los datos debe documentarse en el informe).
Solo usa la biblioteca estándar.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

API = "https://www.salud.gob.ec/wp-json/wp/v2/media"
TERMS = [
    "Gaceta", "ETV", "Dengue", "Vectores", "Vectoriales", "Zoo", "Zoonotica",
    "Leptospira", "Leptospirosis", "DNVE", "Arbovirosis",
]
UA = {"User-Agent": "Mozilla/5.0 (proyecto academico UEES)"}


def get(url: str, retries: int = 3) -> bytes:
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("unreachable")


def classify(name: str) -> str:
    n = name.lower()
    if re.search(r"lepto|zoo", n):
        return "leptospirosis"
    if re.search(r"dengue|vector|etv|epv|arbo", n):
        return "dengue"
    return "otros"


def list_pdfs() -> dict[str, dict]:
    found: dict[str, dict] = {}
    for term in TERMS:
        page = 1
        while True:
            q = urllib.parse.urlencode(
                {"search": term, "per_page": 100, "page": page, "_fields": "id,date,source_url,mime_type"}
            )
            try:
                items = json.loads(get(f"{API}?{q}"))
            except Exception:
                break  # página fuera de rango
            if not items:
                break
            for it in items:
                if it.get("mime_type") == "application/pdf":
                    found[it["source_url"]] = it
            if len(items) < 100:
                break
            page += 1
            time.sleep(0.3)
        time.sleep(0.3)
    return found


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("data/raw/msp"))
    ap.add_argument("--list-only", action="store_true")
    args = ap.parse_args()

    pdfs = list_pdfs()
    rows = []
    for url, it in sorted(pdfs.items(), key=lambda kv: kv[1]["date"]):
        name = Path(urllib.parse.urlparse(url).path).name
        kind = classify(name)
        rows.append({"kind": kind, "published": it["date"][:10], "file": name, "url": url, "downloaded": ""})
    print(f"{len(rows)} PDF candidatos: " + ", ".join(
        f"{k}={sum(r['kind'] == k for r in rows)}" for k in ("dengue", "leptospirosis", "otros")))

    args.out.mkdir(parents=True, exist_ok=True)
    if not args.list_only:
        for r in rows:
            if r["kind"] == "otros":
                continue
            dest = args.out / r["kind"] / r["file"]
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists() and dest.stat().st_size > 1000:
                r["downloaded"] = "ya existia"
                continue
            try:
                dest.write_bytes(get(r["url"]))
                r["downloaded"] = date.today().isoformat()
                print("OK ", r["kind"], r["file"])
            except Exception as e:  # noqa: BLE001
                r["downloaded"] = f"ERROR {e.__class__.__name__}"
                print("ERR", r["file"], e)
            time.sleep(0.4)

    with (args.out / "manifest_descargas.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["kind", "published", "file", "url", "downloaded"])
        w.writeheader()
        w.writerows(rows)
    print(f"Manifiesto: {args.out / 'manifest_descargas.csv'}")


if __name__ == "__main__":
    main()
