"""Download daily CHIRPS point values and aggregate them to epi-week totals.

The request samples one representative grid point per province. For the final
analysis, prefer the province-wide zonal export in gee/export_weekly_features.js.
"""

from __future__ import annotations

import argparse
import csv
import time
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from src.common import province_points


ENDPOINT = "https://upwell.pfeg.noaa.gov/erddap/griddap/chirps20GlobalDailyP05.csv"


def fetch_point(point: dict[str, object], start: date, end: date) -> list[tuple[date, float]]:
    # ERDDAP griddap order is time, latitude, longitude; point coordinates select
    # the nearest grid cell. CHIRPS precipitation values are in mm/day.
    query = (
        f"precip[({start.isoformat()}T00:00:00Z):1:({end.isoformat()}T00:00:00Z)]"
        f"[({point['latitude']})][({point['longitude']})]"
    )
    url = f"{ENDPOINT}?{quote(query, safe='[]():,.=')}"
    request = Request(url, headers={"User-Agent": "a-tiempo-estudiante/1.0"})
    with urlopen(request, timeout=90) as response:
        lines = response.read().decode("utf-8-sig").splitlines()
    records: list[tuple[date, float]] = []
    reader = csv.DictReader(line for line in lines if line.strip() and not line.startswith("#"))
    for row in reader:
        try:
            day = datetime.fromisoformat(row["time"].replace("Z", "+00:00")).date()
            value = float(row["precip"])
        except (KeyError, ValueError, TypeError):
            continue
        if value >= 0:
            records.append((day, value))
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat, default=date(2020, 1, 1))
    parser.add_argument("--end", type=date.fromisoformat, default=date(2026, 6, 30))
    parser.add_argument("--output", type=Path, default=ROOT / "data/raw/chirps_weekly.csv")
    parser.add_argument("--delay", type=float, default=0.4)
    args = parser.parse_args()
    if args.start > args.end:
        raise SystemExit("La fecha inicial debe ser anterior a la fecha final.")

    weekly: dict[tuple[str, int, int], float] = defaultdict(float)
    points = province_points(ROOT)
    for index, point in enumerate(points, start=1):
        for attempt in range(6):
            try:
                daily = fetch_point(point, args.start, args.end)
                for day, rain in daily:
                    iso = day.isocalendar()
                    weekly[(str(point["province"]), iso.year, iso.week)] += rain
                print(f"[{index}/{len(points)}] {point['province']}: {len(daily)} días")
                break
            except (HTTPError, URLError, TimeoutError) as error:
                if attempt == 5:
                    raise SystemExit(f"Error consultando CHIRPS para {point['province']}: {error}")
                time.sleep(70 if "429" in str(error) else 8 * (attempt + 1))
        time.sleep(args.delay)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["province", "year", "epi_week", "rain_mm"])
        for (province, year, epi_week), rain in sorted(weekly.items()):
            writer.writerow([province, year, epi_week, round(rain, 3)])
    print(f"Totales semanales guardados en {args.output}")


if __name__ == "__main__":
    main()
