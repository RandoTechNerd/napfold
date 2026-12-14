// Procedural looks for the live view: brick, roof tiles / shingles, grass, plank and tile floors, carpet.
// Each is painted once on a canvas (colour + a matching height map for bump), tiles seamlessly, and is mapped
// in real metres, so a brick is a brick-size everywhere. Browser only; the Node GLB export stays plain.
import * as THREE from "three";

const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvasPair(size, paint) {
  const c = document.createElement("canvas"), h = document.createElement("canvas");
  c.width = c.height = h.width = h.height = size;
  paint(c.getContext("2d"), h.getContext("2d"), size);
  const map = new THREE.CanvasTexture(c), bump = new THREE.CanvasTexture(h);
  for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump };
}
const shade = (hex, f, r) => {
  const n = parseInt(hex.slice(1), 16), k = 1 + (r() - 0.5) * f;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return `rgb(${c.join(",")})`;
};

// 4 bricks wide (0.9 m) x 8 courses tall (0.6 m), stretcher bond
function brick(color = "#9a4a35") {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(7), bw = S / 4, bh = S / 8, j = 5;
    g.fillStyle = "#b9b1a4"; g.fillRect(0, 0, S, S);
    h.fillStyle = "#555"; h.fillRect(0, 0, S, S);
    for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) {
      const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
      g.fillStyle = shade(color, 0.35, r); g.fillRect(x + j / 2, y + j / 2, bw - j, bh - j);
      for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(x + r() * bw, y + r() * bh, 2 + r() * 4, 1 + r() * 2); }
      h.fillStyle = `rgb(${200 + r() * 40 | 0},${200 + r() * 40 | 0},${200 + r() * 40 | 0})`; h.fillRect(x + j / 2, y + j / 2, bw - j, bh - j);
    }
  });
}

// rows of overlapping tiles or shingle tabs; one canvas = 1 m x 1 m of roof
function roofing(kind, color) {
  const shingles = kind === "shingles";
  const base = color || (shingles ? "#4a4c50" : "#9b4b32"), rows = shingles ? 8 : 4, cols = shingles ? 3 : 4;
  return canvasPair(512, (g, h, S) => {
    const r = rnd(11), rh = S / rows, cw = S / cols;
    for (let row = 0; row < rows; row++) {
      const y = row * rh;
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + (row % 2 ? cw / 2 : 0);
        const grd = g.createLinearGradient(0, y, 0, y + rh);
        const c1 = shade(base, shingles ? 0.25 : 0.3, r);
        grd.addColorStop(0, c1); grd.addColorStop(0.85, c1); grd.addColorStop(1, "rgba(0,0,0,0.55)");
        g.fillStyle = grd; g.fillRect(x + 1, y, cw - 2, rh);
        if (shingles) for (let k = 0; k < 120; k++) { g.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},${r() * 0.18})`; g.fillRect(x + r() * cw, y + r() * rh, 2, 2); }
        else { g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(x + cw * 0.2, y, cw * 0.25, rh * 0.85); }
        const hg = h.createLinearGradient(0, y, 0, y + rh);
        hg.addColorStop(0, "#777"); hg.addColorStop(1, "#fff");
        h.fillStyle = hg; h.fillRect(x + 1, y, cw - 2, rh);
        h.fillStyle = "#222"; h.fillRect(x, y, 2, rh);
      }
    }
  });
}

function grass(stripes = true) {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(3);
    g.fillStyle = "#6f8f4e"; g.fillRect(0, 0, S, S);
    // mowing stripes: half the tile a shade lighter, with soft edges (0.6 m bands); the new look has none
    if (stripes) {
    const st = g.createLinearGradient(0, 0, S, 0);
    st.addColorStop(0, "rgba(255,255,230,0)"); st.addColorStop(0.08, "rgba(255,255,230,0.07)"); st.addColorStop(0.42, "rgba(255,255,230,0.07)"); st.addColorStop(0.5, "rgba(255,255,230,0)"); st.addColorStop(1, "rgba(255,255,230,0)");
    g.fillStyle = st; g.fillRect(0, 0, S, S);
    }
    h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
    for (let k = 0; k < 9000; k++) {
      const x = r() * S, y = r() * S, l = 3 + r() * 7;
      g.strokeStyle = shade(["#5f8442", "#7a9a52", "#6b8f48", "#8aa860"][k % 4], 0.3, r);
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke();
      h.strokeStyle = `rgb(${150 + r() * 100 | 0},0,0)`; h.beginPath(); h.moveTo(x, y); h.lineTo(x, y - l); h.stroke();
    }
  });
}

// planks 0.19 m wide, staggered ends; one canvas = 1.52 m x 1.52 m
function planks(color) {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(5), n = 8, pw = S / n;
    for (let i = 0; i < n; i++) {
      let y = -r() * S;
      while (y < S) {
        const len = S * (0.35 + r() * 0.5);
        g.fillStyle = shade(color, 0.28, r); g.fillRect(i * pw, y, pw, len);
        for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(60,35,15,${0.05 + r() * 0.08})`; g.beginPath(); const gx = i * pw + r() * pw; g.moveTo(gx, y); g.bezierCurveTo(gx + 3, y + len / 3, gx - 3, y + (2 * len) / 3, gx, y + len); g.stroke(); }
        g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(i * pw, y, pw, 1.5); g.fillRect(i * pw, y, 1.5, len);
        h.fillStyle = "#ddd"; h.fillRect(i * pw, y, pw, len); h.fillStyle = "#333"; h.fillRect(i * pw, y, pw, 2); h.fillRect(i * pw, y, 2, len);
        y += len;
      }
    }
  });
}

