"""Join normalized inputs, create lag variables and an outbreak forecast label."""

from __future__ import annotations

import argparse
from pathlib import Path

from pyspark.sql import SparkSession, Window
from pyspark.sql import functions as F


ACCENTS = "ÁÉÍÓÚÜÑáéíóúüñ"
PLAIN = "AEIOUUNaeiouun"


def province_key(column):
    return F.regexp_replace(
        F.lower(F.translate(F.trim(column), ACCENTS, PLAIN)), r"[^a-z0-9]", ""
    )


def read_csv(spark: SparkSession, path: str, required: set[str]):
    frame = spark.read.option("header", True).option("inferSchema", True).csv(path)
    missing = required - set(frame.columns)
    if missing:
        raise ValueError(f"{path}: faltan columnas {', '.join(sorted(missing))}")
    return frame


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", default="/workspace/data/normalized/casos.csv")
    parser.add_argument("--climate", default="/workspace/data/normalized/clima.csv")
    parser.add_argument("--water", default="/workspace/data/normalized/agua.csv")
    parser.add_argument("--population", default="/workspace/data/normalized/poblacion.csv")
    parser.add_argument("--output", default="hdfs://namenode:8020/processed/casos")
    parser.add_argument("--baseline-start", type=int, default=2020)
    parser.add_argument("--min-baseline", type=int, default=6, help="mínimo de datos de línea base para etiquetar")
    parser.add_argument("--baseline-end", type=int, default=2024)
    args = parser.parse_args()

    spark = SparkSession.builder.appName("A-Tiempo-Build-Features").getOrCreate()
    case_source = read_csv(
        spark,
        args.cases,
        {"year", "epi_week", "province", "disease", "cases"},
    )
    source_mode = (
        F.col("source_mode").cast("string")
        if "source_mode" in case_source.columns
        else F.lit("observado")
    )
    source_cut = (
        F.col("source_cut").cast("string")
        if "source_cut" in case_source.columns
        else F.lit(None).cast("string")
    )
    cases = case_source.select(
        F.col("year").cast("int").alias("year"),
        F.col("epi_week").cast("int").alias("epi_week"),
        F.col("province").cast("string").alias("province"),
        F.col("disease").cast("string").alias("disease"),
        F.col("cases").cast("double").alias("cases"),
        source_mode.alias("source_mode"),
        source_cut.alias("source_cut"),
    ).withColumn("province_key", province_key(F.col("province"))).groupBy(
        "year", "epi_week", "province_key", "disease"
    ).agg(
        F.sum("cases").alias("cases"),
        F.first("province").alias("province"),
        F.first("source_mode").alias("source_mode"),
        F.first("source_cut").alias("source_cut"),
    )

    climate = read_csv(
        spark,
        args.climate,
        {"year", "epi_week", "province", "rain_mm", "temp_mean_c", "humidity_mean_pct"},
    ).select(
        F.col("year").cast("int").alias("year"),
        F.col("epi_week").cast("int").alias("epi_week"),
        province_key(F.col("province")).alias("province_key"),
        F.col("rain_mm").cast("double").alias("rain_mm"),
        F.col("temp_mean_c").cast("double").alias("temperature_mean_c"),
        F.col("humidity_mean_pct").cast("double").alias("humidity_mean_pct"),
    ).groupBy("year", "epi_week", "province_key").agg(
        F.avg("rain_mm").alias("rain_mm"),
        F.avg("temperature_mean_c").alias("temperature_mean_c"),
        F.avg("humidity_mean_pct").alias("humidity_mean_pct"),
    )

    water = read_csv(
        spark,
        args.water,
        {"year", "epi_week", "province", "water_area_pct"},
    ).select(
        F.col("year").cast("int").alias("year"),
        F.col("epi_week").cast("int").alias("epi_week"),
        province_key(F.col("province")).alias("province_key"),
        F.col("water_area_pct").cast("double").alias("water_area_pct"),
    ).groupBy("year", "epi_week", "province_key").agg(
        F.avg("water_area_pct").alias("water_area_pct")
    )

    population = read_csv(
        spark, args.population, {"province", "population_density"}
    ).select(
        province_key(F.col("province")).alias("province_key"),
        F.col("population_density").cast("double").alias("population_density"),
    ).groupBy("province_key").agg(F.avg("population_density").alias("population_density"))

    data = (
        cases.join(climate, ["year", "epi_week", "province_key"], "left")
        .join(water, ["year", "epi_week", "province_key"], "left")
        .join(population, "province_key", "left")
        .filter(F.col("cases").isNotNull())
        .filter(F.col("epi_week").between(1, 53))
    )

    jan4 = F.make_date(F.col("year"), F.lit(1), F.lit(4))
    monday_offset = F.pmod(F.dayofweek(jan4) + F.lit(5), F.lit(7))
    data = (
        data.withColumn(
            "week_start",
            F.date_add(jan4, -monday_offset + (F.col("epi_week") - 1) * F.lit(7)),
        )
        .withColumn("week_index", F.floor(F.datediff("week_start", F.lit("1970-01-05")) / 7).cast("int"))
    )
    order = Window.partitionBy("province_key", "disease").orderBy("week_index")
    for lag_weeks in range(1, 5):
        prior_index = f"_prior_index_{lag_weeks}w"
        data = data.withColumn(prior_index, F.lag("week_index", lag_weeks).over(order))
        is_consecutive = F.col("week_index") - F.col(prior_index) == lag_weeks
        data = data.withColumn(
            f"cases_lag_{lag_weeks}w",
            F.when(is_consecutive, F.lag("cases", lag_weeks).over(order)),
        ).withColumn(
            f"rain_lag_{lag_weeks}w",
            F.when(is_consecutive, F.lag("rain_mm", lag_weeks).over(order)),
        ).drop(prior_index)

    # Canal endémico: media + 2 DE de la misma provincia y enfermedad en las semanas epidemiológicas
    # vecinas (±2) de los años de línea base, EXCLUYENDO el año de la fila. Con solo 4 valores por
    # semana, un valor no puede superar media + 2 DE (máximo teórico 1,73 DE) y no habría brotes.
    ref = data.filter(F.col("year").between(args.baseline_start, args.baseline_end)).select(
        F.col("province_key").alias("r_prov"), F.col("disease").alias("r_dis"),
        F.col("year").alias("r_year"), F.col("epi_week").alias("r_week"), F.col("cases").alias("r_cases"),
    )
    channel = (
        data.select("province_key", "disease", "year", "epi_week")
        .join(
            ref,
            (F.col("province_key") == F.col("r_prov")) & (F.col("disease") == F.col("r_dis"))
            & (F.abs(F.col("epi_week") - F.col("r_week")) <= 2) & (F.col("year") != F.col("r_year")),
            "left",
        )
        .groupBy("province_key", "disease", "year", "epi_week")
        .agg(
            F.avg("r_cases").alias("baseline_mean"),
            F.stddev_samp("r_cases").alias("baseline_sd"),
            F.count("r_cases").alias("baseline_n"),
        )
    )
    data = data.join(channel, ["province_key", "disease", "year", "epi_week"], "left").withColumn(
        "outbreak",
        F.when(
            F.col("baseline_n") >= args.min_baseline,
            (F.col("cases") > F.col("baseline_mean") + 2 * F.coalesce(F.col("baseline_sd"), F.lit(0.0))).cast("int"),
        ),
    )

    future_outbreaks = []
    for horizon in (2, 3, 4):
        field = f"_outbreak_plus_{horizon}w"
        future_index = f"_future_index_{horizon}w"
        data = data.withColumn(future_index, F.lead("week_index", horizon).over(order))
        data = data.withColumn(
            field,
            F.when(
                F.col(future_index) - F.col("week_index") == horizon,
                F.lead("outbreak", horizon).over(order),
            ),
        ).drop(future_index)
        future_outbreaks.append(F.col(field))
    data = data.withColumn(
        "label_outbreak_2_4w", F.greatest(*future_outbreaks).cast("double")
    ).drop(
        "week_index",
        *[f"_outbreak_plus_{n}w" for n in (2, 3, 4)],
    )

    data.write.mode("overwrite").partitionBy("year", "epi_week").parquet(args.output)
    print(f"Features provinciales guardadas en Parquet: {args.output}")
    spark.stop()


if __name__ == "__main__":
    main()
