import * as THREE from "three";
import { OrbitControls } from "/vendor/OrbitControls.js";

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const key = (v = "") => String(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const canon = (k) => (k.startsWith("santodomingo") ? "santodomingo" : k === "caar" ? "canar" : k);
const S = 1 / 1000;
const mark = (l) => qs.get("perf") && console.log(`PERF ${l} ${performance.now().toFixed(0)}ms`);
const FIXED = Number(qs.get("fixed")) || 0;
const state = { disease: "dengue", layer: "riesgo", week: 0, play: false, cine: false, selected: null, hover: null };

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
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
const gpuName = (() => { try { const g = renderer.getContext(), e = g.getExtension("WEBGL_debug_renderer_info"); return e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ""; } catch { return ""; } })();
const LOW = /Intel|UHD|Iris|SwiftShader|Basic Render|Mali|Adreno|llvmpipe/i.test(gpuName) && !/Arc/i.test(gpuName); // GPU integrada: malla y resolución reducidas
const PR_MAX = Math.min(devicePixelRatio, Number(qs.get("pr")) || (LOW ? 0.8 : 1.1)); let pr = PR_MAX; renderer.setPixelRatio(pr); renderer.setClearColor(0x040a13);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
camera.position.set(-2.5, 11.6, 12.2);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.48; controls.minDistance = 1; controls.maxDistance = 34; controls.target.set(0.3, 0, 0.2);
scene.add(new THREE.HemisphereLight(0xb5d6ff, 0x16263a, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(-6, 12, 5); scene.add(sun);

const timeU = { value: 0 };
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { t: timeU },
  vertexShader: "varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 v;uniform float t;
    void main(){float w=sin(v.x*2.2+t)*.5+sin(v.y*3.1-t*1.3)*.5+sin((v.x+v.y)*1.7+t*.7)*.5;
    float d=length(v)/30.;vec3 c=mix(vec3(.02,.14,.28),vec3(.01,.04,.09),clamp(d,0.,1.));
    c+=vec3(.05,.22,.38)*(w*.5+.5)*.38*(1.-d);gl_FragColor=vec4(c,.97);}`,
}));
ocean.rotation.x = -Math.PI / 2; ocean.position.set(-2, -0.012, 0); scene.add(ocean);

// ---------- datos ----------
const [geo, W, proj, projG] = await Promise.all([
  fetch("/data/provincias-ecuador.geojson").then((r) => r.json()),
  fetch("/data/weekly.json", { cache: "no-store" }).then((r) => r.json()),
  fetch("/data/proj.json").then((r) => r.json()),
  fetch("/data/proj_gal.json").then((r) => r.json()),
]);
state.week = W.weeks.length - 1;
$("#cut").textContent = W.cut;
$("#s1date").textContent = `${proj.start} a ${proj.end}`;
mark("json cargado");
const dataByKey = new Map(Object.entries(W.provinces).map(([n, v]) => [canon(key(n)), { name: n, ...v }]));
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const [demImg, waterImg, galImg] = await Promise.all([loadImg("/data/dem.png"), loadImg("/data/water.png"), loadImg("/data/dem_gal.png")]);
mark("imagenes cargadas");
const pixels = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };

// centro de la escena = centro del bbox continental
const mAx = proj.x_of_lon[0], mBx = proj.x_of_lon[1], mAy = proj.y_of_lat[0], mBy = proj.y_of_lat[1];
const [mLon0, mLat0, mLon1, mLat1] = proj.bbox;
const cx0 = (mAx * mLon0 + mBx + mAx * mLon1 + mBx) / 2, cy0 = (mAy * mLat0 + mBy + mAy * mLat1 + mBy) / 2;
const P = ([x, y]) => new THREE.Vector2((x - cx0) * S, (y - cy0) * S);

const UNIT = 1 / 66000; // 1 unidad de escena ≈ 66 km
const exagU = { value: Number(qs.get("exag") || 9) };
const palData = new Uint8Array(64 * 2 * 4);
const palTex = new THREE.DataTexture(palData, 64, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
palTex.minFilter = palTex.magFilter = THREE.NearestFilter; palTex.needsUpdate = true;
const hoverU = { value: 0 }, selU = { value: 0 }, waterOnU = { value: 1 };
const blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat); blackTex.needsUpdate = true;

const provinces = [];
const mainFeatures = geo.features.filter((f) => f.properties?.name && /Polygon$/.test(f.geometry.type));
for (const f of mainFeatures) {
  const k = canon(key(f.properties.name)), data = dataByKey.get(k);
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  const cgeo = ring.reduce((s, v) => [s[0] + v[0] / ring.length, s[1] + v[1] / ring.length], [0, 0]);
  const c = P(cgeo);
  provinces.push({ key: k, name: data?.name || f.properties.name, f, data, isle: k.startsWith("galapagos"), cgeo, ring, cx: c.x, cz: -c.y, pts: ring.map(P),
    color: new THREE.Color(0x2fbf8f), tcolor: new THREE.Color(0x2fbf8f), rain: 0, id: provinces.length + 1 });
}
const byKey = new Map(provinces.map((p) => [p.key, p]));

// ---------- fábrica de terrenos (continente y Galápagos) ----------
function makeTerrain(cfg) {
  const { img, pr, segX, segY, water, exMul } = cfg;
  const [lon0, lat0, lon1, lat1] = pr.bbox, [ax, bx] = pr.x_of_lon, [ay, by] = pr.y_of_lat;
  const IW = img.width, IH = img.height, px = pixels(img);
  const elev = new Float32Array(IW * IH), half = new Uint16Array(IW * IH);
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) { const i = (y * IW + x) * 4, e = px[i] * 256 + px[i + 1]; elev[y * IW + x] = e; half[(IH - 1 - y) * IW + x] = THREE.DataUtils.toHalfFloat(e); }
  const elevTex = new THREE.DataTexture(half, IW, IH, THREE.RedFormat, THREE.HalfFloatType);
  elevTex.minFilter = elevTex.magFilter = THREE.LinearFilter; elevTex.needsUpdate = true;
  const lonOf = (x) => (x - bx) / ax, latOf = (y) => (y - by) / ay;
  const T = { lon0, lat0, lon1, lat1, IW, IH, elev, exMul, k: 0 };
  T.elevAt = (lon, lat) => { const x = Math.round(((lon - lon0) / (lon1 - lon0)) * (IW - 1)), y = Math.round(((lat1 - lat) / (lat1 - lat0)) * (IH - 1)); return x < 0 || y < 0 || x >= IW || y >= IH ? 0 : elev[y * IW + x]; };
  // lienzo de identificadores, una sola vez; se sube como textura R8 estática
  const CS = 2, CW = IW * CS, CH = IH * CS, idCv = document.createElement("canvas"); idCv.width = CW; idCv.height = CH;
  const g = idCv.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = false; g.fillStyle = "#000"; g.fillRect(0, 0, CW, CH);
  const toPx = (x, y) => [((lonOf(x) - lon0) / (lon1 - lon0)) * CW, ((lat1 - latOf(y)) / (lat1 - lat0)) * CH];
  const members = provinces.filter((p) => (cfg.isle ? p.isle : !p.isle));
  for (const p of members) {
    g.fillStyle = `rgb(${p.id},0,0)`; g.beginPath();
    const polys = p.f.geometry.type === "Polygon" ? [p.f.geometry.coordinates] : p.f.geometry.coordinates;
    for (const poly of polys) for (const rg of poly) rg.forEach((pt, i) => { const [qx, qy] = toPx(pt[0], pt[1]); i ? g.lineTo(qx, qy) : g.moveTo(qx, qy); });
    g.fill("evenodd"); p.terr = T;
    p.lon = lonOf(p.cgeo[0]); p.lat = latOf(p.cgeo[1]);
  }
  const rgba = g.getImageData(0, 0, CW, CH).data, idPx = new Uint8Array(CW * CH), idRG = new Uint8Array(CW * CH * 2);
  for (let i = 0; i < CW * CH; i++) idPx[i] = rgba[i * 4];
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { // borde de provincia precalculado (G), id en R
    const i = y * CW + x, v = idPx[i];
    const e = (x > 1 && idPx[i - 2] !== v) || (x < CW - 2 && idPx[i + 2] !== v) || (y > 1 && idPx[i - 2 * CW] !== v) || (y < CH - 2 && idPx[i + 2 * CW] !== v) ? 255 : 0;
    const o = ((CH - 1 - y) * CW + x) * 2; idRG[o] = v; idRG[o + 1] = e;
  }
  const idTex = new THREE.DataTexture(idRG, CW, CH, THREE.RGFormat, THREE.UnsignedByteType);
  idTex.minFilter = idTex.magFilter = THREE.NearestFilter; idTex.needsUpdate = true;
  // gradientes del relieve (metros por texel) para sombrear por píxel sin leer la elevación 4 veces
  const grad = new Uint16Array(IW * IH * 2);
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const i = y * IW + x, hL = elev[x > 0 ? i - 1 : i], hR = elev[x < IW - 1 ? i + 1 : i], hN = elev[y > 0 ? i - IW : i], hS = elev[y < IH - 1 ? i + IW : i];
    const o = ((IH - 1 - y) * IW + x) * 2; grad[o] = THREE.DataUtils.toHalfFloat((hR - hL) * 0.5); grad[o + 1] = THREE.DataUtils.toHalfFloat((hN - hS) * 0.5);
  }
  const gradTex = new THREE.DataTexture(grad, IW, IH, THREE.RGFormat, THREE.HalfFloatType);
  gradTex.minFilter = gradTex.magFilter = THREE.LinearFilter; gradTex.needsUpdate = true;
  T.provAt = (lon, lat) => { const x = Math.round(((lon - lon0) / (lon1 - lon0)) * (CW - 1)), y = Math.round(((lat1 - lat) / (lat1 - lat0)) * (CH - 1)); if (x < 0 || y < 0 || x >= CW || y >= CH) return null; const id = idPx[y * CW + x]; return id ? provinces[id - 1] : null; };
  // geometría
  const sx = (lon) => ((ax * lon + bx) - cx0) * S, sz = (lat) => -((ay * lat + by) - cy0) * S;
  const sxA = sx(lon0), sxB = sx(lon1), szA = sz(lat1), szB = sz(lat0);
  T.sxA = sxA; T.szA = szA; T.planeW = sxB - sxA; T.planeH = szB - szA; T.toScene = (lon, lat) => [sx(lon), sz(lat)];
  const geom = new THREE.PlaneGeometry(T.planeW, T.planeH, segX, segY);
  geom.rotateX(-Math.PI / 2); geom.translate((sxA + sxB) / 2, 0, (szA + szB) / 2);
  const uK = { value: 0 };
  T.setK = () => { T.k = UNIT * exagU.value * exMul * (cfg.unitScale || 1); uK.value = T.k; };
  T.setK();
  const U = { uElev: { value: elevTex }, uGrad: { value: gradTex }, uId: { value: idTex }, uPal: { value: palTex }, uWater: { value: water || blackTex }, uT: timeU, uK,
    uWaterOn: waterOnU, uHover: hoverU, uSel: selU,
    uSpacing: { value: new THREE.Vector2(T.planeW / IW, T.planeH / IH) } };
  T.mesh = new THREE.Mesh(geom, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `uniform sampler2D uElev;uniform float uK;varying vec2 vUv;varying float vE;varying vec3 vW;
      void main(){vUv=uv;float e=texture2D(uElev,uv).r;vE=e;vec3 p=position;p.y=e*uK;vW=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader: `uniform sampler2D uGrad,uId,uPal,uWater;uniform float uT,uK,uWaterOn,uHover,uSel;uniform vec2 uSpacing;
      varying vec2 vUv;varying float vE;varying vec3 vW;
      vec3 ramp(float e){vec3 c=vec3(.10,.36,.22);
        c=mix(c,vec3(.34,.46,.22),smoothstep(150.,900.,e));c=mix(c,vec3(.52,.44,.30),smoothstep(900.,2400.,e));
        c=mix(c,vec3(.50,.46,.43),smoothstep(2400.,3800.,e));c=mix(c,vec3(.95,.97,1.),smoothstep(4300.,5000.,e));return c;}
      void main(){
        vec2 ie=texture2D(uId,vUv).rg;float id=floor(ie.r*255.+.5);
        if(id<.5)discard;
        vec4 pc=texture2D(uPal,vec2((id+.5)/64.,.25));vec4 pm=texture2D(uPal,vec2((id+.5)/64.,.75));
        vec2 g=texture2D(uGrad,vUv).rg;
        vec3 n=normalize(vec3(-g.x*uK/uSpacing.x,1.,g.y*uK/uSpacing.y));
        float sh=clamp(dot(n,normalize(vec3(-.55,.62,.45))),0.,1.);
        vec3 col=ramp(vE);
        col=mix(col*.55,mix(col,pc.rgb,.62),pc.a);
        col*=.32+sh*1.05;
        float hl=(abs(id-uHover)<.5?1.:0.)+(abs(id-uSel)<.5?1.:0.);
        col+=min(hl,1.)*.10;
        float wa=smoothstep(.3,.6,texture2D(uWater,vUv).r)*(1.-smoothstep(900.,1800.,vE))*step(2.,vE)*uWaterOn;
        if(wa>.01){
          float rain=pm.r;
          float rip=sin(vW.x*70.+uT*(1.5+rain*5.))*sin(vW.z*64.-uT*(1.2+rain*4.))*.5+.5;
          vec3 wc=mix(vec3(.05,.42,.95),vec3(.55,.92,1.),rip*(.35+rain*.65));
          col=mix(col,wc*(.7+.8*rip),wa*.97)+wa*vec3(0.,.12,.25);}
        col=mix(col,vec3(.92,.96,1.),ie.g*(hl>.5?.95:.38));
        col=mix(col,vec3(.016,.04,.075),clamp(length(vW-cameraPosition)/46.,0.,1.)*.55);
        gl_FragColor=vec4(col,1.);}`,
  }));
  scene.add(T.mesh);
  return T;
}
mark("pre-terreno");
const mainT = makeTerrain({ img: demImg, pr: proj, segX: LOW ? 180 : 260, segY: LOW ? 189 : 273, water: (() => { const t = new THREE.Texture(waterImg); t.needsUpdate = true; t.minFilter = THREE.LinearFilter; return t; })(), exMul: 1 });
mark("terreno continente");
// Galápagos: el recuadro del mapa está a ~0,48 de la escala continental; el relieve se escala igual y se exagera ×2,2 para que se lea
const galScale = projG.x_of_lon[0] / proj.x_of_lon[0];
const galT = makeTerrain({ img: galImg, pr: projG, segX: LOW ? 90 : 150, segY: LOW ? 91 : 152, exMul: 2.2, unitScale: galScale, isle: true });
mark("terreno galapagos");
const terrains = [mainT, galT];
for (const p of provinces) {
  p.ground = 0;
  if (p.isle) for (let i = 0; i < p.ring.length; i += 2) p.ground = Math.max(p.ground, galT.elevAt((p.ring[i][0] - projG.x_of_lon[1]) / projG.x_of_lon[0], (p.ring[i][1] - projG.y_of_lat[1]) / projG.y_of_lat[0]));
  else p.ground = p.terr.elevAt(p.lon, p.lat);
}

