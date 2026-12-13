"""Replay prepared weekly Parquet records into the Kafka input topics."""

from __future__ import annotations

import argparse

from pyspark.sql import SparkSession
from pyspark.sql import functions as F


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default="hdfs://namenode:8020/processed/casos")
    parser.add_argument("--from-year", type=int, default=2020)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--bootstrap-servers", default="kafka:19092")
    args = parser.parse_args()

    spark = SparkSession.builder.appName("A-Tiempo-Replay-History").getOrCreate()
    features = spark.read.parquet(args.input).filter(
        F.col("year").between(args.from_year, args.to_year)
    )

    cases = features.selectExpr(
        "CAST(concat(province, '|', disease, '|', year, '|', epi_week) AS STRING) AS key",
        "to_json(struct(year, epi_week, province, disease, cases, baseline_mean, baseline_sd, cases_lag_1w, cases_lag_2w, cases_lag_3w, cases_lag_4w, rain_lag_1w, rain_lag_2w, rain_lag_3w, rain_lag_4w, temperature_mean_c, humidity_mean_pct, water_area_pct, population_density, source_mode, source_cut)) AS value",
    )
    cases.write.format("kafka").option("kafka.bootstrap.servers", args.bootstrap_servers).option(
        "topic", "casos-reportados"
    ).save()

    climate = features.selectExpr(
        "CAST(concat(province, '|', year, '|', epi_week) AS STRING) AS key",
        "to_json(struct(year, epi_week, province, rain_mm, temperature_mean_c, humidity_mean_pct, water_area_pct, source_mode)) AS value",
    )
    climate.write.format("kafka").option("kafka.bootstrap.servers", args.bootstrap_servers).option(
        "topic", "clima"
    ).save()
    print(f"Histórico {args.from_year}-{args.to_year} reproducido en Kafka.")
    spark.stop()


if __name__ == "__main__":
    main()
