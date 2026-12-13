import * as THREE from "three";
import { OrbitControls } from "/vendor/OrbitControls.js";

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const key = (v = "") => String(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const canon = (k) => (k.startsWith("santodomingo") ? "santodomingo" : k === "caar" ? "canar" : k);
const S = 1 / 1000;
const state = { disease: "dengue", layer: "riesgo", week: 0, play: false, cine: false, selected: null, hover: null, waterOn: true };

// ---------- color ----------
const stops = [[0, "#2fbf8f"], [0.34, "#e8c547"], [0.67, "#ef7b45"], [1, "#d1242f"]].map(([p, c]) => [p, new THREE.Color(c)]);
function riskColor(s, out = new THREE.Color()) {
  s = Math.max(0, Math.min(1, s));
  for (let i = 1; i < stops.length; i++) if (s <= stops[i][0]) { const [p0, c0] = stops[i - 1], [p1, c1] = stops[i]; return out.copy(c0).lerp(c1, (s - p0) / (p1 - p0)); }
  return out.copy(stops[3][1]);
}
const level = (s) => (s == null ? "—" : s >= 0.67 ? "alto" : s >= 0.34 ? "medio" : "bajo");
const lvColor = { alto: "#e5484d", medio: "#e8c547", bajo: "#2fbf8f", "—": "#8fa8bf" };

// ---------- escena ----------
const canvas = $("#c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(0x040a13);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x040a13, 0.03);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
camera.position.set(-2.8, 10.5, 10.2);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.48; controls.minDistance = 1.5; controls.maxDistance = 30; controls.target.set(0.3, 0, 0.2);
scene.add(new THREE.HemisphereLight(0xb5d6ff, 0x16263a, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(-6, 12, 5); scene.add(sun);

const timeU = { value: 0 };
const oceanMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { t: timeU },
  vertexShader: "varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 v;uniform float t;
    void main(){float w=sin(v.x*2.2+t)*.5+sin(v.y*3.1-t*1.3)*.5+sin((v.x+v.y)*1.7+t*.7)*.5;
    float d=length(v)/26.;vec3 c=mix(vec3(.02,.14,.28),vec3(.01,.04,.09),clamp(d,0.,1.));
    c+=vec3(.05,.22,.38)*(w*.5+.5)*.38*(1.-d);gl_FragColor=vec4(c,.97);}`,
});
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), oceanMat);
ocean.rotation.x = -Math.PI / 2; ocean.position.y = -0.012; scene.add(ocean);

// ---------- datos ----------
const [geo, W, proj] = await Promise.all([
  fetch("/data/provincias-ecuador.geojson").then((r) => r.json()),
  fetch("/data/weekly.json", { cache: "no-store" }).then((r) => r.json()),
  fetch("/data/proj.json").then((r) => r.json()),
]);
state.week = W.weeks.length - 1;
$("#cut").textContent = W.cut;
$("#s1date").textContent = `${proj.start} a ${proj.end}`;
const [lon0, lat0, lon1, lat1] = proj.bbox;
const [ax, bx] = proj.x_of_lon, [ay, by] = proj.y_of_lat;
const geoX = (lon) => ax * lon + bx, geoY = (lat) => ay * lat + by;
const lonOf = (x) => (x - bx) / ax, latOf = (y) => (y - by) / ay;
const cx0 = (geoX(lon0) + geoX(lon1)) / 2, cy0 = (geoY(lat0) + geoY(lat1)) / 2;
const P = ([x, y]) => new THREE.Vector2((x - cx0) * S, (y - cy0) * S);
const sceneXZ = (lon, lat) => [(geoX(lon) - cx0) * S, -(geoY(lat) - cy0) * S];
const dataByKey = new Map(Object.entries(W.provinces).map(([n, v]) => [canon(key(n)), { name: n, ...v }]));

const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const [demImg, waterImg] = await Promise.all([loadImg("/data/dem.png"), loadImg("/data/water.png")]);
const IW = demImg.width, IH = demImg.height;
function pixels(img) { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; }
const demPx = pixels(demImg);
const elev = new Float32Array(IW * IH); // fila 0 = norte
const half = new Uint16Array(IW * IH);   // fila 0 = sur (convención de textura)
for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
  const i = (y * IW + x) * 4, e = demPx[i] * 256 + demPx[i + 1];
  elev[y * IW + x] = e; half[(IH - 1 - y) * IW + x] = THREE.DataUtils.toHalfFloat(e);
}
const elevTex = new THREE.DataTexture(half, IW, IH, THREE.RedFormat, THREE.HalfFloatType);
elevTex.minFilter = elevTex.magFilter = THREE.LinearFilter; elevTex.needsUpdate = true;
const waterTex = new THREE.Texture(waterImg); waterTex.needsUpdate = true; waterTex.minFilter = THREE.LinearFilter;
const elevAt = (lon, lat) => {
  const x = Math.round(((lon - lon0) / (lon1 - lon0)) * (IW - 1)), y = Math.round(((lat1 - lat) / (lat1 - lat0)) * (IH - 1));
  return x < 0 || y < 0 || x >= IW || y >= IH ? 0 : elev[y * IW + x];
};

// ---------- texturas de provincias (color por capa + id para selección) ----------
const CS = 2, CW = IW * CS, CH = IH * CS;
const mk = () => { const c = document.createElement("canvas"); c.width = CW; c.height = CH; return c; };
const colorCv = mk(), idCv = mk(), rainCv = mk();
const toPx = (x, y) => [((lonOf(x) - lon0) / (lon1 - lon0)) * CW, ((lat1 - latOf(y)) / (lat1 - lat0)) * CH];
function pathOf(g, geom) {
  g.beginPath();
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  for (const poly of polys) for (const ring of poly) ring.forEach((pt, i) => { const [px, py] = toPx(pt[0], pt[1]); i ? g.lineTo(px, py) : g.moveTo(px, py); });
}
const provinces = [];
const mainFeatures = geo.features.filter((f) => f.properties?.name && /Polygon$/.test(f.geometry.type));
for (const f of mainFeatures) {
  const k = canon(key(f.properties.name)), data = dataByKey.get(k);
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const isle = k.startsWith("galapagos");
  const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  const cgeo = ring.reduce((s, v) => [s[0] + v[0] / ring.length, s[1] + v[1] / ring.length], [0, 0]);
  const c = P(cgeo);
  const lon = lonOf(cgeo[0]), lat = latOf(cgeo[1]);
  provinces.push({ key: k, name: data?.name || f.properties.name, f, data, isle, cx: c.x, cz: -c.y, lon, lat, ground: isle ? 0 : elevAt(lon, lat),
    pts: ring.map(P), h: 0.1, targetH: 0.1, color: new THREE.Color(0x2fbf8f), tcolor: new THREE.Color(0x2fbf8f), rain: 0, id: provinces.length + 1 });
}
const byKey = new Map(provinces.map((p) => [p.key, p]));
{ // lienzo de identificadores (sin suavizado), una vez
  const g = idCv.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = false; g.fillStyle = "#000"; g.fillRect(0, 0, CW, CH);
  for (const p of provinces) { if (p.isle) continue; g.fillStyle = `rgb(${p.id},0,0)`; pathOf(g, p.f.geometry); g.fill("evenodd"); }
}
const idPx = idCv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, CW, CH).data;
const provAtLonLat = (lon, lat) => {
  const x = Math.round(((lon - lon0) / (lon1 - lon0)) * (CW - 1)), y = Math.round(((lat1 - lat) / (lat1 - lat0)) * (CH - 1));
  if (x < 0 || y < 0 || x >= CW || y >= CH) return null;
  const id = idPx[(y * CW + x) * 4]; return id ? provinces[id - 1] : null;
};
const colorTex = new THREE.CanvasTexture(colorCv); colorTex.minFilter = THREE.LinearFilter; colorTex.generateMipmaps = false;
const rainTex = new THREE.CanvasTexture(rainCv); rainTex.minFilter = THREE.LinearFilter; rainTex.generateMipmaps = false;
function paintProvinces() {
  const g = colorCv.getContext("2d"), r = rainCv.getContext("2d");
  g.clearRect(0, 0, CW, CH); r.fillStyle = "#000"; r.fillRect(0, 0, CW, CH);
  for (const p of provinces) {
    if (p.isle) continue;
    const c = p.color, hl = p === state.hover || p === state.selected;
    g.fillStyle = `rgba(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0},${p.data ? 0.9 : 0.25})`;
    pathOf(g, p.f.geometry); g.fill("evenodd");
    g.lineJoin = "round"; g.strokeStyle = hl ? "rgba(255,255,255,.95)" : "rgba(235,245,255,.42)"; g.lineWidth = hl ? 5 : 2; g.stroke();
    const rv = Math.round(Math.min(1, p.rain) * 255); r.fillStyle = `rgb(${rv},0,0)`; pathOf(r, p.f.geometry); r.fill("evenodd");
  }
  colorTex.needsUpdate = true; rainTex.needsUpdate = true;
}

// ---------- terreno ----------
const [sxA, szA] = sceneXZ(lon0, lat1), [sxB, szB] = sceneXZ(lon1, lat0);
const planeW = sxB - sxA, planeH = szB - szA;
const terrGeo = new THREE.PlaneGeometry(planeW, planeH, 640, 670);
terrGeo.rotateX(-Math.PI / 2); terrGeo.translate((sxA + sxB) / 2, 0, (szA + szB) / 2);
const EXAG0 = 9, UNIT = 1 / 66000; // 1 unidad de escena ≈ 66 km
const terrU = { uElev: { value: elevTex }, uProv: { value: colorTex }, uWater: { value: waterTex }, uRain: { value: rainTex }, uT: timeU,
  uExag: { value: EXAG0 }, uWaterOn: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / IW, 1 / IH) }, uSpacing: { value: new THREE.Vector2(planeW / IW, planeH / IH) } };
const terrain = new THREE.Mesh(terrGeo, new THREE.ShaderMaterial({
  uniforms: terrU, transparent: false,
  vertexShader: `uniform sampler2D uElev;uniform float uExag;varying vec2 vUv;varying float vE;varying vec3 vW;
    void main(){vUv=uv;float e=texture2D(uElev,uv).r;vE=e;vec3 p=position;p.y=e*${UNIT.toFixed(9)}*uExag;vW=p;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
  fragmentShader: `uniform sampler2D uElev,uProv,uWater,uRain;uniform float uT,uExag,uWaterOn;uniform vec2 uTexel,uSpacing;
    varying vec2 vUv;varying float vE;varying vec3 vW;
    vec3 ramp(float e){
      vec3 c=vec3(.10,.36,.22);
      c=mix(c,vec3(.34,.46,.22),smoothstep(150.,900.,e));
      c=mix(c,vec3(.52,.44,.30),smoothstep(900.,2400.,e));
      c=mix(c,vec3(.50,.46,.43),smoothstep(2400.,3800.,e));
      c=mix(c,vec3(.95,.97,1.),smoothstep(4300.,5000.,e));
      return c;}
    void main(){
      vec4 pr=texture2D(uProv,vUv);
      if(pr.a<.02)discard;
      float k=${UNIT.toFixed(9)}*uExag;
      float hL=texture2D(uElev,vUv-vec2(uTexel.x,0.)).r,hR=texture2D(uElev,vUv+vec2(uTexel.x,0.)).r;
      float hS=texture2D(uElev,vUv-vec2(0.,uTexel.y)).r,hN=texture2D(uElev,vUv+vec2(0.,uTexel.y)).r;
      vec3 n=normalize(vec3(-(hR-hL)*k/(2.*uSpacing.x),1.,(hN-hS)*k/(2.*uSpacing.y)));
      vec3 L=normalize(vec3(-.55,.62,.45));
      float sh=clamp(dot(n,L),0.,1.);float amb=.32;
      vec3 base=ramp(vE);
      vec3 col=base;
      float prov=pr.a;
      col=mix(col*.55,mix(col,pr.rgb,.62),step(.02,prov)*min(1.,prov*1.1));
      col*=amb+sh*1.05;
      float w=texture2D(uWater,vUv).r;
      float wa=smoothstep(.3,.6,w)*(1.-smoothstep(900.,1800.,vE))*step(2.,vE)*uWaterOn;
      float rain=texture2D(uRain,vUv).r;
      float rip=sin(vW.x*70.+uT*(1.5+rain*5.))*sin(vW.z*64.-uT*(1.2+rain*4.))*.5+.5;
      vec3 wc=mix(vec3(.05,.42,.95),vec3(.55,.92,1.),rip*(.35+rain*.65));
      col=mix(col,wc*(.7+.8*rip),wa*.97)+wa*vec3(.0,.12,.25);
      float fog=clamp(length(vW-cameraPosition)/40.,0.,1.);
      col=mix(col,vec3(.016,.04,.075),fog*.6);
      gl_FragColor=vec4(col,1.);}`,
}));
scene.add(terrain);
const lift = (lon, lat) => elevAt(lon, lat) * UNIT * terrU.uExag.value;
const groundY = (p) => (p.isle ? p.h : lift(p.lon, p.lat));

// Galápagos: islas extruidas (no hay relieve exportado para el archipiélago)
for (const p of provinces.filter((q) => q.isle)) {
  const polys = p.f.geometry.type === "Polygon" ? [p.f.geometry.coordinates] : p.f.geometry.coordinates;
  const shapes = polys.map((poly) => { const sh = new THREE.Shape(poly[0].map(P)); poly.slice(1).forEach((h) => sh.holes.push(new THREE.Path(h.map(P)))); return sh; });
  const geom = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false }); geom.rotateX(-Math.PI / 2);
  p.mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0x2fbf8f, roughness: 0.6 })); p.mesh.scale.y = 0.08; scene.add(p.mesh);
}