function carpet(color) {
  return canvasPair(256, (g, h, S) => {
    const r = rnd(9);
    g.fillStyle = color; g.fillRect(0, 0, S, S); h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
    for (let k = 0; k < 20000; k++) { const x = r() * S, y = r() * S, v = r(); g.fillStyle = `rgba(${v < 0.5 ? "0,0,0" : "255,255,255"},${0.05 + r() * 0.06})`; g.fillRect(x, y, 1, 1); h.fillStyle = `rgb(${v * 255 | 0},0,0)`; h.fillRect(x, y, 1, 1); }
  });
}

function tiles(color) {
  return canvasPair(256, (g, h, S) => {
    const r = rnd(13), n = 4, t = S / n;
    g.fillStyle = "#9a9a96"; g.fillRect(0, 0, S, S); h.fillStyle = "#333"; h.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = shade(color, 0.08, r); g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4); h.fillStyle = "#ddd"; h.fillRect(i * t + 2, j * t + 2, t - 4, t - 4); }
  });
}

// painted render in large facade panels (1.5 m x 1 m) with fine joints, each panel a touch different and a
// little weathered at the joints; one canvas = 2 x 2 panels
function render(color) {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(17), pw = S / 2, ph = S / 2;
    g.fillStyle = color; g.fillRect(0, 0, S, S); h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      g.fillStyle = shade(color, 0.035, r); g.fillRect(i * pw, j * ph, pw, ph);
      // soft streaks down from the panel's top joint
      for (let k = 0; k < 6; k++) { const x = i * pw + r() * pw, w = 2 + r() * 6, gr = g.createLinearGradient(0, j * ph, 0, j * ph + ph * (0.3 + r() * 0.6));
        gr.addColorStop(0, `rgba(90,85,75,${0.015 + r() * 0.02})`); gr.addColorStop(1, "rgba(90,85,75,0)"); g.fillStyle = gr; g.fillRect(x, j * ph, w, ph); }
    }
    for (let k = 0; k < 14000; k++) { const x = r() * S, y = r() * S, v = r(); g.fillStyle = `rgba(${v < 0.5 ? "0,0,0" : "255,255,255"},${0.02 + r() * 0.035})`; g.fillRect(x, y, 2, 2); h.fillStyle = `rgb(${110 + v * 60 | 0},0,0)`; h.fillRect(x, y, 2, 2); }
    // the joints: a fine shadow line and a groove in the bump
    g.fillStyle = "rgba(60,58,52,0.22)"; h.fillStyle = "#202020";
    for (let i = 0; i <= 2; i++) { g.fillRect(i * pw - 1.5, 0, 3, S); h.fillRect(i * pw - 2, 0, 4, S); }
    for (let j = 0; j <= 2; j++) { g.fillRect(0, j * ph - 1.5, S, 3); h.fillRect(0, j * ph - 2, S, 4); }
  });
}

// concrete paving slabs 0.6 m square, laid in a grid; one canvas = 1.2 m x 1.2 m
function paving(color) {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(23), n = 2, t = S / n;
    g.fillStyle = "#8d8880"; g.fillRect(0, 0, S, S); h.fillStyle = "#303030"; h.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = shade(color, 0.08, r); g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
      h.fillStyle = "#c8c8c8"; h.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
      for (let k = 0; k < 2500; k++) { const x = i * t + 2 + r() * (t - 4), y = j * t + 2 + r() * (t - 4), v = r(); g.fillStyle = `rgba(${v < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + r() * 0.05})`; g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2); }
    }
  });
}

