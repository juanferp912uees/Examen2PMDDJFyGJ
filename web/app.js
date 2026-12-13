const DATA_URLS = ["/data/live/latest.json", "/data/demo.json"];
const SERIES_URL = "/data/series.json";
const MAP_URL = "/data/provincias-ecuador.geojson";
const SVG_NS = "http://www.w3.org/2000/svg";
const state = { series: null, data: null, map: null, disease: "dengue", province: null, demo: false };

const $ = (selector) => document.querySelector(selector);

function key(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function el(name, attributes = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  if (parent) parent.append(node);
  return node;
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`No se pudo cargar ${url}`);
  return response.json();
}

async function loadData() {
  for (const url of DATA_URLS) {
    try {
      state.data = await getJson(url);
      state.demo = url.endsWith("demo.json") || state.data.is_synthetic === true;
      return;
    } catch {
      // Si todavía no hay un micro-lote de Kafka, se conserva la vista local.
    }
  }
  state.data = { provinces: [], series: [] };
}

function records() {
  const source = state.data?.provinces || [];
  const byProvince = new Map();
  for (const row of source) {
    if (key(row.disease) !== key(state.disease)) continue;
    const id = key(row.province);
    const old = byProvince.get(id);
    if (!old || Number(row.epi_week || 0) >= Number(old.epi_week || 0)) byProvince.set(id, row);
  }
  return [...byProvince.values()].sort((a, b) => Number(b.risk_score || 0) - Number(a.risk_score || 0));
}

function level(row) {
  const score = Number(row?.risk_score);
  return row?.risk_level || (score >= 0.67 ? "alto" : score >= 0.34 ? "medio" : "bajo");
}

function mapFill(row) {
  if (!row) return "#d6d8d0";
  return ({ alto: "#d96b4f", medio: "#d2a34b", bajo: "#9eb7a0" })[level(row)] || "#d6d8d0";
}

function rings(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

function bounds(features) {
  const all = [];
  for (const feature of features) {
    for (const ring of rings(feature.geometry)) all.push(...ring);
  }
  return {
    minX: Math.min(...all.map((point) => point[0])),
    maxX: Math.max(...all.map((point) => point[0])),
    minY: Math.min(...all.map((point) => point[1])),
    maxY: Math.max(...all.map((point) => point[1])),
  };
}

function pathFor(feature, box) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const source = bounds([feature]);
  const allFeatures = state.map.features.filter((item) => key(item.properties?.name) !== "galapagos" && item.geometry.type !== "LineString");
  const mainland = bounds(allFeatures);
  const scale = Math.min(width / (mainland.maxX - mainland.minX), height / (mainland.maxY - mainland.minY));
  const mapWidth = (mainland.maxX - mainland.minX) * scale;
  const mapHeight = (mainland.maxY - mainland.minY) * scale;
  const offsetX = box.left + (width - mapWidth) / 2;
  const offsetY = box.top + (height - mapHeight) / 2;
  const island = key(feature.properties?.name) === "galapagos";
  if (island) {
    const islandScale = Math.min(0.014, 110 / Math.max(1, source.maxX - source.minX), 66 / Math.max(1, source.maxY - source.minY));
    const sw = (source.maxX - source.minX) * islandScale;
    const sh = (source.maxY - source.minY) * islandScale;
    return rings(feature.geometry).map((ring) => ring.map(([x, y], index) => {
      const px = 421 + (110 - sw) / 2 + (x - source.minX) * islandScale;
      const py = 352 + (66 - sh) / 2 + (source.maxY - y) * islandScale;
      return `${index ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
    }).join(" ") + " Z").join(" ");
  }
  return rings(feature.geometry).map((ring) => ring.map(([x, y], index) => {
    const px = offsetX + (x - mainland.minX) * scale;
    const py = offsetY + (mainland.maxY - y) * scale;
    return `${index ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
  }).join(" ") + " Z").join(" ");
}

function renderMap() {
  const svg = $("#ecuador-map");
  svg.replaceChildren();
  const inset = el("rect", { x: 411, y: 342, width: 128, height: 88, rx: 2, class: "map-inset" }, svg);
  inset.setAttribute("aria-hidden", "true");
  el("text", { x: 420, y: 357, class: "map-inset-label" }, svg).textContent = "GALÁPAGOS";
  const current = new Map(records().map((row) => [key(row.province), row]));
  const features = state.map.features.filter((feature) => feature.geometry.type !== "LineString" && feature.properties?.name);

  for (const feature of features) {
    const name = feature.properties.name;
    const row = current.get(key(name));
    const shape = el("path", {
      d: pathFor(feature, { left: 14, top: 16, right: 397, bottom: 448 }),
      fill: mapFill(row),
      class: `province-shape${state.province && key(state.province) === key(name) ? " selected" : ""}`,
      tabindex: "0",
      role: "button",
      "aria-label": `${name}: ${row ? `${level(row)}, ${Math.round(Number(row.risk_score) * 100)}%` : "sin dato"}`,
    }, svg);
    const title = el("title", {}, shape);
    title.textContent = `${name} · ${row ? level(row) : "sin dato"}`;
    shape.addEventListener("click", () => selectProvince(name));
    shape.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectProvince(name);
      }
    });
    shape.addEventListener("pointerenter", () => {
      const tooltip = $("#map-tooltip");
      tooltip.hidden = false;
      tooltip.textContent = row ? `${name} · ${level(row)} · ${Math.round(Number(row.risk_score) * 100)}%` : `${name} · sin dato`;
    });
    shape.addEventListener("pointerleave", () => { $("#map-tooltip").hidden = true; });
  }
  el("text", { x: 420, y: 421, class: "map-inset-label" }, svg).textContent = "ECUADOR INSULAR";
  $("#province-count").textContent = String(new Set(features.map((feature) => key(feature.properties.name))).size);
}