// ---------- haces de riesgo, barras de casos y lluvia ----------
const beamGeo = new THREE.CylinderGeometry(0.045, 0.11, 1, 20, 1, true); beamGeo.translate(0, 0.5, 0);
const beamMat = (col) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(col) }, t: timeU },
  vertexShader: "varying float y;void main(){y=position.y+.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying float y;uniform vec3 c;uniform float t;void main(){float a=(1.-y)*(.55+.25*sin(t*3.+y*9.));gl_FragColor=vec4(c,a*.85);}",
});
const barGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 14); barGeo.translate(0, 0.5, 0);
for (const p of provinces) {
  p.beam = new THREE.Mesh(beamGeo, beamMat(0xe5484d)); p.beam.scale.set(1, 0.01, 1);
  p.bar = new THREE.Mesh(barGeo, new THREE.MeshStandardMaterial({ color: 0xff9f43, emissive: 0xff7a00, emissiveIntensity: 1, roughness: 0.4 }));
  p.rbar = new THREE.Mesh(barGeo, new THREE.MeshStandardMaterial({ color: 0x35a7ff, emissive: 0x1a6fd0, emissiveIntensity: 0.8, transparent: true, opacity: 0.8 }));
  p.bar.scale.y = p.rbar.scale.y = 0.01; p.beamH = 0.01;
  scene.add(p.beam, p.bar, p.rbar);
}

