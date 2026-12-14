// Custom props: a particular couch, the car in the drive, the statue out front. Pure plan operations, no DOM, no three.
//
// A prop lives in plan.props (one list for the whole house):
//   { id: "prop1", name: "Green velvet couch", level: 0, at: [x, y], rot: 0,
//     size: { w, d, h },        // what the user asked for, metres; any may be missing (fit = uniform scale)
//     native: [sx, sy, sz],     // the model's own bounding box (glTF: x across, y up, z depth), filled in on load
//     dims: [w, d, h],          // the size it ends up after the uniform fit
//     src: { kind: "meshy-text" | "meshy-image" | "polyhaven" | "file", prompt?, ref?, task? },
//     file: "props/prop1.glb" } // where the GLB sits next to the plan file (Blender pack, blender_napkin.py --plan)
// The GLB itself is kept in the browser (IndexedDB) under propKey(planId, prop.id), never in the plan JSON.

const clone = (o) => JSON.parse(JSON.stringify(o));
const floorsOf = (plan) => [plan, ...(plan.levels || [])];

export const propKey = (planId, id) => `${planId}|${id}`;
export const propObjectName = (p) => `Prop_${p.id}_${String(p.name || "prop").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "prop"}`;

/** Uniform scale that makes the model fit inside the stated size (only the sides given count). 1 if nothing is given. */
export function fitScale(native, size = {}) {
  const [sx, sy, sz] = native.map((v) => Math.max(v, 1e-6));
  const r = [];
  if (size.w > 0) r.push(size.w / sx);
  if (size.h > 0) r.push(size.h / sy);
  if (size.d > 0) r.push(size.d / sz);
  return r.length ? Math.min(...r) : 1;
}
export function fitDims(native, size) {
  const s = fitScale(native, size);
  return [native[0] * s, native[2] * s, native[1] * s].map((v) => Math.round(v * 1000) / 1000);
}

/** Where the prop stands: the floor of its level inside the walls, the garden outside them. Plan z, metres. */
export function floorZ(M, prop) {
  const lv = M.levels || [M], L = lv[Math.min(prop.level || 0, lv.length - 1)];
  const [x, y] = prop.at, inR = (r) => x > r[0] && x < r[2] && y > r[1] && y < r[3];
  if (L.rooms.some((rm) => rm.rects.some(inR))) return (L.z || 0) + 0.015;   // on the floor finish
  if ((L.env || []).some(inR)) return L.z || 0;                               // on the slab, inside the walls
  const deck = (M.plan?.decks || []).find((d) => !d.hide && d.rect && inR(d.rect));
  if (deck) return deck.top ?? 0;
  return (L.z || 0) > 0 ? L.z : -0.25;                                        // the grass (GROUND in garden.js)
}

/** Footprint corners in plan coordinates (for the editor), from dims (or the asked size) and the turn.
 * The model's front (glTF +z) faces -y at rot 0, i.e. down the page; corners 0 and 1 are the front edge. */
export function footprint(p) {
  const w = p.dims?.[0] || p.size?.w || 0.8, d = p.dims?.[1] || p.size?.d || 0.8, a = ((p.rot || 0) * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [p.at[0] + u * c - v * s, p.at[1] + u * s + v * c]);
}

const nextId = (plan) => { let i = 1; const ids = new Set((plan.props || []).map((p) => p.id)); while (ids.has(`prop${i}`)) i++; return `prop${i}`; };
const round = (v) => Math.round(v * 100) / 100;

export function addProp(plan, level, at, fields = {}) {
  const p2 = clone(plan), id = nextId(p2);
  const name = String(fields.name || "Prop").slice(0, 60);
  if (level >= floorsOf(p2).length) return { error: "That floor is not in the plan." };
  const prop = { id, name, level, at: at.map(round), rot: fields.rot || 0, size: fields.size || {}, src: fields.src || { kind: "file" }, file: `props/${id}.glb` };
  if (fields.native) { prop.native = fields.native; prop.dims = fitDims(fields.native, prop.size); }
  (p2.props ||= []).push(prop);
  return { plan: p2, select: { kind: "prop", id }, note: `${name} added` };
}

/** Place a thing from the item library (src/items.js): no model file, the scene builds it from its parts. */
export function addItem(plan, level, at, it, fields = {}) {
  const p2 = clone(plan), id = nextId(p2);
  if (level >= floorsOf(p2).length) return { error: "That floor is not in the plan." };
  const native = [it.w, it.h, it.d];
  (p2.props ||= []).push({ id, name: it.name, level, at: at.map(round), rot: fields.rot || 0, size: {}, native, dims: fitDims(native, {}), src: { kind: "item", ref: it.id } });
  return { plan: p2, select: { kind: "prop", id }, note: `${it.name} added. Drag it where you want it, R turns it.` };
}

export function updateProp(plan, id, patch) {
  const p2 = clone(plan), p = (p2.props || []).find((x) => x.id === id);
  if (!p) return { error: "That prop is gone." };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete p[k]; else p[k] = v;
  if (p.at) p.at = p.at.map(round);
  p.rot = (((p.rot || 0) % 360) + 360) % 360;
  if (p.native) p.dims = fitDims(p.native, p.size || {});
  return { plan: p2 };
}

export const moveProp = (plan, id, dx, dy) => {
  const p = (plan.props || []).find((x) => x.id === id);
  return p ? updateProp(plan, id, { at: [p.at[0] + dx, p.at[1] + dy] }) : { error: "That prop is gone." };
};

/** The plan as files carry it: each prop gets z (the floor it stands on) so Blender needs no plan maths. */
export const propsForExport = (M, props) => (props || []).map((p) => ({ ...p, z: Math.round(floorZ(M, p) * 1000) / 1000 }));

export function deleteProp(plan, id) {
  const p2 = clone(plan), n = (p2.props || []).length;
  p2.props = (p2.props || []).filter((x) => x.id !== id);
  if (p2.props.length === n) return { error: "That prop is gone." };
  if (!p2.props.length) delete p2.props;
  return { plan: p2, note: "Prop removed" };
}
