// Screenshots for the "How to use Napfold" article: the start screen, the New plan dialog, and the sunroom example
// as it is and with the addition. Needs the dev server on :5561. Writes napfold/blog/how-to-use-napfold/*.jpg
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ORIGIN = "http://127.0.0.1:5561", OUT = "napfold/blog/how-to-use-napfold/", port = 9336;
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "shots-"))}`, "--window-size=1400,860",
  "--hide-scrollbars", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 50 && !tabs; i++) { await sleep(200); tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result); wait.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
const ready = async () => { for (let i = 0; i < 80; i++) { await sleep(500); if (await run("!!(window.floorplan && window.floorplan.viewer)").catch(() => false)) return; } };
const shot = async (file) => { const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 85 }); writeFileSync(OUT + file, Buffer.from(r.data, "base64")); console.log("wrote", file); };
const b64 = (u) => Buffer.from(u.split(",")[1], "base64");

await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 860, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: ORIGIN + "/?start=new" }); await ready(); await sleep(1500);
await shot("1-start.jpg");
await run(`document.getElementById("start-file").onclick = null; document.getElementById("new-btn").click(); document.getElementById("np-notes").value = "Add a 4 x 3.5 m sunroom off the kitchen. The back garden rises about 1 m. Our neighbour's house is 18 ft to the left."; true`);
await sleep(800); await shot("2-new-plan.jpg");
await send("Page.navigate", { url: ORIGIN + "/?plan=plans/addition-example.plan.json" }); await ready(); await sleep(2500);
for (const [p, f] of [["existing", "3-as-it-is.jpg"], ["new", "4-with-addition.jpg"]]) {
  const url = await run(`(async () => { document.querySelector('#phaseseg [data-p=${p}]').click(); await new Promise((r) => setTimeout(r, 2000));
    window.floorplan.camera([0.9, 0.75, -0.8]); await new Promise((r) => setTimeout(r, 2000)); return window.floorplan.snapshot(); })()`);
  writeFileSync(OUT + f.replace(".jpg", ".png"), b64(url)); console.log("wrote", f);
}
chrome.kill(); process.exit(0);