// fine grit for tarmac and bare concrete; one canvas = 1 m x 1 m
function grit(color, amount = 1) {
  return canvasPair(256, (g, h, S) => {
    const r = rnd(29);
    g.fillStyle = color; g.fillRect(0, 0, S, S); h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
    for (let k = 0; k < 16000 * amount; k++) { const x = r() * S, y = r() * S, v = r(); g.fillStyle = `rgba(${v < 0.5 ? "0,0,0" : "255,255,255"},${0.04 + r() * 0.07})`; g.fillRect(x, y, 1.5, 1.5); h.fillStyle = `rgb(${90 + v * 100 | 0},0,0)`; h.fillRect(x, y, 1.5, 1.5); }
    // a few darker patches, as on real paving
    for (let k = 0; k < 6; k++) { const gr = g.createRadialGradient(r() * S, r() * S, 0, r() * S, r() * S, 30 + r() * 60); gr.addColorStop(0, "rgba(0,0,0,0.05)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
  });
}

// leaves: small overlapping leaf dabs in several greens, light above and dark below; for tree crowns
export function leafTexture() {
  if (LEAF) return LEAF;
  LEAF = canvasPair(256, (g, h, S) => {
    const r = rnd(31), greens = ["#3e6a2b", "#4b7a33", "#5a8a3b", "#6b9a45", "#355d26"];
    g.fillStyle = "#3a6128"; g.fillRect(0, 0, S, S); h.fillStyle = "#404040"; h.fillRect(0, 0, S, S);
    for (let k = 0; k < 2600; k++) {
      const x = r() * S, y = r() * S, a = r() * Math.PI, l = 4 + r() * 6;
      g.fillStyle = shade(greens[k % greens.length], 0.25, r); g.beginPath(); g.ellipse(x, y, l, l * 0.45, a, 0, Math.PI * 2); g.fill();
      h.fillStyle = `rgb(${120 + r() * 135 | 0},0,0)`; h.beginPath(); h.ellipse(x, y, l, l * 0.45, a, 0, Math.PI * 2); h.fill();
      // wrap across the edges so it tiles
      if (x < l || y < l || x > S - l || y > S - l) for (const [dx, dy] of [[S, 0], [-S, 0], [0, S], [0, -S]]) { g.beginPath(); g.ellipse(x + dx, y + dy, l, l * 0.45, a, 0, Math.PI * 2); g.fill(); }
    }
  });
  return LEAF;
}
let LEAF = null;

// horizontal shiplap boards 0.15 m; one canvas = 1.2 m x 1.2 m
function cladding(color) {
  return canvasPair(512, (g, h, S) => {
    const r = rnd(19), n = 8, bh = S / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(color, 0.18, r); g.fillRect(0, i * bh, S, bh);
      for (let k = 0; k < 10; k++) { g.strokeStyle = `rgba(40,25,10,${0.06 + r() * 0.08})`; g.beginPath(); const y = i * bh + r() * bh; g.moveTo(0, y); g.bezierCurveTo(S / 3, y + 2, (2 * S) / 3, y - 2, S, y); g.stroke(); }
      g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, (i + 1) * bh - 3, S, 3);
      const hg = h.createLinearGradient(0, i * bh, 0, (i + 1) * bh); hg.addColorStop(0, "#999"); hg.addColorStop(0.9, "#eee"); hg.addColorStop(1, "#222");
      h.fillStyle = hg; h.fillRect(0, i * bh, S, bh);
    }
  });
}

/** What the outside can look like. Keys are stored in plan.settings.looks; colours are paint, not products. */
export const LOOKS = {
  wall: {
    red: { label: "Red brick", kind: "brick", color: "#9a4a35" },
    buff: { label: "Buff brick", kind: "brick", color: "#c39a63" },
    grey: { label: "Grey brick", kind: "brick", color: "#77716c" },
    render: { label: "White render", kind: "render", color: "#ece7dc" },
    cladding: { label: "Timber cladding", kind: "cladding", color: "#9a7650" },
    siding: { label: "Grey siding", kind: "cladding", color: "#8f969b" },
    charcoal: { label: "Charcoal panels", kind: "cladding", color: "#44484e" },
    darkbrick: { label: "Dark brick", kind: "brick", color: "#4e3c34" },
    white: { label: "White panels", kind: "cladding", color: "#e4e7e8" },
  },
  roof: {
    clay: { label: "Clay tiles", kind: "tiles", color: "#9b4b32" },
    slate: { label: "Slate", kind: "tiles", color: "#474c55" },
    brown: { label: "Brown shingles", kind: "shingles", color: "#5d4636" },
    charcoal: { label: "Charcoal shingles", kind: "shingles", color: "#4a4c50" },
  },
  frame: {
    white: { label: "White frames", color: "#f7f7f5" },
    dark: { label: "Dark frames", color: "#33383d" },
  },
};
const DYN = {};
function lookTex(part, key) {
  const L = LOOKS[part][key], id = `${part}:${key}`;
  if (DYN[id]) return id;
  const t = L.kind === "brick" ? { ...brick(L.color), size: [0.9, 0.6], bumpScale: 2.5, rough: 0.9 }
    : L.kind === "render" ? { ...render(L.color), size: [3, 2], bumpScale: 1.2, rough: 0.92 }
    : L.kind === "cladding" ? { ...cladding(L.color), size: [1.2, 1.2], bumpScale: 2, rough: 0.8 }
    : { ...roofing(L.kind, L.color), size: [1, 1], bumpScale: L.kind === "tiles" ? 4 : 3, rough: L.kind === "tiles" ? 0.75 : 0.95 };
  DYN[id] = t;
  return id;
}

