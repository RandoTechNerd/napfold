// Finds furniture standing on other furniture: library items (plan.props) against each other and against the
// auto-placed room furniture, floor by floor.   node test/overlap-check.mjs [plan.json ...]
import { readFileSync } from "node:fs";
import { buildAll } from "../src/floorplan.js";
import { clashes } from "../src/scene.js";
const files = process.argv.slice(2).length ? process.argv.slice(2) : ["plans/napkin-furnished.plan.json"];
let bad = 0;
for (const f of files) {
  const out = buildAll(JSON.parse(readFileSync(f, "utf8"))), list = clashes(out.scene);
  console.log(`${f}: ${list.length} overlaps`);
  for (const c of list) console.log(`  floor ${c.level}: ${c.a} x ${c.b} (${c.depth.toFixed(2)} m)`);
  bad += list.length;
}
process.exit(bad ? 1 : 0);