// ---------- haces de riesgo, barras de casos y lluvia ----------
const beamGeo = new THREE.CylinderGeometry(0.04, 0.1, 1, 18, 1, true); beamGeo.translate(0, 0.5, 0);
const beamMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(0xe5484d) }, t: timeU },
  vertexShader: "varying float y;void main(){y=position.y+.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying float y;uniform vec3 c;uniform float t;void main(){float a=(1.-y)*(.55+.25*sin(t*3.+y*9.));gl_FragColor=vec4(c,a*.85);}",
});
const barGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 12); barGeo.translate(0, 0.5, 0);
const barMatA = new THREE.MeshStandardMaterial({ color: 0xff9f43, emissive: 0xff7a00, emissiveIntensity: 1, roughness: 0.4 });
const barMatB = new THREE.MeshStandardMaterial({ color: 0x35a7ff, emissive: 0x1a6fd0, emissiveIntensity: 0.8, transparent: true, opacity: 0.8 });
for (const p of provinces) {
  p.beam = new THREE.Mesh(beamGeo, beamMat()); p.bar = new THREE.Mesh(barGeo, barMatA); p.rbar = new THREE.Mesh(barGeo, barMatB);
  p.beamH = 0.01; p.barH = 0.01; p.rbarH = 0.01; p.beamT = p.barT = p.rbarT = 0.01;
  scene.add(p.beam, p.bar, p.rbar);
}

