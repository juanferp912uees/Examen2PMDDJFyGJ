"""Train and compare Random Forest and GBT with a chronological holdout."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from pyspark.ml import Pipeline
from pyspark.ml.classification import GBTClassifier, RandomForestClassifier
from pyspark.ml.evaluation import BinaryClassificationEvaluator, MulticlassClassificationEvaluator
from pyspark.ml.feature import SQLTransformer, StringIndexer, VectorAssembler
from pyspark.ml.functions import vector_to_array
from pyspark.sql import SparkSession
from pyspark.sql import functions as F


FEATURES = [
    "cases", "cases_lag_1w", "cases_lag_2w", "cases_lag_3w", "cases_lag_4w",
    "rain_lag_1w", "rain_lag_2w", "rain_lag_3w", "rain_lag_4w",
    "temperature_mean_c", "humidity_mean_pct", "water_area_pct", "population_density",
]

# Variables derivadas dentro del Pipeline (el scorer en streaming las calcula igual al hacer transform).
DERIVED_SQL = (
    "SELECT *, sin(2 * pi() * epi_week / 52.0) AS wk_sin, cos(2 * pi() * epi_week / 52.0) AS wk_cos, "
    "(cases + 1.0) / (cases_lag_4w + 1.0) AS growth_4w, (cases_lag_1w + 1.0) / (cases_lag_4w + 1.0) AS growth_1w, "
    "(cases + 1.0) / (baseline_mean + 1.0) AS ratio_now, (cases_lag_1w + 1.0) / (baseline_mean + 1.0) AS ratio_l1, "
    "(cases_lag_2w + 1.0) / (baseline_mean + 1.0) AS ratio_l2, "
    "(cases - baseline_mean) / (coalesce(baseline_sd, 0.0) + 1.0) AS excess_now "
    "FROM __THIS__"
)
DERIVED = ["wk_sin", "wk_cos", "growth_4w", "growth_1w", "ratio_now", "ratio_l1", "ratio_l2", "excess_now"]


def pick_threshold(rows: list[tuple[float, float]], beta: float = 2.0) -> float:
    """Umbral de probabilidad que maximiza F-beta (beta=2 pesa el recall el doble que la precisión)."""
    best, best_score = 0.5, -1.0
    for step in range(5, 96, 5):
        thr = step / 100
        tp = sum(1 for p, y in rows if y == 1 and p >= thr)
        fp = sum(1 for p, y in rows if y == 0 and p >= thr)
        fn = sum(1 for p, y in rows if y == 1 and p < thr)
        if tp == 0:
            continue
        prec, rec = tp / (tp + fp), tp / (tp + fn)
        score = (1 + beta**2) * prec * rec / (beta**2 * prec + rec)
        if score > best_score:
            best, best_score = thr, score
    return best


def apply_threshold(predictions, thr: float):
    p1 = vector_to_array(F.col("probability"))[1]
    return predictions.withColumn("prediction", (p1 >= F.lit(thr)).cast("double"))


def score_metrics(predictions) -> dict[str, float | int | str | None]:
    confusion = predictions.agg(
        F.sum(F.when((F.col("label") == 1) & (F.col("prediction") == 1), 1).otherwise(0)).alias("tp"),
        F.sum(F.when((F.col("label") == 1) & (F.col("prediction") == 0), 1).otherwise(0)).alias("fn"),
        F.sum(F.when((F.col("label") == 0) & (F.col("prediction") == 1), 1).otherwise(0)).alias("fp"),
        F.count("*").alias("rows"),
    ).first()
    tp, fn, rows = int(confusion["tp"] or 0), int(confusion["fn"] or 0), int(confusion["rows"] or 0)
    fp = int(confusion["fp"] or 0)
    recall = tp / (tp + fn) if tp + fn else 0.0
    precision = tp / (tp + fp) if tp + fp else 0.0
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
        "false_positive": fp,
        "positives_test": tp + fn,
        "recall": recall,
        "precision": precision,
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
        "year", "epi_week", "disease", "label_outbreak_2_4w", "baseline_mean", "baseline_sd", *FEATURES
    ).withColumnRenamed("label_outbreak_2_4w", "label")

    valid = data.filter(F.col("label").isNotNull())
    for feature in FEATURES + ["baseline_mean"]:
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
    derived = SQLTransformer(statement=DERIVED_SQL)
    assembler = VectorAssembler(inputCols=FEATURES + DERIVED + ["disease_index"], outputCol="features")

    def weighted(frame):
        """Peso de clase balanceado: los brotes son pocos y sin pesos el modelo nunca los predice."""
        pos = frame.filter(F.col("label") == 1).count()
        neg = frame.count() - pos
        w = neg / pos if pos else 1.0
        return frame.withColumn("weight", F.when(F.col("label") == 1, F.lit(w)).otherwise(F.lit(1.0))), w

    def make(name):
        if name == "random_forest":
            return RandomForestClassifier(labelCol="label", featuresCol="features", weightCol="weight",
                                          numTrees=120, maxDepth=8, seed=42)
        return GBTClassifier(labelCol="label", featuresCol="features", weightCol="weight",
                             maxIter=60, maxDepth=5, seed=42)

    results: dict[str, object] = {
        "train_years": f"hasta {args.train_through}",
        "test_years": f"{args.test_from}-{args.test_through}",
        "threshold_selection": f"F2 sobre {args.train_through} (modelo entrenado solo con años < {args.train_through})",
        "warning": "Validación temporal. Revisar los resultados y el umbral con el docente.",
        "models": {},
    }
    inner_train = train.filter(F.col("year") < args.train_through)
    inner_val = train.filter(F.col("year") == args.train_through)
    train_w, pos_weight = weighted(train)
    inner_w, _ = weighted(inner_train)
    for name in ("random_forest", "gbt"):
        # 1) umbral con validación temporal interna (nunca con la prueba)
        thr = 0.5
        if inner_val.limit(1).count() and inner_train.filter(F.col("label") == 1).limit(1).count():
            m_in = Pipeline(stages=[disease_indexer, derived, assembler, make(name)]).fit(inner_w)
            val = m_in.transform(inner_val).select(
                vector_to_array(F.col("probability"))[1].alias("p"), "label").collect()
            thr = pick_threshold([(r["p"], r["label"]) for r in val])
        # 2) modelo final con todo el entrenamiento y evaluación sobre la prueba
        fitted = Pipeline(stages=[disease_indexer, derived, assembler, make(name)]).fit(train_w)
        predictions = apply_threshold(fitted.transform(test), thr)
        metrics = score_metrics(predictions)
        metrics["threshold"] = thr
        metrics["positive_class_weight"] = round(pos_weight, 2)
        metrics["by_disease"] = {
            d: score_metrics(predictions.filter(F.col("disease") == d))
            for d in [r["disease"] for r in test.select("disease").distinct().collect()]
        }
        results["models"][name] = metrics
        fitted.write().overwrite().save(f"{args.models_dir}/{name}")

    metrics_path = Path(args.metrics)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(results, ensure_ascii=False, indent=2))
    spark.stop()


if __name__ == "__main__":
    main()
