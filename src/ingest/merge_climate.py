"""Combine weekly CHIRPS rain and Open-Meteo temperature/humidity CSVs."""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from src.common import province_key  # noqa: E402


def read_rows(path: Path) -> dict[tuple[str, int, int], dict[str, str]]:
    if not path.exists():
        return {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return {
            (province_key(row["province"]), int(row["year"]), int(row["epi_week"])): row
            for row in csv.DictReader(stream)
        }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rain", type=Path, default=ROOT / "data/raw/chirps_weekly.csv")
    parser.add_argument("--weather", type=Path, default=ROOT / "data/raw/clima_openmeteo_weekly.csv")
    parser.add_argument("--output", type=Path, default=ROOT / "data/normalized/clima.csv")
    args = parser.parse_args()

    rain = read_rows(args.rain)
    weather = read_rows(args.weather)
    keys = sorted(set(rain) | set(weather), key=lambda key: (key[1], key[2], key[0]))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["year", "epi_week", "province", "rain_mm", "temp_mean_c", "humidity_mean_pct"])
        for key in keys:
            rain_row, weather_row = rain.get(key, {}), weather.get(key, {})
            province = weather_row.get("province") or rain_row.get("province") or key[0]
            writer.writerow(
                [key[1], key[2], province, rain_row.get("rain_mm", ""),
                 weather_row.get("temp_mean_c", ""), weather_row.get("humidity_mean_pct", "")]
            )
    print(f"Clima semanal combinado en {args.output}; semanas: {len(keys)}")


if __name__ == "__main__":
    main()
