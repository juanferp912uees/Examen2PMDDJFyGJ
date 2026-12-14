"""Empaqueta el mapa 3D en UN solo archivo HTML (dist/A-tiempo-3D.html) que abre con doble clic, sin servidor.
Incrusta three.js, OrbitControls, el codigo, los datos (JSON) y las imagenes (relieve y agua) como base64.
Uso: python scripts/build_standalone.py"""
import base64, re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
web = root / "web"
b64 = lambda b: base64.b64encode(b).decode()
data_uri = lambda p, mime: f"data:{mime};base64," + b64(p.read_bytes())

html = (web / "3d.html").read_text(encoding="utf-8")
js = (web / "3d.js").read_text(encoding="utf-8")
js = js.replace('import { OrbitControls } from "/vendor/OrbitControls.js";', 'import { OrbitControls } from "orbit";')
js = js.replace("i.src = src;", "i.src = (window.__ASSETS && window.__ASSETS[src]) || src;")
js = js.replace("<\/script", "<\/script")

assets = {f"/data/{n}": data_uri(web / "data" / n, "image/png") for n in ["dem.png", "water.png", "dem_gal.png"]}
jsons = {f"/data/{n}": (web / "data" / n).read_text(encoding="utf-8") for n in ["provincias-ecuador.geojson", "weekly.json", "proj.json", "proj_gal.json"]}
import json
boot = ("window.__ASSETS=" + json.dumps(assets) + ";window.__JSON=" + json.dumps(jsons).replace("</", "<\/") + ";"
        "const _f=window.fetch;window.fetch=(u,o)=>{const k=String(u).split('?')[0];return window.__JSON[k]!==undefined?Promise.resolve(new Response(window.__JSON[k],{headers:{'Content-Type':'application/json'}})):_f(u,o)};")
imap = {"imports": {"three": data_uri(web / "vendor/three.module.min.js", "text/javascript"), "orbit": data_uri(web / "vendor/OrbitControls.js", "text/javascript")}}

html = html.replace('<link rel="icon" href="/favicon.svg">', "")
html = html.replace('<script type="importmap">{"imports":{"three":"/vendor/three.module.min.js"}}</script>', "<script>" + boot + "</script>\n<script type=\"importmap\">" + json.dumps(imap) + "</script>")
html = html.replace('<script type="module" src="/3d.js"></script>', '<script type="module">\n' + js + "\n</script>")
assert "/3d.js" not in html and "/vendor/" not in html.replace("three.module", "")
out = root / "dist" / "A-tiempo-3D.html"
out.write_text(html, encoding="utf-8")
print(f"{out} · {out.stat().st_size/1e6:.1f} MB")