// lluvia
const NP = 4500, rainPos = new Float32Array(NP * 3), rainAlive = new Float32Array(NP), rainProv = new Uint16Array(NP), rainSpeed = new Float32Array(NP), rainThr = new Float32Array(NP);
const withData = provinces.filter((p) => p.data && !p.isle);
for (let i = 0; i < NP; i++) {
  const p = withData[i % withData.length]; rainProv[i] = provinces.indexOf(p);
  const v = p.pts[Math.floor(Math.random() * p.pts.length)];
  rainPos[i * 3] = v.x + (Math.random() - 0.5) * 0.3; rainPos[i * 3 + 1] = Math.random() * 4; rainPos[i * 3 + 2] = -v.y + (Math.random() - 0.5) * 0.3;
  rainSpeed[i] = 1.8 + Math.random() * 1.8; rainThr[i] = Math.random();
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3)); rainGeo.setAttribute("alive", new THREE.BufferAttribute(rainAlive, 1));
const rainPts = new THREE.Points(rainGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: "attribute float alive;varying float a;void main(){a=alive;gl_PointSize=alive*1.8;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying float a;void main(){if(a<.5)discard;gl_FragColor=vec4(.6,.82,1.,.34);}",
}));
rainPts.frustumCulled = false; scene.add(rainPts);

