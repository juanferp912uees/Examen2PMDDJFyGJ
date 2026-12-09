# Alerta temprana de dengue y leptospirosis

Proyecto académico para estudiar si los datos epidemiológicos, de lluvia, clima y agua estancada pueden ayudar a identificar provincias de Ecuador con mayor riesgo de brotes después de lluvias intensas.

> **Estado:** etapa inicial. Este repositorio contiene la propuesta y material para preparar la exposición. El código, Docker Compose, los datos procesados, el modelo y el dashboard se construirán en las siguientes etapas; todavía no hay un sistema de predicción funcionando.

## Problema y objetivo

Después de lluvias fuertes, el agua estancada, el calor y la humedad pueden favorecer el dengue. La leptospirosis también puede propagarse por contacto con agua o suelo contaminados. Las autoridades necesitan tiempo para organizar brigadas, fumigación y campañas preventivas.

El objetivo es construir un prototipo que estime el riesgo por provincia con **2 a 4 semanas de anticipación** y genere un ranking para orientar la atención. El sistema sería una ayuda para priorizar revisiones; no diagnostica personas ni reemplaza las decisiones del MSP o de los GAD.

## Cómo se propone trabajar

1. Reunir los casos por provincia y semana epidemiológica, y los datos de lluvia, temperatura, humedad, agua estancada y población.
2. Crear productores que envíen los registros históricos a Kafka poco a poco, como una simulación de llegada en tiempo real.
3. Usar Spark en modo batch para limpiar e integrar los históricos, crear variables y comparar modelos.
4. Usar Spark Structured Streaming para leer mensajes de Kafka, calcular riesgo y publicar alertas en `alertas-riesgo`.
5. Guardar datos en HDFS en las zonas `/raw`, `/processed` y `/models`. Los datos procesados se guardarán en Parquet, organizados por año y semana epidemiológica.
6. Mostrar en un dashboard el nivel de riesgo por provincia, su evolución y un ranking para priorizar la intervención.

### Componentes en una frase

- **Kafka** recibe y organiza los mensajes en temas, por ejemplo `casos-reportados`, `clima` y `alertas-riesgo`.
- **Spark** lee esos datos, los combina y realiza los cálculos y las predicciones.
- **HDFS** guarda los archivos para consultarlos después; Spark es quien los procesa.

## Datos y evaluación previstos

- Casos: gacetas semanales de enfermedades transmitidas por vectores y eventos zoonóticos del MSP.
- Lluvia: CHIRPS.
- Temperatura y humedad: Open-Meteo Historical Weather API.
- Agua estancada e inundación: imágenes Sentinel-1, con Google Earth Engine.
- Población y límites provinciales: INEC o la alternativa HDX indicada en la consigna.

La consigna plantea entrenar con **2020–2024** y evaluar temporalmente con **2025–2026**. Se compararán al menos Random Forest y Gradient-Boosted Trees de Spark MLlib. La definición de brote de la consigna es superar el promedio histórico más dos desviaciones estándar. Se reportarán Recall, F1 y AUC; Recall es importante porque conviene reducir los brotes que el sistema no detecta.

La fecha de corte de las gacetas se anotará porque los datos del MSP pueden cambiar. Si una fuente falta para una semana o provincia, se documentará; no se debe inventar un valor ni asumir que la ausencia significa riesgo cero.

## Archivos versionados

```text
.
├── .gitignore
└── README.md
```

## Próximo paso

Revisar esta propuesta con el grupo y el docente; después añadir `docker-compose.yml` y comprobar que HDFS, Kafka y Spark puedan levantarse juntos. La meta de esa etapa será poder iniciar el entorno con un solo comando, como pide la consigna.
