import * as THREE from "three";
import { OrbitControls } from "/vendor/OrbitControls.js";

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const key = (v = "") => String(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const canon = (k) => (k.startsWith("santodomingo") ? "santodomingo" : k === "caar" ? "canar" : k);
const S = 1 / 1000; // unidades del GeoJSON -> unidades de escena

const state = { disease: "dengue", layer: "riesgo", week: 0, play: false, cine: false, selected: null, hover: null, W: null };

// ---------- utilidades de color ----------
const stops = [[0, "#2fbf8f"], [0.34, "#e8c547"], [0.67, "#ef7b45"], [1, "#d1242f"]].map(([p, c]) => [p, new THREE.Color(c)]);
function riskColor(s, out = new THREE.Color()) {
  s = Math.max(0, Math.min(1, s));
  for (let i = 1; i < stops.length; i++) if (s <= stops[i][0]) {
    const [p0, c0] = stops[i - 1], [p1, c1] = stops[i];
    return out.copy(c0).lerp(c1, (s - p0) / (p1 - p0));
  }
  return out.copy(stops[3][1]);
}
const level = (s) => (s == null ? "—" : s >= 0.67 ? "alto" : s >= 0.34 ? "medio" : "bajo");
const lvColor = { alto: "#e5484d", medio: "#e8c547", bajo: "#2fbf8f", "—": "#8fa8bf" };

// ---------- escena ----------
const canvas = $("#c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x050b14);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x050b14, 0.045);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
camera.position.set(-1.5, 15, 12.5);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 3; controls.maxDistance = 30; controls.target.set(0.4, 0, 0.3);
scene.add(new THREE.HemisphereLight(0xb5d6ff, 0x16263a, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-6, 12, 5); scene.add(sun);
const rim = new THREE.DirectionalLight(0x3a8dff, 0.7); rim.position.set(8, 4, -8); scene.add(rim);

// océano animado
const oceanMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { t: { value: 0 } },
  vertexShader: "varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 v;uniform float t;
    void main(){float w=sin(v.x*2.2+t)*.5+sin(v.y*3.1-t*1.3)*.5+sin((v.x+v.y)*1.7+t*.7)*.5;
    float d=length(v)/26.;vec3 c=mix(vec3(.02,.12,.24),vec3(.01,.04,.09),clamp(d,0.,1.));
    c+=vec3(.05,.2,.35)*(w*.5+.5)*.35*(1.-d);gl_FragColor=vec4(c,.96);}`,
});
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), oceanMat);
ocean.rotation.x = -Math.PI / 2; ocean.position.y = -0.03; scene.add(ocean);
const grid = new THREE.GridHelper(40, 80, 0x1b3a5a, 0x0e2236); grid.position.y = -0.02; grid.material.transparent = true; grid.material.opacity = 0.25; scene.add(grid);

// ---------- datos ----------
const [geo, W, live] = await Promise.all([
  fetch("/data/provincias-ecuador.geojson").then((r) => r.json()),
  fetch("/data/weekly.json", { cache: "no-store" }).then((r) => r.json()),
  fetch("/data/live/latest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
]);
state.W = W; state.week = W.weeks.length - 1;
$("#cut").textContent = W.cut;
const dataByKey = new Map(Object.entries(W.provinces).map(([n, v]) => [canon(key(n)), { name: n, ...v }]));

// ---------- geometría ----------
let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
const eachPt = (c, f) => (typeof c[0] === "number" ? f(c) : c.forEach((i) => eachPt(i, f)));
geo.features.filter((f) => f.properties?.name && /Polygon$/.test(f.geometry.type)).forEach((f) => eachPt(f.geometry.coordinates, ([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }));
const cx0 = (minX + maxX) / 2, cy0 = (minY + maxY) / 2;
const P = ([x, y]) => new THREE.Vector2((x - cx0) * S, (y - cy0) * S);

const provinces = []; // {key,name,mesh,water,cx,cz,pts,bar,rbar,h,targetH,data}
const group = new THREE.Group(); scene.add(group);
for (const f of geo.features) {
  if (!f.properties?.name || !/Polygon$/.test(f.geometry.type)) continue; // se omite el trazo del recuadro insular
  const k = canon(key(f.properties.name));
  const data = dataByKey.get(k);
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const shapes = polys.map((poly) => {
    const sh = new THREE.Shape(poly[0].map(P));
    poly.slice(1).forEach((h) => sh.holes.push(new THREE.Path(h.map(P))));
    return sh;
  });
  const geom = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2fbf8f, roughness: 0.55, metalness: 0.15, emissive: 0x000000 });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.scale.y = 0.08;
  mesh.userData.k = k;
  group.add(mesh);
  // capa de agua sobre la cima
  const wmat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { t: oceanMat.uniforms.t, a: { value: 0 } },
    vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 p;uniform float t,a;void main(){float r=sin(p.x*9.+t*2.)*sin(p.z*9.-t*1.7)*.5+.5;
      gl_FragColor=vec4(mix(vec3(.1,.45,.9),vec3(.55,.85,1.),r*.6),a*(.55+.45*r));}`,
  });
  const wmesh = new THREE.Mesh(geom, wmat); wmesh.scale.y = 0.0001; wmesh.visible = false; wmesh.renderOrder = 2;
  group.add(wmesh);
  // puntos del contorno y centroide del polígono más grande
  const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0].map(P);
  const c = ring.reduce((s, v) => s.add(v), new THREE.Vector2()).multiplyScalar(1 / ring.length);
  provinces.push({ key: k, name: data?.name || f.properties.name, mesh, wmesh, cx: c.x, cz: -c.y, pts: ring, h: 0.08, targetH: 0.08, data, color: new THREE.Color(0x2fbf8f), tcolor: new THREE.Color(0x2fbf8f) });
}
const byKey = new Map(provinces.map((p) => [p.key, p]));