// lluvia: la animación corre entera en el vertex shader (sin bucle JS ni subida de buffers por frame)
const NP = 4000, rainPos = new Float32Array(NP * 3), rainAlive = new Float32Array(NP), rainProv = new Uint16Array(NP), rainSpeed = new Float32Array(NP), rainThr = new Float32Array(NP);
const withData = provinces.filter((p) => p.data && !p.isle);
for (let i = 0; i < NP; i++) {
  const p = withData[i % withData.length]; rainProv[i] = provinces.indexOf(p);
  const v = p.pts[Math.floor(Math.random() * p.pts.length)];
  rainPos[i * 3] = v.x + (Math.random() - 0.5) * 0.3; rainPos[i * 3 + 1] = Math.random() * 4; rainPos[i * 3 + 2] = -v.y + (Math.random() - 0.5) * 0.3;
  rainSpeed[i] = 1.8 + Math.random() * 1.8; rainThr[i] = Math.random();
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3)); rainGeo.setAttribute("alive", new THREE.BufferAttribute(rainAlive, 1)); rainGeo.setAttribute("speed", new THREE.BufferAttribute(rainSpeed, 1));
const rainPts = new THREE.Points(rainGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: timeU },
  vertexShader: "attribute float alive;attribute float speed;uniform float uT;varying float a;void main(){a=alive;vec3 p=position;p.y=mod(p.y-speed*uT,4.)+.05;gl_PointSize=alive*1.8;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}",
  fragmentShader: "varying float a;void main(){if(a<.5)discard;gl_FragColor=vec4(.6,.82,1.,.34);}",
}));
rainPts.frustumCulled = false; scene.add(rainPts);

const labelEls = new Map();
for (const p of provinces) { const d = document.createElement("div"); d.className = "lbl"; d.textContent = p.name; d.style.left = "0"; d.style.top = "0"; d.style.display = "none"; document.body.append(d); labelEls.set(p, d); }

