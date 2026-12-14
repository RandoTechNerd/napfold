// Custom props in the browser: the GLB store (IndexedDB, keyed by plan + prop), loading and fitting models into the
// house, the free Poly Haven check, and the Meshy call through api.napfold.com/meshy. Plan maths is in propsplan.js.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { fitScale, floorZ, propKey, propObjectName } from "./propsplan.js";

// ------------------------------------------------------------------ IndexedDB: one store, GLB bytes by "planId|propId"
const DB = "napfold-props", STORE = "glb";
let dbp = null;
function db() {
  dbp ||= new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, bad) => { const t = d.transaction(STORE, mode), q = fn(t.objectStore(STORE)); t.oncomplete = () => ok(q?.result); t.onerror = () => bad(t.error); }); };
export const saveGLB = (planId, id, bytes) => tx("readwrite", (s) => s.put(new Blob([bytes], { type: "model/gltf-binary" }), propKey(planId, id)));
export const loadGLBBlob = (planId, id) => tx("readonly", (s) => s.get(propKey(planId, id)));
export const deleteGLB = (planId, id) => tx("readwrite", (s) => s.delete(propKey(planId, id)));
// other pictures kept with a plan on this device only (the map ground round an address): same store, own keys
export const saveBlob = (planId, id, blob) => tx("readwrite", (s) => s.put(blob, propKey(planId, "blob:" + id)));
export const loadBlob = (planId, id) => tx("readonly", (s) => s.get(propKey(planId, "blob:" + id)));
/** Copy every prop GLB of one plan to another id (a sample plan saved under a new name, a shared copy). */
export async function copyPlanGLBs(fromId, toId, ids) { for (const id of ids) { const b = await loadGLBBlob(fromId, id); if (b) await saveGLB(toId, id, await b.arrayBuffer()); } }

// ------------------------------------------------------------------ loading and fitting
const loader = new GLTFLoader();
const cache = new Map();   // key -> Promise<{ scene, native, textured }>
const parse = (bytes) => new Promise((ok, bad) => loader.parse(bytes, "", (g) => ok(g), bad));

function measure(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  let textured = false;
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m?.map) textured = true; });
  return { box, native: [size.x, size.y, size.z].map((v) => Math.round(v * 10000) / 10000), textured };
}

/** Parse GLB bytes once (cached by key). Untextured models get a plain clay material so they still read in 3D. */
export function modelFrom(key, bytes) {
  if (!cache.has(key)) cache.set(key, parse(bytes).then((g) => {
    const root = g.scene, info = measure(root);
    const plain = (m) => { const h = m?.color?.getHex?.(); return h === undefined || h === 0xffffff || h === 0; };
    if (!info.textured) root.traverse((o) => { if (o.isMesh && plain(o.material) && !o.geometry.attributes.color) o.material = new THREE.MeshStandardMaterial({ color: "#b9b2a6", roughness: 0.85 }); });
    root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    return { scene: root, ...info };
  }));
  return cache.get(key);
}
export async function modelFor(planId, id) {
  const key = propKey(planId, id);
  if (cache.has(key)) return cache.get(key);
  const blob = await loadGLBBlob(planId, id);
  return blob ? modelFrom(key, await blob.arrayBuffer()) : null;
}
export const forget = (planId, id) => cache.delete(propKey(planId, id));
/** Size a fresh GLB before it goes into the plan: its bounding box in metres (glTF: x across, y up, z depth). */
export async function measureGLB(bytes) { return measure((await parse(bytes.slice(0))).scene); }

/**
 * Build the props group for the house (z-up, like the house group). One child per prop, named Prop_<id>_<Name>,
 * so the GLB export and Blender get clear names. Props without a stored model show as a labelled grey box.
 */
export async function buildProps(planId, M, props, { maxLevel = Infinity } = {}) {
  const group = new THREE.Group(); group.name = "Props";
  for (const p of props || []) {
    if ((p.level || 0) > maxLevel) continue;
    if (p.src?.kind === "item") continue;   // library items are part of the house scene (src/items.js)
    const name = propObjectName(p), outer = new THREE.Group();
    outer.name = name;
    outer.position.set(p.at[0], p.at[1], floorZ(M, p));
    outer.rotation.z = ((p.rot || 0) * Math.PI) / 180;
    const model = await modelFor(planId, p.id).catch(() => null);
    if (model) {
      const s = fitScale(model.native, p.size), c = model.box.getCenter(new THREE.Vector3());
      const up = new THREE.Group(); up.rotation.x = Math.PI / 2;              // glTF y-up into the z-up house
      const m = model.scene.clone(true);
      m.scale.setScalar(s); m.position.set(-c.x * s, -model.box.min.y * s, -c.z * s);
      let i = 0;
      m.traverse((o) => { if (o.isMesh) { o.name = `${name}_${i++}`; for (const mt of [].concat(o.material)) if (mt && !mt.name.startsWith("Prop_")) mt.name = `Prop_${p.id}_${mt.name || "Material"}`; } });
      up.add(m); outer.add(up);
    } else {
      const [w, d, h] = p.dims || [p.size?.w || 0.8, p.size?.d || 0.8, p.size?.h || 0.8];
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), new THREE.MeshStandardMaterial({ name: `Prop_${p.id}_Placeholder`, color: "#9aa4b2", roughness: 0.9, transparent: true, opacity: 0.55 }));
      box.position.z = h / 2; box.name = `${name}_missing`; outer.add(box);
    }
    group.add(outer);
  }
  return group;
}