// barras de casos (naranja) y lluvia (azul)
const barGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 14); barGeo.translate(0, 0.5, 0);
for (const p of provinces) {
  p.bar = new THREE.Mesh(barGeo, new THREE.MeshStandardMaterial({ color: 0xff9f43, emissive: 0xff7a00, emissiveIntensity: 0.9, roughness: 0.4 }));
  p.rbar = new THREE.Mesh(barGeo, new THREE.MeshStandardMaterial({ color: 0x35a7ff, emissive: 0x1a6fd0, emissiveIntensity: 0.7, transparent: true, opacity: 0.75 }));
  p.rbar.scale.set(0.8, 0.01, 0.8);
  p.bar.scale.y = p.rbar.scale.y = 0.01;
  p.bar.position.set(p.cx, 0.1, p.cz); p.rbar.position.set(p.cx + 0.13, 0.1, p.cz);
  scene.add(p.bar, p.rbar);
}

// lluvia: partículas asignadas a provincias
const NP = 4500;
const rainPos = new Float32Array(NP * 3), rainAlive = new Float32Array(NP), rainProv = new Uint16Array(NP), rainSpeed = new Float32Array(NP), rainThr = new Float32Array(NP);
const live_ps = provinces.filter((p) => p.data);
for (let i = 0; i < NP; i++) {
  const p = live_ps[i % live_ps.length]; rainProv[i] = provinces.indexOf(p);
  const v = p.pts[Math.floor(Math.random() * p.pts.length)];
  rainPos[i * 3] = v.x + (Math.random() - 0.5) * 0.25; rainPos[i * 3 + 1] = Math.random() * 6; rainPos[i * 3 + 2] = -v.y + (Math.random() - 0.5) * 0.25;
  rainSpeed[i] = 2.2 + Math.random() * 2.2; rainThr[i] = Math.random();
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
rainGeo.setAttribute("alive", new THREE.BufferAttribute(rainAlive, 1));
const rain = new THREE.Points(rainGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: "attribute float alive;varying float a;void main(){a=alive;gl_PointSize=alive*1.8;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying float a;void main(){if(a<.5)discard;gl_FragColor=vec4(.55,.8,1.,.32);}",
}));
rain.frustumCulled = false; scene.add(rain);