// ---------- lógica ----------
const dKey = () => state.disease;
const val = (p, field, w = state.week) => p.data?.[field]?.[w] ?? null;
const risk = (p, w = state.week) => val(p, "risk_" + dKey(), w);
const maxCases = () => { let m = 1; for (const p of provinces) for (const v of p.data?.[dKey()] || []) if (v > m) m = v; return m; };
let CASES_MAX = maxCases();
function writePalette() {
  for (const p of provinces) {
    const i = p.id * 4, j = (64 + p.id) * 4;
    palData[i] = p.color.r * 255; palData[i + 1] = p.color.g * 255; palData[i + 2] = p.color.b * 255; palData[i + 3] = p.data ? 230 : 64;
    palData[j] = Math.min(1, p.rain) * 255;
  }
  palTex.needsUpdate = true;
}
function applyWeek() {
  const w = state.week; $("#wk").textContent = W.weeks[w].label; $("#slider").value = w;
  for (const p of provinces) {
    if (!p.data) { p.tcolor.set(0x1b2a3a); p.rain = 0; p.rainFrac = 0; p.beamT = p.barT = p.rbarT = 0.01; continue; }
    const r = risk(p, w), water = val(p, "water", w), rn = val(p, "rain", w), cs = val(p, dKey(), w);
    p.alto = state.layer === "riesgo" && r != null && level(r) === "alto";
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
  renderRanking(); renderDetail();
}
function ranking() { return provinces.filter((p) => p.data && risk(p) != null).map((p) => ({ p, r: risk(p), c: val(p, dKey()) ?? 0 })).sort((a, b) => b.r - a.r || b.c - a.c); }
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
function select(p) { state.selected = p; selU.value = p.id; flyTo(p); renderRanking(); renderDetail(); }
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
const groundPos = (p) => p.ground * p.terr.k;
let fly = null;
function flyTo(p) { const to = new THREE.Vector3(p.cx, groundPos(p), p.cz); const d = p.isle ? 1.6 : 3.4; fly = { t: 0, from: controls.target.clone(), to, cam0: camera.position.clone(), cam1: to.clone().add(new THREE.Vector3(-d * 0.6, d, d * 1.1)) }; }

// ---------- selección por rayo contra el relieve (una vez por frame) ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let moved = false, pend = null;
function pick(cx, cy) {
  mouse.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(mouse, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  for (let s = 0.2; s < 70; s += 0.05) {
    const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s; if (y < -0.05) return null;
    for (const T of terrains) {
      if (x < T.sxA || x > T.sxA + T.planeW || z < T.szA || z > T.szA + T.planeH) continue;
      const lon = T.lon0 + ((x - T.sxA) / T.planeW) * (T.lon1 - T.lon0), lat = T.lat1 - ((z - T.szA) / T.planeH) * (T.lat1 - T.lat0);
      if (y <= T.elevAt(lon, lat) * T.k + 0.01) return T.provAt(lon, lat);
    }
  }
  return null;
}
canvas.addEventListener("pointermove", (e) => { moved = true; pend = e; });
canvas.addEventListener("pointerdown", () => (moved = false));
canvas.addEventListener("pointerup", () => { if (state.hover?.data && !moved) select(state.hover); });
function handleHover(e) {
  const p = pick(e.clientX, e.clientY);
  if (p !== state.hover) { state.hover = p; hoverU.value = p ? p.id : 0; }
  canvas.style.cursor = p ? "pointer" : "grab";
  const tip = $("#tip");
  if (p && p.data) { const r = risk(p); tip.style.display = "block"; tip.style.left = e.clientX + 14 + "px"; tip.style.top = e.clientY + 14 + "px";
    tip.innerHTML = `<b>${p.name}</b> · <span style="color:${lvColor[level(r)]}">${level(r)}</span><br>casos ${val(p, dKey()) ?? "—"} · lluvia ${val(p, "rain")?.toFixed(1) ?? "—"} mm`; } else tip.style.display = "none";
}

function seg(id, fn) { document.querySelectorAll(`${id} button`).forEach((b) => (b.onclick = () => { document.querySelectorAll(`${id} button`).forEach((x) => x.classList.remove("on")); b.classList.add("on"); fn(b.dataset.v); })); }
seg("#seg-dis", (v) => { state.disease = v; CASES_MAX = maxCases(); applyWeek(); });
seg("#seg-lay", (v) => { state.layer = v; applyWeek(); });
$("#slider").oninput = (e) => { state.week = +e.target.value; applyWeek(); };
$("#exag").oninput = (e) => { exagU.value = +e.target.value; terrains.forEach((T) => T.setK()); };
$("#wtoggle").onchange = (e) => { waterOnU.value = e.target.checked ? 1 : 0; };
$("#gal").onclick = () => flyTo(byKey.get("galapagos"));
$("#cont").onclick = () => { fly = { t: 0, from: controls.target.clone(), to: new THREE.Vector3(0.3, 0, 0.2), cam0: camera.position.clone(), cam1: new THREE.Vector3(-2.5, 11.6, 12.2) }; };
const setPlay = (on) => { state.play = on; $("#play").textContent = on ? "❚❚" : "▶"; };
$("#play").onclick = () => setPlay(!state.play);
$("#cine").onclick = () => {
  state.cine = !state.cine; controls.autoRotate = state.cine; controls.autoRotateSpeed = 0.7; $("#cine").textContent = state.cine ? "■ Detener cine" : "▶ Modo cine";
  if (state.cine) { state.week = 0; setPlay(true); applyWeek(); } else setPlay(false);
};
addEventListener("keydown", (e) => { if (e.code === "Space") { e.preventDefault(); setPlay(!state.play); } if (e.key === "h" || e.key === "H") document.body.classList.toggle("nohud"); if (e.key === "g" || e.key === "G") flyTo(byKey.get("galapagos")); });
let viewShift = false; // en presentación el mapa se corre a la derecha para dejar libre el panel izquierdo
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight;
  if (viewShift && innerWidth > 900) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.12, 0, innerWidth, innerHeight); else camera.clearViewOffset();
  camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();


// ---------- modo presentación (guion en vivo o grabación): ?tour=auto | ?tour=manual · teclas P, ← →, Esc ----------
const wkIdx = (label) => Math.max(0, W.weeks.findIndex((w) => w.label.startsWith(label)));
// ---------- efectos de presentación: anillos de alerta y flujo de datos ----------
const ringMat = (c) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { t: timeU, col: { value: c }, off: { value: Math.random() } },
  vertexShader: "varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying vec2 v;uniform float t,off;uniform vec3 col;void main(){float r=length(v);float ph=fract(t*.45+off);float a=smoothstep(.16,0.,abs(r-ph))*(1.-ph);float b=smoothstep(.14,0.,abs(r-fract(ph+.5)))*(1.-fract(ph+.5))*.6;gl_FragColor=vec4(col,(a+b)*.95);}" });
