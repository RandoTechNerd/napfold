// The garden round the house, for the live view only: real grass blades that sway, a paved path from the front
// door, flower beds along the front, shrubs at the corners and a few trees. Laid out from the plan, so it follows
// the house when walls move. World is three's y-up: plan (x, y) -> (x, -y), ground at y = GROUND.
import { heightFn } from "./terrain.js";
import * as THREE from "three";
import { siteFootprint } from "./extras.js";
import { footprint } from "./propsplan.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// a few lumpy crown shapes, made once and shared by every tree (smooth, leaf-textured; leafTexture comes from the
// browser-only textures.js, so the Node GLB export keeps plain crowns)
let CROWNS = null;
function crownShapes() {
  if (CROWNS) return CROWNS;
  CROWNS = [11, 23, 37, 53].map((seed) => {
    let geo = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute("normal").deleteAttribute("uv"));
    const p = geo.attributes.position, v = new THREE.Vector3(), r = (n) => Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453 % 1;
    const bumps = Array.from({ length: 9 }, (_, i) => new THREE.Vector3(r(i * 3 + 1), r(i * 3 + 2), r(i * 3 + 3)).normalize());
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let k = 0.82; for (const b of bumps) k += Math.max(0, v.dot(b) - 0.55) * 0.55;   // clumps of leaves
      k += Math.sin(v.x * 9 + seed) * Math.sin(v.y * 8) * Math.sin(v.z * 7) * 0.05;
      p.setXYZ(i, v.x * k, v.y * k * 0.92, v.z * k);
      uv[i * 2] = (Math.atan2(v.z, v.x) / Math.PI + 1) * 2; uv[i * 2 + 1] = v.y * 2;
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  });
  return CROWNS;
}

// leaf clusters for airy crowns (new look): a canvas of small leaves on a clear background, used on flat cards
let LEAFCARD = null;
function leafCard() {
  if (LEAFCARD) return LEAFCARD;
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), r = rnd(77);
  for (let k = 0; k < 230; k++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.6) * 112, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.9, L = 9 + r() * 12;
    const hue = 85 + r() * 30, light = 22 + r() * 24 + (1 - d / 112) * -6 + (y < 128 ? 6 : 0);
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2); g.fillStyle = `hsl(${hue},${38 + r() * 20}%,${light}%)`;
    g.beginPath(); g.ellipse(0, 0, L, L * 0.42, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(20,35,10,0.35)"; g.lineWidth = 1; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke(); g.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ name: "LeafCards", map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.5, depthPacking: THREE.RGBADepthPacking });   // dappled shadows
  LEAFCARD = { mat, depth, geo: new THREE.PlaneGeometry(1, 1) };
  return LEAFCARD;
}

