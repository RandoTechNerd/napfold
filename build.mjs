// node build.mjs [plans/x.plan.json] -> out/<name>/ blueprint.svg, house.brep.js, materials.md, materials.csv, questions.md, report.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { buildAll, blueprintSVG } from "./src/floorplan.js";
import { elevationsSVG, sectionSVG, planDXF } from "./src/drawings.js";
import { houseIFC, checkIFC } from "./src/ifc.js";

// usage: node build.mjs [plan.json] [--set path=value ...] [--answer questionId=optionIndex ...] [--push]
//   --set     change any plan field first, e.g. --set settings.roof.type=hip --set rooms.bed1.finish=laminate
//   --answer  answer a walkthrough question, e.g. --answer ceiling=1
//   --push    send the 3D model to the open BREPcode app (its local bridge on 127.0.0.1:5757)
import { setPath } from "./src/floorplan.js";
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.match(/^--(set|answer)$/)) || "plans/sketch-01.plan.json";
const plan = JSON.parse(readFileSync(file, "utf8"));
for (let i = 0; i < args.length; i++) {
  const v = args[i + 1];
  const parse = (x) => (x === "true" ? true : x === "false" ? false : x !== "" && !isNaN(+x) ? +x : x);
  if (args[i] === "--set") { const [k, ...r] = v.split("="); setPath(plan, k, parse(r.join("="))); i++; }
  if (args[i] === "--answer") { const [k, n] = v.split("="); plan.answers = { ...(plan.answers || {}), [k]: +n }; i++; }
}
const name = basename(file).replace(/\.plan\.json$/, "");
const dir = join("out", name);
mkdirSync(dir, { recursive: true });

const r = buildAll(plan);
writeFileSync(join(dir, "blueprint.svg"), r.svg);
writeFileSync(join(dir, "elevations.svg"), elevationsSVG(r.model));
writeFileSync(join(dir, "section.svg"), sectionSVG(r.model));
writeFileSync(join(dir, "plans.dxf"), planDXF(r.model));
const ifc = houseIFC(r.model); writeFileSync(join(dir, "house.ifc"), ifc);
const ic = checkIFC(ifc); if (ic.missing.length) console.warn("IFC has undefined refs:", ic.missing.slice(0, 5));
for (let i = 1; i < (r.model.levels || []).length; i++) writeFileSync(join(dir, `blueprint-floor${i}.svg`), blueprintSVG(r.model, { level: i }));
writeFileSync(join(dir, "house.brep.js"), r.code);
writeFileSync(join(dir, "materials.md"), r.md);
writeFileSync(join(dir, "materials.csv"), r.csv);
const qmd = ["# Walkthrough questions: " + plan.name, ""];
r.questions.forEach((q, i) => {
  qmd.push(`## ${i + 1}. ${q.ask}`, "", `_${q.topic}. ${q.why}_`, "");
  q.options.forEach((o, j) => qmd.push(`- ${j === 0 ? "**" : ""}${o.label}${j === 0 ? "** (default)" : ""}`));
  qmd.push("");
});
writeFileSync(join(dir, "questions.md"), qmd.join("\n"));
const M = r.model;
writeFileSync(join(dir, "report.json"), JSON.stringify({
  outer: M.outer, floorArea: M.floorArea, outerPerim: M.outerPerim, partitionLen: M.intLen,
  rooms: M.rooms.map((x) => ({ id: x.id, area: +x.area.toFixed(2), perim: +x.perim.toFixed(2) })),
  openings: M.openings.map((o) => ({ id: o.id, axis: o.axis, foot: o.foot.map((v) => +v.toFixed(3)) })),
  checks: r.checks,
}, null, 2));
if (args.includes("--push")) {
  const res = await fetch("http://127.0.0.1:5757/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "set_code", code: r.code, name: `floorplan-${name}` }) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
  console.log("BREPcode:", res.error || `${res.status?.kind}: ${res.status?.text}`);
}
console.log(`built ${dir}: ${(M.levels || [M]).length} floor(s), ${(M.levels || [M]).reduce((n, L) => n + L.rooms.length, 0)} rooms, ${(M.totalFloorArea ?? M.floorArea).toFixed(1)} m2 floor, footprint ${(M.outer[2] - M.outer[0]).toFixed(2)} x ${(M.outer[3] - M.outer[1]).toFixed(2)} m, ${r.questions.length} questions (${r.checks.filter((c) => c.bad).length} size conflicts)`);