const ringGeo = new THREE.CircleGeometry(1, 40);
for (const p of provinces) { if (!p.data) continue; p.ringM = new THREE.Mesh(ringGeo, ringMat(p.color)); p.ringM.rotation.x = -Math.PI / 2; p.ringM.scale.setScalar(p.isle ? 0.3 : 0.62); p.ringM.renderOrder = 6; p.ringM.visible = false; scene.add(p.ringM); }
const NF = 90, flowPos = new Float32Array(NF * 3), flowSz = new Float32Array(NF), flowGeo = new THREE.BufferGeometry();
flowGeo.setAttribute("position", new THREE.BufferAttribute(flowPos, 3)); flowGeo.setAttribute("sz", new THREE.BufferAttribute(flowSz, 1));
const flowCol = { value: new THREE.Color(0x35a7ff) };
const flowPts = new THREE.Points(flowGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { col: flowCol, px: { value: 1 } },
  vertexShader: "attribute float sz;varying float a;uniform float px;void main(){a=sz;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=(2.+sz*11.)*px*(10./-mv.z);gl_Position=projectionMatrix*mv;}",
  fragmentShader: "varying float a;uniform vec3 col;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;gl_FragColor=vec4(col,(1.-d*d)*a);}" }));
flowPts.frustumCulled = false; flowPts.visible = false; flowPts.renderOrder = 7; scene.add(flowPts);
const flowSeed = Array.from({ length: NF }, () => ({ a: Math.random(), b: Math.random(), c: Math.random(), z: Math.random() * 2 - 1 }));
const FLOWCOL = [0x5fd4ff, 0x35a7ff, 0xffd166, 0xff5a5f];
let flowTargets = [];
function setFlow(stage) {
  flowPts.visible = stage != null && stage <= 3;
  if (stage == null || stage > 3) return;
  flowCol.value.setHex(FLOWCOL[stage]);
  const all = provinces.filter((p) => p.data && !p.isle);
  flowTargets = stage === 2 ? [byKey.get("manabi")] : stage === 3 ? ranking().slice(0, 4).map((o) => o.p) : all;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function updateFlow() {
  if (!flowPts.visible || !flowTargets.length) return;
  const t = timeU.value;
  for (let i = 0; i < NF; i++) {
    const sd = flowSeed[i], ph = (t * 0.22 + sd.a) % 1, tg = flowTargets[Math.floor(sd.b * flowTargets.length) % flowTargets.length];
    _a.set(-10.5, 2.6 + sd.c * 2.4, sd.z * 5.5); _b.set(tg.cx, groundPos(tg) + 0.15, tg.cz);
    const e = ph * ph * (3 - 2 * ph);
    flowPos[i * 3] = _a.x + (_b.x - _a.x) * e; flowPos[i * 3 + 1] = _a.y + (_b.y - _a.y) * e + Math.sin(Math.PI * ph) * 1.1; flowPos[i * 3 + 2] = _a.z + (_b.z - _a.z) * e;
    flowSz[i] = Math.sin(Math.PI * ph) * (ph > 0.93 ? 1.8 : 1);
  }
  flowGeo.attributes.position.needsUpdate = true; flowGeo.attributes.sz.needsUpdate = true;
}
const animNums = [];
function animateIn(root) { // cifras que cuentan hacia arriba y barras que se llenan
  animNums.length = 0;
  root.querySelectorAll(".bigs b").forEach((el) => { const m = el.textContent.match(/^(\d[\d.]*)( %)?$/); if (m) animNums.push({ el, to: Number(m[1].replace(/\./g, "")), suf: m[2] || "", t: 0 }); });
  if (!FIXED) root.querySelectorAll(".mb i").forEach((el) => { const w = el.style.width; el.style.transition = "none"; el.style.width = "0"; void el.offsetWidth; el.style.transition = "width 1.2s cubic-bezier(.2,.8,.2,1)"; el.style.width = w; });
}
const fmt = (n) => Math.round(n).toLocaleString("es-EC");
const natSeries = (k) => W.weeks.map((_, i) => provinces.reduce((a, p) => a + (p.data?.[k]?.[i] || 0), 0));
const natCases = natSeries("dengue"), natRain = provinces.length ? W.weeks.map((_, i) => { const v = provinces.filter((p) => p.data).map((p) => p.data.rain[i] || 0); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); }) : [];
const nAlto = (w) => provinces.filter((p) => p.data && level(risk(p, w)) === "alto").length;
let jump = null; // mayor salto de casos en 6 semanas o menos
for (const p of provinces) if (p.data) { const c = p.data.dengue.map((v) => v || 0); for (let i = 0; i < c.length; i++) for (let j = i + 1; j < Math.min(c.length, i + 7); j++) if (c[i] >= 3 && c[j] - c[i] > (jump?.d || 0)) jump = { d: c[j] - c[i], p, i, j, a: c[i], b: c[j] }; }
const gal = byKey.get("galapagos"), galYear = gal?.data ? W.weeks.reduce((a, w, i) => a + (w.year === 2026 ? gal.data.dengue[i] || 0 : 0), 0) : 0, galPeak = gal?.data ? Math.max(...gal.data.dengue.map((v) => v || 0)) : 0;
const spark = (w) => { const m = Math.max(...natCases), pts = natCases.map((v, i) => `${(i / (natCases.length - 1) * 300).toFixed(1)},${(56 - (v / m) * 50).toFixed(1)}`).join(" "), cx = (w / (natCases.length - 1)) * 300;
  return `<svg viewBox="0 0 300 60" class="spark"><polyline points="${pts}" fill="none" stroke="#ff9f43" stroke-width="2"/><line x1="${cx}" x2="${cx}" y1="2" y2="58" stroke="#fff" stroke-width="1.5"/><circle cx="${cx}" cy="${56 - (natCases[w] / m) * 50}" r="4" fill="#fff"/></svg>`; };
