// The depth for the homepage and studio "turn" view of the demo pictures, from the model itself: the same fixed view
// as tools/demo-photos.mjs, without trees and grass (Gemini paints its own), once with the building and once without
// (the ground behind it). 16-bit depth packed in red + green. Writes demo/depth-turn.png, demo/depth-bg.png and
// demo/depth.json { near, far, tanY, precise }. Needs the dev server on :5561. No Gemini, no access code.
//   node tools/demo-depth.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ORIGIN = "http://127.0.0.1:5561";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", port = 9335;
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "depth-"))}`, "--window-size=1600,900",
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
await sleep(1500);
const out = await run(`(async () => {
  window.floorplan.view("full"); await new Promise((r) => setTimeout(r, 1500));
  window.floorplan.camera([-0.55, 0.42, 1]); await new Promise((r) => setTimeout(r, 1500));
  const v = window.floorplan.viewer;
  const crop = (url) => new Promise((res) => { const i = new Image(); i.onload = () => {
    // a 16:9 crop from the middle, whole pixels only and no resampling (that would scramble the packed depth)
    let w = i.width, h = i.height; if (w / h > 16 / 9) w = Math.round(h * 16 / 9); else h = Math.round(w * 9 / 16);
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    c.getContext("2d").drawImage(i, Math.round((i.width - w) / 2), Math.round((i.height - h) / 2), w, h, 0, 0, w, h);
    res({ url: c.toDataURL("image/png"), w: i.width, h: i.height, cw: w, ch: h }); }; i.src = url; });
  const a = await crop(v.depthSnapshot(1, { bare: true, precise: true })), L = v.depthSnapshot.last;
  const b = await crop(v.depthSnapshot(1, { bare: true, noHouse: true, precise: true }));
  const tanY = Math.tan(L.fov * Math.PI / 360) * (a.ch / a.h);
  // the camera itself, for projecting the pictures back onto the model (tools/steer: the photo painted on the building)
  const C = v.three.camera;
  const cam = { position: C.position.toArray(), quaternion: C.quaternion.toArray(), fov: C.fov, aspect: C.aspect, near: C.near, far: C.far, crop: [a.cw / a.w, a.ch / a.h] };
  return { front: a.url, back: b.url, info: { near: L.near, far: L.far, tanY, precise: true }, cam };
})()`);
const b64 = (u) => Buffer.from(u.split(",")[1], "base64");
writeFileSync("demo/depth-turn.png", b64(out.front));
writeFileSync("demo/depth-bg.png", b64(out.back));
writeFileSync("demo/depth.json", JSON.stringify(out.info, null, 1) + "\n");
writeFileSync("demo/camera.json", JSON.stringify(out.cam, null, 1) + "\n");
console.log("depth written", out.info);
chrome.kill();
process.exit(0);