const labelEls = new Map();
for (const p of provinces) { const d = document.createElement("div"); d.className = "lbl"; d.textContent = p.name; d.style.display = "none"; document.body.append(d); labelEls.set(p, d); }

// ---------- lógica ----------
const dKey = () => state.disease;
const val = (p, field, w = state.week) => p.data?.[field]?.[w] ?? null;
const risk = (p, w = state.week) => val(p, "risk_" + dKey(), w);
const maxCases = () => { let m = 1; for (const p of provinces) for (const v of p.data?.[dKey()] || []) if (v > m) m = v; return m; };
let CASES_MAX = maxCases();

function applyWeek() {
  const w = state.week; $("#wk").textContent = W.weeks[w].label; $("#slider").value = w;
  for (const p of provinces) {
    if (!p.data) { p.targetH = 0.05; p.tcolor.set(0x1b2a3a); p.rain = 0; p.rainFrac = 0; p.beamT = 0.01; p.barT = 0.01; p.rbarT = 0.01; continue; }
    const r = risk(p, w), water = val(p, "water", w), rn = val(p, "rain", w), cs = val(p, dKey(), w);
    p.targetH = 0.1 + (r ?? 0.05) * 1.2;
    if (state.layer === "riesgo") r == null ? p.tcolor.set(0x24384c) : riskColor(r, p.tcolor);
    else if (state.layer === "agua") p.tcolor.set(0x16324c).lerp(new THREE.Color(0x35a7ff), Math.min(1, (water ?? 0) / W.water_p95));
    else p.tcolor.set(0x1c2447).lerp(new THREE.Color(0x9b7bff), Math.min(1, (rn ?? 0) / W.rain_p95));
    p.rain = Math.min(1, (rn ?? 0) / W.rain_p95); p.rainFrac = p.rain;
    p.beamT = 0.1 + (r ?? 0) * 1.7;
    p.barT = cs == null ? 0.01 : 0.04 + Math.sqrt(cs / CASES_MAX) * 1.0;
    p.rbarT = rn == null ? 0.01 : 0.04 + Math.min(1.4, rn / W.rain_p95) * 0.8;
  }
  const a = rainGeo.attributes.alive.array;
  for (let i = 0; i < NP; i++) a[i] = rainThr[i] < (provinces[rainProv[i]].rainFrac || 0) ? 1 : 0;
  rainGeo.attributes.alive.needsUpdate = true;
  $("#note").style.borderColor = state.disease === "leptospirosis" ? "#e8c547" : "";
  $("#warn").textContent = state.disease === "leptospirosis" ? "Leptospirosis: serie corta (2024–2026); el puntaje no está validado." : "";
  paintProvinces(); renderRanking(); renderDetail();
}
function ranking() {
  return provinces.filter((p) => p.data && risk(p) != null).map((p) => ({ p, r: risk(p), c: val(p, dKey()) ?? 0 })).sort((a, b) => b.r - a.r || b.c - a.c);
}
function renderRanking() {
  const rk = ranking(), rows = $("#rows"); rows.replaceChildren();
  rk.slice(0, 12).forEach((o, i) => {
    const lv = level(o.r), d = document.createElement("div"); d.className = "row" + (state.selected === o.p ? " sel" : "");
    d.innerHTML = `<span class="n">${i + 1}</span><div><div>${o.p.name}</div><div class="bar"><i style="width:${(o.r * 100).toFixed(0)}%;background:${lvColor[lv]}"></i></div></div><span class="lv" style="color:${lvColor[lv]}">${lv}</span>`;
    d.onclick = () => select(o.p); rows.append(d);
  });
  const top = new Set(rk.slice(0, 6).map((o) => o.p));
  provinces.forEach((p) => { p.showLabel = top.has(p) || p === state.selected || p === state.hover; });
}
function select(p) { state.selected = p; flyTo(p); paintProvinces(); renderRanking(); renderDetail(); }
function renderDetail() {
  const p = state.selected || ranking()[0]?.p; if (!p) return;
  $("#d-name").textContent = p.name; const r = risk(p), w = state.week;
  $("#k-risk").innerHTML = r == null ? "—" : `<span style="color:${lvColor[level(r)]}">${level(r).toUpperCase()}</span> <small style="font-size:12px;color:#8fa8bf">${(r * 100).toFixed(0)}%</small>`;
  $("#k-cases").textContent = val(p, dKey(), w) ?? "—"; $("#k-rain").textContent = val(p, "rain", w)?.toFixed(1) ?? "—"; $("#k-water").textContent = val(p, "water", w)?.toFixed(2) ?? "—";
  drawChart(p);
}
function drawChart(p) {
  const c = $("#chart"), g = c.getContext("2d"), Wd = c.width, H = c.height; g.clearRect(0, 0, Wd, H);
  const n = W.weeks.length, rainS = p.data.rain, caseS = p.data[dKey()], riskS = p.data["risk_" + dKey()];
  const mr = Math.max(10, ...rainS.map((v) => v || 0)), mc = Math.max(5, ...caseS.map((v) => v || 0));
  const x = (i) => 8 + (i / (n - 1)) * (Wd - 16), yb = H - 14;
  g.strokeStyle = "rgba(140,190,230,.15)"; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) { const y = 10 + ((yb - 10) / 3) * i; g.beginPath(); g.moveTo(8, y); g.lineTo(Wd - 8, y); g.stroke(); }
  g.fillStyle = "rgba(53,167,255,.55)"; rainS.forEach((v, i) => { if (v == null) return; const h = (v / mr) * (yb - 10); g.fillRect(x(i) - 4, yb - h, 8, h); });
  const line = (arr, max, col, wd) => { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); let st = false;
    arr.forEach((v, i) => { if (v == null) { st = false; return; } const y = yb - (v / max) * (yb - 10); st ? g.lineTo(x(i), y) : g.moveTo(x(i), y); st = true; }); g.stroke(); };
  line(caseS, mc, "#ff9f43", 3); line(riskS, 1, "#e5484d", 2.5);
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(x(state.week), 4); g.lineTo(x(state.week), yb); g.stroke();
}
let fly = null;
function flyTo(p) { const to = new THREE.Vector3(p.cx, groundY(p), p.cz); fly = { t: 0, from: controls.target.clone(), to, cam0: camera.position.clone(), cam1: to.clone().add(new THREE.Vector3(-2.2, 3.2, 3.6)) }; }