let LIB = null, GLASS = null, FRAME_DARK = null, STAIN = null;
function library() {
  if (LIB) return LIB;
  LIB = {
    brick: { ...brick(), size: [0.9, 0.6], bumpScale: 2.5, rough: 0.9 },
    tiles: { ...roofing("tiles"), size: [1, 1], bumpScale: 4, rough: 0.75 },
    shingles: { ...roofing("shingles"), size: [1, 1], bumpScale: 3, rough: 0.95 },
    grass: { ...grass(), size: [1.2, 1.2], bumpScale: 1.5, rough: 1 },
    grassWild: { ...grass(false), size: [1.2, 1.2], bumpScale: 1.5, rough: 1 },
    oak: { ...planks("#c49a6c"), size: [1.52, 1.52], bumpScale: 1, rough: 0.55 },
    walnut: { ...planks("#a8784c"), size: [1.52, 1.52], bumpScale: 1, rough: 0.55 },
    carpet: { ...carpet("#b8a68e"), size: [0.5, 0.5], bumpScale: 1, rough: 1 },
    vinyl: { ...tiles("#dfe3e5"), size: [1.2, 1.2], bumpScale: 0.8, rough: 0.4 },
    paving: { ...paving("#cbc6bc"), size: [1.2, 1.2], bumpScale: 2, rough: 0.9 },
    tarmac: { ...grit("#55585c", 1.3), size: [1, 1], bumpScale: 1.5, rough: 0.95 },
    concrete: { ...grit("#97928a", 0.8), size: [1.5, 1.5], bumpScale: 0.8, rough: 0.95 },
    deck: { ...planks("#9c6b43"), size: [1.12, 2.4], bumpScale: 1.5, rough: 0.7 },   // decking: 14 cm boards, dark joints
  };
  return LIB;
}

// the grime streaks' pattern: thin uneven vertical runs (alpha in green), 1 m wide, tiled along the wall
let STREAKS = null;
function streaks() {
  if (STREAKS) return STREAKS;
  const c = document.createElement("canvas"); c.width = 256; c.height = 64; const g = c.getContext("2d"), r = rnd(41);
  g.fillStyle = "#000"; g.fillRect(0, 0, 256, 64);
  for (let k = 0; k < 40; k++) { const x = r() * 256, w = 1 + r() * 5, a = 0.05 + r() * 0.22; g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, 0, w, 64); }
  g.filter = "blur(1.5px)"; g.drawImage(c, 0, 0); g.filter = "none";
  STREAKS = new THREE.CanvasTexture(c); STREAKS.wrapS = STREAKS.wrapT = THREE.RepeatWrapping;
  return STREAKS;
}
const texOf = (key) => key === "stain" ? { size: [1, 1000] } : DYN[key] || library()[key];
function texturedMaterial(key, name) {
  const t = texOf(key);
  return new THREE.MeshStandardMaterial({ name, map: t.map, bumpMap: t.bump, bumpScale: t.bumpScale, roughness: t.rough, metalness: 0 });
}

/** UVs in metres: walls run along their face, roofs along the eaves and down the slope, floors from above. */
/** Wall texture coordinates on walls at any angle (a corner cut on the diagonal): along the wall and up it. */
function slantUV(geo, key) {
  const p = geo.attributes.position, n = geo.attributes.normal, [sx, sy] = texOf(key).size, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), hl = Math.hypot(nx, ny) || 1;
    const u = Math.abs(nz) > 0.7 ? x : (-ny / hl) * x + (nx / hl) * y, v = Math.abs(nz) > 0.7 ? y : z;
    uv[2 * i] = u / sx; uv[2 * i + 1] = v / sy;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}
