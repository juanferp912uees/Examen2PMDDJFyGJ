"""Extract MSP PDF tables into auditable raw CSV files.

This keeps the original cell text. The MSP changed report layouts over time,
so the extracted tables still need a year-specific review before normalization.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

import pdfplumber


def filename_part(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", value).strip("_") or "gaceta"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, default=Path("data/raw/msp"))
    parser.add_argument("--output-dir", type=Path, default=Path("data/raw/msp_tablas"))
    args = parser.parse_args()

    pdfs = sorted(args.input_dir.rglob("*.pdf")) if args.input_dir.exists() else []
    if not pdfs:
        raise SystemExit(f"No hay PDF en {args.input_dir}. Descargue las gacetas del MSP allí.")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    manifest: list[dict[str, object]] = []
    for pdf_path in pdfs:
        stem = filename_part(pdf_path.stem)
        table_count = 0
        with pdfplumber.open(pdf_path) as pdf:
            for page_number, page in enumerate(pdf.pages, start=1):
                tables = page.extract_tables()
                for table_number, table in enumerate(tables, start=1):
                    if not table:
                        continue
                    output_path = args.output_dir / f"{stem}_p{page_number}_t{table_number}.csv"
                    with output_path.open("w", encoding="utf-8-sig", newline="") as stream:
                        writer = csv.writer(stream)
                        writer.writerows([[cell or "" for cell in row] for row in table])
                    table_count += 1
                    manifest.append(
                        {
                            "source_pdf": str(pdf_path),
                            "page": page_number,
                            "table": table_number,
                            "rows": len(table),
                            "file": str(output_path),
                        }
                    )
        print(f"{pdf_path.name}: {table_count} tablas extraídas")

    manifest_path = args.output_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Tablas guardadas en {args.output_dir}; revisar formatos antes de integrarlas.")


if __name__ == "__main__":
    main()