// ---------- selección por rayo contra el relieve ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let moved = false;
function pick(clientX, clientY) {
  mouse.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1); ray.setFromCamera(mouse, camera);
  for (const p of provinces) if (p.isle && p.mesh && ray.intersectObject(p.mesh)[0]) return p;
  const o = ray.ray.origin, d = ray.ray.direction, k = UNIT * terrU.uExag.value;
  for (let s = 0.2; s < 60; s += 0.04) {
    const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s; if (y < -0.05) return null;
    const lon = lon0 + ((x - sxA) / planeW) * (lon1 - lon0), lat = lat1 - ((z - szA) / planeH) * (lat1 - lat0);
    if (lon < lon0 || lon > lon1 || lat < lat0 || lat > lat1) continue;
    if (y <= elevAt(lon, lat) * k + 0.01) return provAtLonLat(lon, lat);
  }
  return null;
}
canvas.addEventListener("pointermove", (e) => {
  moved = true; const p = pick(e.clientX, e.clientY);
  if (p !== state.hover) { state.hover = p; paintProvinces(); }
  canvas.style.cursor = p ? "pointer" : "grab";
  const tip = $("#tip");
  if (p && p.data) { const r = risk(p); tip.style.display = "block"; tip.style.left = e.clientX + 14 + "px"; tip.style.top = e.clientY + 14 + "px";
    tip.innerHTML = `<b>${p.name}</b> · <span style="color:${lvColor[level(r)]}">${level(r)}</span><br>casos ${val(p, dKey()) ?? "—"} · lluvia ${val(p, "rain")?.toFixed(1) ?? "—"} mm`; } else tip.style.display = "none";
});
canvas.addEventListener("pointerdown", () => (moved = false));
canvas.addEventListener("pointerup", () => { if (state.hover?.data && !moved) select(state.hover); });
canvas.addEventListener("pointermove", () => (moved = true));