function planarUV(geo, key, mode) {
  const p = geo.attributes.position, n = geo.attributes.normal, [sx, sy] = texOf(key).size;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    let u, v;
    if (mode === "roof" && Math.abs(nz) < 0.999) {
      const hl = Math.hypot(nx, ny), hx = nx / hl, hy = ny / hl, cos = Math.abs(nz);
      u = -hy * x + hx * y; v = -(hx * x + hy * y) / Math.max(cos, 0.2);
    } else if (Math.abs(nz) > 0.7) { u = x; v = y; }
    else if (Math.abs(nx) > Math.abs(ny)) { u = y; v = z; }
    else { u = x; v = z; }
    uv[2 * i] = u / sx; uv[2 * i + 1] = v / sy;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** A triangle cut by the plane where coordinate k equals c: the pieces on either side, wound as the original. */
function splitTri(tri, k, c) {
  const s = tri.map((q) => q[k] - c);
  if (s.every((x) => x >= -1e-6) || s.every((x) => x <= 1e-6)) return [tri];
  const at = (P, Q, sp, sq) => { const t = sp / (sp - sq); return P.map((x, d) => x + (Q[d] - x) * t); };
  // a corner on the plane, the other two either side: cut through that corner
  const o = [0, 1, 2].find((j) => Math.abs(s[j]) <= 1e-6);
  if (o != null) { const A = tri[o], B = tri[(o + 1) % 3], C = tri[(o + 2) % 3], R = at(B, C, s[(o + 1) % 3], s[(o + 2) % 3]); return [[A, B, R], [A, R, C]]; }
  // the lone corner: the one on its own side of the plane
  const i =[0, 1, 2].find((j) => Math.sign(s[j]) !== Math.sign(s[(j + 1) % 3]) && Math.sign(s[j]) !== Math.sign(s[(j + 2) % 3]));
  if (i == null) return [tri];
  const A = tri[i], B = tri[(i + 1) % 3], C = tri[(i + 2) % 3], sa = s[i], sb = s[(i + 1) % 3], sc = s[(i + 2) % 3];
  const P = at(A, B, sa, sb), Q = at(A, C, sa, sc);
  return [[A, P, Q], [P, B, C], [P, C, Q]];
}

/**
 * Dress the house group after it is built: outside wall faces in brick (the rooms stay plastered), the roof in
 * tiles or shingles, floors in planks / carpet / tiles. `facade` = the plan's outside wall outline segments.
 */
export function dressHouse(house, { facade = [], floors = null, region = "us", looks = {}, skyEnv = null, zones = [] } = {}) {
  // stretches of a wall in another finish (a white section between charcoal bays): [{ side, from, to, look }], from/to
  // in plan metres along that side
  const Z = (zones || []).filter((z) => z && LOOKS.wall[z.look] && z.to > z.from && ["bottom", "top", "left", "right"].includes(z.side));
  const wallKey = lookTex("wall", LOOKS.wall[looks.wall] ? looks.wall : "red");
  const roofKey = lookTex("roof", LOOKS.roof[looks.roof] ? looks.roof : region === "us" ? "charcoal" : "clay");
  const wallName = LOOKS.wall[looks.wall]?.label.replace(/ /g, "_") || "Brick";
  // a wall face is outside if a point a few cm out from it is outside the house on that storey
  const inside = (x, y, z) => {
    const L = floors ? floors.find((f) => z >= f.z0 - 1e-3 && z <= f.z1 + 1e-3) : null;
    const env = L ? L.env : floors ? floors[0].env : [];
    return env.some((r) => x > r[0] + 1e-4 && x < r[2] - 1e-4 && y > r[1] + 1e-4 && y < r[3] - 1e-4);
  };
  const onFacade = (a, b, c, n) => {
    if (floors) {
      const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
      return !inside(cx + n[0] * 0.04, cy + n[1] * 0.04, cz);
    }
    const tri = [a, b, c];
    for (const ax of ["v", "h"]) {
      const k = ax === "v" ? 0 : 1, o = 1 - k;
      const c0 = tri[0][k];
      if (!tri.every((p) => Math.abs(p[k] - c0) < 1e-3)) continue;
      const lo = Math.min(...tri.map((p) => p[o])), hi = Math.max(...tri.map((p) => p[o]));
      if (facade.some((e) => e.axis === ax && Math.abs(e.c - c0) < 1e-3 && lo >= e.a - 1e-3 && hi <= e.b + 1e-3)) return true;
    }
    return false;
  };
  for (const mesh of [...house.children]) {
    const mat = mesh.material?.name;
    if (mesh.name === "Walls") {
      const p = mesh.geometry.attributes.position, nrm = mesh.geometry.attributes.normal;
      const outside = [], indoor = [];
      for (let i = 0; i < p.count; i += 3) {
        const v = [0, 1, 2].map((d) => [p.getX(i + d), p.getY(i + d), p.getZ(i + d)]);
        const nv = [nrm.getX(i), nrm.getY(i), nrm.getZ(i)];
        const target = Math.abs(nv[2]) < 0.1 && onFacade(v[0], v[1], v[2], nv) ? outside : indoor;
        for (let d = 0; d < 3; d++) target.push(i + d);
      }
      if (!outside.length) continue;
      const pick = (idx) => {
        const g = new THREE.BufferGeometry();
        for (const key of ["position", "normal"]) {
          const src = mesh.geometry.attributes[key], arr = new Float32Array(idx.length * 3);
          idx.forEach((j, k) => { arr[3 * k] = src.getX(j); arr[3 * k + 1] = src.getY(j); arr[3 * k + 2] = src.getZ(j); });
          g.setAttribute(key, new THREE.BufferAttribute(arr, 3));
        }
        return g;
      };
      // the outside faces, each cut where a finish zone starts or ends and sorted by finish
      const sets = new Map(), put = (key, tri, n) => { let g = sets.get(key); if (!g) sets.set(key, (g = { pos: [], nrm: [] })); for (const v of tri) { g.pos.push(...v); g.nrm.push(...n); } };
      for (let t = 0; t < outside.length; t += 3) {
        const i = outside[t], v = [0, 1, 2].map((d) => [p.getX(i + d), p.getY(i + d), p.getZ(i + d)]), n = [nrm.getX(i), nrm.getY(i), nrm.getZ(i)];
        const side = n[1] < -0.7 ? "bottom" : n[1] > 0.7 ? "top" : n[0] < -0.7 ? "left" : n[0] > 0.7 ? "right" : null;
        const zs = side ? Z.filter((z) => z.side === side) : [];
        if (!zs.length) { put(wallKey, v, n); continue; }
        const k = side === "bottom" || side === "top" ? 0 : 1;
        let tris = [v];
        for (const c of zs.flatMap((z) => [z.from, z.to])) tris = tris.flatMap((tr) => splitTri(tr, k, c));
        for (const tr of tris) { const m = (tr[0][k] + tr[1][k] + tr[2][k]) / 3, z = zs.find((q) => m >= q.from && m <= q.to); put(z ? lookTex("wall", z.look) : wallKey, tr, n); }
      }
      for (const [key, g] of sets) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(g.pos), 3)); geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(g.nrm), 3));
        planarUV(geo, key, "wall");
        const look = Object.keys(LOOKS.wall).find((w) => lookTex("wall", w) === key), label = key === wallKey ? wallName : LOOKS.wall[look]?.label.replace(/ /g, "_") || wallName;
        const facadeMesh = new THREE.Mesh(geo, texturedMaterial(key, label));
        facadeMesh.name = key === wallKey ? "Walls_outside" : `Walls_outside_${look}`; facadeMesh.castShadow = facadeMesh.receiveShadow = true;
        house.add(facadeMesh);
      }
      mesh.geometry.dispose(); mesh.geometry = pick(indoor);
    } else if (mesh.name === "Stains") {
      // grime under each sill: streaks (a texture across the wall) fading out downwards (each strip's top to bottom)
      const p = mesh.geometry.attributes.position, n = p.count, col = new Float32Array(n * 4);
      for (let b = 0; b < n; b += 36) {   // one box = 36 vertices once flattened
        let z0 = Infinity, z1 = -Infinity; for (let i = b; i < Math.min(n, b + 36); i++) { z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
        for (let i = b; i < Math.min(n, b + 36); i++) { const t = (p.getZ(i) - z0) / Math.max(1e-3, z1 - z0); col.set([1, 1, 1, t * t], i * 4); }
      }
      mesh.geometry.setAttribute("color", new THREE.BufferAttribute(col, 4));
      planarUV(mesh.geometry, "stain", "wall");
      mesh.material = STAIN ??= new THREE.MeshStandardMaterial({ name: "Stain", color: "#5d564b", roughness: 1, transparent: true, depthWrite: false, vertexColors: true, alphaMap: streaks(), polygonOffset: true, polygonOffsetFactor: -2 });
      mesh.castShadow = false; mesh.receiveShadow = true;
    } else if (/^Sign_/.test(mesh.name)) {
      signFace(house, mesh);
    } else if (/^Pier/.test(mesh.name)) {
      // brick piers between the bays: dark brick, whatever the walls are
      const pk = lookTex("wall", "darkbrick"); slantUV(mesh.geometry, pk); mesh.material = texturedMaterial(pk, "Dark_brick"); mesh.castShadow = mesh.receiveShadow = true;
    } else if (/^Chamfer_wall/.test(mesh.name)) {
      slantUV(mesh.geometry, wallKey); mesh.material = texturedMaterial(wallKey, wallName); mesh.castShadow = mesh.receiveShadow = true;
    } else if (/^Blade_/.test(mesh.name)) {
      bladeFace(house, mesh);
    } else if (mesh.name === "Gable_walls") {
      planarUV(mesh.geometry, wallKey, "wall"); mesh.material = texturedMaterial(wallKey, wallName);
    } else if (mat === "Roof_Tile") {
      planarUV(mesh.geometry, roofKey, "roof"); mesh.material = texturedMaterial(roofKey, "Roof_" + (LOOKS.roof[looks.roof]?.label.replace(/ /g, "_") || "Tiles"));
    } else if (mat === "Paving" || mat === "Tarmac" || (mat === "Concrete" && mesh.userData.group === "site")) {
      const key = mat.toLowerCase();
      planarUV(mesh.geometry, key, "floor"); mesh.material = texturedMaterial(key, mat);
    } else if (mat === "Sidewalk" || mat === "Lawn") {
      // the map's pavements and green areas (a site looked up from an address)
      const key = mat === "Sidewalk" ? "paving" : "grass";
      planarUV(mesh.geometry, key, "floor"); mesh.material = texturedMaterial(key, mat);
    } else if (mat === "Frame_White" && looks.frame === "dark") {
      // dark window and door frames (anthracite aluminium), a choice in the Looks menu
      mesh.material = FRAME_DARK ??= new THREE.MeshStandardMaterial({ name: "Frame_Dark", color: LOOKS.frame.dark.color, roughness: 0.45, metalness: 0.4 });
    } else if (mat === "Deck_Timber") {
      // balcony and roof decks are one surface each: the boards are this texture
      planarUV(mesh.geometry, "deck", "floor"); mesh.material = texturedMaterial("deck", mat);
    } else if (mat === "Rail_Glass") {
      // balcony and roof railings: clear glass you look through at the deck, with only a faint reflection (a strong one
      // washed the timber decks grey from most angles)
      mesh.material.envMapIntensity = 0.25; mesh.material.opacity = 0.22; mesh.material.roughness = 0.1;
    } else if (mat === "Glass") {
      // real windows in daylight read darker than the sky and mirror it: a deeper tint, more reflection
      mesh.material = GLASS ??= new THREE.MeshStandardMaterial({ name: "Glass", color: "#5e7684", roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.5, envMapIntensity: 1.6 });
      // the sky to reflect (new look): set on the shared glass each time, so the classic look can drop it again
      GLASS.envMap = skyEnv || null; GLASS.envMapIntensity = skyEnv ? 1.4 : 1.6;
      // new look: deeper glass, as real windows read from outside in daylight (dark, mirroring the sky, the room and its
      // curtains only glimpsed); the classic look keeps its lighter tint
      GLASS.color.set(skyEnv ? "#34434f" : "#5e7684"); GLASS.opacity = skyEnv ? 0.68 : 0.5; GLASS.needsUpdate = true;
    } else if (/^Floor_/.test(mat || "")) {
      const key = { Floor_Laminate: "oak", Floor_Wood: "walnut", Floor_Carpet: "carpet", Floor_Vinyl: "vinyl" }[mat];
      if (!key) continue;
      planarUV(mesh.geometry, key, "floor"); mesh.material = texturedMaterial(key, mat);
    }
  }
}

