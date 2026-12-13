// Repaints one part of a demo picture with Gemini, for a detail it got wrong (the daylight picture's garage was
// painted as a closed pit with a railing, while the model has a ramp down to a garage door). Sends the picture,
// the model's own view of the same camera (demo/view.jpg) and, for the look, another demo picture that got it right.
// Saves Gemini's whole answer as demo/layers/raw-repaint-<n>.png; tools/demo-patch.py then blends in only the part
// asked for and the layers are rebuilt. Costs one Gemini picture. The access code comes from the environment only:
//   $env:NAPFOLD_CODE='...'; node tools/demo-repaint.mjs <picture> [example picture] [garage|door]
import { readFileSync, writeFileSync } from "node:fs";

const API = "https://api.napfold.com", ORIGIN = "http://127.0.0.1:5561";
const code = process.env.NAPFOLD_CODE;
if (!code) { console.error("Set NAPFOLD_CODE first (in the same terminal): $env:NAPFOLD_CODE='your code'"); process.exit(1); }
const n = Number(process.argv[2] ?? 0), like = Number(process.argv[3] ?? 1);

const JOBS = {
  garage: `Change only one thing in the first picture: the sunken concrete pit with a railing round it, beside the building on the right, is really the entrance to an underground garage. Paint it as a straight concrete ramp sloping down into the ground away from the paving, between two concrete retaining walls topped with dark metal railings, ending at a dark open garage entrance (a doorway into the building's basement) at the low end, exactly where the second picture (a plain 3D model of the same view) shows the ramp. Use the third picture only as an example of how such a garage ramp looks. Everything else in the first picture must stay exactly as it is: the building, the lawn, the trees, the paving, the light, the camera and the framing, pixel for pixel. Same daylight, same photoreal style.`,
  // a door whose glass Gemini filled with an odd reflection (a big white wedge): show the room behind it instead
  door: `Change only one thing in the first picture: the glass of the tall sliding door on the highest balcony at the front of the building (the balcony pair in the middle of the front wall, top floor) shows a large white diagonal reflection that looks wrong. Repaint just that door's glass as clear glass showing the furnished room behind it, with only a faint, soft reflection of the sky, the same way the other balcony doors on this building and the doors in the third picture look. Keep the door frame, its centre post, the glass balcony rail in front of it, the wall and everything else in the first picture exactly as it is, pixel for pixel. Same light, same photoreal style.`,
};
const job = process.argv[4] || "garage";

const unlock = await fetch(API + "/unlock", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ code }) }).then((r) => r.json());
if (!unlock.token) { console.error("The access code was not accepted.", unlock?.error?.message || ""); process.exit(1); }
const b64 = (f) => readFileSync(f).toString("base64");
console.log(`Asking Gemini to repaint the ${job} in picture ${n} (20 to 60 seconds)...`);
const res = await fetch(API + "/gemini/render", {
  method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "x-napfold-token": unlock.token },
  body: JSON.stringify({ image: b64(`demo/photo-${n}.jpg`), mime: "image/jpeg", aspect: "16:9", prompt: JOBS[job],
    refs: [{ mime: "image/jpeg", data: b64("demo/view.jpg") }, { mime: "image/jpeg", data: b64(`demo/photo-${like}.jpg`) }] }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) { console.error("Gemini said no:", body?.error?.message || res.status); process.exit(1); }
const find = (o) => { if (!o || typeof o !== "object") return null; if (Array.isArray(o)) { for (const x of o) { const f = find(x); if (f) return f; } return null; }
  const inl = o.inlineData || o.inline_data; if (inl?.data) return inl.data;
  if ((o.type === "image" || o.mime_type || o.mimeType) && typeof o.data === "string" && o.data.length > 200) return o.data;
  for (const v of Object.values(o)) if (v && typeof v === "object") { const f = find(v); if (f) return f; } return null; };
const img = find(body);
if (!img) { console.error("Gemini answered without a picture."); process.exit(1); }
writeFileSync(`demo/layers/raw-repaint-${n}.png`, Buffer.from(img, "base64"));
console.log(`Saved demo/layers/raw-repaint-${n}.png. Tell Claude it is done.`);