// ------------------------------------------------------------------ Poly Haven: free CC0 models first
let phIndex = null;
const words = (s) => String(s || "").toLowerCase().match(/[a-z]+/g) || [];
/** Free matches for a prompt, best first: [{ id, name, thumb, score }]. Uses api.polyhaven.com (CC0, no key). */
export async function searchPolyHaven(prompt, n = 6) {
  phIndex ||= fetch("https://api.polyhaven.com/assets?t=models").then((r) => r.json());
  const all = await phIndex, q = new Set(words(prompt).filter((w) => w.length > 2));
  if (!q.size) return [];
  const hits = [];
  for (const [id, a] of Object.entries(all)) {
    const hay = new Set([...words(a.name), ...words(id.replace(/_/g, " ")), ...(a.tags || []).flatMap(words), ...(a.categories || []).flatMap(words)]);
    let score = 0; for (const w of q) if (hay.has(w) || hay.has(w.replace(/s$/, ""))) score++;
    if (score) hits.push({ id, name: a.name, thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256`, score, cat: a.categories || [] });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, n);
}
/** Download a Poly Haven model (glTF, 1k textures) and pack it as one GLB for the store. */
export async function polyHavenGLB(id, res = "1k") {
  const files = await (await fetch(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`)).json();
  const g = files.gltf?.[res]?.gltf || Object.values(files.gltf || {})[0]?.gltf;
  if (!g?.url) throw new Error("No glTF download for that model.");
  // the .gltf names its bin and textures by relative path; Poly Haven serves them elsewhere (the "include" map)
  const base = g.url.slice(0, g.url.lastIndexOf("/") + 1), inc = g.include || {};
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((u) => { const rel = decodeURIComponent(u.startsWith(base) ? u.slice(base.length) : u); return inc[rel]?.url || u; });
  const gltf = await new GLTFLoader(mgr).loadAsync(g.url);
  return new GLTFExporter().parseAsync(gltf.scene, { binary: true, maxTextureSize: 1024 });
}

// ------------------------------------------------------------------ Meshy through the reader proxy
/**
 * Ask api.napfold.com/meshy for a model. Body: { mode: "text" | "image", prompt?, image? (data URI), texture? }.
 * The Worker streams NDJSON lines { status, progress } while Meshy works and ends with { status: "SUCCEEDED", glb }
 * (base64) or { status: "FAILED", message }. If the line drops, GET /meshy/<task> picks the same task up again.
 */
export async function meshyGLB({ proxy, pass, onProgress, ...body }) {
  const head = { "content-type": "application/json", "x-napfold-token": pass || "" };
  let res = await fetch(`${proxy}/meshy`, { method: "POST", headers: head, body: JSON.stringify(body) });
  let task = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!res.ok) { let m = `Meshy proxy ${res.status}`; try { m = (await res.json()).error?.message || m; } catch {} throw Object.assign(new Error(m), { status: res.status }); }
    const rd = res.body.getReader(), dec = new TextDecoder();
    let buf = "", done = false;
    while (!done) {
      const r = await rd.read(); done = r.done;
      buf += dec.decode(r.value || new Uint8Array(), { stream: !done });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0 || (done && buf.trim())) {
        const line = nl >= 0 ? buf.slice(0, nl) : buf; buf = nl >= 0 ? buf.slice(nl + 1) : "";
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.task) task = ev.task;
        if (ev.status === "FAILED" || ev.error) throw new Error(ev.message || ev.error || "Meshy could not make that model.");
        if (ev.glb) return { glb: Uint8Array.from(atob(ev.glb), (c) => c.charCodeAt(0)).buffer, task, credits: ev.credits };
        onProgress?.(ev);
      }
    }
    if (!task) break;
    res = await fetch(`${proxy}/meshy/${encodeURIComponent(task)}`, { headers: head });   // the line dropped: pick it up again
  }
  throw new Error("The model did not come back. Try again in a minute: the same task is reused.");
}
