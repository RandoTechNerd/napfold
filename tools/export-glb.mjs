// node tools/export-glb.mjs [plan.json] [--view full|open|cut] [--out file.glb]
// Writes the same GLB the page's "For Blender" button does: named objects and materials, metres, Y-up glTF
// (Blender's importer turns it Z-up). Then: blender --python tools/blender_scene.py -- <file.glb>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { buildAll, buildScene } from "../src/floorplan.js";
import { fillHouse } from "../src/meshes.js";

// GLTFExporter reads blobs with FileReader, which Node lacks
globalThis.FileReader ??= class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); } readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,` + Buffer.from(r).toString("base64"); this.onloadend?.(); }); } };

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const file = args.find((a, i) => !a.startsWith("--") && !["--view", "--out"].includes(args[i - 1])) || "plans/sketch-01.plan.json";
const plan = JSON.parse(readFileSync(file, "utf8"));
const view = opt("--view", "full");
const out = opt("--out", `out/${basename(file).replace(/\.plan\.json$/, "")}/house-${view}.glb`);
const r = buildAll(plan);
const house = new THREE.Group();
house.name = "House";
house.rotation.x = -Math.PI / 2; // z-up plan -> y-up glTF
fillHouse(house, buildScene(r.model, { view, furnish: r.model.S.furnish }));
const scene = new THREE.Scene();
scene.add(house);
const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(glb));
console.log(`wrote ${out}: ${house.children.length} objects, ${(glb.byteLength / 1024).toFixed(0)} KB`);
