// Renderiza el recorrido 3D (web/3d.html?tour=auto&fixed=FPS) a un MP4, cuadro por cuadro y sin tirones.
// Uso: node docs/video/render_tour.mjs <url_base> <salida.mp4> [fps=30] [ancho=1920] [alto=1080] [maxFrames=0]
// Requiere Chrome y ffmpeg. Cada cuadro se avanza con window.__step() y se captura por CDP, así que
// la fluidez del video no depende de la GPU del equipo.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [base, out, fpsA, wA, hA, maxA] = process.argv.slice(2);
const fps = Number(fpsA || 30), W = Number(wA || 1920), H = Number(hA || 1080), maxFrames = Number(maxA || 0);
const extra = process.env.TOUR_QS || "";
const url = `${base}/3d.html?tour=auto&hud=0&fixed=${fps}&pr=1${extra}`;
const frames = join(tmpdir(), "tour-frames"); rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true });

const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--remote-debugging-port=9444", `--window-size=${W},${H}`, "--hide-scrollbars", "--user-data-dir=" + join(tmpdir(), "cdp-render"), "about:blank"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 3000));
const tab = (await (await fetch("http://127.0.0.1:9444/json")).json()).find((t) => t.type === "page");
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
for (let i = 0; i < 240 && !(await evalJs("window.__ready === true")); i++) await new Promise((r) => setTimeout(r, 500));
console.log("página lista, renderizando…");
const t0 = Date.now(); let n = 0;
while (true) {
  await evalJs("window.__step()");
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
  writeFileSync(join(frames, `f_${String(++n).padStart(6, "0")}.jpg`), Buffer.from(shot.result.data, "base64"));
  if (n % 30 === 0) console.log(`${n} cuadros · ${(((Date.now() - t0) / n) / 1000).toFixed(2)} s/cuadro`);
  if ((maxFrames && n >= maxFrames) || (await evalJs("window.__tourDone === true"))) break;
}
chrome.kill();
const r = spawnSync("ffmpeg", ["-y", "-framerate", String(fps), "-i", join(frames, "f_%06d.jpg"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", out], { stdio: "inherit" });
console.log(r.status === 0 ? `listo: ${out} (${n} cuadros)` : "ffmpeg falló");
process.exit(0);