function selectProvince(name) {
  state.province = name;
  renderMap();
  renderRanking();
  renderSelected();
  renderChart();
}

function renderRanking() {
  const list = $("#ranking-list");
  list.replaceChildren();
  const rows = records();
  $("#ranking-count").textContent = `${rows.length} PROVINCIAS`;
  for (const [index, row] of rows.slice(0, 8).entries()) {
    const item = document.createElement("li");
    item.className = "rank-row";
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.setAttribute("aria-label", `Seleccionar ${row.province}, nivel ${level(row)}`);
    const no = document.createElement("span"); no.className = "rank-no"; no.textContent = String(index + 1).padStart(2, "0");
    const name = document.createElement("span"); name.className = "rank-name"; name.textContent = row.province;
    const score = document.createElement("span"); score.className = "rank-score"; score.textContent = `${Math.round(Number(row.risk_score || 0) * 100)}%`;
    const label = document.createElement("span"); label.className = `rank-level ${level(row)}`; label.textContent = level(row);
    item.append(no, name, score, label);
    item.addEventListener("click", () => selectProvince(row.province));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectProvince(row.province); }
    });
    list.append(item);
  }
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.className = "panel-intro";
    empty.textContent = "Aún no hay alertas para esta enfermedad.";
    list.append(empty);
  }
}

function renderSelected() {
  const chosen = records().find((row) => key(row.province) === key(state.province));
  $("#selected-name").textContent = chosen?.province || "Elige una provincia";
  $("#selected-level").textContent = chosen ? `SEÑAL ${level(chosen)} · ${Math.round(Number(chosen.risk_score || 0) * 100)}%` : "—";
  if (!chosen) {
    $("#selected-detail").textContent = "Pulsa una zona del mapa o un nombre del ranking.";
    return;
  }
  const cases = chosen.cases_lag_1w ?? chosen.cases_prev_1w;
  const rain = chosen.rain_lag_1w;
  const parts = [];
  if (cases != null) parts.push(`${Math.round(Number(cases))} casos previos`);
  if (rain != null) parts.push(`${Number(rain).toFixed(0)} mm de lluvia`);
  $("#selected-detail").textContent = parts.length ? parts.join(" · ") : `Semana epidemiológica ${chosen.epi_week || state.data.week?.number || "actual"}.`;
}

