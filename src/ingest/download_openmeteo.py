"""Download weekly representative-point temperature and humidity from Open-Meteo."""

from __future__ import annotations

import argparse
import csv
import json
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from src.common import province_points


ENDPOINT = "https://archive-api.open-meteo.com/v1/archive"


def fetch_daily(point: dict[str, object], start: date, end: date) -> dict[str, object]:
    params = {
        "latitude": point["latitude"],
        "longitude": point["longitude"],
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "daily": "temperature_2m_mean,relative_humidity_2m_mean",
        "timezone": "America/Guayaquil",
        "models": "era5",
    }
    request = Request(
        f"{ENDPOINT}?{urlencode(params)}",
        headers={"User-Agent": "a-tiempo-estudiante/1.0"},
    )
    with urlopen(request, timeout=60) as response:
        return json.load(response)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat, default=date(2020, 1, 1))
    parser.add_argument("--end", type=date.fromisoformat, default=date.today() - timedelta(days=6))
    parser.add_argument(
        "--output", type=Path, default=ROOT / "data/raw/clima_openmeteo_weekly.csv"
    )
    parser.add_argument("--delay", type=float, default=0.25, help="Pausa entre provincias")
    args = parser.parse_args()
    if args.start > args.end:
        raise SystemExit("La fecha inicial debe ser anterior a la fecha final.")

    # The bundled province map supplies representative coordinates, not area averages.
    weekly: dict[tuple[str, int, int], list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0])
    points = province_points(ROOT)
    for index, point in enumerate(points, start=1):
        for attempt in range(6):
            try:
                response = fetch_daily(point, args.start, args.end)
                daily = response.get("daily", {})
                dates = daily.get("time", [])
                temperatures = daily.get("temperature_2m_mean", [])
                humidities = daily.get("relative_humidity_2m_mean", [])
                for day_text, temperature, humidity in zip(dates, temperatures, humidities):
                    if temperature is None or humidity is None:
                        continue
                    iso = date.fromisoformat(day_text).isocalendar()
                    key = (str(point["province"]), iso.year, iso.week)
                    values = weekly[key]
                    values[0] += float(temperature)
                    values[1] += float(humidity)
                    values[2] += 1
                print(f"[{index}/{len(points)}] {point['province']}: {len(dates)} días")
                break
            except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as error:
                if attempt == 5:
                    raise SystemExit(f"Error consultando Open-Meteo para {point['province']}: {error}")
                time.sleep(70 if "429" in str(error) else 8 * (attempt + 1))
        time.sleep(args.delay)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["province", "year", "epi_week", "temp_mean_c", "humidity_mean_pct", "days_used"])
        for (province, year, epi_week), (temp_total, humidity_total, count) in sorted(weekly.items()):
            writer.writerow(
                [province, year, epi_week, round(temp_total / count, 3), round(humidity_total / count, 3), int(count)]
            )
    print(f"Datos semanales guardados en {args.output}")


if __name__ == "__main__":
    main()