// etiquetas
const labelEls = new Map();
for (const p of provinces) {
  const d = document.createElement("div"); d.className = "lbl"; d.textContent = p.name; d.style.display = "none"; document.body.append(d); labelEls.set(p, d);
}

// ---------- lógica de datos por semana ----------
const dKey = () => (state.disease === "dengue" ? "dengue" : "leptospirosis");
const val = (p, field, w = state.week) => p.data?.[field]?.[w] ?? null;
const risk = (p, w = state.week) => val(p, "risk_" + dKey(), w);
const maxCases = () => {
  let m = 1; for (const p of provinces) for (const v of p.data?.[dKey()] || []) if (v > m) m = v; return m;
};
let CASES_MAX = maxCases();

function applyWeek() {
  const w = state.week;
  const lab = W.weeks[w].label; $("#wk").textContent = lab; $("#slider").value = w;
  for (const p of provinces) {
    if (!p.data) { p.targetH = 0.05; p.tcolor.set(0x1b2a3a); p.wmesh.visible = false; continue; }
    const r = risk(p, w), water = val(p, "water", w), rn = val(p, "rain", w), cs = val(p, dKey(), w);
    p.targetH = 0.1 + (r ?? 0.05) * 1.5;
    if (state.layer === "riesgo") r == null ? p.tcolor.set(0x24384c) : riskColor(r, p.tcolor);
    else if (state.layer === "agua") p.tcolor.set(0x12263a).lerp(new THREE.Color(0x35a7ff), Math.min(1, (water ?? 0) / W.water_p95));
    else p.tcolor.set(0x12263a).lerp(new THREE.Color(0x7b6cff), Math.min(1, (rn ?? 0) / W.rain_p95));
    const wi = Math.min(1, (water ?? 0) / W.water_p95);
    p.waterA = wi; p.wmesh.visible = wi > 0.04;
    p.bar.userData.th = cs == null ? 0.01 : 0.05 + Math.sqrt(cs / CASES_MAX) * 2.4;
    p.rbar.userData.th = rn == null ? 0.01 : 0.05 + Math.min(1.4, rn / W.rain_p95) * 1.6;
    // lluvia: fracción de partículas vivas
    p.rainFrac = Math.min(1, (rn ?? 0) / W.rain_p95);
  }
  const rp = rainGeo.attributes.alive.array;
  for (let i = 0; i < NP; i++) rp[i] = rainThr[i] < (provinces[rainProv[i]].rainFrac || 0) ? 1 : 0;
  rainGeo.attributes.alive.needsUpdate = true;
  $("#note").style.borderColor = state.disease === "leptospirosis" ? "#e8c547" : "";
  $("#warn").textContent = state.disease === "leptospirosis" ? "Leptospirosis: serie corta (2024–2026); el puntaje no está validado." : "";
  renderRanking(); renderDetail();
}