function renderChart() {
  const svg = $("#timeline-chart");
  svg.replaceChildren();
  const entry = Object.entries(state.series || {}).find(([name]) => key(name) === key(state.province));
  const real = entry?.[1] || state.series?.ECUADOR || [];
  const series = state.demo ? (state.data?.series || []) : real;
  const where = entry ? state.province : "Ecuador (promedio de lluvia, suma de casos)";
  $("#chart-caption").textContent = state.demo ? "Serie sintética · provincia seleccionada" : `Últimas ${series.length} semanas · ${where}`;
  $("#chart-note").textContent = state.demo
    ? "La serie usa cifras inventadas para mostrar el gráfico; no representa observaciones epidemiológicas ni lluvia oficial."
    : "Casos: gacetas MSP (dengue digitalizado de los gráficos; leptospirosis solo desde 2024). Lluvia: CHIRPS vía Earth Engine.";
  if (!series.length) {
    el("text", { x: 24, y: 82, class: "chart-axis-label" }, svg).textContent = "Todavía no hay una serie semanal verificada para graficar.";
    return;
  }
  const left = 48, right = 1020, top = 22, bottom = 214;
  const max = Math.max(10, ...series.flatMap((row) => [Number(row.rain_mm || 0), Number(row.dengue_cases || 0), Number(row.leptospirosis_cases || 0)]));
  for (let line = 0; line < 4; line++) {
    const y = top + ((bottom - top) / 3) * line;
    el("line", { x1: left, y1: y, x2: right, y2: y, class: "chart-grid" }, svg);
    el("text", { x: 8, y: y + 3, class: "chart-axis-label" }, svg).textContent = `${Math.round(max * (1 - line / 3))}`;
  }
  const x = (index) => left + (series.length < 2 ? 0 : index * (right - left) / (series.length - 1));
  const y = (value) => bottom - Number(value || 0) / max * (bottom - top);
  const barWidth = Math.min(34, (right - left) / series.length * 0.44);
  for (const [index, row] of series.entries()) {
    const cx = x(index);
    el("rect", { x: cx - barWidth / 2, y: y(row.rain_mm), width: barWidth, height: bottom - y(row.rain_mm), class: "chart-bar" }, svg);
    if (index % 2 === 0 || index === series.length - 1) {
      el("text", { x: cx, y: 239, class: "chart-axis-label", "text-anchor": "middle" }, svg).textContent = row.label;
    }
  }
  for (const [field, className, color] of [["dengue_cases", "chart-line-dengue", "#28695e"], ["leptospirosis_cases", "chart-line-lepto", "#d96b4f"]]) {
    const valid = series.map((row, index) => [row, index]).filter(([row]) => row[field] != null);
    if (!valid.length) continue;
    el("polyline", { points: valid.map(([row, index]) => `${x(index)},${y(row[field])}`).join(" "), class: className }, svg);
    valid.forEach(([row, index]) => el("circle", { cx: x(index), cy: y(row[field]), r: 3.4, fill: color, class: "chart-point" }, svg));
  }
}

function renderHeader() {
  const label = state.demo ? "DEMO SINTÉTICA" : "DATOS PROCESADOS";
  $("#mode-label").textContent = label;
  $("#source-label").textContent = state.demo ? "FUENTE: EJEMPLO LOCAL" : (state.data?.scoring_method || "FUENTE: KAFKA + SPARK").toUpperCase();
  $("#updated-label").textContent = state.demo ? "DATOS DE EJEMPLO" : `MICROLOTE ${state.data?.batch_id ?? "·"}`;
  if (!state.demo) {
    $("#demo-banner").classList.add("is-live");
    $("#demo-banner p").innerHTML = "<strong>Datos procesados.</strong> La señal prioriza una revisión y no confirma un brote.";
  }
  const week = state.data?.week;
  if (week?.label) $("#week-label").textContent = week.label;
  else if (state.data?.provinces?.[0]) $("#week-label").textContent = `SE ${state.data.provinces[0].epi_week} · ${state.data.provinces[0].year}`;
}

async function start() {
  try {
    [state.map, state.series] = await Promise.all([getJson(MAP_URL), getJson(SERIES_URL).catch(() => null), loadData()]);
  } catch (error) {
    console.error(error);
    $("#province-count").textContent = "—";
  }
  if (state.demo && !state.data?.series?.length) {
    try {
      const fixture = await getJson(DATA_URLS[1]);
      state.data = { ...fixture, ...state.data, series: fixture.series, week: state.data.week || fixture.week };
    } catch { /* El mapa y el ranking siguen disponibles aunque no haya serie. */ }
  }
  renderHeader();
  renderMap();
  renderRanking();
  state.province = records()[0]?.province || state.map?.features.find((feature) => feature.properties?.name)?.properties.name || null;
  renderMap();
  renderSelected();
  renderChart();
  $("#disease-select").addEventListener("change", (event) => {
    state.disease = event.target.value;
    state.province = records()[0]?.province || null;
    renderMap(); renderRanking(); renderSelected(); renderChart();
  });
  window.setInterval(async () => {
    const current = state.province;
    try {
      const live = await getJson(DATA_URLS[0]);
      if (!live.is_synthetic) {
        state.data = live; state.demo = false; state.province = current;
        renderHeader(); renderMap(); renderRanking(); renderSelected(); renderChart();
      }
    } catch { /* El siguiente micro-lote actualizará la vista. */ }
  }, 12000);
}

start();
