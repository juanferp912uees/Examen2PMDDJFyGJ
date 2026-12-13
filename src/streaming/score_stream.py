"""Score weekly Kafka observations and write alerts to Kafka, HDFS and the dashboard."""

from __future__ import annotations

import json
import os
from pathlib import Path

from pyspark.ml import PipelineModel
from pyspark.ml.functions import vector_to_array
from pyspark.sql import SparkSession
from pyspark.sql import functions as F
from pyspark.sql.types import DoubleType, IntegerType, StringType, StructField, StructType


KAFKA = "kafka:19092"
ALERTS_TOPIC = "alertas-riesgo"
FEATURES = [
    "cases", "cases_lag_1w", "cases_lag_2w", "cases_lag_3w", "cases_lag_4w",
    "rain_lag_1w", "rain_lag_2w", "rain_lag_3w", "rain_lag_4w",
    "temperature_mean_c", "humidity_mean_pct", "water_area_pct", "population_density",
]

schema = StructType(
    [
        StructField("year", IntegerType()),
        StructField("epi_week", IntegerType()),
        StructField("week_start", StringType()),
        StructField("province", StringType()),
        StructField("disease", StringType()),
        *[StructField(name, DoubleType()) for name in FEATURES],
        StructField("baseline_mean", DoubleType()),
        StructField("baseline_sd", DoubleType()),
        StructField("source_mode", StringType()),
        StructField("source_cut", StringType()),
    ]
)


def main() -> None:
    spark = SparkSession.builder.appName("A-Tiempo-Structured-Streaming").getOrCreate()
    model_path = "hdfs://namenode:8020/models/random_forest"
    model = None
    try:
        model = PipelineModel.load(model_path)
        print(f"Modelo MLlib cargado desde {model_path}")
    except Exception as error:
        print(
            "No hay modelo entrenado; se usa una regla base solo para la demostración. "
            f"Detalle: {error.__class__.__name__}"
        )

    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", KAFKA)
        .option("subscribe", "casos-reportados")
        .option("startingOffsets", "earliest")
        .load()
    )
    events = raw.select(
        F.from_json(F.col("value").cast("string"), schema).alias("event")
    ).select("event.*")

    required = ["province", "disease", "year", "epi_week", "baseline_mean", *FEATURES]

    def process_batch(batch, batch_id: int) -> None:
        valid = batch
        for column in required:
            valid = valid.filter(F.col(column).isNotNull())
        if valid.limit(1).count() == 0:
            return

        if model is not None:
            scored = model.transform(valid).withColumn(
                "risk_score", vector_to_array(F.col("probability"))[1]
            )
            model_label = "Spark MLlib · Random Forest"
        else:
            rain_score = F.least(
                F.lit(1.0),
                (F.col("rain_lag_1w") + F.col("rain_lag_2w") + F.col("rain_lag_3w") + F.col("rain_lag_4w")) / F.lit(360.0),
            )
            temp_score = F.least(F.lit(1.0), F.greatest(F.lit(0.0), (F.col("temperature_mean_c") - 16.0) / 16.0))
            humidity_score = F.col("humidity_mean_pct") / F.lit(100.0)
            water_score = F.col("water_area_pct") / F.lit(100.0)
            case_score = F.least(F.lit(1.0), F.log1p(F.col("cases_lag_1w")) / F.lit(6.3))
            score = rain_score * 0.25 + temp_score * 0.15 + humidity_score * 0.15 + water_score * 0.2 + case_score * 0.25
            scored = valid.withColumn("risk_score", F.least(F.lit(0.98), F.greatest(F.lit(0.02), score)))
            model_label = "Regla base de demostración · no validada"

        alerts = (
            scored.withColumn(
                "risk_level",
                F.when(F.col("risk_score") >= 0.67, F.lit("alto"))
                .when(F.col("risk_score") >= 0.34, F.lit("medio"))
                .otherwise(F.lit("bajo")),
            )
            .withColumn("scoring_method", F.lit(model_label))
            .withColumn("batch_id", F.lit(batch_id))
            .select(
                "year", "epi_week", "week_start", "province", "disease",
                "risk_score", "risk_level", "cases_lag_1w", "rain_lag_1w",
                "temperature_mean_c", "humidity_mean_pct", "water_area_pct",
                "source_mode", "scoring_method", "batch_id",
                "source_cut",
            )
        )

        kafka_rows = alerts.selectExpr(
            "CAST(concat(province, '|', disease, '|', year, '|', epi_week) AS STRING) AS key",
            "to_json(struct(*)) AS value",
        )
        kafka_rows.write.format("kafka").option("kafka.bootstrap.servers", KAFKA).option(
            "topic", ALERTS_TOPIC
        ).save()
        alerts.write.mode("append").partitionBy("year", "epi_week").parquet(
            "hdfs://namenode:8020/processed/alertas"
        )

        output = Path("/workspace/data/output/latest.json")
        # Se conserva la semana más reciente por provincia y enfermedad de todo lo recibido hasta ahora.
        current: dict[tuple, dict] = {}
        if output.exists():
            try:
                previous = json.loads(output.read_text(encoding="utf-8"))
                if not previous.get("is_synthetic"):
                    for r in previous.get("provinces", []):
                        current[(r["province"], r["disease"])] = r
            except (ValueError, KeyError):
                pass
        for row in alerts.collect():
            r = row.asDict(recursive=True)
            k = (r["province"], r["disease"])
            if k not in current or (r["year"], r["epi_week"]) >= (current[k]["year"], current[k]["epi_week"]):
                current[k] = r
        latest = sorted(current.values(), key=lambda r: (r["province"], r["disease"]))
        output.parent.mkdir(parents=True, exist_ok=True)
        temp = output.with_suffix(".tmp")
        temp.write_text(
            json.dumps(
                {
                    "mode": "DEMO SINTÉTICA" if latest and all(r.get("source_mode") == "sintetico_no_oficial" for r in latest) else "DATOS PROCESADOS",
                    "is_synthetic": bool(latest) and all(r.get("source_mode") == "sintetico_no_oficial" for r in latest),
                    "scoring_method": model_label,
                    "batch_id": batch_id,
                    "provinces": latest,
                },
                ensure_ascii=False,
                indent=2,
                default=str,
            )
            + "\n",
            encoding="utf-8",
        )
        os.replace(temp, output)
        print(f"Micro-lote {batch_id}: {len(latest)} alertas publicadas")

    query = (
        events.writeStream.foreachBatch(process_batch)
        .option("checkpointLocation", "hdfs://namenode:8020/checkpoints/alertas-riesgo")
        .start()
    )
    query.awaitTermination()


if __name__ == "__main__":
    main()
