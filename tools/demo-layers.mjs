// The layers for the homepage turn view: for each demo picture, three edits of that same picture by Gemini
//   matte  the building alone (things in front of it removed and the wall behind them finished), the rest flat green
//   plate  the picture with the building and everything in front of it removed: the real background behind
//   fore   only what stands in front of the building (trees, people, cars, lamp posts), the rest flat green
// Saved as demo/layers/raw-<kind>-<n>.png; tools/demo-layers.py turns them into the files the page loads.
// Costs three Gemini pictures per demo picture. The access code comes from the environment, never a file:
//   NAPFOLD_CODE=... node tools/demo-layers.mjs [n ...] [--only=matte,plate,fore]
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

const API = "https://api.napfold.com", ORIGIN = "http://127.0.0.1:5561";
const code = process.env.NAPFOLD_CODE;
if (!code) { console.error("Set NAPFOLD_CODE"); process.exit(1); }
const unlock = await fetch(API + "/unlock", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ code }) }).then((r) => r.json());
if (!unlock.token) { console.error("unlock failed", unlock); process.exit(1); }

// the same prompts the app uses (src/layers.js), so demo layers and users' layers are asked for alike
const { LAYER_PROMPTS: PROMPTS } = await import("../src/layers.js");

function findImage(o) {
  if (!o || typeof o !== "object") return null;
  if (Array.isArray(o)) { for (const x of o) { const f = findImage(x); if (f) return f; } return null; }
  const inl = o.inlineData || o.inline_data;
  if (inl?.data) return inl.data;
  if ((o.type === "image" || o.mime_type || o.mimeType) && typeof o.data === "string" && o.data.length > 200) return o.data;
  for (const v of Object.values(o)) if (v && typeof v === "object") { const f = findImage(v); if (f) return f; }
  return null;
}

const args = process.argv.slice(2), only = (args.find((a) => a.startsWith("--only=")) || "--only=matte,plate,fore").slice(7).split(",");
const want = args.filter((a) => /^\d+$/.test(a)).map(Number);
const photos = JSON.parse(readFileSync("demo/photos.json", "utf8"));
mkdirSync("demo/layers", { recursive: true });
const jobs = [];
for (const p of photos) {
  if (want.length && !want.includes(p.n)) continue;
  const image = readFileSync(p.file).toString("base64");
  for (const kind of only) jobs.push({ p, kind, image });
}
// three at a time
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const { p, kind, image } = jobs[next++], out = `demo/layers/raw-${kind}-${p.n}.png`;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const r = await fetch(API + "/gemini/render", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "x-napfold-token": unlock.token },
          body: JSON.stringify({ image, mime: "image/jpeg", prompt: PROMPTS[kind], aspect: "16:9" }) });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body?.error?.message || `status ${r.status}`);
        const data = findImage(body); if (!data) throw new Error("no picture in the answer");
        writeFileSync(out, Buffer.from(data, "base64"));
        console.log("ok", kind, p.n, p.label);
        break;
      } catch (e) { console.error("failed", kind, p.n, attempt, e.message); }
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
console.log("done:", jobs.length, "asked");
void existsSync;