function seg(id, fn) { document.querySelectorAll(`${id} button`).forEach((b) => (b.onclick = () => { document.querySelectorAll(`${id} button`).forEach((x) => x.classList.remove("on")); b.classList.add("on"); fn(b.dataset.v); })); }
seg("#seg-dis", (v) => { state.disease = v; CASES_MAX = maxCases(); applyWeek(); });
seg("#seg-lay", (v) => { state.layer = v; applyWeek(); });
$("#slider").oninput = (e) => { state.week = +e.target.value; applyWeek(); };
$("#exag").oninput = (e) => { terrU.uExag.value = +e.target.value; };
$("#wtoggle").onchange = (e) => { terrU.uWaterOn.value = e.target.checked ? 1 : 0; };
const setPlay = (on) => { state.play = on; $("#play").textContent = on ? "❚❚" : "▶"; };
$("#play").onclick = () => setPlay(!state.play);
$("#cine").onclick = () => {
  state.cine = !state.cine; controls.autoRotate = state.cine; controls.autoRotateSpeed = 0.7; $("#cine").textContent = state.cine ? "■ Detener cine" : "▶ Modo cine";
  if (state.cine) { state.week = 0; setPlay(true); applyWeek(); } else setPlay(false);
};
addEventListener("keydown", (e) => { if (e.code === "Space") { e.preventDefault(); setPlay(!state.play); } if (e.key === "h" || e.key === "H") document.body.classList.toggle("nohud"); });
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

