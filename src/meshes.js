// Scene parts -> three.js meshes, one mesh per object name + material (so Blender gets tidy, named objects).
// No DOM here: the browser viewer and the Node GLB export (tools/export-glb.mjs) both use it.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MATERIALS } from "./scene.js";

const matCache = new Map();
export function materialFor(name) {
  if (matCache.has(name)) return matCache.get(name);
  const d = MATERIALS[name] || { color: "#cccccc", rough: 0.8 };
  const m = new THREE.MeshStandardMaterial({ name, color: d.color, roughness: d.rough ?? 0.8, metalness: d.metal ?? 0, transparent: (d.opacity ?? 1) < 1, opacity: d.opacity ?? 1, side: d.double ? THREE.DoubleSide : THREE.FrontSide });
  matCache.set(name, m);
  return m;
}

/** Add the parts to `house` (a z-up group). Objects are named like Walls, Roof, Floor_bed1, Furniture_bed1-bed_double-0. */
export function fillHouse(house, parts) {
  const groups = new Map();
  for (const p of parts) {
    let g;
    if (p.kind === "box") {
      g = new THREE.BoxGeometry(p.max[0] - p.min[0], p.max[1] - p.min[1], p.max[2] - p.min[2]);
      g.translate((p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2);
    } else if (p.kind === "cyl") {
      g = new THREE.CylinderGeometry(p.r, p.r, p.h, 32);
      g.rotateX(Math.PI / 2);
      g.translate(p.c[0], p.c[1], p.c[2] + p.h / 2);
    } else if (p.kind === "poly" && p.prism) {
      // an outline of any shape (concave too) stood up from z0 to z1; verts/faces stay on the part for the drawings
      const sh = new THREE.Shape(p.prism.pts.map(([x, y]) => new THREE.Vector2(x, y)));
      g = new THREE.ExtrudeGeometry(sh, { depth: p.prism.z1 - p.prism.z0, bevelEnabled: false });
      g.translate(0, 0, p.prism.z0);
    } else if (p.kind === "poly") g = polyGeometry(p.verts, p.faces);
    if (!g) continue;
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    const objName = p.name.replace(/^Roof_\d+_\d+$/, "Roof").replace(/^Gable_\d+_\d+$/, "Gable_walls").replace(/^(Glass|Frame|Sill|Door|Curtain|Stain)_.*/, "$1s").replace(/^Fitting_(.*)$/, "$1");
    const key = `${objName}|${p.mat}|${p.group}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  for (const [key, list] of groups) {
    const [name, mat, group] = key.split("|");
    const merged = mergeGeometries(list, false);
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, materialFor(mat));
    mesh.name = name;
    mesh.userData.group = group;
    mesh.castShadow = mat !== "Glass";
    mesh.receiveShadow = true;
    house.add(mesh);
  }
  return house;
}

/** A closed convex solid from corner lists; each face is turned to face away from the solid's centre. */
export function polyGeometry(verts, faces) {
  const c = verts.reduce((a, v) => [a[0] + v[0] / verts.length, a[1] + v[1] / verts.length, a[2] + v[2] / verts.length], [0, 0, 0]);
  const pos = [];
  for (const f of faces) {
    const P = f.map((i) => verts[i]);
    const n = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    const fc = P.reduce((a, v) => [a[0] + v[0] / P.length, a[1] + v[1] / P.length, a[2] + v[2] / P.length], [0, 0, 0]);
    const order = dot(n, sub(fc, c)) < 0 ? [...P].reverse() : P;
    for (let i = 1; i < order.length - 1; i++) pos.push(...order[0], ...order[i], ...order[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