/** The ground of a city site: concrete paving to the edge. */
export function pavedMaterial(radius) {
  const t = library().paving;
  const map = t.map.clone(), bump = t.bump.clone();
  for (const x of [map, bump]) { x.repeat.set((radius * 2) / t.size[0], (radius * 2) / t.size[1]); x.needsUpdate = true; }
  return new THREE.MeshStandardMaterial({ name: "Paving", color: "#e4e0d8", map, bumpMap: bump, bumpScale: t.bumpScale, roughness: 0.92 });
}

export function grassMaterial(radius, wild = false) {
  const t = wild ? library().grassWild : library().grass;
  const map = t.map.clone(), bump = t.bump.clone();
  for (const x of [map, bump]) { x.repeat.set((radius * 2) / t.size[0], (radius * 2) / t.size[1]); x.needsUpdate = true; }
  const m = new THREE.MeshStandardMaterial({ name: "Grass", map, bumpMap: bump, bumpScale: t.bumpScale, roughness: 1 });
  if (wild) {
    // a real lawn is patchy: a few metres across, a shade lighter or darker, drier or lusher (worked out from position)
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = `varying vec3 vGW;
` + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = `varying vec3 vGW;
float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float a = fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453), b = fract(sin(dot(i + vec2(1, 0), vec2(12.9898, 78.233))) * 43758.5453), c = fract(sin(dot(i + vec2(0, 1), vec2(12.9898, 78.233))) * 43758.5453), d = fract(sin(dot(i + vec2(1, 1), vec2(12.9898, 78.233))) * 43758.5453); return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
` + sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
  float pn = gn(vGW.xz / 6.0) * 0.6 + gn(vGW.xz / 2.2) * 0.4;
  diffuseColor.rgb *= mix(vec3(0.66, 0.7, 0.6), vec3(0.92, 0.9, 0.78), pn);`);   // a shade darker overall: it sat brighter than the grass blades
    };
    m.customProgramCacheKey = () => "grassWild";
  }
  return m;
}

/** A blade sign standing out from the wall: its letters stacked top to bottom on both faces. Name Blade_<side>_<TEXT>_<k>. */
function bladeFace(house, mesh) {
  const [, side, raw] = mesh.name.match(/^Blade_(bottom|top|left|right)_(.*)_\d+$/) || [];
  if (!side) return;
  const letters = raw.replace(/~/g, " ").trim().split("");
  mesh.geometry.computeBoundingBox();
  const b = mesh.geometry.boundingBox, acrossX = side === "bottom" || side === "top";   // the board stands out along y
  const w = acrossX ? b.max.y - b.min.y : b.max.x - b.min.x, h = b.max.z - b.min.z, px = 120;
  const c = document.createElement("canvas"); c.width = Math.max(32, Math.round(w * px)); c.height = Math.max(64, Math.round(h * px));
  const g = c.getContext("2d"); g.fillStyle = "#1f2a44"; g.fillRect(0, 0, c.width, c.height);
  const n = Math.max(1, letters.length), cell = Math.min(c.width * 0.8, (c.height * 0.92) / n);
  g.fillStyle = "#ffffff"; g.font = `700 ${Math.round(cell * 0.82)}px "Segoe UI", system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  const top = (c.height - cell * n) / 2;
  letters.forEach((ch, i) => g.fillText(ch, c.width / 2, top + cell * (i + 0.5)));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ name: "Sign_letters", map: tex, roughness: 0.6 }), e = 0.003, cz = (b.min.z + b.max.z) / 2;
  for (const s of [1, -1]) {
    const plane = new THREE.PlaneGeometry(w, h); plane.rotateX(Math.PI / 2);   // upright, facing -y
    if (acrossX) { plane.rotateZ(s * Math.PI / 2); plane.translate(s > 0 ? b.max.x + e : b.min.x - e, (b.min.y + b.max.y) / 2, cz); }
    else { if (s > 0) plane.rotateZ(Math.PI); plane.translate((b.min.x + b.max.x) / 2, s > 0 ? b.max.y + e : b.min.y - e, cz); }
    const m = new THREE.Mesh(plane, mat); m.name = mesh.name + "_letters"; house.add(m);
  }
}

