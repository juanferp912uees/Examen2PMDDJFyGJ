# A Tiempo

Sistema de alerta temprana de brotes post-inundación (dengue y leptospirosis) en Ecuador. Reúne casos del MSP, lluvia, agua detectada por radar, temperatura, humedad y población; puntúa con Spark MLlib el riesgo de brote por provincia con 2 a 4 semanas de anticipación y lo muestra en un mapa 3D con ranking de intervención.

> **Alcance:** es una señal para priorizar la revisión, no confirma brotes ni reemplaza decisiones de salud pública. Los datos del MSP son preliminares; el corte usado es la **gaceta ETV 45 (SE 44 de 2026, 2026-11-18)**.

## Arquitectura

```text
gacetas MSP · CHIRPS · Open-Meteo · Sentinel-1 · SRTM · WorldPop
        │  (src/ingest, Earth Engine)
        ▼
  CSV normalizados ──► Kafka ──► Spark Structured Streaming ──► alertas-riesgo ──► dashboard 3D
 (data/normalized)    casos-reportados   │  modelo RF (MLlib)                        (web/)
                      clima              ▼
                                  HDFS: /raw  /processed (Parquet año/semana)  /models
```

Todo corre en Docker Compose de un solo nodo (HDFS, Kafka en modo KRaft, Spark master/worker/streaming y Nginx). Es un entorno de demostración, no un clúster de producción.

## Ejecutar

Requisitos: Docker Desktop iniciado y Docker Compose v2. Se recomienda dar 4 GB o más de RAM a Docker.

```powershell
docker compose up --build -d
```

| Servicio | Dirección |
| --- | --- |
| Dashboard clásico | <http://localhost:3000> |
| **Mapa 3D de riesgo** | <http://localhost:3000/3d.html> |
| Interfaz web de HDFS | <http://localhost:9870> |
| Spark Master UI | <http://localhost:8080> |
| Kafka desde el equipo | `localhost:9092` |

> **Qué hace el comando único:** levanta HDFS (con `/raw`, `/processed`, `/models`), Kafka con los tópicos `casos-reportados`, `clima` y `alertas-riesgo`, Spark, el streaming y el dashboard, y publica datos de demostración. Mientras no exista un modelo entrenado en HDFS (`/models/random_forest`), el streaming usa una regla base solo para demostrar el flujo. Para puntuar con el modelo MLlib real, ejecuta los pasos 1 y 2 de la sección siguiente (ETL y entrenamiento).

Comandos útiles: `docker compose ps`, `docker compose logs -f spark-stream`, `docker compose down` (conserva los volúmenes de HDFS).

### Reproducir ETL, modelos y alertas

Los CSV normalizados ya están en `data/normalized/` y las métricas en `data/output/evaluacion_modelos.json`. Para repetir el procesamiento (en Git Bash de Windows, anteponer `export MSYS_NO_PATHCONV=1`):

```bash
# 1. Variables semanales y canal endémico (Parquet particionado por año y semana en HDFS /processed/casos)
docker compose --profile tools run --rm spark-tools /workspace/src/etl/build_features.py \
  --cases file:///workspace/data/normalized/casos.csv --climate file:///workspace/data/normalized/clima.csv \
  --water file:///workspace/data/normalized/agua.csv --population file:///workspace/data/normalized/poblacion.csv \
  --baseline-start 2021 --baseline-end 2024
# 2. Entrena y compara Random Forest y GBT (modelos en HDFS /models, métricas en data/output)
docker compose --profile tools run --rm spark-tools /workspace/src/model/train_models.py
# 3. Reproduce el histórico en Kafka como si llegara en tiempo real; spark-stream puntúa y publica alertas-riesgo
docker compose --profile tools run --rm spark-tools --packages org.apache.spark:spark-sql-kafka-0-10_2.13:4.3.0 /workspace/src/streaming/publish_historical.py
# 4. Datos del dashboard 3D (historial de riesgo y series semanales)
docker compose --profile tools run --rm spark-tools /workspace/src/streaming/export_risk_history.py
python src/etl/export_weekly.py --weeks 52
```

## Datos

