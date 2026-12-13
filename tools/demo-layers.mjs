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

const SAME = " This is an edit of the given image: keep the exact same framing, camera, size and position of everything you keep. Do not move, resize, crop, tilt or redraw anything you keep.";
const PROMPTS = {
  matte: "Keep only the building in this image: every wall, window, door, balcony, railing, awning, sign and everything standing on its roof (pavilion, umbrellas, furniture, plants, railings), exactly as it is. Where something in front of the building hides part of it (a tree, a person, a lamp post, a car), remove that thing and finish the building behind it as it would look. Replace everything that is not the building (sky, ground, pavement, street, grass, trees, people, cars, water, hills, other buildings) with flat pure green, #00FF00, with no shading or texture." + SAME,
  plate: "Remove the building from this image completely, including everything on its roof, its balconies, awnings and the paving right at its base. Also remove the trees, shrubs, people, cars, lamp posts and anything else standing in front of where the building was. Fill those places with what would be behind them: continue the ground, garden, street, water, hills, far trees, other buildings and sky naturally, in the same light, season, weather and style as the rest of the picture. Keep everything else exactly as it is." + SAME,
  fore: "Keep only the things in this image that stand on the ground in front of the building, between the camera and the building: trees, shrubs, people, cars, bicycles, lamp posts, benches, signs. Keep them exactly as they are. Replace everything else (the building itself, the ground, pavement, road, grass, sky, water, hills, far trees and other buildings) with flat pure green, #00FF00, with no shading or texture. If nothing stands in front of the building, return the whole image as flat pure green." + SAME,
};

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