// ---------- bucle ----------
const clock = new THREE.Clock(); let acc = 0; const v3 = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime; timeU.value = t;
  if (state.play) { acc += dt; if (acc > (state.cine ? 0.55 : 0.8)) { acc = 0; state.week++; if (state.week >= W.weeks.length) { state.week = state.cine ? 0 : W.weeks.length - 1; if (!state.cine) setPlay(false); } applyWeek(); } }
  if (fly) { fly.t = Math.min(1, fly.t + dt * 0.9); const e = fly.t * fly.t * (3 - 2 * fly.t); controls.target.lerpVectors(fly.from, fly.to, e); camera.position.lerpVectors(fly.cam0, fly.cam1, e); if (fly.t >= 1) fly = null; }
  const k = 1 - Math.exp(-dt * 5), kk = terrU.uExag.value * UNIT;
  for (const p of provinces) {
    p.h += (p.targetH - p.h) * k; p.color.lerp(p.tcolor, k);
    if (p.isle && p.mesh) { p.mesh.scale.y = p.h; p.mesh.material.color.copy(p.color); }
    const gy = p.isle ? p.h : p.ground * kk;
    p.beamH = (p.beamH ?? 0.01) + ((p.beamT ?? 0.01) - (p.beamH ?? 0.01)) * k;
    p.beam.position.set(p.cx, gy, p.cz); p.beam.scale.y = p.beamH; p.beam.material.uniforms.c.value.copy(p.color);
    p.bar.scale.y += ((p.barT ?? 0.01) - p.bar.scale.y) * k; p.rbar.scale.y += ((p.rbarT ?? 0.01) - p.rbar.scale.y) * k;
    p.bar.position.set(p.cx + 0.09, gy, p.cz); p.rbar.position.set(p.cx - 0.09, gy, p.cz);
  }
  const pa = rainGeo.attributes.position.array;
  for (let i = 0; i < NP; i++) { let y = pa[i * 3 + 1] - rainSpeed[i] * dt; if (y < 0.05) y = 2.5 + Math.random() * 2; pa[i * 3 + 1] = y; }
  rainGeo.attributes.position.needsUpdate = true;
  if (state.cine && state.week % 10 === 0 && !state.selected) { const top = ranking()[0]; if (top) { state.selected = top; renderDetail(); paintProvinces(); } }
  controls.update(); renderer.render(scene, camera);
  for (const [p, el] of labelEls) {
    if (!p.showLabel || !p.data) { el.style.display = "none"; continue; }
    v3.set(p.cx, (p.isle ? p.h : p.ground * kk) + (p.beamH ?? 0.1) + 0.08, p.cz).project(camera);
    if (v3.z > 1) { el.style.display = "none"; continue; }
    el.style.display = "block"; el.style.left = ((v3.x + 1) / 2) * innerWidth + "px"; el.style.top = ((1 - v3.y) / 2) * innerHeight + "px";
  }
  requestAnimationFrame(frame);
}

