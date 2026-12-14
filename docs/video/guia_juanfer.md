# Guía para Juanfer · preparar y grabar el flujo real

No hacen falta diapositivas: la presentación es el mapa 3D. Esta guía deja el proyecto funcionando en tu PC y te dice qué mostrar, en orden, para el bloque del flujo real (Kafka → Spark → alerta → dashboard).

Requisitos: Docker Desktop iniciado (se recomienda 4 GB o más de RAM para Docker), Git, y la carpeta del repo.

## A. Traer el código (una vez)

```bash
git clone git@github.com:juanferp912uees/Examen2PMDDJFyGJ.git a-tiempo   # o git pull si ya lo tienes
cd a-tiempo
git fetch origin
git checkout gustavo/datos-reales-y-modelos     # si main ya tiene la fusión, usa: git checkout main && git pull
```

## B. Preparar todo ANTES de grabar (≈ 15 a 30 min la primera vez)

En Git Bash, antepón `export MSYS_NO_PATHCONV=1`. En PowerShell usa los mismos comandos.

```bash
# 1. Levantar el clúster (HDFS, Kafka, Spark, streaming y web)
docker compose up --build -d
docker compose ps                                  # todo en "running"; los *-init terminan solos

# 2. ETL: variables semanales y canal endémico → HDFS /processed/casos
docker compose --profile tools run --rm spark-tools /workspace/src/etl/build_features.py \
  --cases file:///workspace/data/normalized/casos.csv --climate file:///workspace/data/normalized/clima.csv \
  --water file:///workspace/data/normalized/agua.csv --population file:///workspace/data/normalized/poblacion.csv \
  --baseline-start 2021 --baseline-end 2024

# 3. Entrenar Random Forest y GBT → HDFS /models y métricas en data/output
docker compose --profile tools run --rm spark-tools /workspace/src/model/train_models.py

# 4. Reiniciar el streaming para que cargue el modelo entrenado
docker compose restart spark-stream
docker compose logs spark-stream | grep -i "modelo"     # debe decir "Modelo MLlib cargado"
```

Comprueba en el navegador: `http://localhost:3000/3d.html` abre el mapa y `http://localhost:9870` muestra HDFS.

## C. Qué grabar (pantalla), en este orden · ≈ 60 a 70 s

Graba la pantalla con OBS o Win+G. Habla en el orden del guion (`docs/video/guion.md`, bloque 4).

1. **Clúster:** `docker compose ps` → contenedores arriba.
2. **HDFS:** `http://localhost:9870` → Utilities → Browse the file system → se ven `/raw`, `/processed` (con `casos/año=…/semana=…`) y `/models`.
3. **Kafka, entrada** (terminal 1): mensajes de `casos-reportados`:
   ```bash
   docker compose exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:19092 --topic casos-reportados --from-beginning --max-messages 5
   ```
4. **Kafka, salida** (terminal 1 o 2): alertas que publica Spark:
   ```bash
   docker compose exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:19092 --topic alertas-riesgo --from-beginning --max-messages 5
   ```
5. **Dato nuevo entrando en vivo** (otra terminal, mientras sigue corriendo el consumidor del paso 4 sin `--max-messages`):
   ```bash
   docker compose --profile tools run --rm spark-tools --packages org.apache.spark:spark-sql-kafka-0-10_2.13:4.3.0 /workspace/src/streaming/publish_historical.py
   ```
   Se ven llegar mensajes nuevos a `alertas-riesgo`.
6. **Spark UI:** `http://localhost:8080` → aplicación de streaming activa; en la pestaña Jobs/Streaming se ven los trabajos.
7. **Dashboard:** `http://localhost:3000/3d.html` → pulsa **P** y recorre la presentación (o el modo libre: ranking, semanas, Galápagos).

Si un comando de Kafka falla, copia el error y avísale a Gustavo. Haz una prueba completa sin grabar antes de la toma final.

## D. Capturas del informe (ya están en el informe, solo por si quieres repetirlas)

Clúster en Docker (`docker compose ps`), HDFS (paso 2), tópicos con mensajes (pasos 3 y 4), Spark UI (paso 6), mapa de agua de Earth Engine, métricas del modelo (`data/output/evaluacion_modelos.json`) y dashboard (paso 7).

## E. Después de grabar

- Exporta tu parte y envíasela a Gustavo para el montaje (máximo 5:00 en total).
- El video final se sube a YouTube como **no listado** o a Drive con acceso abierto; el enlace va en el informe.
- Para apagar sin perder datos: `docker compose down`.
