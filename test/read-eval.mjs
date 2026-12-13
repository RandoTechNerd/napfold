// Accuracy check for the sketch reader. For every evals/<name>.expect.json there should be a sketch file named in
// it; the reader runs on the sketch and its plan is scored against what a person measured:
//   rooms   - the expected rooms found (by name or by use), and the count
//   area    - total floor area within 10 %
//   sizes   - each found room's width x depth within 15 %
//   builds  - the plan resolves with no errors (doors on walls, etc.)
//
//   node test/read-eval.mjs            reads every sketch with Claude (needs a key: FloorPlanLab/.env or ant auth login)
//   node test/read-eval.mjs --dry      scores the plans already in plans/ instead, to check the scorer itself
//
// Add a case: drop the photo in sketches/, write evals/<name>.expect.json like the sample, run.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { extname } from "node:path";
import { resolve } from "../src/floorplan.js";

const dry = process.argv.includes("--dry");
const cases = readdirSync("evals").filter((f) => f.endsWith(".expect.json"));
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function score(plan, exp) {
  const out = { builds: true, notes: [] };
  let M;
  try { M = resolve(JSON.parse(JSON.stringify(plan))); } catch (e) { return { builds: false, notes: [e.message], total: 0 }; }
  const rooms = exp.groundOnly ? M.rooms : (M.levels || [M]).flatMap((L) => L.rooms);
  const area = rooms.reduce((s, r) => s + r.area, 0);
  out.areaOK = Math.abs(area - exp.floorArea) / exp.floorArea <= 0.1;
  out.notes.push(`area ${area.toFixed(1)} vs ${exp.floorArea} m2`);
  out.countOK = rooms.length === exp.rooms.length;
  out.notes.push(`${rooms.length} rooms vs ${exp.rooms.length}`);
  let found = 0, sized = 0;
  for (const er of exp.rooms) {
    const m = rooms.find((r) => norm(r.name).includes(norm(er.name)) || norm(er.name).includes(norm(r.name)));
    if (!m) { out.notes.push(`missing ${er.name}`); continue; }
    found++;
    const w = m.box[2] - m.box[0], d = m.box[3] - m.box[1];
    const ok = [[w, d], [d, w]].some(([a, b]) => Math.abs(a - er.w) / er.w <= 0.15 && Math.abs(b - er.d) / er.d <= 0.15);
    if (ok) sized++; else out.notes.push(`${er.name} ${w.toFixed(2)} x ${d.toFixed(2)} vs ${er.w} x ${er.d}`);
  }
  out.roomsFound = found / exp.rooms.length;
  out.sizesOK = sized / exp.rooms.length;
  out.total = (out.builds ? 0.2 : 0) + (out.areaOK ? 0.2 : 0) + (out.countOK ? 0.1 : 0) + 0.25 * out.roomsFound + 0.25 * out.sizesOK;
  return out;
}

let client = null, readSketch = null;
if (!dry) {
  try { process.loadEnvFile(".env"); } catch {}
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  client = new Anthropic();
  ({ readSketch } = await import("../src/read.js"));
}
const rows = [];
for (const f of cases) {
  const exp = JSON.parse(readFileSync(`evals/${f}`, "utf8"));
  let plan;
  if (dry) plan = JSON.parse(readFileSync(exp.plan, "utf8"));
  else {
    const ext = extname(exp.sketch).toLowerCase();
    const mediaType = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".pdf": "application/pdf" }[ext];
    try {
      ({ plan } = await readSketch(client, { image: readFileSync(exp.sketch).toString("base64"), mediaType, guide: readFileSync("prompts/read-sketch.md", "utf8"), example: JSON.parse(readFileSync("plans/sketch-01.plan.json", "utf8")), name: exp.name }));
    } catch (e) { rows.push({ name: exp.name, total: 0, notes: [e.message] }); continue; }
    if (existsSync("out")) writeFileSync(`out/eval-${f.replace(".expect.json", "")}.plan.json`, JSON.stringify(plan, null, 2));
  }
  rows.push({ name: exp.name, ...score(plan, exp) });
}
for (const r of rows) console.log(`${(r.total * 100).toFixed(0).padStart(3)}%  ${r.name.padEnd(24)} ${r.notes.join("; ")}`);
const mean = rows.reduce((s, r) => s + r.total, 0) / Math.max(1, rows.length);
console.log(`\n${rows.length} sketch${rows.length === 1 ? "" : "es"}, mean score ${(mean * 100).toFixed(0)}%${dry ? " (dry run: scoring saved plans, not a live read)" : ""}`);
