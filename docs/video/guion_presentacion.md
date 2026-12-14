# Exposición en vivo · A tiempo (3 min de texto, margen hasta 5)

**G** = Gustavo, **J** = Juanfer. Reparto por bloques, sin intercalar: **Gustavo pasos 1 a 5** (problema, datos y modelo) y **Juanfer pasos 6 a 9** (alerta, dashboard y cierre). Recurso único: el mapa 3D (`3d.html`). No hacen falta diapositivas.

**Antes de empezar**
1. Docker encendido y `http://localhost:3000/3d.html` en pantalla completa (F11). Sin Docker: `http://localhost:3100/3d.html` con `python -m http.server 3100` dentro de `web/`.
2. Pulsa **P** y avanza con **→** (o Espacio); **←** vuelve; **Esc** sale.
3. Si va lento, recarga con `?pr=1`. Plan B: reproducir el video.
4. Habla mientras corre la animación; no leas el panel de la izquierda.
5. Tono: prototipo y señal de apoyo. Evita decir "detectamos brotes" o "agua estancada confirmada"; usa "señal", "prioridad", "en esta evaluación".

| Paso | Pantalla | Quién | Tiempo |
|---|---|---|---|
| 1 | Portada | G | 0:15 |
| 2 | El problema (lluvia en movimiento) | G | 0:25 |
| 3 | Etapa 1 · Ingesta | G | 0:20 |
| 4 | Etapa 2 · Procesamiento (señal de agua) | G | 0:20 |
| 5 | Etapa 3 · Modelo | G | 0:30 |
| 6 | Etapa 4 · Alerta (ranking) | J | 0:20 |
| 7 | Etapa 5 · Dashboard (52 semanas) | J | 0:25 |
| 8 | Galápagos | J | 0:10 |
| 9 | Cierre | J, luego los dos | 0:25 |

Total ≈ 3:10 de habla. Con pausas y transiciones, entra en 4 min. Si te piden 5, deja que cada paso respire o abre el modo libre para responder preguntas.

## Texto

**1 · Portada (G)**
Buenos días. Somos Gustavo y Juanfer, y presentamos *A tiempo*, un prototipo que ayuda a decidir dónde revisar primero posibles aumentos de dengue y leptospirosis después de lluvias intensas en Ecuador.

**2 · El problema (G)**
*(La lluvia avanza semana a semana.)* Después de lluvias fuertes puede acumularse agua, y eso favorece al mosquito del dengue; la leptospirosis se asocia a agua contaminada. Los aumentos de casos suelen aparecer semanas después. El reto es saber dónde mirar primero. No reemplazamos la vigilancia del Ministerio de Salud: ofrecemos una señal para ordenar prioridades.

**3 · Etapa 1, ingesta (G)**
Reunimos cinco fuentes: casos de las gacetas del Ministerio de Salud, lluvia de CHIRPS, temperatura y humedad de Open-Meteo, población y relieve, y una señal de posible agua con Sentinel-1. Todo entra por **Kafka**, que reproduce el histórico semana a semana para simular la llegada en tiempo real.

**4 · Etapa 2, procesamiento (G)**
*(Guayas, con la señal de agua en azul.)* Lo azul es una señal exploratoria del radar Sentinel-1. Su umbral todavía no está calibrado, así que no confirma agua estancada por sí sola. **Spark** limpia y une las fuentes, calcula variables por provincia y semana, y guarda el resultado en **HDFS** en Parquet.

**5 · Etapa 3, modelo (G)**
*(Manabí.)* Comparamos Random Forest y GBT de Spark MLlib. Entrenamos con datos hasta 2024 y evaluamos en 2025 y 2026, siempre separando en el tiempo, no al azar. Para dengue, Random Forest obtuvo cerca de 97 % de recall y un AUC de 0,93. Priorizamos el recall porque en salud pública es costoso no avisar. El costo es la precisión: 0,45, o sea, también hay falsas alarmas. Son métricas de esta evaluación, no una garantía de resultados futuros.

**6 · Etapa 4, alerta (J)**
*(Ranking en rojo.)* Spark publica el resultado en el tópico `alertas-riesgo` de Kafka: provincia, semana y nivel de riesgo. De ahí sale este ranking, que sirve para comparar provincias. Hoy encabezan Manabí, Los Ríos y Esmeraldas.

**7 · Etapa 5, dashboard (J)**
*(Corren las 52 semanas.)* En el mapa, la altura y el color son el riesgo calculado; las barras naranjas son casos y las azules, lluvia. Podemos recorrer las semanas: en Manabí, por ejemplo, los casos semanales pasaron de 279 a 519 en seis semanas. Sirve para explorar patrones, no para afirmar que ya hay un brote.

**8 · Galápagos (J)**
Incluimos Galápagos con su propio relieve: en 2026 el archipiélago registró su serie más alta de dengue en este periodo, y el modelo lo ubica en riesgo alto.

**9 · Cierre (J y G)**
**J:** (cierre) Tiene límites: las cifras del Ministerio son preliminares, el umbral de agua requiere calibración y hay pocos años de leptospirosis para evaluarla con solidez.
**J:** Por eso *A tiempo* es una señal de apoyo para decidir dónde mirar primero; no confirma brotes ni reemplaza el criterio sanitario.
**Los dos:** Gracias.

## Preguntas probables

- **¿Por qué Random Forest y no GBT?** GBT tuvo más recall (0,99) pero menor precisión (0,38 frente a 0,45). Elegimos el equilibrio con menos falsas alarmas.
- **¿Es tiempo real?** Es una simulación: reproducimos el histórico en Kafka. La arquitectura serviría igual con datos vivos.
- **¿Cómo definen "brote"?** Casos por encima del canal endémico: media más dos desviaciones, con ventana de ±2 semanas, excluyendo el año evaluado.
- **¿Por qué la leptospirosis no se evalúa bien?** Solo hay datos de 2024 a 2026; no alcanza para un canal endémico ni para validar. Está declarado como límite.
- **¿Qué es el agua azul?** Píxeles con retrodispersión VH menor a −22 dB en Sentinel-1. Es una señal sin calibrar; en laderas altas se ignora por la sombra del radar.
- **¿Qué corre en Docker?** HDFS, Kafka en modo KRaft, Spark (master, worker y streaming) y Nginx para el dashboard.
- **¿Y la etiqueta de entrenamiento?** Usa años futuros dentro de la línea base del canal; está declarado en las limitaciones del README.
