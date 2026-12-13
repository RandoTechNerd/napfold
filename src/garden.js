// The garden round the house, for the live view only: real grass blades that sway, a paved path from the front
// door, flower beds along the front, shrubs at the corners and a few trees. Laid out from the plan, so it follows
// the house when walls move. World is three's y-up: plan (x, y) -> (x, -y), ground at y = GROUND.
import { heightFn } from "./terrain.js";
import * as THREE from "three";
import { siteFootprint } from "./extras.js";

const GROUND = -0.25;
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export function buildGarden(M) {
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

  // ---- path from the front door ----
  const entry = M.plan.extras?.site && (M.plan.extras.site.paving ?? (M.plan.extras.site.ramp ? 3 : 0)) ? null : M.openings.find((op) => op.type === "entry");
  if (entry) {
    const out = -entry.toSide;   // outwards, away from the room
    const f = entry.foot, len = 5.5, wid = 1.1;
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

  // ---- flower beds along the front (the bottom of the plan), between the windows ----
  const bedMat = new THREE.MeshStandardMaterial({ name: "Soil", color: "#4a3527", roughness: 1 });
  const flowerCols = ["#d94f70", "#f2c14e", "#f7f3e8", "#9b6fd1", "#e8743b"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const leafMat = new THREE.MeshStandardMaterial({ name: "Leaves", color: "#4d7a36", roughness: 0.9, flatShading: true });
  const front = M.envEdges.filter((e) => e.axis === "h" && Math.abs(e.c - o[1]) < 1e-3);
  for (const e of site.keepOut.length ? [] : front) {
    const bed = [e.a + 0.2, o[1] - 1.0, e.b - 0.2, o[1] - 0.15];
    if (bed[2] - bed[0] < 1) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(bed[2] - bed[0], 0.08, bed[3] - bed[1]), bedMat);
    m.position.copy(W((bed[0] + bed[2]) / 2, (bed[1] + bed[3]) / 2, 0.03)); m.receiveShadow = true; g.add(m);
    keepOut.push(grow(bed, 0.05));
    const flowers = Math.round((bed[2] - bed[0]) * 14);
    const leafGeo = new THREE.IcosahedronGeometry(0.12, 0), budGeo = new THREE.IcosahedronGeometry(0.045, 0);
    for (let i = 0; i < flowers; i++) {
      const x = bed[0] + 0.1 + r() * (bed[2] - bed[0] - 0.2), y = bed[1] + 0.1 + r() * (bed[3] - bed[1] - 0.2);
      const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.position.copy(W(x, y, 0.12)); leaf.scale.setScalar(0.7 + r() * 0.6); leaf.castShadow = true; g.add(leaf);
      const bud = new THREE.Mesh(budGeo, flowerCols[Math.floor(r() * flowerCols.length)]); bud.position.copy(W(x + (r() - 0.5) * 0.1, y + (r() - 0.5) * 0.1, 0.24 + r() * 0.08)); g.add(bud);
    }
  }

  // ---- shrubs at the outside corners ----
  const shrubGeo = new THREE.IcosahedronGeometry(0.45, 1);
  const corners = new Map();
  for (const e of M.envEdges) for (const [x, y] of e.axis === "h" ? [[e.a, e.c], [e.b, e.c]] : [[e.c, e.a], [e.c, e.b]]) corners.set(`${x.toFixed(2)},${y.toFixed(2)}`, [x, y]);
  for (const [x, y] of site.keepOut.length ? [] : corners.values()) {
    const dx = x < cx ? -0.75 : 0.75, dy = y < cy ? -0.75 : 0.75;
    const px = x + dx, py = y + dy;
    if (env.some((e) => px > e[0] - 0.2 && px < e[2] + 0.2 && py > e[1] - 0.2 && py < e[3] + 0.2)) continue;   // an inside corner
    if ((M.plan.decks || []).some((d) => px > d.rect[0] - 0.4 && px < d.rect[2] + 0.4 && py > d.rect[1] - 0.4 && py < d.rect[3] + 0.4)) continue;
    const s = new THREE.Mesh(shrubGeo, leafMat.clone()); s.material.color.offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.08);
    s.position.copy(W(px, py, 0.35)); s.scale.set(1 + r() * 0.3, 0.8 + r() * 0.3, 1 + r() * 0.3); s.castShadow = s.receiveShadow = true; g.add(s);
    keepOut.push([px - 0.6, py - 0.6, px + 0.6, py + 0.6]);
  }

  // ---- trees, kept well clear of the house ----
  const trunkMat = new THREE.MeshStandardMaterial({ name: "Bark", color: "#5b4232", roughness: 1 });
  const crownMats = ["#3f6b2e", "#4f7f37", "#5d8a3c"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true }));
  const diag = Math.hypot(o[2] - o[0], o[3] - o[1]) / 2;
  let placed = 0;
  // one tree: crown size/spread in metres; rr = its own random numbers, so a tree looks the same wherever it is moved to
  const tree = (tx, ty, h, rr, crown = 0.75, var_ = 0.45, spread = 1.0, lo = 0.62, hi = 0.3) => {
    const t = new THREE.Group(); t.name = "Tree";
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, h * 0.55, 8), trunkMat);
    trunk.position.y = h * 0.275; trunk.castShadow = true; t.add(trunk);
    for (let k = 0; k < 4; k++) {
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(crown + rr() * var_, 1), crownMats[Math.floor(rr() * 3)]);
      c.position.set((rr() - 0.5) * spread, h * lo + rr() * h * hi, (rr() - 0.5) * spread); c.castShadow = c.receiveShadow = true; t.add(c);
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
  let auto = M.plan.extras?.garden?.trees;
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