| Fuente | Qué aporta | Cómo se obtiene |
| --- | --- | --- |
| Gacetas MSP (PDF) | Casos de dengue y leptospirosis | `src/ingest/download_msp.py`, `parse_lepto.py`, `parse_dengue.py` y `parse_dengue_charts.py` (digitaliza los gráficos por provincia) |
| CHIRPS (Earth Engine) | Lluvia semanal por provincia | `src/ingest/gee_weekly.py` |
| Sentinel-1 VH < −22 dB (Earth Engine) | % de agua por provincia y semana | `src/ingest/gee_weekly.py` |
| Open-Meteo (ERA5) | Temperatura y humedad | `src/ingest/download_openmeteo.py` |
| WorldPop + FAO GAUL | Densidad de población | `src/ingest/gee_population.py` |
| SRTM + Sentinel-1 | Relieve y máscara de agua del mapa 3D | `src/ingest/gee_relief.py`, `gee_galapagos.py` |

`src/ingest/build_normalized.py` une todo en `data/normalized/{casos,clima,agua,poblacion}.csv`. Las gacetas (≈1 GB) y los CSV de Earth Engine crudos no se suben a Git.

## Modelo

- **Unidad:** provincia × semana epidemiológica. **Brote:** casos por encima del canal endémico (media + 2 desviaciones, ventana ±2 semanas, excluyendo el año evaluado).
- **Validación temporal:** entrenamiento con datos hasta 2024 y prueba en 2025–2026; nunca partición aleatoria. El umbral de decisión se elige con F2 sobre 2024.
- **Por qué el recall es prioritario:** no avisar un brote cuesta más que una falsa alarma; por eso el umbral es bajo y se acepta menor precisión.

| Dengue, prueba 2025–2026 | Recall | Precisión | F1 | AUC |
| --- | --- | --- | --- | --- |
| Random Forest | 0,97 | 0,45 | 0,73 | 0,93 |
| GBT | 0,99 | 0,38 | 0,64 | 0,92 |

### Limitaciones

- **Leptospirosis:** solo hay datos de 2024 a 2026, sin años previos para un canal endémico; su AUC (≈0,55) no es una evaluación válida.
- **Dengue:** no hay 2020 ni Carchi ni Tungurahua. Los casos semanales salen de digitalizar los gráficos de las gacetas (totales anuales entre −1 % y +14 % de los oficiales).
- La etiqueta de entrenamiento usa años futuros dentro de la línea base del canal.
- El umbral Sentinel-1 (−22 dB) no está calibrado; en laderas altas la sombra de radar se confunde con agua y el mapa 3D la ignora por encima de ~1.000 m.
- Semana ISO (clima y satélite) frente a semana epidemiológica del MSP: desfase de un día.

## Mapa 3D

`web/3d.html` (three.js, sin dependencias externas): relieve SRTM real, riesgo como color y haz de luz, casos y lluvia como barras, agua Sentinel-1 sobre el terreno, línea de tiempo de 52 semanas y Galápagos con su propio relieve.

- **Sin servidor:** `dist/A-tiempo-3D.html` es el mapa empaquetado en un solo archivo (≈3 MB); se abre con doble clic en Chrome, Edge o Brave. Se regenera con `python scripts/build_standalone.py`.
- **Presentación en vivo:** tecla `P` (o `?tour=manual`), avanza con `←` `→`.
- **Grabación:** `?tour=auto&hud=0`. Para video fluido sin depender de la GPU: `node docs/video/render_tour.mjs http://localhost:3000 salida.mp4`.
- `?perf=1` muestra métricas en consola; `?pr=1` limita la resolución interna.

## Video

Video de la demostración (3 min 29 s): [`docs/video/A-tiempo-video.mp4`](docs/video/A-tiempo-video.mp4). El guion está en `docs/video/guion.md`.

## Estructura

```text
containers/        imágenes de Spark y de las herramientas de ingesta
data/normalized/   CSV de entrada al ETL (casos, clima, agua, población)
data/output/       métricas de los modelos
docs/informe/      informe APA 7
docs/video/        guion y herramientas de renderizado del video
gee/               exportación de Earth Engine en JavaScript
infra/hadoop/      configuración local de HDFS
src/ingest/        descarga y extracción de fuentes
src/etl/           variables semanales y canal endémico (Spark)
src/model/         Random Forest y GBT (MLlib)
src/streaming/     Kafka, puntuación en streaming y exportaciones
web/               dashboard clásico y mapa 3D
```

El límite provincial procede de [zpio/mapa-ecuador](https://github.com/zpio/mapa-ecuador) (cartografía base Natural Earth/Highsoft) y se usa como referencia visual; debe reemplazarse por límites oficiales para un análisis geográfico final.
