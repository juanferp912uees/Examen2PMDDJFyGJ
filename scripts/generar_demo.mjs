import { mkdir, writeFile } from "node:fs/promises";

const provincias = [
  "Azuay", "Bolívar", "Cañar", "Carchi", "Chimborazo", "Cotopaxi",
  "El Oro", "Esmeraldas", "Galápagos", "Guayas", "Imbabura", "Loja",
  "Los Ríos", "Manabí", "Morona Santiago", "Napo", "Orellana", "Pastaza",
  "Pichincha", "Santa Elena", "Santo Domingo de los Tsáchilas", "Sucumbíos",
  "Tungurahua", "Zamora Chinchipe",
];
const enfermedades = ["dengue", "leptospirosis"];
const fechaSemana = "2026-11-23";
const anio = 2026;
const semana = 48;

function limitar(n, min = 0, max = 0.98) {
  return Math.max(min, Math.min(max, n));
}

function crearRegistro(nombre, indice, enfermedad, indiceEnfermedad) {
  const lluvia = 18 + ((indice * 23 + indiceEnfermedad * 29) % 145);
  const temperatura = 18 + ((indice * 7 + indiceEnfermedad * 3) % 13) / 2;
  const humedad = 55 + ((indice * 13 + indiceEnfermedad * 17) % 42);
  const agua = 2 + ((indice * 11 + indiceEnfermedad * 7) % 36);
  const casosPrevios = 5 + ((indice * 17 + indiceEnfermedad * 19) % 110);
  const densidad = 22 + ((indice * 83 + indiceEnfermedad * 31) % 780);
  const score = limitar(
    0.06 + lluvia / 145 * 0.28 + (temperatura - 18) / 7 * 0.12 +
    humedad / 100 * 0.16 + agua / 40 * 0.16 + casosPrevios / 120 * 0.18 +
    indiceEnfermedad * 0.02,
    0.04,
    0.96,
  );
  const nivel = score >= 0.67 ? "alto" : score >= 0.34 ? "medio" : "bajo";

  return {
    year: anio,
    epi_week: semana,
    week_start: fechaSemana,
    province: nombre,
    disease: enfermedad,
    cases_prev_1w: casosPrevios,
    cases_lag_1w: casosPrevios,
    cases_lag_2w: Math.max(0, casosPrevios - 7),
    cases_lag_3w: Math.max(0, casosPrevios - 12),
    cases_lag_4w: Math.max(0, casosPrevios - 4),
    rain_lag_1w: Math.round(lluvia * 0.72 * 10) / 10,
    rain_lag_2w: Math.round(lluvia * 0.88 * 10) / 10,
    rain_lag_3w: Math.round(lluvia * 1.06 * 10) / 10,
    rain_lag_4w: Math.round(lluvia * 0.91 * 10) / 10,
    temperature_mean_c: temperatura,
    humidity_mean_pct: humedad,
    water_area_pct: agua,
    population_density: densidad,
    risk_score: Math.round(score * 1000) / 1000,
    risk_level: nivel,
    source_mode: "sintetico_no_oficial",
  };
}

const casos = [];
const clima = [];
const riesgos = [];

provincias.forEach((provincia, indice) => {
  enfermedades.forEach((enfermedad, indiceEnfermedad) => {
    const registro = crearRegistro(provincia, indice, enfermedad, indiceEnfermedad);
    casos.push(registro);
    clima.push({
      year: anio,
      epi_week: semana,
      week_start: fechaSemana,
      province: provincia,
      rain_mm: registro.rain_lag_1w,
      temperature_mean_c: registro.temperature_mean_c,
      humidity_mean_pct: registro.humidity_mean_pct,
      water_area_pct: registro.water_area_pct,
      source_mode: "sintetico_no_oficial",
    });
    riesgos.push({
      province: provincia,
      disease: enfermedad,
      risk_score: registro.risk_score,
      risk_level: registro.risk_level,
      cases_prev_1w: registro.cases_prev_1w,
      rain_lag_1w: registro.rain_lag_1w,
      temperature_mean_c: registro.temperature_mean_c,
      humidity_mean_pct: registro.humidity_mean_pct,
      water_area_pct: registro.water_area_pct,
      source_mode: registro.source_mode,
    });
  });
});

const serie = Array.from({ length: 12 }, (_, indice) => {
  const pulso = (indice * 19 + 11) % 57;
  return {
    label: `SE ${37 + indice}`,
    rain_mm: 16 + ((indice * 13 + 27) % 118),
    dengue_cases: 8 + ((indice * 9 + pulso) % 76),
    leptospirosis_cases: 2 + ((indice * 5 + pulso / 2) % 31),
  };
});

const demo = {
  mode: "DEMOSTRACIÓN · DATOS SINTÉTICOS",
  is_synthetic: true,
  generated_at: new Date().toISOString(),
  week: { year: anio, number: semana, start: fechaSemana, label: `SE ${semana} · ${anio}` },
  note: "Cifras inventadas para mostrar el funcionamiento visual. No son observaciones del MSP, CHIRPS, Open-Meteo ni Sentinel-1.",
  provinces: riesgos,
  series: serie,
};

await mkdir("data/demo", { recursive: true });
await mkdir("web/data", { recursive: true });
await writeFile("data/demo/casos.jsonl", casos.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
await writeFile("data/demo/clima.jsonl", clima.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
await writeFile("web/data/demo.json", JSON.stringify(demo, null, 2) + "\n", "utf8");
console.log(`Datos demo sintéticos generados: ${casos.length} casos y ${clima.length} registros de clima.`);