if (qs.get("disease")) state.disease = qs.get("disease");
if (qs.get("layer")) state.layer = qs.get("layer");
if (qs.get("week")) state.week = Math.min(W.weeks.length - 1, +qs.get("week"));
if (qs.get("exag")) { terrU.uExag.value = +qs.get("exag"); $("#exag").value = qs.get("exag"); }
if (qs.get("water") === "0") { terrU.uWaterOn.value = 0; $("#wtoggle").checked = false; }
document.querySelectorAll("#seg-dis button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.disease));
document.querySelectorAll("#seg-lay button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.layer));
CASES_MAX = maxCases();
applyWeek();
for (const p of provinces) { p.h = p.targetH; p.color.copy(p.tcolor); p.beamH = p.beamT ?? 0.01; p.bar.scale.y = p.barT ?? 0.01; p.rbar.scale.y = p.rbarT ?? 0.01; }
paintProvinces();
const sel = qs.get("select"); if (sel) { const p = byKey.get(canon(key(sel))); if (p) { state.selected = p; renderDetail(); paintProvinces(); if (qs.get("fly") !== "0") { flyTo(p); fly.t = 1; } } }
if (qs.get("cam")) { const c = qs.get("cam").split(",").map(Number); camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); }
if (qs.get("hud") === "0") document.body.classList.add("nohud");
if (qs.get("cine") === "1") $("#cine").click();
$("#boot").style.opacity = 0; setTimeout(() => $("#boot").remove(), 900);
frame();
