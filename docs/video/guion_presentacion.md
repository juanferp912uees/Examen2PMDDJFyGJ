# Exposición en vivo · A tiempo (≈ 3:30 hablados, tope 5:00)

**J** = Juanfer (pasos 1 a 5) · **G** = Gustavo (pasos 6 a 9) · **Los dos** (paso 10). Sin intercalar.
Recurso único: el mapa 3D. Archivo: `dist/A-tiempo-3D.html` (doble clic, no necesita servidor).

## Antes de empezar

1. Abre `A-tiempo-3D.html` en Brave o Chrome, pantalla completa (F11).
2. Pulsa **P**. Quien habla en ese momento (o quien tenga el teclado) pulsa **→** para pasar de paso. **←** vuelve; **Esc** sale.
3. Si va lento: añade `?pr=1` al final de la dirección. Plan B: el video.
4. Habla con la pantalla a tu lado, sin leer el panel de la izquierda: tú explicas, el panel acompaña.
5. Tono: prototipo y señal de apoyo. Di "señal", "prioridad" y "en esta evaluación". Evita "detectamos brotes" y "agua estancada confirmada".
6. Cambio de turno: al terminar el paso 5, Juanfer dice "Gustavo, sigue" y Gustavo toma el teclado.

| Paso | Pantalla | Quién | Tiempo |
|---|---|---|---|
| 1 | Portada "A tiempo" | J | 0:15 |
| 2 | El problema (lluvia en movimiento) | J | 0:25 |
| 3 | Etapa 1 · Ingesta | J | 0:25 |
| 4 | Etapa 2 · Procesamiento | J | 0:25 |
| 5 | Etapa 3 · Modelo | J | 0:35 |
| 6 | Etapa 4 · Alerta (ranking) | G | 0:25 |
| 7 | Etapa 5 · Dashboard (52 semanas) | G | 0:30 |
| 8 | Galápagos | G | 0:15 |
| 9 | Límites | G | 0:20 |
| 10 | Gracias (cierre animado) | Los dos | 0:15 |

Total ≈ 3:30. Con transiciones, ≈ 4:00.

---

## PARTE 1 · JUANFER (pasos 1 a 5)

### Paso 1 · Portada · 0:15
**Pantalla:** el título "A tiempo" sobre el mapa, y debajo la línea de tecnologías.
**Tú:** saluda, presenta al equipo y da el tema.
> "Buenos días. Somos Juanfer y Gustavo, y les presentamos *A tiempo*: un prototipo que ayuda a decidir dónde revisar primero posibles aumentos de dengue y leptospirosis después de lluvias intensas en Ecuador."

**Pulsa →.**

### Paso 2 · El problema · 0:25
**Pantalla:** la lluvia avanza semana a semana. Panel: cadena *Lluvia → Agua estancada → Mosquitos → Casos*, que va apareciendo, y contadores de la semana.
**Tú:** habla mientras aparece la cadena, uno por uno.
> "Cuando llueve fuerte, puede acumularse agua. Eso favorece al mosquito del dengue, y la leptospirosis se asocia a agua contaminada. Los casos suelen aumentar semanas después. El reto es saber dónde mirar primero. No reemplazamos la vigilancia del Ministerio de Salud: damos una señal para ordenar prioridades."

**Pulsa →.**

### Paso 3 · Etapa 1, ingesta · 0:25
**Pantalla:** la barra de arriba marca "1 Ingesta". Partículas de luz entran desde la izquierda hacia el país. Panel: 24 provincias, 52 semanas, 5 fuentes y la lista de fuentes que aparece una a una.
**Tú:** señala las partículas con la mano o el cursor.
> "Reunimos cinco fuentes: casos de las gacetas del Ministerio de Salud, lluvia de CHIRPS, temperatura y humedad de Open-Meteo, población y relieve, y una señal de posible agua con el radar Sentinel-1. Todo entra por **Kafka**, que reproduce el histórico semana a semana para simular la llegada en tiempo real."

**Pulsa →.**

### Paso 4 · Etapa 2, procesamiento · 0:25
**Pantalla:** la cámara se acerca a Guayas con la capa de agua en azul. Panel: las provincias con mayor señal de agua.
**Tú:** señala lo azul.
> "Lo azul es una señal exploratoria del radar. Su umbral todavía no está calibrado, así que no confirma agua estancada por sí sola. **Spark** limpia y une todas las fuentes, calcula variables por provincia y semana, y guarda el resultado en **HDFS**, en formato Parquet."

**Pulsa →.**

### Paso 5 · Etapa 3, modelo · 0:35
**Pantalla:** la cámara va a Manabí, con un rótulo de riesgo. Panel: tres barras, Recall 97 %, AUC 93 % y Precisión 45 %, que se llenan.
**Tú:** espera a que las barras se llenen y señálalas.
> "Comparamos dos modelos de Spark MLlib: Random Forest y GBT. Entrenamos con datos hasta 2024 y evaluamos en 2025 y 2026, separando en el tiempo, nunca al azar. Para dengue, Random Forest obtuvo cerca de 97 % de recall y un AUC de 0,93. Priorizamos el recall porque en salud pública es costoso no avisar. El costo es la precisión: 0,45, o sea, también hay falsas alarmas. Son métricas de esta evaluación, no una garantía de resultados futuros."

