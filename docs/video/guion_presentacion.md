# Presentación en vivo · A tiempo (3 a 4 min hablados)

**G** = Gustavo, **J** = Juanfer. No hay diapositivas: la presentación es el mapa 3D.

**Preparación (1 min antes)**
1. Abre `http://localhost:3000/3d.html` (con Docker) o `http://localhost:3100/3d.html` (solo mapa). Pantalla completa con F11.
2. Pulsa **P**. Cada **→** (o Espacio) pasa al siguiente paso; **←** vuelve; **Esc** sale.
3. Si va lento: recarga con `?pr=1`. Plan B: reproduce `docs/video/out/tour_3d_1080p.mp4`.
4. Habla mientras la animación de cada paso corre (entra sola en 1 a 3 s). No leas el panel: cuéntalo con tus palabras.

| Paso | Qué se ve | Quién | Tiempo |
|---|---|---|---|
| 1 | Portada "A tiempo" | G | 0:15 |
| 2 | El problema (lluvia en movimiento) | G | 0:35 |
| 3 | Etapa 1 · Ingesta | J | 0:30 |
| 4 | Etapa 2 · Procesamiento (agua de Sentinel-1) | G | 0:30 |
| 5 | Etapa 3 · Modelo | J | 0:40 |
| 6 | Etapa 4 · Alerta (ranking) | G | 0:30 |
| 7 | Etapa 5 · Dashboard (52 semanas) | J | 0:40 |
| 8 | Galápagos | G | 0:20 |
| 9 | Cierre | J + G | 0:25 |

Total ≈ 4:05. Si te sobra tiempo o hay que acortar, salta los pasos 3 y 8 y quedas en ≈ 3:00.

## Texto

**1 · Portada (G)** — 0:15
Buenos días. Somos Gustavo y Juanfer, y les presentamos *A tiempo*: un sistema que avisa con semanas de anticipación dónde puede haber un brote de dengue o leptospirosis después de las lluvias en Ecuador.

**2 · El problema (G)** — 0:35
*(La lluvia avanza semana a semana.)* Cuando llueve fuerte, el agua se estanca. En agua estancada se reproduce el mosquito del dengue, y la leptospirosis se contagia por agua contaminada. Los casos suben entre dos y seis semanas después. Hoy el Ministerio reacciona cuando los casos ya aumentaron. Nosotros queremos que pueda actuar antes: fumigar, mandar brigadas, informar.

**3 · Etapa 1, ingesta (J)** — 0:30
Usamos cinco fuentes: casos del Ministerio de Salud, lluvia de CHIRPS, agua detectada por el radar Sentinel-1 en Earth Engine, temperatura y humedad de Open-Meteo, y población y relieve de WorldPop y SRTM. Todo entra por **Kafka**, como si llegara en tiempo real, semana a semana.

**4 · Etapa 2, procesamiento (G)** — 0:30
*(Guayas, con el agua en azul.)* Esto es agua real, medida por radar desde el espacio: el azul brillante sobre el terreno. **Spark** limpia y une todas las fuentes, calcula variables por provincia y semana, y lo guarda en **HDFS** en formato Parquet, particionado por año y semana.

**5 · Etapa 3, modelo (J)** — 0:40
*(Manabí.)* Entrenamos un Random Forest con Spark MLlib, con datos hasta 2024, y lo probamos en 2025 y 2026. Siempre validación temporal, nunca aleatoria, porque predecimos el futuro. Detecta el 97 % de los brotes de dengue, con un AUC de 0,93. Elegimos priorizar el recall: en salud pública es peor no avisar un brote que dar una falsa alarma. El costo es que, de cada diez alertas, cuatro son brotes reales.

**6 · Etapa 4, alerta (G)** — 0:30
*(Ranking en rojo.)* El modelo publica sus resultados en otro tópico de Kafka, `alertas-riesgo`. De ahí sale este ranking: las provincias en rojo son las que deberían recibir intervención primero. Hoy encabezan Manabí, Los Ríos y Esmeraldas.

**7 · Etapa 5, dashboard (J)** — 0:40
*(Las 52 semanas corren.)* Este es el dashboard. La altura y el color son el riesgo; las barras naranjas, los casos; las azules, la lluvia. Podemos recorrer las 52 semanas y ver cómo evoluciona. Por ejemplo, en solo seis semanas Manabí pasó de 279 a 519 casos semanales.

**8 · Galápagos (G)** — 0:20
Incluimos Galápagos con su propio relieve. En 2026 tuvo un brote real: más de seiscientos casos de dengue, y el modelo lo marca en riesgo alto.

**9 · Cierre (J y G)** — 0:25
**J:** Reconocemos límites: la leptospirosis tiene muy pocos datos para evaluarse y las cifras del Ministerio son preliminares.
**G:** A tiempo no confirma brotes: es una señal para decidir dónde mirar primero. Gracias.

## Posibles preguntas (respuestas cortas)

- **¿Por qué Random Forest?** Compara bien con GBT (recall 0,97 contra 0,99), pero tiene mejor precisión (0,45 contra 0,38) y es más estable.
- **¿Por qué no hay datos de leptospirosis válidos?** Solo hay 2024 a 2026; no alcanza para un canal endémico ni para validar. Está declarado como límite.
- **¿Es tiempo real?** Es una simulación: reproducimos el histórico en Kafka semana a semana. La arquitectura sirve igual con datos vivos.
- **¿Cómo definen "brote"?** Casos por encima del canal endémico: media más dos desviaciones, con ventana de ±2 semanas.
- **¿De dónde sale el agua?** Sentinel-1, banda VH menor a −22 dB (umbral sin calibrar; en laderas altas se ignora por sombra de radar).
- **¿Qué corre en Docker?** HDFS, Kafka en modo KRaft, Spark master, worker y streaming, y Nginx para el dashboard.
