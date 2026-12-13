// Makes the Photo studio's demo pictures: the napkin building from one fixed view, sent to Gemini once per preset,
// saved with that view's depth map so the parallax lines up. Writes demo/view.jpg, demo/depth.png and
// demo/photo-<n>.jpg + demo/photos.json. Costs one Gemini picture per preset.
// Needs the dev server on :5561 and the access code in the environment (never in a file):
//   NAPFOLD_CODE=... node tools/demo-photos.mjs [presetIndex ...]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const API = "https://api.napfold.com", ORIGIN = "http://127.0.0.1:5561";
const code = process.env.NAPFOLD_CODE;
if (!code) { console.error("Set NAPFOLD_CODE"); process.exit(1); }
const unlock = await fetch(API + "/unlock", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ code }) }).then((r) => r.json());
if (!unlock.token) { console.error("unlock failed", unlock); process.exit(1); }

const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", port = 9334;
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "demo-"))}`, "--window-size=1600,900",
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
await sleep(6000);
// one fixed three-quarter view from the street corner, the same one every demo picture is made from
const base = await run(`(async () => {
  window.floorplan.view("full"); await new Promise((r) => setTimeout(r, 1500));
  window.floorplan.camera([-0.55, 0.42, 1]); await new Promise((r) => setTimeout(r, 1500));
  const R = await import("/src/render.js"), v = window.floorplan.viewer;
  const view = await R.cropTo(v.snapshot(1.5), "16:9", 1600, { type: "image/jpeg" });
  const depth = await R.cropTo(v.depthSnapshot(1), "16:9", 1200, { blur: 2 });
  window.__demo = { view, depth, facts: R.buildingFacts(window.floorplan.viewer && (await import("/src/floorplan.js")).resolve(window.floorplan.plan)), presets: R.PRESETS };
  return { presets: R.PRESETS.map((p) => p.label) };
})()`);
mkdirSync("demo", { recursive: true });
const b64 = (u) => Buffer.from(u.split(",")[1], "base64");
writeFileSync("demo/view.jpg", b64(await run("window.__demo.view")));
writeFileSync("demo/depth.png", b64(await run("window.__demo.depth")));
const want = process.argv.slice(2).map(Number);
const list = existsSync("demo/photos.json") ? JSON.parse(readFileSync("demo/photos.json", "utf8")) : [];
for (const [n, label] of base.presets.entries()) {
  if (want.length && !want.includes(n)) continue;
  console.log("painting", n, label);
  const photo = await run(`(async () => {
    const R = await import("/src/render.js"), d = window.__demo, p = d.presets[${n}];
    const img = await R.geminiImage({ image: d.view, mime: "image/jpeg", prompt: p.prompt, aspect: "16:9", proxy: ${JSON.stringify(API)}, pass: ${JSON.stringify(unlock.token)}, keepBuilding: true, depth: d.depth, facts: d.facts });
    return await R.asJpeg(img, 0.86, 1600);
  })()`).catch((e) => { console.error("  failed:", e.message); return null; });
  if (!photo) continue;
  writeFileSync(`demo/photo-${n}.jpg`, b64(photo));
  const entry = { n, label, prompt: base.presets[n] && (await run(`window.__demo.presets[${n}].prompt`)), file: `demo/photo-${n}.jpg` };
  const i = list.findIndex((x) => x.n === n); if (i >= 0) list[i] = entry; else list.push(entry);
}
list.sort((a, b) => a.n - b.n);
writeFileSync("demo/photos.json", JSON.stringify(list, null, 1) + "\n");
console.log("demo/photos.json:", list.length, "pictures");
ws.close(); chrome.kill();