/** Letters on a sign board (awning valance, garage sign): the text is in the mesh name, Sign_<side>_<TEXT>. */
function signFace(house, mesh) {
  const [, side, raw] = mesh.name.match(/^Sign_(bottom|top|left|right)_(.*)$/) || [];
  if (!side) return;
  const text = raw.replace(/~/g, " ").split("").join(" ");
  mesh.geometry.computeBoundingBox();
  const b = mesh.geometry.boundingBox, along = side === "bottom" || side === "top";
  const w = along ? b.max.x - b.min.x : b.max.y - b.min.y, h = b.max.z - b.min.z;
  const c = document.createElement("canvas"), px = 160;
  c.width = Math.max(64, Math.round(w * px)); c.height = Math.max(16, Math.round(h * px));
  const g = c.getContext("2d");
  g.fillStyle = "#1f2a44"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#ffffff"; g.font = `700 ${Math.round(c.height * 0.55)}px "Segoe UI", system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height / 2 + 1, c.width * 0.92);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const plane = new THREE.PlaneGeometry(w, h);
  plane.rotateX(Math.PI / 2);   // facing -y
  if (side === "top") plane.rotateZ(Math.PI); else if (side === "left") plane.rotateZ(-Math.PI / 2); else if (side === "right") plane.rotateZ(Math.PI / 2);
  const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2, e = 0.003;
  plane.translate(side === "left" ? b.min.x - e : side === "right" ? b.max.x + e : cx, side === "bottom" ? b.min.y - e : side === "top" ? b.max.y + e : cy, cz);
  const m = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ name: "Sign_letters", map: tex, roughness: 0.6 }));
  m.name = mesh.name + "_letters"; house.add(m);
}

