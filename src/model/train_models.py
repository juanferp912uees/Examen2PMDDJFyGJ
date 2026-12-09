"""Train and compare Random Forest and GBT with a chronological holdout."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from pyspark.ml import Pipeline
from pyspark.ml.classification import GBTClassifier, RandomForestClassifier
from pyspark.ml.evaluation import BinaryClassificationEvaluator, MulticlassClassificationEvaluator
from pyspark.ml.feature import StringIndexer, VectorAssembler
from pyspark.sql import SparkSession
from pyspark.sql import functions as F


FEATURES = [
    "cases_lag_1w", "cases_lag_2w", "cases_lag_3w", "cases_lag_4w",
    "rain_lag_1w", "rain_lag_2w", "rain_lag_3w", "rain_lag_4w",
    "temperature_mean_c", "humidity_mean_pct", "water_area_pct", "population_density",
]


def score_metrics(predictions) -> dict[str, float | int | str | None]:
    confusion = predictions.agg(
        F.sum(F.when((F.col("label") == 1) & (F.col("prediction") == 1), 1).otherwise(0)).alias("tp"),
        F.sum(F.when((F.col("label") == 1) & (F.col("prediction") == 0), 1).otherwise(0)).alias("fn"),
        F.count("*").alias("rows"),
    ).first()
    tp, fn, rows = int(confusion["tp"] or 0), int(confusion["fn"] or 0), int(confusion["rows"] or 0)
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = MulticlassClassificationEvaluator(
        labelCol="label", predictionCol="prediction", metricName="f1"
    ).evaluate(predictions)
    try:
        auc = BinaryClassificationEvaluator(
            labelCol="label", rawPredictionCol="rawPrediction", metricName="areaUnderROC"
        ).evaluate(predictions)
        auc_note = ""
    except Exception:
        auc = None
        auc_note = "AUC no definido: la prueba temporal no contiene ambas clases."
    return {
        "rows_test": rows,
        "true_positive": tp,
        "false_negative": fn,
        "recall": recall,
        "f1": f1,
        "auc": auc,
        "auc_note": auc_note,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default="hdfs://namenode:8020/processed/casos")
    parser.add_argument("--train-through", type=int, default=2024)
    parser.add_argument("--test-from", type=int, default=2025)
    parser.add_argument("--test-through", type=int, default=2026)
    parser.add_argument("--models-dir", default="hdfs://namenode:8020/models")
    parser.add_argument("--metrics", default="/workspace/data/output/evaluacion_modelos.json")
    args = parser.parse_args()

    spark = SparkSession.builder.appName("A-Tiempo-Train-Models").getOrCreate()
    data = spark.read.parquet(args.input).select(
        "year", "disease", "label_outbreak_2_4w", *FEATURES
    ).withColumnRenamed("label_outbreak_2_4w", "label")

    valid = data.filter(F.col("label").isNotNull())
    for feature in FEATURES:
        valid = valid.filter(F.col(feature).isNotNull())
    valid = valid.withColumn("label", F.col("label").cast("double"))
    train = valid.filter(F.col("year") <= args.train_through)
    test = valid.filter(F.col("year").between(args.test_from, args.test_through))
    if train.limit(1).count() == 0 or test.limit(1).count() == 0:
        raise SystemExit(
            "Se necesitan datos válidos de entrenamiento y prueba. "
            "No se generan métricas con la muestra sintética."
        )
    train_labels = {row["label"] for row in train.select("label").distinct().collect()}
    if len(train_labels) < 2:
        raise SystemExit(
            "El periodo de entrenamiento necesita ejemplos de ambas clases "
            "(semana con brote y semana sin brote)."
        )

    disease_indexer = StringIndexer(inputCol="disease", outputCol="disease_index", handleInvalid="keep")
    assembler = VectorAssembler(inputCols=FEATURES + ["disease_index"], outputCol="features")
    candidates = [
        ("random_forest", RandomForestClassifier(labelCol="label", featuresCol="features", numTrees=80, maxDepth=8, seed=42)),
        ("gbt", GBTClassifier(labelCol="label", featuresCol="features", maxIter=40, maxDepth=5, seed=42)),
    ]
    results: dict[str, object] = {
        "train_years": f"hasta {args.train_through}",
        "test_years": f"{args.test_from}-{args.test_through}",
        "warning": "Validación temporal. Revisar los resultados y el umbral con el docente.",
        "models": {},
    }
    for name, classifier in candidates:
        pipeline = Pipeline(stages=[disease_indexer, assembler, classifier])
        fitted = pipeline.fit(train)
        predictions = fitted.transform(test)
        results["models"][name] = score_metrics(predictions)
        fitted.write().overwrite().save(f"{args.models_dir}/{name}")

    metrics_path = Path(args.metrics)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(results, ensure_ascii=False, indent=2))
    spark.stop()


if __name__ == "__main__":
    main()