const bigs = (arr) => `<div class="bigs">${arr.map(([n, l, c]) => `<div><b style="color:${c || "#fff"}">${n}</b><small>${l}</small></div>`).join("")}</div>`;
const bars = (arr) => arr.map(([l, v, c]) => `<div class="mb"><span>${l}</span><div><i style="width:${v * 100}%;background:${c}"></i></div><b>${Math.round(v * 100)}%</b></div>`).join("");
const waterTop = () => provinces.filter((p) => p.data).map((p) => ({ p, v: val(p, "water", W.weeks.length - 1) || 0 })).sort((a, b) => b.v - a.v);
const STAGES = ["Ingesta", "Procesamiento", "Modelo", "Alerta", "Dashboard"];
const TOUR = [
  { hero: true, layer: "riesgo", week: -1, cam: [-3.6, 8.8, 10.2], tgt: [0.3, 0, 0.2], dur: 7 },
  { tag: "El problema", t: "Después de la lluvia, los brotes", s: "El agua se estanca, el mosquito se reproduce y los casos suben semanas después.", layer: "lluvia", sweep: true, cam: [-2.5, 9.5, 11], tgt: [0.3, 0, 0.2], dur: 10, live: 1,
    x: (w) => `<div class="chain"><span>🌧 Lluvia</span><i>→</i><span>💧 Agua estancada</span><i>→</i><span>🦟 Mosquitos</span><i>→</i><span>🤒 Casos</span></div>` + bigs([[W.weeks[w].label, "semana", "#8fd0ff"], [natRain[w].toFixed(1) + " mm", "lluvia media por provincia", "#8fd0ff"], [fmt(natCases[w]), "casos de dengue en el país", "#ff9f43"]]) },
  { tag: "Etapa 1 · Ingesta", stage: 0, t: "Cinco fuentes, un solo flujo", s: "Todo entra por Kafka, como si llegara en tiempo real.", layer: "agua", week: -1, cam: [-3.2, 9.6, 10.6], tgt: [0.3, 0, 0.2], dur: 9,
    x: () => bigs([[Object.keys(W.provinces).length, "provincias"], [W.weeks.length, "semanas"], ["5", "fuentes"]]) + `<ul class="src"><li><b>MSP</b> casos de dengue y leptospirosis</li><li><b>CHIRPS</b> lluvia semanal</li><li><b>Sentinel-1</b> agua detectada por radar</li><li><b>Open-Meteo</b> temperatura y humedad</li><li><b>WorldPop · SRTM</b> población y relieve</li></ul>` },
  { tag: "Etapa 2 · Procesamiento", stage: 1, t: "Señal de agua desde el espacio", s: "Sentinel-1 aporta una señal exploratoria; Spark une las fuentes y las guarda en HDFS.", layer: "agua", week: -1, focus: "guayas", off: [-2.4, 3.6, 4.2], dur: 10,
    calls: [{ k: "guayas", f: () => `${(val(byKey.get("guayas"), "water", W.weeks.length - 1) || 0).toFixed(1)} % del territorio con agua` }],
    x: () => `<div class="lbl2">Mayor señal de agua (Sentinel-1)</div>` + waterTop().slice(0, 4).map((o) => `<div class="mb"><span>${o.p.name}</span><div><i style="width:${Math.min(100, (o.v / waterTop()[0].v) * 100)}%;background:#35a7ff"></i></div><b>${o.v.toFixed(1)}%</b></div>`).join("") },
  { tag: "Etapa 3 · Modelo", stage: 2, t: "Spark MLlib puntúa el riesgo", s: "Random Forest · entrenado hasta 2024, probado en 2025–2026.", layer: "riesgo", week: -1, focus: "manabi", off: [-3.4, 4.8, 4.8], select: "manabi", dur: 10,
    calls: [{ k: "manabi", f: () => `riesgo ${Math.round((risk(byKey.get("manabi")) || 0) * 100)} %` }],
    x: () => `<div class="lbl2">Dengue · prueba 2025–2026</div>` + bars([["Recall", 0.97, "#2fbf8f"], ["AUC", 0.93, "#35a7ff"], ["Precisión", 0.45, "#e8c547"]]) + `<p class="note">Con precisión 0,45 también hay falsas alarmas. Son métricas de esta evaluación, no una garantía futura.</p>` },
  { tag: "Etapa 4 · Alerta", stage: 3, t: "Dónde intervenir primero", s: "El ranking sale de Kafka (alertas-riesgo) y llega al panel.", layer: "riesgo", week: -1, cam: [-2.2, 8.2, 9.2], tgt: [0.3, 0, 0.3], dur: 9, live: 1,
    calls: [0, 1, 2].map((i) => ({ rk: i, f: () => { const o = ranking()[i]; return o ? `${o.p.name} · ${level(o.r)}` : ""; } })),
    x: () => ranking().slice(0, 5).map((o, i) => `<div class="mb"><span>${i + 1}. ${o.p.name}</span><div><i style="width:${o.r * 100}%;background:${lvColor[level(o.r)]}"></i></div><b style="color:${lvColor[level(o.r)]}">${Math.round(o.r * 100)}%</b></div>`).join("") },
  { tag: "Etapa 5 · Dashboard", stage: 4, t: "52 semanas en movimiento", s: "Lluvia, casos y riesgo evolucionan semana a semana.", layer: "riesgo", sweep: true, cam: [-4.5, 7.5, 8.5], tgt: [0.3, 0, 0.3], dur: 14, live: 1,
    x: (w) => bigs([[W.weeks[w].label, "semana", "#8fd0ff"], [fmt(natCases[w]), "casos de dengue", "#ff9f43"], [nAlto(w), "provincias en riesgo alto", "#e5484d"]]) + spark(w) + (jump ? `<p class="note"><b>En solo ${jump.j - jump.i} semanas</b>, ${jump.p.name} pasó de ${fmt(jump.a)} a ${fmt(jump.b)} casos semanales (${W.weeks[jump.i].label} → ${W.weeks[jump.j].label}).</p>` : "") },
  { tag: "Galápagos", t: "Un aumento real en las islas", s: "Relieve propio: en 2026 el archipiélago registró su serie más alta.", layer: "riesgo", week: -1, focus: "galapagos", off: [-1, 1.6, 1.9], select: "galapagos", dur: 8,
    calls: [{ k: "galapagos", f: () => `${fmt(galYear)} casos en 2026` }],
    x: () => bigs([[fmt(galYear), "casos de dengue en 2026", "#ff9f43"], [fmt(galPeak), "casos en la peor semana", "#e5484d"]]) },
  { tag: "Cierre", t: "Una señal para priorizar", s: "No confirma un brote: ayuda a decidir dónde mirar primero.", layer: "riesgo", week: -1, cam: [-2.5, 11.6, 12.2], tgt: [0.3, 0, 0.2], dur: 7,
    x: () => bigs([["97 %", "recall en dengue (prueba 2025–2026)", "#2fbf8f"], ["2–4", "semanas de anticipación", "#35a7ff"]]) + `<p class="note">Límites: umbral de agua sin calibrar, leptospirosis con pocos datos y cifras preliminares del MSP.</p>` },
  { outro: true, stage: 5, flow: 3, layer: "riesgo", sweep: true, cam: [-3.4, 9.2, 10.4], tgt: [0.3, 0, 0.2], dur: 16 },
];
const tour = { on: false, i: 0, auto: false, t: 0, lt: 0 };
const capEl = document.getElementById("cap"), capT = $("#cap-t"), capS = $("#cap-s"), capN = $("#cap-n"), capX = $("#cap-x"), capTag = $("#cap-tag"), heroEl = $("#hero"), callsEl = $("#calls");
const outroEl = $("#outro"), fadeEl = $("#fade"), stageEls = [...document.querySelectorAll("#stage span")];
let camTween = null, calls = [];
function tweenCam(pos, tgt, dur) { camTween = { t: 0, dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...tgt) }; }
function setCalls(list) {
  callsEl.replaceChildren(); calls = [];
  (list || []).forEach((c, n) => { const el = document.createElement("div"); el.className = "call"; el.style.animationDelay = 1.6 + n * 0.5 + "s"; callsEl.append(el); calls.push({ ...c, el }); });
}
function tourStep(i) {
  tour.i = Math.max(0, Math.min(TOUR.length - 1, i)); tour.t = 0; tour.lt = 0; const st = TOUR[tour.i];
  state.layer = st.layer; document.querySelectorAll("#seg-lay button").forEach((b) => b.classList.toggle("on", b.dataset.v === st.layer));
  state.selected = st.select ? byKey.get(st.select) : null; selU.value = state.selected ? state.selected.id : 0;
  if (st.sweep) { state.week = 0; setPlay(true); acc = 0; } else { setPlay(false); state.week = st.week === -1 ? W.weeks.length - 1 : (st.week ?? state.week); }
  applyWeek();
  if (st.focus) { const p = byKey.get(st.focus), g = new THREE.Vector3(p.cx, groundPos(p), p.cz); tweenCam([g.x + st.off[0], g.y + st.off[1], g.z + st.off[2]], [g.x, g.y, g.z], 3); }
  else tweenCam(st.cam, st.tgt, 3);
  heroEl.classList.toggle("show", !!st.hero); document.body.classList.toggle("hero", !!st.hero); outroEl.classList.toggle("show", !!st.outro); controls.autoRotate = !!st.outro; controls.autoRotateSpeed = 0.9;
  stageEls.forEach((e, n) => { e.classList.toggle("on", st.stage === n); e.classList.toggle("done", st.stage != null && n < st.stage); });
  capTag.textContent = st.tag || ""; capT.textContent = st.t || ""; capS.textContent = st.s || ""; capN.textContent = `${tour.i + 1} / ${TOUR.length}`;
  capX.innerHTML = st.x ? st.x(state.week) : ""; if (!st.live) animateIn(capX); else animNums.length = 0;
  setFlow(st.flow ?? st.stage); fadeEl.classList.remove("go"); void fadeEl.offsetWidth; fadeEl.classList.add("go");
  setCalls(st.calls);
  capEl.classList.remove("show"); void capEl.offsetWidth; if (!st.hero && !st.outro) capEl.classList.add("show");
}
function tourStart(auto) { tour.on = true; tour.auto = auto; if (state.disease !== "dengue") { state.disease = "dengue"; document.querySelectorAll("#seg-dis button").forEach((b) => b.classList.toggle("on", b.dataset.v === "dengue")); CASES_MAX = maxCases(); } document.body.classList.add("touring"); controls.autoRotate = false; viewShift = true; resize(); tourStep(0); }
function tourStop() { tour.on = false; setFlow(null); viewShift = false; resize(); document.body.classList.remove("touring", "hero"); capEl.classList.remove("show"); heroEl.classList.remove("show"); outroEl.classList.remove("show"); controls.autoRotate = false; setCalls([]); setPlay(false); }
addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P") tour.on ? tourStop() : tourStart(false);
  if (!tour.on) return;
  if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") tourStep(tour.i + 1);
  if (e.key === "ArrowLeft" || e.key === "PageUp") tourStep(tour.i - 1);
  if (e.key === "Escape") tourStop();
});
$("#tour").onclick = () => (tour.on ? tourStop() : tourStart(false));
function tourTick(dt) {
  if (camTween) { camTween.t = Math.min(1, camTween.t + dt / camTween.dur); const e = camTween.t * camTween.t * (3 - 2 * camTween.t); camera.position.lerpVectors(camTween.p0, camTween.p1, e); controls.target.lerpVectors(camTween.t0, camTween.t1, e); if (camTween.t >= 1) camTween = null; }
  if (!tour.on) return;
  const st = TOUR[tour.i]; tour.lt += dt; tour.c = (tour.c || 0) + dt;
  if (!camTween && !st.outro) { camera.position.x += Math.cos(tour.c * 0.35) * 0.11 * dt; camera.position.z += Math.sin(tour.c * 0.27) * 0.08 * dt; camera.position.y += Math.sin(tour.c * 0.2) * 0.04 * dt; }
  for (const a of animNums) { a.t = Math.min(1, a.t + dt / 1.1); const e = 1 - Math.pow(1 - a.t, 3), v = Math.round(a.to * e); a.el.textContent = v.toLocaleString("es-EC") + a.suf; }
  if (st.live && st.x && tour.lt > 0.3) { tour.lt = 0; capX.innerHTML = st.x(state.week); }
  if (tour.auto) { tour.t += dt; if (tour.t > st.dur) { if (tour.i < TOUR.length - 1) tourStep(tour.i + 1); else { tourStop(); window.__tourDone = true; } } }
}
function placeCalls() {
  for (const c of calls) {
    const p = c.k ? byKey.get(c.k) : ranking()[c.rk]?.p; if (!p) { c.el.style.display = "none"; continue; }
    v3.set(p.cx, groundPos(p) + Math.min(p.beamH, 0.7) + 0.35, p.cz).project(camera);
    if (v3.z > 1) { c.el.style.display = "none"; continue; }
    const txt = c.f(); if (c.last !== txt) { c.el.textContent = txt; c.last = txt; }
    c.el.style.display = "block"; c.el.style.transform = `translate(${(((v3.x + 1) / 2) * innerWidth).toFixed(1)}px,${(((1 - v3.y) / 2) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
  }
}

// ---------- bucle ----------
let simT = 0; if (FIXED) document.documentElement.classList.add("fx"); // ?fixed=30: reloj determinista para renderizar video cuadro a cuadro
const clock = new THREE.Clock(); let acc = 0; const v3 = new THREE.Vector3();
let ema = 16, slow = 0, fast = 0, perf = { n: 0, js: 0, gpu: 0 };
function adaptRes(rawDt) { // resolución dinámica: baja si el frame pasa de ~24 ms, sube si hay holgura
  ema += (rawDt * 1000 - ema) * 0.1;
  if (ema > 24) { slow++; fast = 0; } else if (ema < 15) { fast++; slow = 0; } else { slow = fast = 0; }
  if (slow > 10 && pr > 0.5) { pr = Math.max(0.5, pr - 0.15); renderer.setPixelRatio(pr); resize(); slow = 0; }
  else if (fast > 400 && pr < PR_MAX) { pr = Math.min(PR_MAX, pr + 0.1); renderer.setPixelRatio(pr); resize(); fast = 0; }
}
function frame() {
  const t0 = performance.now(); const raw = FIXED ? 1 / FIXED : clock.getDelta(); const dt = Math.min(raw, 0.05); if (!FIXED) adaptRes(raw); timeU.value = clock.elapsedTime;
  if (pend) { handleHover(pend); pend = null; }
  timeU.value = FIXED ? (simT += raw) : clock.elapsedTime;
  tourTick(dt);
  if (state.play) { acc += dt; if (acc > (state.cine ? 0.55 : 0.8)) { acc = 0; state.week++; if (state.week >= W.weeks.length) { state.week = state.cine ? 0 : W.weeks.length - 1; if (!state.cine) setPlay(false); } applyWeek(); } }
  if (fly) { fly.t = Math.min(1, fly.t + dt * 0.9); const e = fly.t * fly.t * (3 - 2 * fly.t); controls.target.lerpVectors(fly.from, fly.to, e); camera.position.lerpVectors(fly.cam0, fly.cam1, e); if (fly.t >= 1) fly = null; }
  const k = 1 - Math.exp(-dt * 5); let dirty = false;
  for (const p of provinces) {
    const dr = Math.abs(p.color.r - p.tcolor.r) + Math.abs(p.color.g - p.tcolor.g) + Math.abs(p.color.b - p.tcolor.b);
    if (dr > 0.002) { p.color.lerp(p.tcolor, k); dirty = true; }
    p.beamH += (p.beamT - p.beamH) * k; p.barH += (p.barT - p.barH) * k; p.rbarH += (p.rbarT - p.rbarH) * k;
    const gy = groundPos(p);
    p.beam.position.set(p.cx, gy, p.cz); p.beam.scale.y = p.beamH; p.beam.material.uniforms.c.value.copy(p.color);
    p.bar.position.set(p.cx + 0.09, gy, p.cz); p.bar.scale.y = p.barH; p.rbar.position.set(p.cx - 0.09, gy, p.cz); p.rbar.scale.y = p.rbarH;
  }
  for (const p of provinces) if (p.ringM) { const on = !!p.alto && !state.cine; if (p.ringM.visible !== on) p.ringM.visible = on; if (on) { p.ringM.position.set(p.cx, groundPos(p) + 0.04, p.cz); p.ringM.material.uniforms.col.value.copy(p.color); } }
  updateFlow();
  if (dirty) writePalette();
  if (state.cine && state.week % 10 === 0 && !state.selected) { const top = ranking()[0]; if (top) { state.selected = top; selU.value = top.id; renderDetail(); } }
  const t1 = performance.now(); controls.update(); if (!qs.get("norender")) renderer.render(scene, camera); const t2 = performance.now();
  if (qs.get("perf")) { perf.n++; perf.js += t1 - t0; perf.gpu += t2 - t1; if (perf.n === 60) { console.log(`PERF js=${(perf.js / 60).toFixed(2)}ms render_submit=${(perf.gpu / 60).toFixed(2)}ms pr=${pr.toFixed(2)} ema=${ema.toFixed(1)}ms`); perf = { n: 0, js: 0, gpu: 0 }; } }
  if (calls.length) placeCalls();
  for (const [p, el] of labelEls) {
    if (!p.showLabel || !p.data) { if (el.style.display !== "none") el.style.display = "none"; continue; }
    v3.set(p.cx, groundPos(p) + p.beamH + 0.08, p.cz).project(camera);
    if (v3.z > 1) { el.style.display = "none"; continue; }
    el.style.display = "block"; el.style.transform = `translate(${(((v3.x + 1) / 2) * innerWidth).toFixed(1)}px,${(((1 - v3.y) / 2) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
  }
  if (!FIXED) requestAnimationFrame(frame);
}
window.__step = () => frame();

if (qs.get("disease")) state.disease = qs.get("disease");
if (qs.get("layer")) state.layer = qs.get("layer");
if (qs.get("week")) state.week = Math.min(W.weeks.length - 1, +qs.get("week"));
if (qs.get("exag")) $("#exag").value = qs.get("exag");
if (qs.get("water") === "0") { waterOnU.value = 0; $("#wtoggle").checked = false; }
document.querySelectorAll("#seg-dis button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.disease));
document.querySelectorAll("#seg-lay button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.layer));
CASES_MAX = maxCases();
applyWeek();
for (const p of provinces) { p.color.copy(p.tcolor); p.beamH = p.beamT; p.barH = p.barT; p.rbarH = p.rbarT; }
writePalette();
const sel = qs.get("select"); if (sel) { const p = byKey.get(canon(key(sel))); if (p) { state.selected = p; selU.value = p.id; renderDetail(); if (qs.get("fly") !== "0") { flyTo(p); fly.t = 1; } } }
if (qs.get("cam")) { const c = qs.get("cam").split(",").map(Number); camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); }
if (qs.get("hud") === "0") document.body.classList.add("nohud");
if (qs.get("cine") === "1") $("#cine").click();
if (qs.get("tour")) { tourStart(qs.get("tour") === "auto"); if (qs.get("step")) { tourStep(+qs.get("step")); if (camTween) camTween.t = 1; } }
if (qs.get("perf")) console.log(`PERF carga=${(performance.now()).toFixed(0)}ms`);
$("#boot").style.opacity = 0; setTimeout(() => $("#boot").remove(), 900);
window.__ready = true;
if (!FIXED) frame();
