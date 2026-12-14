# Guion del video · A tiempo (máximo 5:00)

**G** = Gustavo, **J** = Juanfer. Requisito: máximo 5 min, mostrar problema, arquitectura y el flujo completo Kafka → Spark → alerta → dashboard, con al menos un estudiante hablando (aquí hablan los dos).

**Cómo se graba:** cada bloque por separado, en horizontal, luz frontal, cámara a la altura de los ojos. Si te equivocas, repites solo ese bloque. Las capturas de pantalla se graban aparte (OBS o Win+G) y se montan debajo de la voz.

| # | Tiempo | Quién | Imagen de fondo | Cómo se obtiene |
|---|---|---|---|---|
| 1 | 0:00–0:25 | G | Portada y lluvia sobre el relieve | Recorrido 3D, pasos 1–2 |
| 2 | 0:25–1:05 | J | Arquitectura animada | Diagrama (Kafka → Spark → HDFS → dashboard) |
| 3 | 1:05–1:55 | G | Fuentes de datos y agua Sentinel-1 | Recorrido 3D, pasos 3–4 + mapa de Earth Engine |
| 4 | 1:55–2:55 | J | Flujo real en vivo | **Grabación de pantalla** con Docker encendido |
| 5 | 2:55–3:40 | G | Modelo y métricas | Recorrido 3D, paso 5 + captura de métricas |
| 6 | 3:40–4:30 | J | Alerta y dashboard | Recorrido 3D, pasos 6–7–8 |
| 7 | 4:30–5:00 | G + J | Cierre | Recorrido 3D, paso 9 |

Si el total pasa de 4:55, recorta del bloque 3 o del 6. No pases de 5:00.

## Texto

**1 · G (problema) · 0:25**
Cuando llueve fuerte en Ecuador, el agua queda estancada. Ahí se reproduce el mosquito del dengue, y la leptospirosis se contagia por agua contaminada. Los brotes aparecen entre dos y seis semanas después. Si lo sabemos antes, el Ministerio de Salud puede fumigar y mandar brigadas a tiempo. Eso hace nuestro proyecto: *A tiempo*.

**2 · J (arquitectura) · 0:40**
*(Diagrama animado.)* Todo corre en Docker, con un solo comando. Los datos entran por **Kafka**, que simula la llegada en tiempo real. **Spark** los procesa: primero en lote, para limpiar y calcular variables sobre el histórico, y después en streaming, para puntuar cada semana nueva. Todo se guarda en **HDFS**, en tres zonas: crudo, procesado y modelos, con Parquet particionado por año y semana. Las alertas vuelven a Kafka y llegan al dashboard.

**3 · G (datos) · 0:50**
La unidad de análisis es la provincia por semana epidemiológica. Los casos salen de las gacetas del Ministerio de Salud: extrajimos las tablas y digitalizamos los gráficos de los PDF. La lluvia viene de CHIRPS, y la temperatura y la humedad, de Open-Meteo. El agua estancada la detectamos con radar Sentinel-1 en Earth Engine: lo azul que ven sobre el terreno es agua real. Sumamos población y relieve. Entrenamos con datos hasta 2024 y probamos con 2025 y 2026, siempre con validación temporal.

**4 · J (flujo en vivo) · 1:00**
*(Pantalla: terminal y navegador. Ver "Grabación del bloque 4" abajo.)* Aquí se ve el flujo real. Primero, los contenedores levantados: HDFS, Kafka y Spark. Este es el tópico `casos-reportados`: llegan los casos semana a semana. Spark Structured Streaming los consume, calcula el riesgo con el modelo y publica el resultado en `alertas-riesgo`. Cada alerta trae la provincia, el puntaje y el nivel. En la interfaz de HDFS queda todo guardado en Parquet, y en el Spark UI se ve el trabajo de streaming activo.

**5 · G (modelo) · 0:45**
Comparamos dos modelos de Spark MLlib: Random Forest y GBT. Para dengue, Random Forest detecta el 97 % de los brotes, con un AUC de 0,93 en datos que nunca vio. Priorizamos el recall, porque en salud pública es peor no avisar un brote que dar una falsa alarma. El costo es la precisión: de cada diez alertas, cuatro son brotes reales.

**6 · J (alerta y dashboard) · 0:50**
Este es el dashboard. La altura y el color son el riesgo: rojo, riesgo alto. Las barras naranjas son casos y las azules, lluvia. A la izquierda, el ranking de las provincias que deberían recibir intervención primero: hoy, Manabí, Los Ríos y Esmeraldas. Podemos recorrer las 52 semanas: en solo seis semanas, Manabí pasó de 279 a 519 casos semanales. Y también Galápagos, donde en 2026 hubo un brote real.

**7 · G y J (cierre) · 0:30**
**J:** Reconocemos dos límites: la leptospirosis tiene muy pocos datos para evaluarse, y las cifras del Ministerio son preliminares.
**G:** A tiempo no confirma un brote: es una señal para decidir dónde mirar primero.
**Los dos:** Gracias.

## Grabación del bloque 4 (flujo real)

Con Docker encendido (`docker compose up -d` en la carpeta del proyecto) y la pantalla grabando, en este orden (≈ 60 s):

1. `docker compose ps` → se ven los servicios arriba.
2. Navegador en `http://localhost:9870` → HDFS: carpetas `/raw`, `/processed`, `/models`.
3. Terminal: mensajes de `casos-reportados` y luego de `alertas-riesgo` (consumidor de Kafka). El comando exacto depende de la imagen; la ruta de los scripts de Kafka hay que verificarla (`?`) con `docker compose exec kafka ls /opt/kafka/bin`.
4. Terminal en otra ventana: `docker compose --profile tools run --rm spark-tools --packages org.apache.spark:spark-sql-kafka-0-10_2.13:4.3.0 /workspace/src/streaming/publish_historical.py` para que lleguen mensajes nuevos mientras se graba.
5. Navegador en `http://localhost:8080` → Spark UI con el trabajo de streaming.
6. Navegador en `http://localhost:3000/3d.html` → el mapa con el ranking.

Haz una prueba sin grabar antes, para no improvisar comandos delante de la cámara.

## Montaje

- Voz de G y J sobre las imágenes; la cámara de cada uno aparece en un recuadro pequeño (esquina inferior derecha) durante su bloque.
- Subtítulos en español, texto blanco sobre franja oscura.
- Recorrido 3D de fondo: `node docs/video/render_tour.mjs http://localhost:3100 docs/video/out/tour.mp4` (≈ 17 min de render). Lo regenero cuando me digas, con el recorrido nuevo.
- Exporta a 1080p, MP4, máximo 5:00. Súbelo a YouTube como **no listado** o a Drive con acceso abierto, y envía el enlace a Juanfer para el informe.