function ranking() {
  return provinces.filter((p) => p.data && risk(p) != null)
    .map((p) => ({ p, r: risk(p), c: val(p, dKey()) ?? 0 }))
    .sort((a, b) => b.r - a.r || b.c - a.c);
}
function renderRanking() {
  const rk = ranking(); const rows = $("#rows"); rows.replaceChildren();
  rk.slice(0, 12).forEach((o, i) => {
    const lv = level(o.r), d = document.createElement("div");
    d.className = "row" + (state.selected === o.p ? " sel" : "");
    d.innerHTML = `<span class="n">${i + 1}</span><div><div>${o.p.name}</div><div class="bar"><i style="width:${(o.r * 100).toFixed(0)}%;background:${lvColor[lv]}"></i></div></div><span class="lv" style="color:${lvColor[lv]}">${lv}</span>`;
    d.onclick = () => select(o.p);
    rows.append(d);
  });
  const top = new Set(rk.slice(0, 6).map((o) => o.p));
  labelEls.forEach((el, p) => { p.showLabel = top.has(p) || p === state.selected || p === state.hover; });
}
function select(p) {
  state.selected = p; renderRanking(); renderDetail();
  controls.autoRotate = false;
}
function renderDetail() {
  const p = state.selected || ranking()[0]?.p; if (!p) return;
  $("#d-name").textContent = p.name;
  const r = risk(p), w = state.week;
  $("#k-risk").innerHTML = r == null ? "—" : `<span style="color:${lvColor[level(r)]}">${level(r).toUpperCase()}</span> <small style="font-size:12px;color:#8fa8bf">${(r * 100).toFixed(0)}%</small>`;
  $("#k-cases").textContent = val(p, dKey(), w) ?? "—";
  $("#k-rain").textContent = val(p, "rain", w)?.toFixed(1) ?? "—";
  $("#k-water").textContent = val(p, "water", w)?.toFixed(2) ?? "—";
  drawChart(p);
}
function drawChart(p) {
  const c = $("#chart"), g = c.getContext("2d"), Wd = c.width, H = c.height; g.clearRect(0, 0, Wd, H);
  const n = W.weeks.length, rainS = p.data.rain, caseS = p.data[dKey()], riskS = p.data["risk_" + dKey()];
  const mr = Math.max(10, ...rainS.map((v) => v || 0)), mc = Math.max(5, ...caseS.map((v) => v || 0));
  const x = (i) => 8 + (i / (n - 1)) * (Wd - 16), yb = H - 14;
  g.strokeStyle = "rgba(140,190,230,.15)"; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) { const y = 10 + ((yb - 10) / 3) * i; g.beginPath(); g.moveTo(8, y); g.lineTo(Wd - 8, y); g.stroke(); }
  g.fillStyle = "rgba(53,167,255,.55)";
  rainS.forEach((v, i) => { if (v == null) return; const h = (v / mr) * (yb - 10); g.fillRect(x(i) - 4, yb - h, 8, h); });
  const line = (arr, max, col, wdt) => { g.strokeStyle = col; g.lineWidth = wdt; g.beginPath(); let st = false;
    arr.forEach((v, i) => { if (v == null) { st = false; return; } const y = yb - (v / max) * (yb - 10); st ? g.lineTo(x(i), y) : g.moveTo(x(i), y); st = true; }); g.stroke(); };
  line(caseS, mc, "#ff9f43", 3); line(riskS, 1, "#e5484d", 2.5);
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(x(state.week), 4); g.lineTo(x(state.week), yb); g.stroke();
}

// ---------- interacción ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let moved = false;
canvas.addEventListener("pointermove", (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(provinces.map((p) => p.mesh))[0];
  const p = hit ? byKey.get(hit.object.userData.k) : null;
  state.hover = p; canvas.style.cursor = p ? "pointer" : "grab";
  const tip = $("#tip");
  if (p && p.data) {
    const r = risk(p);
    tip.style.display = "block"; tip.style.left = e.clientX + 14 + "px"; tip.style.top = e.clientY + 14 + "px";
    tip.innerHTML = `<b>${p.name}</b> · <span style="color:${lvColor[level(r)]}">${level(r)}</span><br>casos ${val(p, dKey()) ?? "—"} · lluvia ${val(p, "rain")?.toFixed(1) ?? "—"} mm`;
  } else tip.style.display = "none";
});
canvas.addEventListener("pointerdown", () => (moved = false));
canvas.addEventListener("pointerup", () => { if (state.hover?.data && !moved) select(state.hover); });
canvas.addEventListener("pointermove", () => (moved = true));

function seg(id, fn) {
  document.querySelectorAll(`${id} button`).forEach((b) => (b.onclick = () => {
    document.querySelectorAll(`${id} button`).forEach((x) => x.classList.remove("on")); b.classList.add("on"); fn(b.dataset.v);
  }));
}
seg("#seg-dis", (v) => { state.disease = v; CASES_MAX = maxCases(); applyWeek(); });
seg("#seg-lay", (v) => { state.layer = v; applyWeek(); });
$("#slider").oninput = (e) => { state.week = +e.target.value; applyWeek(); };
const setPlay = (on) => { state.play = on; $("#play").textContent = on ? "❚❚" : "▶"; };
$("#play").onclick = () => setPlay(!state.play);
$("#cine").onclick = () => {
  state.cine = !state.cine; controls.autoRotate = state.cine; controls.autoRotateSpeed = 0.9;
  $("#cine").textContent = state.cine ? "■ Detener cine" : "▶ Modo cine";
  if (state.cine) { state.week = 0; setPlay(true); applyWeek(); } else setPlay(false);
};
addEventListener("keydown", (e) => {
  if (e.code === "Space") { e.preventDefault(); setPlay(!state.play); }
  if (e.key === "h" || e.key === "H") document.body.classList.toggle("nohud");
});
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

