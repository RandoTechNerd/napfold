// Makes one Gemini video per Photo studio example (Gemini Omni Flash, 8 s, 720p, about $0.56 each).
//   NAPFOLD_CODE=... node tools/demo-videos.mjs [0 2 3 ...]      (no list = every example without a video yet)
// Writes demo/video-<n>.mp4 and adds "video" to that entry in demo/photos.json.
// Gentle moves only: a wide orbit shows sides the picture never had, and Gemini invents them (tried 2026-12-12).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const API = "https://api.napfold.com", ORIGIN = "http://127.0.0.1:5561";
const KEEP = " The building stays exactly as it is: same storeys, windows, balconies, awnings and rooftop, nothing changes shape. No text, no music.";
export const MOVES = {
  0: "A slow, smooth drone shot drifting gently closer to this building on a clear day. Leaves move softly in the breeze, a few people walk by, clouds drift." + KEEP,
  1: "A slow, smooth cinematic drone shot that gently orbits a quarter turn around this building while drifting slightly closer at golden hour. Soft motion in the trees, a few people walking by." + KEEP,
  2: "A slow cinematic push in toward this building on the coastal bluff. Waves roll in and break on the rocks below, the grass ripples in the wind, clouds move across the sky." + KEEP,
  3: "A slow, gentle push in toward this building in winter. Snow falls softly, a little smoke drifts, warm light glows in the windows." + KEEP,
  4: "A slow, steady push in toward this building on the city street at night. People walk past, cars glide by with light trails on the wet road, reflections shimmer." + KEEP,
  5: "The watercolour illustration gently comes alive: washes of colour slowly bloom and settle on the paper, a soft slow push in, the pen lines stay still." + KEEP,
};
const list = JSON.parse(readFileSync("demo/photos.json", "utf8"));
const want = process.argv.slice(2).map(Number);
const todo = list.filter((p) => (want.length ? want.includes(p.n) : !p.video));
const { token } = await fetch(API + "/unlock", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ code: process.env.NAPFOLD_CODE }) }).then((r) => r.json());
if (!token) throw new Error("unlock failed");
const find = (o) => { if (!o || typeof o !== "object") return null; if (Array.isArray(o)) { for (const x of o) { const f = find(x); if (f) return f; } return null; }
  if ((o.type === "video" || /^video\//.test(o.mime_type || "")) && typeof o.data === "string") return o.data; for (const v of Object.values(o)) { const f = find(v); if (f) return f; } return null; };
await Promise.all(todo.map(async (p) => {
  const t0 = Date.now();
  const res = await fetch(API + "/gemini/video", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "x-napfold-token": token },
    body: JSON.stringify({ image: readFileSync(p.file).toString("base64"), mime: "image/jpeg", prompt: MOVES[p.n], seconds: 8, aspect: "16:9" }) });
  const body = await res.json().catch(() => ({}));
  const data = find(body);
  if (!data) { console.log(p.n, res.status, JSON.stringify(body).slice(0, 300)); return; }
  writeFileSync(`demo/video-${p.n}.mp4`, Buffer.from(data, "base64"));
  p.video = `demo/video-${p.n}.mp4`; p.videoPrompt = MOVES[p.n];
  console.log(p.n, "ok", Math.round((Date.now() - t0) / 1000) + "s", Math.round(Buffer.from(data, "base64").length / 1024) + " KB");
}));
writeFileSync("demo/photos.json", JSON.stringify(list, null, 1) + "\n");
console.log("photos.json:", list.filter((p) => p.video).map((p) => p.n).join(" "), existsSync("demo/video-0.mp4") ? "" : "");
