# A Tiempo

Prototipo académico para estudiar cómo los casos semanales, la lluvia y el clima pueden ayudar a priorizar la revisión de dengue y leptospirosis por provincia en Ecuador.

> **Alcance actual:** la interfaz y el flujo técnico tienen una demostración local con datos sintéticos. Todavía no se han cargado las gacetas del MSP ni se ha entrenado o validado un modelo con datos observados. La señal es una ayuda de revisión; no confirma brotes ni reemplaza decisiones de salud pública.

## Ejecutar la demostración

Requisitos: Docker Desktop iniciado y Docker Compose v2.

```powershell
docker compose up --build -d
```

La primera vez se descargan las imágenes de Kafka, Spark y Hadoop. La demo genera 48 filas sintéticas para 24 provincias y dos enfermedades; Kafka las envía a Spark Structured Streaming. Si no existe un modelo entrenado, Spark usa una regla ilustrativa que la interfaz identifica como demostración. Es un entorno local de un solo nodo para mostrar los componentes, no un clúster distribuido de producción.

| Servicio | Dirección |
| --- | --- |
| Dashboard | <http://localhost:3000> |
| Interfaz web de HDFS | <http://localhost:9870> |
| Spark Master UI | <http://localhost:8080> |
| Spark Worker UI | <http://localhost:8081> |
| Kafka desde el equipo | `localhost:9092` |

Comandos útiles:

```powershell
docker compose ps
docker compose logs -f spark-stream
docker compose down
```

`down` conserva los volúmenes de HDFS. Los archivos descargados y resultados locales están excluidos del repositorio.

## Flujo del proyecto

1. **Casos:** descargar las gacetas semanales del MSP y extraer las tablas a archivos CSV para revisión. Los formatos cambian entre años, así que la extracción no reemplaza la revisión manual.
2. **Clima:** obtener lluvia diaria CHIRPS y temperatura y humedad de Open-Meteo; agregarlas por semana epidemiológica.
3. **Territorio:** preparar un porcentaje semanal de agua superficial con Earth Engine/Sentinel-1 y una tabla provincial de densidad poblacional.
4. **Integración:** completar los CSV normalizados y ejecutar el trabajo Spark. Se crean rezagos semanales y una etiqueta de aumento inusual frente a la línea base provincial por semana del año.
5. **Comparación:** entrenar Random Forest y Gradient-Boosted Trees con corte temporal; guardar Recall, F1 y AUC para revisar antes de comunicar resultados.
6. **Flujo continuo:** Kafka recibe registros semanales con las variables ya integradas; Structured Streaming calcula una señal, publica `alertas-riesgo` y guarda resultados en HDFS. El dashboard lee el último micro-lote. La unión en vivo de los temas de casos y clima queda como trabajo futuro; la demo puntúa registros con todas las variables preparadas.

Kafka organiza eventos en temas (`casos-reportados`, `clima`, `alertas-riesgo`); Spark integra y procesa; HDFS conserva las zonas `/raw`, `/processed` y `/models` en Parquet.

## Preparar datos reales

Los datos crudos, las gacetas y cualquier resultado personal o local no se suben a Git. Pon las gacetas PDF en `data/raw/msp/` y ejecuta desde PowerShell en la carpeta del proyecto:

```powershell
docker compose --profile tools run --build --rm data-tools src/ingest/extract_msp_pdfs.py
```

Revisa las tablas extraídas y normaliza manualmente los registros a las plantillas de `data/templates/`. Guarda los archivos finales como:

```text
data/normalized/casos.csv
data/normalized/clima.csv
data/normalized/agua.csv
data/normalized/poblacion.csv
```

Plantillas y columnas:

- `casos.csv`: `year,epi_week,province,disease,cases,source_cut`
- `clima.csv`: `year,epi_week,province,rain_mm,temp_mean_c,humidity_mean_pct`
- `agua.csv`: `year,epi_week,province,water_area_pct`
- `poblacion.csv`: `province,population_density`

Los extractores climáticos usan un punto representativo por provincia y sirven para explorar el flujo. No son promedios provinciales. El script `gee/export_weekly_features.js` deja una ruta para exportar lluvia y una señal de agua por provincia desde Earth Engine; requiere cargar límites con permiso de uso y configurar el asset. El umbral Sentinel-1 es inicial y debe calibrarse antes de cualquier interpretación.

```powershell
docker compose --profile tools run --build --rm data-tools src/ingest/download_chirps.py --start 2020-01-01 --end 2026-06-30
docker compose --profile tools run --build --rm data-tools src/ingest/download_openmeteo.py --start 2020-01-01 --end 2026-06-30
docker compose --profile tools run --build --rm data-tools src/ingest/merge_climate.py
```

Una vez preparados los cuatro CSV:

```powershell
docker compose --profile tools run --rm spark-tools /workspace/src/etl/build_features.py
docker compose --profile tools run --rm spark-tools /workspace/src/model/train_models.py
docker compose --profile tools run --rm spark-tools --packages org.apache.spark:spark-sql-kafka-0-10_2.13:4.3.0 /workspace/src/streaming/publish_historical.py
```

El trabajo de entrenamiento usa 2020–2024 para entrenar y 2025–2026 como prueba temporal. Excluye semanas sin las variables necesarias; no convierte datos faltantes en cero. Si no hay ejemplos válidos para ambas ventanas, no calcula métricas.

## Estructura

```text
containers/data-tools/     herramientas de ingesta
data/demo/                 mensajes sintéticos de Kafka
data/templates/            esquemas CSV de entrada
gee/                       exportación semanal de Earth Engine
infra/hadoop/              configuración local de HDFS
scripts/                   generador de datos de demostración
src/ingest/                extracción MSP y fuentes climáticas
src/etl/                   unión y variables semanales en Spark
src/model/                 comparación de clasificadores
src/streaming/             Kafka, alertas y reproducción histórica
web/                       dashboard y mapa provincial
```

El límite provincial incluido procede del paquete de mapas de [zpio/mapa-ecuador](https://github.com/zpio/mapa-ecuador); su propio metadato atribuye la cartografía base a Natural Earth/Highsoft. Se usa como referencia visual. Reemplázalo por límites oficiales con licencia adecuada antes de un análisis geográfico final.

## Reparto para la exposición

La presentación es de **cinco minutos en total**: Juanfer abre y explica el problema, los datos y la idea principal durante unos dos minutos; Gustavo cubre el flujo y la demostración en el tiempo restante. La documentación personal para estudiar no forma parte del repositorio.