**Cambio de turno:** "Gustavo, sigue." → Gustavo toma el teclado y pulsa →.

---

## PARTE 2 · GUSTAVO (pasos 6 a 9)

### Paso 6 · Etapa 4, alerta · 0:25
**Pantalla:** la barra marca "4 Alerta". Partículas rojas apuntan a las provincias de mayor riesgo; anillos rojos pulsan en el suelo; rótulos "MANABÍ · alto", etc. Panel: ranking con las 5 primeras.
**Tú:** señala el ranking y los anillos.
> "Spark publica el resultado en otro tópico de Kafka, `alertas-riesgo`, con la provincia, la semana y el nivel de riesgo. De ahí sale este ranking, que sirve para comparar provincias. Hoy encabezan Manabí, Los Ríos y Esmeraldas. Los anillos rojos marcan dónde el modelo señala riesgo alto."

**Pulsa →.**

### Paso 7 · Etapa 5, dashboard · 0:30
**Pantalla:** las 52 semanas corren solas. Panel: semana actual, casos, provincias en riesgo alto, minigráfico y la frase "En solo 6 semanas, Manabí pasó de 279 a 519 casos semanales".
**Tú:** deja correr unos segundos antes de hablar; señala el minigráfico.
> "Este es el dashboard. La altura y el color del terreno son el riesgo calculado; las barras naranjas, los casos; las azules, la lluvia. Podemos recorrer las 52 semanas y ver cómo cambia el mapa. Por ejemplo, en Manabí los casos semanales pasaron de 279 a 519 en solo seis semanas. Sirve para explorar patrones y enfocar la revisión, no para afirmar que ya hay un brote."

**Pulsa →.**

### Paso 8 · Galápagos · 0:15
**Pantalla:** la cámara vuela a las islas, con su propio relieve y un rótulo "casos en 2026".
> "Incluimos Galápagos con su propio relieve. En 2026 el archipiélago registró su serie más alta de dengue en este periodo, y el modelo lo ubica en riesgo alto."

**Pulsa →.**

### Paso 9 · Límites · 0:20
**Pantalla:** vista general del país. Panel: 97 % de recall, 2–4 semanas de anticipación y los límites.
> "El prototipo tiene límites: las cifras del Ministerio son preliminares, el umbral de agua requiere calibración y hay pocos años de leptospirosis para evaluarla con solidez. Por eso *A tiempo* es una señal de apoyo para decidir dónde mirar primero. No confirma brotes ni reemplaza el criterio sanitario."

**Pulsa →.**

---

## PASO 10 · CIERRE (los dos) · 0:15

**Pantalla:** el país gira lentamente, las 52 semanas corren, los anillos pulsan y aparece "Gracias" con las tecnologías (Kafka, Spark, HDFS, Earth Engine, Sentinel-1, CHIRPS) y los nombres.
**Los dos, uno al lado del otro:** dejadla correr unos 8 segundos sin hablar y luego.
> **Gustavo:** "*A tiempo*: priorizar hoy, para actuar antes de que los casos se disparen."
> **Los dos:** "Gracias. ¿Preguntas?"

Dejad la pantalla de cierre mientras responden. Si hace falta mostrar algo, pulsa **Esc** y usad el mapa libre: ranking, semanas y Galápagos.

---

## Preguntas probables (respuestas cortas)

- **¿Por qué Random Forest y no GBT?** GBT tuvo más recall (0,99) pero menos precisión (0,38 frente a 0,45). Elegimos el equilibrio con menos falsas alarmas.
- **¿Es tiempo real?** Es una simulación: reproducimos el histórico en Kafka. La arquitectura serviría igual con datos vivos.
- **¿Cómo definen "brote"?** Casos por encima del canal endémico: media más dos desviaciones, ventana de ±2 semanas, excluyendo el año evaluado.
- **¿Por qué la leptospirosis no se evalúa bien?** Solo hay datos de 2024 a 2026; no alcanza para un canal endémico ni para validar. Está declarado como límite.
- **¿Qué es el azul del mapa?** Píxeles con retrodispersión VH menor a −22 dB en Sentinel-1. Es una señal sin calibrar; en laderas altas se ignora por la sombra del radar.
- **¿Qué corre en Docker?** HDFS, Kafka en modo KRaft, Spark (master, worker y streaming) y Nginx para el dashboard.
- **¿La etiqueta de entrenamiento mira al futuro?** Usa años futuros dentro de la línea base del canal; está declarado en las limitaciones del README.
- **¿De dónde salen los datos de casos?** De las gacetas del Ministerio de Salud (PDF): extrajimos las tablas y digitalizamos los gráficos. Corte: gaceta 45, semana epidemiológica 44 de 2026.