// ---------- bucle ----------
const clock = new THREE.Clock(); let acc = 0; const v3 = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  oceanMat.uniforms.t.value = t;
  if (state.play) {
    acc += dt;
    if (acc > (state.cine ? 0.55 : 0.8)) {
      acc = 0; state.week++;
      if (state.week >= W.weeks.length) { state.week = state.cine ? 0 : W.weeks.length - 1; if (!state.cine) setPlay(false); }
      applyWeek();
    }
  }
  const k = 1 - Math.exp(-dt * 5);
  for (const p of provinces) {
    p.h += (p.targetH - p.h) * k; p.mesh.scale.y = p.h;
    p.color.lerp(p.tcolor, k);
    const hov = p === state.hover || p === state.selected;
    p.mesh.material.color.copy(p.color);
    p.mesh.material.emissive.copy(p.color).multiplyScalar(hov ? 0.45 : (state.layer === "riesgo" && (risk(p) ?? 0) > 0.67 ? 0.18 + 0.1 * Math.sin(t * 3) : 0.1));
    if (p.wmesh.visible) { p.wmesh.scale.y = 0.035; p.wmesh.position.y = p.h; p.wmesh.material.uniforms.a.value = 0.1 + 0.55 * (p.waterA || 0); }
    if (p.bar.userData.th != null) {
      p.bar.scale.y += (p.bar.userData.th - p.bar.scale.y) * k; p.rbar.scale.y += (p.rbar.userData.th - p.rbar.scale.y) * k;
      p.bar.position.y = p.rbar.position.y = p.h;
    }
  }
  // lluvia cae
  const pa = rainGeo.attributes.position.array;
  for (let i = 0; i < NP; i++) { let y = pa[i * 3 + 1] - rainSpeed[i] * dt; if (y < 0.05) y = 4 + Math.random() * 2.5; pa[i * 3 + 1] = y; }
  rainGeo.attributes.position.needsUpdate = true;
  if (state.cine && state.week % 8 === 0 && !state.selected) { const top = ranking()[0]; if (top) state.selected = top, renderDetail(); }
  controls.update();
  renderer.render(scene, camera);
  labelEls.forEach((el, p) => {
    if (!p.showLabel || !p.data) { el.style.display = "none"; return; }
    v3.set(p.cx, p.h + 0.15, p.cz).project(camera);
    if (v3.z > 1) { el.style.display = "none"; return; }
    el.style.display = "block"; el.style.left = ((v3.x + 1) / 2) * innerWidth + "px"; el.style.top = ((1 - v3.y) / 2) * innerHeight + "px";
  });
  requestAnimationFrame(frame);
}

// estado inicial por URL: ?week=40&layer=agua&disease=dengue&cine=1&hud=0
if (qs.get("disease")) state.disease = qs.get("disease");
if (qs.get("layer")) state.layer = qs.get("layer");
if (qs.get("week")) state.week = Math.min(W.weeks.length - 1, +qs.get("week"));
document.querySelectorAll("#seg-dis button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.disease));
document.querySelectorAll("#seg-lay button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.layer));
CASES_MAX = maxCases();
applyWeek();
for (const p of provinces) { p.h = p.targetH; p.color.copy(p.tcolor); if (p.bar.userData.th != null) { p.bar.scale.y = p.bar.userData.th; p.rbar.scale.y = p.rbar.userData.th; } }
if (qs.get("hud") === "0") document.body.classList.add("nohud");
if (qs.get("cine") === "1") $("#cine").click();
$("#boot").style.opacity = 0; setTimeout(() => $("#boot").remove(), 900);
frame();