const GROUND = -0.25;
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export function buildGarden(M, opts = {}) {
  const g = new THREE.Group();
  g.name = "Garden";
  const r = rnd(42);
  const env = M.env, o = M.outer;
  const cx = (o[0] + o[2]) / 2, cy = (o[1] + o[3]) / 2;
  const keepOut = [...env.map((e) => grow(e, 0.35)), ...(M.plan.decks || []).map((d) => grow(d.rect, 0.25))];
  const Hg = heightFn(M) || (() => 0);   // sloping ground: everything stands on it
  const W = (x, y, h = 0) => new THREE.Vector3(x, GROUND + h + Hg(x, y), -y);
  // a building with its own pavement (plan.extras.site) gets street trees, not a front garden
  const site = siteFootprint(M);
  keepOut.push(...site.keepOut);
  g.userData.holes = site.holes;
  // the rule: where the ground has a hole (nothing below it, as over a ramp down to a garage) nothing grows, so
  // grass blades, beds and trees keep out of every hole, with a hand's width to spare round its walls
  keepOut.push(...site.holes.map((h) => grow(h, 0.15)));
  // things placed on the ground from the library (a car, a shed, cafe tables): no grass, shrubs or trees through them
  for (const pr of M.plan.props || []) if (!(pr.level || 0) && pr.at) { const f = footprint(pr), xs = f.map((q) => q[0]), ys = f.map((q) => q[1]); keepOut.push([Math.min(...xs) - 0.1, Math.min(...ys) - 0.1, Math.max(...xs) + 0.1, Math.max(...ys) + 0.1]); }

  // ---- path from the front door ----
  // a city site (plan.extras.site.paved, from an address among flats and offices) is pavement and the map's own
  // street trees: no lawn, no garden path, no beds, no made-up trees
  const paved = !!M.plan.extras?.site?.paved;
  const entry = paved || (M.plan.extras?.site && (M.plan.extras.site.paving ?? (M.plan.extras.site.ramp ? 3 : 0))) ? null : M.openings.find((op) => op.type === "entry");
  if (entry) {
    const out = -entry.toSide;   // outwards, away from the room
    const f = entry.foot, wid = 1.1;
    // the path stops well short of a neighbour's house (a door on that side is not a way into their garden) and of
    // the lot line; with too little room it is left out
    let len = 5.5;
    const S0 = M.plan.extras?.site || {}, lot = S0.lot;
    const ahead = (r) => entry.axis === "v"
      ? (r[3] > entry.c - wid && r[1] < entry.c + wid ? (out < 0 ? f[0] - r[2] : r[0] - f[2]) : Infinity)
      : (r[2] > entry.c - wid && r[0] < entry.c + wid ? (out < 0 ? f[1] - r[3] : r[1] - f[3]) : Infinity);
    for (const n of S0.neighbours || []) if (n.rect) { const g0 = ahead(n.rect); if (g0 >= 0) len = Math.min(len, g0 - 1.5); }
    if (lot) { const g1 = entry.axis === "v" ? (out < 0 ? f[0] - lot[0] : lot[2] - f[2]) : (out < 0 ? f[1] - lot[1] : lot[3] - f[3]); len = Math.min(len, g1 - 0.3); }
    len = Math.floor(len / 0.6) * 0.6;
    if (len >= 1.2) {
    const stones = new THREE.Group(); stones.name = "Path";
    const mat = new THREE.MeshStandardMaterial({ name: "Paving", color: "#b9b2a6", roughness: 0.9 });
    const n = Math.round(len / 0.6);
    for (let i = 0; i < n; i++) {
      for (const side of [-1, 1]) {
        const a = i * 0.6 + 0.05, sl = 0.55, sw = wid / 2 - 0.03;
        let rect;
        if (entry.axis === "v") { const x0 = out < 0 ? f[0] - a - sl : f[2] + a, yc = entry.c + side * (sw / 2 + 0.015); rect = [x0, yc - sw / 2, x0 + sl, yc + sw / 2]; }
        else { const y0 = out < 0 ? f[1] - a - sl : f[3] + a, xc = entry.c + side * (sw / 2 + 0.015); rect = [xc - sw / 2, y0, xc + sw / 2, y0 + sl]; }
        const b = new THREE.Mesh(new THREE.BoxGeometry(rect[2] - rect[0], 0.05, rect[3] - rect[1]), mat);
        b.position.copy(W((rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2, 0.02 + r() * 0.01));
        b.rotation.y = (r() - 0.5) * 0.03; b.receiveShadow = true; stones.add(b);
      }
    }
    g.add(stones);
    const pr = entry.axis === "v"
      ? (out < 0 ? [f[0] - len - 0.1, entry.c - wid / 2 - 0.1, f[0], entry.c + wid / 2 + 0.1] : [f[2], entry.c - wid / 2 - 0.1, f[2] + len + 0.1, entry.c + wid / 2 + 0.1])
      : (out < 0 ? [entry.c - wid / 2 - 0.1, f[1] - len - 0.1, entry.c + wid / 2 + 0.1, f[1]] : [entry.c - wid / 2 - 0.1, f[3], entry.c + wid / 2 + 0.1, f[3] + len + 0.1]);
    keepOut.push(pr);
    }
  }

  // ---- flower beds along the front (the bottom of the plan), between the windows ----
  const bedMat = new THREE.MeshStandardMaterial({ name: "Soil", color: "#4a3527", roughness: 1 });
  const flowerCols = ["#d94f70", "#f2c14e", "#f7f3e8", "#9b6fd1", "#e8743b"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const leafMat = new THREE.MeshStandardMaterial({ name: "Leaves", color: "#4d7a36", roughness: 0.9, flatShading: true });
  const front = M.envEdges.filter((e) => e.axis === "h" && Math.abs(e.c - o[1]) < 1e-3);
  const leafGeo = new THREE.IcosahedronGeometry(0.12, 0), budGeo = new THREE.IcosahedronGeometry(0.045, 0);
  // one bed of soil and flowers; rr = its own random numbers, so a moved bed keeps its flowers
  const bedAt = (bed, rr) => {
    const b = new THREE.Group(); b.name = "Flower_bed";
    const m = new THREE.Mesh(new THREE.BoxGeometry(bed[2] - bed[0], 0.08, bed[3] - bed[1]), bedMat);
    m.position.copy(W((bed[0] + bed[2]) / 2, (bed[1] + bed[3]) / 2, 0.03)); m.receiveShadow = true; b.add(m);
    keepOut.push(grow(bed, 0.05));
    const flowers = Math.round((bed[2] - bed[0]) * (bed[3] - bed[1]) * 16);
    for (let i = 0; i < flowers; i++) {
      const x = bed[0] + 0.1 + rr() * (bed[2] - bed[0] - 0.2), y = bed[1] + 0.1 + rr() * (bed[3] - bed[1] - 0.2);
      const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.position.copy(W(x, y, 0.12)); leaf.scale.setScalar(0.7 + rr() * 0.6); leaf.castShadow = true; b.add(leaf);
      const bud = new THREE.Mesh(budGeo, flowerCols[Math.floor(rr() * flowerCols.length)]); bud.position.copy(W(x + (rr() - 0.5) * 0.1, y + (rr() - 0.5) * 0.1, 0.24 + rr() * 0.08)); b.add(bud);
    }
    g.add(b); return b;
  };
  for (const e of site.keepOut.length || paved ? [] : front) {
    const bed = [e.a + 0.2, o[1] - 1.0, e.b - 0.2, o[1] - 0.15];
    if (bed[2] - bed[0] < 1) continue;
    bedAt(bed, r);
  }
  // the owner's own beds (plan.extras.garden.beds: [x0, y0, x1, y1] in plan metres), added from the Garden menu or chat
  (M.plan.extras?.garden?.beds || []).forEach((bed, i) => { bedAt(bed, rnd(7001 + i * 53)).userData.tree = { src: "bed", i }; });

  // ---- shrubs: at the outside corners the first time, then kept in plan.extras.garden.shrubs ([x, y, size in m])
  // once the owner moves, removes or adds one ----
  const shrubGeo = new THREE.IcosahedronGeometry(0.45, 1);
  let shrubs = M.plan.extras?.garden?.shrubs;
  if (!Array.isArray(shrubs)) {
    shrubs = [];
    const corners = new Map();
    for (const e of M.envEdges) for (const [x, y] of e.axis === "h" ? [[e.a, e.c], [e.b, e.c]] : [[e.c, e.a], [e.c, e.b]]) corners.set(`${x.toFixed(2)},${y.toFixed(2)}`, [x, y]);
    for (const [x, y] of site.keepOut.length || paved ? [] : corners.values()) {
      const dx = x < cx ? -0.75 : 0.75, dy = y < cy ? -0.75 : 0.75;
      const px = x + dx, py = y + dy;
      if (env.some((e) => px > e[0] - 0.2 && px < e[2] + 0.2 && py > e[1] - 0.2 && py < e[3] + 0.2)) continue;   // an inside corner
      if ((M.plan.decks || []).some((d) => px > d.rect[0] - 0.4 && px < d.rect[2] + 0.4 && py > d.rect[1] - 0.4 && py < d.rect[3] + 0.4)) continue;
      shrubs.push([Math.round(px * 100) / 100, Math.round(py * 100) / 100, 0.9]);
    }
  }
  shrubs.forEach(([px, py, size], i) => {
    const rr = rnd(3001 + i * 71), k = (size || 0.9) / 0.9;
    const s = new THREE.Mesh(shrubGeo, leafMat.clone()); s.name = "Shrub"; s.material.color.offsetHSL((rr() - 0.5) * 0.04, 0, (rr() - 0.5) * 0.08);
    s.position.copy(W(px, py, 0.35 * k)); s.scale.set((1 + rr() * 0.3) * k, (0.8 + rr() * 0.3) * k, (1 + rr() * 0.3) * k); s.castShadow = s.receiveShadow = true; g.add(s);
    s.userData.tree = { src: "shrub", i };
    keepOut.push([px - 0.6 * k, py - 0.6 * k, px + 0.6 * k, py + 0.6 * k]);
  });
  g.userData.autoShrubs = shrubs;

  // ---- trees, kept well clear of the house ----
  const trunkMat = new THREE.MeshStandardMaterial({ name: "Bark", color: "#5b4232", roughness: 1 });
  const leaves = opts.leafTexture ? opts.leafTexture() : null;
  const crownMats = leaves
    ? ["#ffffff", "#e6efd6", "#f2ecd2"].map((c) => new THREE.MeshStandardMaterial({ name: "Leaves", color: c, map: leaves.map, bumpMap: leaves.bump, bumpScale: 3, roughness: 0.9 }))
    : ["#3f6b2e", "#4f7f37", "#5d8a3c"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true }));
  const coreMat = new THREE.MeshStandardMaterial({ name: "Leaves", color: "#5d7a45", map: leaves?.map || null, roughness: 0.95 });   // the crown's shaded heart
  const diag = Math.hypot(o[2] - o[0], o[3] - o[1]) / 2;
  let placed = 0;
  // one tree: crown size/spread in metres; rr = its own random numbers, so a tree looks the same wherever it is moved to
  const tree = (tx, ty, h, rr, crown = 0.75, var_ = 0.45, spread = 1.0, lo = 0.62, hi = 0.3) => {
    const t = new THREE.Group(); t.name = "Tree";
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, h * 0.55, 8), trunkMat);
    trunk.position.y = h * 0.275; trunk.castShadow = true; t.add(trunk);
    const clumps = [];
    for (let k = 0; k < 4; k++) {
      const rad = crown + rr() * var_, shape = Math.floor(rr() * 4), mat = opts.leafCards ? coreMat : crownMats[Math.floor(rr() * 3)];
      const c = leaves ? new THREE.Mesh(crownShapes()[shape], mat) : new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), mat);
      if (leaves) { c.scale.setScalar(rad * (opts.leafCards ? 0.72 : 1.05)); c.rotation.set(rr() * 6, rr() * 6, rr() * 6); }
      c.position.set((rr() - 0.5) * spread, h * lo + rr() * h * hi, (rr() - 0.5) * spread); c.castShadow = c.receiveShadow = true; t.add(c);
      clumps.push([c.position.clone(), rad]);
    }
    if (opts.leafCards) {
      // the airy crown: branches from the trunk into each clump, and leaf-cluster cards scattered round it, gaps and all
      for (const [p, rad] of clumps) {
        const from = new THREE.Vector3(0, h * 0.5, 0), len = from.distanceTo(p) * 0.85, br = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.08, len, 6), trunkMat);
        br.position.copy(from).lerp(p, 0.42); br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().sub(from).normalize()); br.castShadow = true; t.add(br);
      }
      const L = leafCard(), n = 150, cards = new THREE.InstancedMesh(L.geo, L.mat, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const [p, rad] = clumps[i % clumps.length], u = rr() * 2 - 1, a = rr() * Math.PI * 2, d = (0.75 + rr() * 0.45) * rad * 1.1;
        const v = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(a), u * 0.85, Math.sqrt(1 - u * u) * Math.sin(a)).multiplyScalar(d).add(p);
        e.set(rr() * 6, rr() * 6, rr() * 6); q.setFromEuler(e); const s = 0.55 + rr() * 0.45; sc.set(s, s, s);
        cards.setMatrixAt(i, m4.compose(v, q, sc));
        cards.setColorAt(i, new THREE.Color().setHSL(0.24 + rr() * 0.05, 0.25, 0.42 + rr() * 0.2));
      }
      cards.name = "Tree_leaves"; cards.castShadow = cards.receiveShadow = true; cards.customDepthMaterial = L.depth; t.add(cards);
    }
    t.position.copy(W(tx, ty)); t.rotation.y = rr() * 6; g.add(t);
    return t;
  };
  // the owner's trees (plan.extras.site.trees): a height in metres scales the whole tree (crowns drawn for about 4.8 m)
  site.trees.forEach(([tx, ty, th], i) => {
    const t = tree(tx, ty, 3.6 + r() * 1.2, rnd(5003 + i * 97));
    if (th) t.scale.setScalar(Math.max(0.6, th / 4.8));
    t.userData.tree = { src: "site", i };
  });
  // the garden's own trees: placed round the house the first time, then kept in plan.extras.garden.trees once the
  // owner moves or removes one
  let auto = paved ? (M.plan.extras?.garden?.trees || []) : M.plan.extras?.garden?.trees;
  if (!Array.isArray(auto)) {
    auto = [];
    for (let tries = 0; tries < 200 && placed < 6; tries++) {
      const ang = r() * Math.PI * 2, dist = diag + 4 + r() * 9;
      const tx = cx + Math.cos(ang) * dist, ty = cy + Math.sin(ang) * dist;
      if (keepOut.some((k) => tx > k[0] - 3 && tx < k[2] + 3 && ty > k[1] - 3 && ty < k[3] + 3)) continue;
      const h = 3 + r() * 2.5;
      auto.push([Math.round(tx * 100) / 100, Math.round(ty * 100) / 100, Math.round(h * 100) / 100]);
      keepOut.push([tx - 0.5, ty - 0.5, tx + 0.5, ty + 0.5]);
      placed++;
    }
  } else for (const [tx, ty] of auto) keepOut.push([tx - 0.5, ty - 0.5, tx + 0.5, ty + 0.5]);
  auto.forEach(([tx, ty, h], i) => { const t = tree(tx, ty, h || 4, rnd(9001 + i * 131), 0.9, 0.6, 1.2, 0.6, 0.35); t.userData.tree = { src: "auto", i }; });
  g.userData.autoTrees = auto;
  // the new look: a treeline round the lawn's far edge (big trees, 38 to 50 m out), so the garden ends in woodland like
  // a real site rather than at the edge of a green disc. Scenery only: never saved, no shadows (too far to matter).
  if (opts.leafCards) {
    const ring = rnd(4242), N = 64;
    for (let i = 0; i < N; i++) {
      // two staggered rows, so the woodland reads as a wall of trees rather than a row of lollipops
      const row = i % 2, ang = (i / N) * Math.PI * 2 + (ring() - 0.5) * 0.08, dist = (row ? 50 : 43) + ring() * 5;
      const t = tree(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, 5 + ring() * 3, rnd(7001 + i * 53), 1.3, 0.8, 1.8, 0.5, 0.4);
      t.scale.setScalar(1.15 + ring() * 0.45); t.name = "Treeline";
      t.traverse((o) => { o.castShadow = false; });
    }
  }

  if (paved) return g;
  // ---- grass blades: instanced, coloured per blade, swaying in a shader ----
  const R = diag + 10, perM2 = 110;
  const count = Math.min(140000, Math.round(Math.PI * R * R * perM2 * 0.55));
  const blade = new THREE.BufferGeometry();
  const bw = 0.012, bh = 0.11;
  blade.setAttribute("position", new THREE.Float32BufferAttribute([-bw, 0, 0, bw, 0, 0, -bw * 0.6, bh * 0.55, 0, bw * 0.6, bh * 0.55, 0, 0, bh, 0], 3));
  blade.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const time = { value: 0 };
  const gmat = new THREE.MeshStandardMaterial({ name: "GrassBlades", color: "#ffffff", roughness: 0.9, side: THREE.DoubleSide });
  gmat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float bend = (position.y / ${bh.toFixed(3)});
      float w = sin(uTime * 1.7 + wp.x * 0.35 + wp.z * 0.25) * 0.6 + sin(uTime * 3.1 + wp.x * 1.3) * 0.25;
      transformed.x += w * 0.045 * bend * bend;
      transformed.z += w * 0.02 * bend * bend;`);
  };
  const grass = new THREE.InstancedMesh(blade, gmat, count);
  grass.name = "Grass";
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color();
  const tones = ["#3f6f2a", "#4d7d30", "#5a8a36", "#3a6626", "#66953d"].map((c) => new THREE.Color(c));
  let n = 0;
  for (let i = 0; i < count * 3 && n < count; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
    const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
    if (keepOut.some((k) => px > k[0] && px < k[2] && py > k[1] && py < k[3])) continue;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI);
    const s = 0.7 + r() * 0.9;
    sc.set(1, s, 1); pos.set(px, GROUND + 0.005 + Hg(px, py), -py);
    m4.compose(pos, q, sc); grass.setMatrixAt(n, m4);
    col.copy(tones[Math.floor(r() * tones.length)]).offsetHSL(0, 0, (r() - 0.5) * 0.08); grass.setColorAt(n, col);
    n++;
  }
  grass.count = n;
  grass.receiveShadow = true;
  grass.frustumCulled = false;
  g.add(grass);
  g.userData.tick = (t) => { time.value = t; };
  return g;
}

function grow(rc, d) { return [rc[0] - d, rc[1] - d, rc[2] + d, rc[3] + d]; }
