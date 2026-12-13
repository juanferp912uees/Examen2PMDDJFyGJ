# Guion del video · A tiempo (5 min)

Habla **G** = Gustavo, **J** = Juanfer. Graba cada bloque por separado, en horizontal, con buena luz frontal, a la altura de los ojos, hablando a la cámara. Si te equivocas, repite solo ese bloque (no hay que memorizar todo). Cada bloque dura entre 20 y 45 s.

| # | Tiempo | Quién | Qué se ve detrás (lo pongo yo) |
|---|---|---|---|
| 1 | 0:00–0:30 | G | Lluvia sobre el relieve de Ecuador, agua subiendo |
| 2 | 0:30–1:10 | J | Arquitectura animada: Kafka → Spark → HDFS → dashboard |
| 3 | 1:10–2:00 | G | Fuentes de datos: MSP, CHIRPS, Sentinel-1, relieve |
| 4 | 2:00–3:00 | J | Flujo real: un dato entra a Kafka y sale como alerta |
| 5 | 3:00–4:05 | G | Mapa 3D en modo cine: ranking, agua, Galápagos |
| 6 | 4:05–5:00 | G + J | Resultados, limitaciones y cierre |

## Texto

**1 · G (problema)**
Después de El Niño, el agua queda estancada. Con el calor y la humedad, el mosquito del dengue se reproduce, y la leptospirosis se contagia por agua contaminada. Los brotes aparecen entre dos y seis semanas después de las lluvias fuertes. Si los detectamos a tiempo, el Ministerio de Salud puede mandar fumigación y brigadas antes de que los casos se disparen. Eso resuelve nuestro proyecto: A tiempo.

**2 · J (arquitectura)**
A tiempo es un sistema de procesamiento masivo que corre completo en Docker, con un solo comando. Los datos entran por Kafka, que simula la llegada en tiempo real. Spark los procesa: primero en lote, para limpiar y calcular variables sobre el histórico, y después en streaming, para puntuar cada semana nueva. Todo se guarda en HDFS, en tres zonas: crudo, procesado y modelos, con Parquet particionado por año y semana. Las alertas vuelven a Kafka y llegan al dashboard.

**3 · G (datos)**
La unidad de análisis es la provincia por semana epidemiológica. Los casos salen de las gacetas del Ministerio de Salud: extrajimos las tablas y digitalizamos los gráficos de los PDF. La lluvia viene de CHIRPS, la temperatura y la humedad de Open-Meteo, y el agua estancada la detectamos con radar Sentinel-1 en Earth Engine. Sumamos la densidad de población y el relieve real del terreno. Entrenamos con datos hasta 2024 y probamos con 2025 y 2026, siempre con validación temporal, nunca aleatoria.

**4 · J (flujo en vivo)**
Aquí se ve el flujo real. Esto es el tópico `casos-reportados`: llegan los casos semana a semana. Spark Structured Streaming los consume, calcula el riesgo con el modelo y publica el resultado en `alertas-riesgo`. Cada alerta trae la provincia, el puntaje y el nivel: bajo, medio o alto. Y en HDFS queda todo guardado en Parquet.

**5 · G (dashboard)**
Este es el dashboard. La altura y el color son el riesgo: rojo, riesgo alto. Las barras naranjas son casos y las azules, lluvia. El azul brillante sobre el terreno es agua real detectada por Sentinel-1. Podemos movernos por las semanas, ver el ranking de las provincias que deben recibir intervención primero, y hasta volar a Galápagos, donde en 2026 hubo un brote real.

**6 · G y J (resultados y cierre)**
**G:** Comparamos dos modelos de Spark MLlib, Random Forest y GBT. Para dengue, Random Forest detecta el 97 % de los brotes, con un AUC de 0,93.
**J:** Priorizamos el recall porque en salud pública es peor no avisar un brote que dar una falsa alarma. El costo es la precisión: de cada diez alertas, cuatro son brotes reales. Y reconocemos dos límites: la leptospirosis tiene muy pocos datos para evaluarse, y las cifras del Ministerio son preliminares.
**G:** Es una señal para priorizar la revisión, no para confirmar un brote.
**Los dos:** Gracias.
