"""Exporta el historial semanal de riesgo (alertas puntuadas por el modelo) para el dashboard 3D.

Lee /processed/alertas (Parquet escrito por score_stream.py) y escribe un JSON compacto:
{ "DENGUE|AZUAY": {"2026-44": [0.97, "alto"], ...}, ... }
Uso: docker compose --profile tools run --rm spark-tools /workspace/src/streaming/export_risk_history.py
"""

import json

from pyspark.sql import SparkSession, functions as F

spark = SparkSession.builder.appName("export-risk-history").getOrCreate()
df = spark.read.parquet("hdfs://namenode:8020/processed/alertas")
rows = (df.groupBy("year", "epi_week", "province", "disease")
          .agg(F.max("risk_score").alias("s"), F.first("risk_level").alias("l"))
          .collect())
out = {}
for r in rows:
    out.setdefault(f"{r['disease']}|{r['province']}", {})[f"{r['year']}-{r['epi_week']}"] = [round(float(r["s"]), 3), r["l"]]
with open("/workspace/data/output/risk_history.json", "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False)
print("series de riesgo:", len(out), "filas:", len(rows))
spark.stop()
