// Pictures made for steering (?steer=N): demo picture N is the front-left view; this paints the same scene from three
// more sides of the napkin building (a quarter turn each), so every wall has a picture that faces it. Each view is
// Napfold's own render from that side, sent to Gemini with its depth map and the original picture as the style
// reference (same light, materials and planting). Writes demo/steer/<n>/view-<k>.jpg and demo/steer/<n>/views.json
// ({ views: [{ file, camera }] }, view 0 being the original picture with demo/camera.json). Costs three Gemini
// pictures per demo picture. Needs the dev server on :5561; the access code comes from the environment only:
//   $env:NAPFOLD_CODE='...'; node tools/steer-views.mjs 0 [1 ...]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const API = "https://api.napfold.com", ORIGIN = "http://127.0.0.1:5561";
const code = process.env.NAPFOLD_CODE;
if (!code) { console.error("Set NAPFOLD_CODE first: $env:NAPFOLD_CODE='your code'"); process.exit(1); }
const unlock = await fetch(API + "/unlock", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ code }) }).then((r) => r.json());
if (!unlock.token) { console.error("The access code was not accepted."); process.exit(1); }
const want = process.argv.slice(2).map(Number).filter((x) => !isNaN(x));
if (!want.length) want.push(0);

const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", port = 9336;
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "steer-"))}`, "--window-size=1600,900",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 50 && !tabs; i++) { await sleep(200); tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result); wait.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };

await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: ORIGIN + "/?plan=plans/napkin-building.plan.json" });
for (let i = 0; i < 80; i++) { await sleep(500); if (await run("!!(window.floorplan && window.floorplan.viewer)").catch(() => false)) break; }
await sleep(2000);
await run(`(async () => { window.floorplan.view("full"); await new Promise((r) => setTimeout(r, 1500)); })()`);

const photos = JSON.parse(readFileSync("demo/photos.json", "utf8"));
// the rule for every steering picture: colour only, no light of its own. The 3D view lights the model with its own sun
// and throws its own shadows, so a shadow painted into a picture would show twice, in the wrong place as the view turns.
const NO_SHADOWS = "LIGHTING RULE (this overrides the reference picture's light): bright, soft, even daylight from an overcast sky. No cast shadows anywhere: none from the building on the ground, none from balconies, awnings, railings or the roof edge on the walls, none from trees, people or furniture. Only the gentle darkening in deep corners. Keep the reference picture's colours, materials, planting and sky colour, just without its shadows.";
const b64 = (u) => Buffer.from(u.split(",")[1], "base64");
for (const n of want) {
  const p = photos.find((q) => q.n === n); if (!p) { console.error("no demo picture", n); continue; }
  const dir = `demo/steer/${n}`; mkdirSync(dir, { recursive: true });
  const style = "data:image/jpeg;base64," + readFileSync(p.file).toString("base64");
  const views = [];
  // sides already made are kept (add --redo to make them all again)
  const had = existsSync(`${dir}/views.json`) && !process.argv.includes("--redo") ? JSON.parse(readFileSync(`${dir}/views.json`, "utf8")).views : [];
  for (const k of [0, 1, 2, 3]) {
    const old = had.find((v) => v.file === `${dir}/view-${k}.jpg`);
    if (old && existsSync(old.file)) { views.push(old); console.log(`picture ${n}, side ${k}: kept`); continue; }
    console.log(`picture ${n} (${p.label}), side ${k}: rendering the model, then Gemini (20 to 60 s)...`);
    const out = await run(`(async () => {
      // the demo camera's direction, turned a quarter at a time round the building
      const a = ${k} * Math.PI / 2, d = [-0.55, 0.42, 1], dir = [d[0] * Math.cos(a) + d[2] * Math.sin(a), d[1], -d[0] * Math.sin(a) + d[2] * Math.cos(a)];
      window.floorplan.camera(dir); await new Promise((r) => setTimeout(r, 1500));
      const R = await import("/src/render.js"), v = window.floorplan.viewer, C = v.three.camera, cv = v.three.renderer.domElement;
      const view = await R.cropTo(v.snapshot(1.5), "16:9", 1600, { type: "image/jpeg" });
      const depth = await R.cropTo(v.depthSnapshot(1), "16:9", 1200, { blur: 2 });
      const w = cv.clientWidth, h = cv.clientHeight; let cw = w, ch = h; if (w / h > 16 / 9) cw = h * 16 / 9; else ch = w * 9 / 16;
      const camera = { position: C.position.toArray(), quaternion: C.quaternion.toArray(), fov: C.fov, aspect: C.aspect, near: C.near, far: C.far, crop: [cw / w, ch / h] };
      const facts = R.buildingFacts((await import("/src/floorplan.js")).resolve(window.floorplan.plan));
      const img = await R.geminiImage({ image: view, mime: "image/jpeg", prompt: ${JSON.stringify(p.prompt + " Keep a clear band about 6 m wide all round the building: only lawn and paving there, with no trees, shrubs, people, cars or furniture standing against its walls or between the camera and the building, so every wall and window is seen whole. Trees and planting further out are fine.")}, aspect: "16:9", proxy: ${JSON.stringify(API)}, pass: ${JSON.stringify(unlock.token)}, keepBuilding: true, depth, facts, style: ${JSON.stringify(style)}, last: ${JSON.stringify(NO_SHADOWS)} });
      return { img: await R.asJpeg(img, 0.88, 1600), view, camera };
    })()`).catch((e) => { console.error("  failed:", e.message); return null; });
    if (!out) continue;
    writeFileSync(`${dir}/view-${k}.jpg`, b64(out.img)); writeFileSync(`${dir}/model-${k}.jpg`, b64(out.view));
    views.push({ file: `${dir}/view-${k}.jpg`, camera: out.camera });
  }
  writeFileSync(`${dir}/views.json`, JSON.stringify({ n, label: p.label, views }, null, 1) + "\n");
  console.log(`${dir}/views.json: ${views.length} views`);
}
ws.close(); chrome.kill(); process.exit(0);
