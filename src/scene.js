// The house as a list of simple solids, each with a name, a group and a material name. One list feeds the live
// viewer (three.js), the GLB export (Blender keeps the object and material names) and the counts.
//
// kinds: box { min, max } | cyl { c:[x,y,z0], r, h } | poly { verts, faces } (closed solid, faces CCW from outside)
// Coordinates: metres, z up, same frame as the plan.
//
// view: "full" (roof on), "open" (roof off, dollhouse), "cut" (roof off, everything cut at cutH like a plan)

import { CATALOG } from "./furnish.js";
import { stairLayout } from "./stairs.js";
import { extrasParts } from "./extras.js";
import { ITEM_MATERIALS, itemParts } from "./items.js";
import { floorZ } from "./propsplan.js";

// one palette for the viewer, the GLB and BREPcode. rough/metal follow glTF PBR; opacity < 1 = see-through
export const MATERIALS = {
  Wall_Plaster: { color: "#f1ede6", rough: 0.9 }, Wall_Render: { color: "#e9e3d8", rough: 0.95 },
  Concrete: { color: "#8f8a82", rough: 1 }, Roof_Tile: { color: "#7a3f2c", rough: 0.8 }, Roof_Membrane: { color: "#3b3f44", rough: 0.9 },
  Floor_Carpet: { color: "#b8a68e", rough: 1 }, Floor_Laminate: { color: "#c49a6c", rough: 0.6 }, Floor_Vinyl: { color: "#d8dcde", rough: 0.5 }, Floor_Wood: { color: "#a8784c", rough: 0.55 },
  Floor_Joists: { color: "#c8b48e", rough: 0.9 }, Stair_Oak: { color: "#b58a5a", rough: 0.55 },
  Deck_Timber: { color: "#9c6b43", rough: 0.75 }, Deck_Fascia: { color: "#7d5536", rough: 0.8 }, Wood_Teak: { color: "#8a5a35", rough: 0.6 },
  Glass: { color: "#bfe3f5", rough: 0.05, opacity: 0.35 }, Curtain: { color: "#b49d7e", rough: 1, double: true }, Demolish: { color: "#d9534f", rough: 1, opacity: 0.16 }, Frame_White: { color: "#f7f7f5", rough: 0.5 }, Stone_Sill: { color: "#cfcac0", rough: 0.8 },
  Door_White: { color: "#f4f1ea", rough: 0.5 }, Door_Front: { color: "#2f4a5c", rough: 0.4 },
  Ceramic_White: { color: "#fbfbfb", rough: 0.15 }, Cabinet_Grey: { color: "#7c8a92", rough: 0.5 }, Worktop_Stone: { color: "#e8e4dc", rough: 0.25 }, Plinth_Dark: { color: "#2b2b2b", rough: 0.8 },
  Metal_White: { color: "#e9ecee", rough: 0.4, metal: 0.2 }, Metal_Dark: { color: "#3c4148", rough: 0.4, metal: 0.5 }, Metal_Corrugated: { color: "#aab1b8", rough: 0.35, metal: 0.7 },
  Rail_Glass: { color: "#cfe6f2", rough: 0.05, opacity: 0.3 }, Paving: { color: "#c9c4ba", rough: 0.9 }, Curb: { color: "#b3aea4", rough: 0.85 }, Tarmac: { color: "#55585c", rough: 0.95 }, Sidewalk: { color: "#bdb8ae", rough: 0.9 }, Asphalt: { color: "#4b4e53", rough: 0.95 }, Lawn: { color: "#5f7f3e", rough: 1 }, Kerb_Line: { color: "#e8e4da", rough: 0.8 },
  Turf: { color: "#6f9a45", rough: 1 }, Canvas_Blue: { color: "#3a5fd0", rough: 0.9 }, Canvas_Orange: { color: "#e2703a", rough: 0.9 }, Canvas_White: { color: "#efece4", rough: 0.9 }, Sign_Board: { color: "#1f2a44", rough: 0.6 }, Solar_Panel: { color: "#1b2a4e", rough: 0.25, metal: 0.4 }, Copper: { color: "#b87333", rough: 0.35, metal: 0.9 }, Metal_Handle: { color: "#9aa1a6", rough: 0.3, metal: 1 },
  Wood_Oak: { color: "#b98b5a", rough: 0.6 }, Wood_White: { color: "#efece6", rough: 0.5 }, Wood_Walnut: { color: "#6b4a32", rough: 0.55 },
  Fabric_Mattress: { color: "#f3f1ec", rough: 1 }, Fabric_Headboard: { color: "#8d99a6", rough: 1 }, Fabric_Linen: { color: "#ffffff", rough: 1 }, Fabric_Throw: { color: "#5f7a8c", rough: 1 },
  Fabric_Sofa: { color: "#5d6b78", rough: 1 }, Fabric_Cushion: { color: "#6f7e8b", rough: 1 }, Fabric_Rug: { color: "#c9b79c", rough: 1 },
  Screen_Black: { color: "#111317", rough: 0.2 }, Lamp_Shade: { color: "#f5ead6", rough: 1 }, Ceramic_Pot: { color: "#c96f4a", rough: 0.7 }, Plant_Leaves: { color: "#4f7d3a", rough: 0.9 },
  ...ITEM_MATERIALS,
};

const FLOOR_MAT = { carpet: "Floor_Carpet", laminate: "Floor_Laminate", vinyl: "Floor_Vinyl", "engineered wood": "Floor_Wood" };

/**
 * The whole house. view "full" = every floor + roof; "open" = floors up to `level` with no roof (look down into
 * that floor); "cut" = floors below `level` whole, `level` itself sliced at cutH, nothing above.
 */
export function buildScene(M, opts = {}) {
  const { view = "full", cutH = 1.2, furnish = true, curtains = false, weather = false } = opts;   // curtains: the live 3D view only
  const levels = M.levels || [M];
  const focus = Math.min(opts.level ?? levels.length - 1, levels.length - 1);
  const parts = [];
  levels.forEach((L, i) => {
    if (view !== "full" && i > focus) return;
    const lv = view === "cut" && i === focus ? "cut" : "open";
    for (const p of sceneForLevel(L, { view: lv, cutH, furnish, curtains, weather }, i)) { shiftZ(p, L.z || 0); p.level = i; parts.push(p); }
  });
  // every roof is shown with the whole house; with a floor opened up, the roofs of floors below it stay on
  for (const rf of M.roofs || (M.roof ? [{ ...M.roof, level: levels.length - 1, z0: levels.at(-1).z + M.S.ceiling }] : []))
    if (view === "full" || rf.level < focus) parts.push(...roofParts(rf, M.S, rf.level === levels.length - 1 ? roofStairHoles(M) : []));
  // balconies, awnings, the roof terrace and the site (plan.extras)
  if (M.plan.extras) {
    const top = (M.roofs || []).find((r) => r.level === levels.length - 1);
    parts.push(...extrasParts(M, { levelZ: (i) => levels[i]?.z || 0, show: (i) => i < levels.length && (view === "full" || i <= focus), roofZ: view === "full" && top?.flat?.length ? top.z0 + 0.3 : null }));
  }
  // things placed from the item library (plan.props with src.kind "item"): block models, on the floor they stand on
  for (const pr of M.plan.props || []) {
    if (pr.src?.kind !== "item" || !pr.at) continue;
    const li = pr.level || 0;
    if (li >= levels.length || (view !== "full" && li > focus)) continue;
    for (const p of itemParts(pr, floorZ(M, pr))) { p.level = li; parts.push(p); }
  }
  return parts;
}

/** Furniture standing in other furniture: pairs of placed things whose solids run into each other by more than
 * `tol` metres in every direction. parts = buildScene output (view "full"). Rugs and other thin mats do not count. */
export function clashes(parts, tol = 0.03) {
  const things = new Map();
  for (const p of parts) {
    if (p.group !== "furniture" || !/^(Item|Furniture)_/.test(p.name || "")) continue;
    const b = p.kind === "box" ? [p.min, p.max] : p.kind === "cyl" ? [[p.c[0] - p.r, p.c[1] - p.r, p.c[2]], [p.c[0] + p.r, p.c[1] + p.r, p.c[2] + p.h]]
      : [[0, 1, 2].map((k) => Math.min(...p.verts.map((v) => v[k]))), [0, 1, 2].map((k) => Math.max(...p.verts.map((v) => v[k])))];
    if (b[1][2] - b[0][2] < 0.03) continue;
    const key = `${p.level ?? 0}|${p.name}`;
    if (!things.has(key)) things.set(key, { level: p.level ?? 0, name: p.name, boxes: [] });
    things.get(key).boxes.push(b);
  }
  const list = [...things.values()], out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const A = list[i], Bq = list[j]; if (A.level !== Bq.level) continue;
    let depth = 0;
    for (const a of A.boxes) for (const b of Bq.boxes) depth = Math.max(depth, Math.min(...[0, 1, 2].map((k) => Math.min(a[1][k], b[1][k]) - Math.max(a[0][k], b[0][k]))));
    if (depth > tol) out.push({ level: A.level, a: A.name, b: Bq.name, depth });
  }
  return out;
}

function shiftZ(p, dz) {
  if (!dz) return;
  if (p.kind === "box") { p.min = [p.min[0], p.min[1], p.min[2] + dz]; p.max = [p.max[0], p.max[1], p.max[2] + dz]; }
  else if (p.kind === "cyl") p.c = [p.c[0], p.c[1], p.c[2] + dz];
  else if (p.kind === "poly") p.verts = p.verts.map(([x, y, z]) => [x, y, z + dz]);
}

/** Cut rect r into the pieces that lie outside every hole (holes = axis-aligned rects). */
export function subtractRects(r, holes) {
  let pieces = [r];
  for (const h of holes) {
    pieces = pieces.flatMap((q) => {
      if (h[0] >= q[2] || h[2] <= q[0] || h[1] >= q[3] || h[3] <= q[1]) return [q];
      const out = [];
      if (h[0] > q[0]) out.push([q[0], q[1], h[0], q[3]]);
      if (h[2] < q[2]) out.push([h[2], q[1], q[2], q[3]]);
      const x0 = Math.max(q[0], h[0]), x1 = Math.min(q[2], h[2]);
      if (h[1] > q[1]) out.push([x0, q[1], x1, h[1]]);
      if (h[3] < q[3]) out.push([x0, h[3], x1, q[3]]);
      return out;
    });
  }
  return pieces.filter((q) => q[2] - q[0] > 1e-3 && q[3] - q[1] > 1e-3);
}

function sceneForLevel(M, { view = "open", cutH = 1.2, furnish = true, curtains = false, weather = false } = {}, levelIndex = 0) {
  const { S } = M;
  const H = M.wallH ?? S.ceiling;
  const top = view === "cut" ? Math.min(cutH, S.ceiling) : H;
  const voids = M.voids || [];
  const parts = [];
  const add = (p) => {
    if (p.kind === "box") {
      if (p.clip !== false && view === "cut") p.max = [p.max[0], p.max[1], Math.min(p.max[2], top)];
      if (p.max[2] - p.min[2] < 1e-4 || p.max[0] - p.min[0] < 1e-4 || p.max[1] - p.min[1] < 1e-4) return;
    }
    parts.push(p);
  };

  // ---- walls: the band between the outside line and the rooms, cut into boxes on a compressed grid ----
  const ops = M.openings;
  const xs = uniq([...M.env.flatMap((r) => [r[0], r[2]]), ...M.rooms.flatMap((r) => r.rects.flatMap((q) => [q[0], q[2]])), ...ops.flatMap((o) => [o.foot[0], o.foot[2]])]);
  const ys = uniq([...M.env.flatMap((r) => [r[1], r[3]]), ...M.rooms.flatMap((r) => r.rects.flatMap((q) => [q[1], q[3]])), ...ops.flatMap((o) => [o.foot[1], o.foot[3]])]);
  const inR = (r, x, y) => x > r[0] && x < r[2] && y > r[1] && y < r[3];
  const grid = [];
  for (let i = 0; i < xs.length - 1; i++) {
    grid[i] = [];
    for (let j = 0; j < ys.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
      if (!M.env.some((r) => inR(r, cx, cy)) || M.rooms.some((rm) => rm.rects.some((r) => inR(r, cx, cy)))) { grid[i][j] = null; continue; }
      const o = ops.find((op) => inR(op.foot, cx, cy));
      grid[i][j] = o ? o.id : "solid";
    }
  }
  for (const b of mergeGrid(grid, xs, ys)) {
    const o = b.key === "solid" ? null : ops.find((op) => op.id === b.key);
    const segs = o ? [[0, o.z0], [o.z0 + o.h, H]] : [[0, H]];
    for (const [z0, z1] of segs) if (z1 - z0 > 0.005) add({ kind: "box", name: "Walls", group: "walls", mat: "Wall_Plaster", min: [b.x0, b.y0, z0], max: [b.x1, b.y1, z1] });
  }

  // ---- slab and floors ----
  const envGrid = [];
  for (let i = 0; i < xs.length - 1; i++) { envGrid[i] = []; for (let j = 0; j < ys.length - 1; j++) envGrid[i][j] = M.env.some((r) => inR(r, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) ? "slab" : null; }
  // ground floor sits on a concrete slab; an upper floor on a timber floor zone with holes for the stairs
  const slabBottom = levelIndex === 0 ? -0.25 : -0.3;
  if (levelIndex === 0) {
    for (const b of mergeGrid(envGrid, xs, ys)) add({ kind: "box", name: "Slab", group: "structure", mat: "Concrete", min: [b.x0, b.y0, slabBottom], max: [b.x1, b.y1, 0], clip: false });
  } else {
    // the floor zone sits INSIDE the outside walls (rooms + partitions only), so it never shares a face with the
    // brick and can't flicker through it
    for (const rm of M.rooms) for (const r of rm.rects) for (const q of subtractRects([r[0] - 0.05, r[1] - 0.05, r[2] + 0.05, r[3] + 0.05], voids))
      add({ kind: "box", name: "Floor_structure", group: "structure", mat: "Floor_Joists", min: [q[0], q[1], slabBottom], max: [q[2], q[3], -0.001], clip: false });
  }
  for (const rm of M.rooms) for (const r of rm.rects) for (const q of subtractRects(r, voids))
    add({ kind: "box", name: `Floor_${rm.id}`, group: "floors", mat: FLOOR_MAT[rm.finish] || "Floor_Laminate", min: [q[0], q[1], 0], max: [q[2], q[3], 0.015], clip: false });

  // ---- windows: glass, frame, sill ----
  for (const o of ops.filter((x) => !x.isDoor)) {
    const f = o.foot, mid = o.axis === "h" ? (f[1] + f[3]) / 2 : (f[0] + f[2]) / 2;
    const g = o.axis === "h" ? [f[0], mid - 0.01, f[2], mid + 0.01] : [mid - 0.01, f[1], mid + 0.01, f[3]];
    add({ kind: "box", name: `Glass_${o.id}`, group: "windows", mat: "Glass", min: [g[0], g[1], o.z0], max: [g[2], g[3], o.z0 + o.h] });
    const fr = o.axis === "h" ? [f[0], mid - 0.04, f[2], mid + 0.04] : [mid - 0.04, f[1], mid + 0.04, f[3]];
    const t = 0.06;
    const frame = o.axis === "h"
      ? [[fr[0], fr[0] + t], [fr[2] - t, fr[2]]].map(([a, b]) => [[a, fr[1], o.z0], [b, fr[3], o.z0 + o.h]])
      : [[fr[1], fr[1] + t], [fr[3] - t, fr[3]]].map(([a, b]) => [[fr[0], a, o.z0], [fr[2], b, o.z0 + o.h]]);
    frame.push([[fr[0], fr[1], o.z0], [fr[2], fr[3], o.z0 + t]], [[fr[0], fr[1], o.z0 + o.h - t], [fr[2], fr[3], o.z0 + o.h]]);
    for (const [mn, mx] of frame) add({ kind: "box", name: `Frame_${o.id}`, group: "windows", mat: "Frame_White", min: mn, max: mx });
    const out = o.toSide < 0 ? 1 : -1; // sill sticks out on the outside face
    const sill = o.axis === "h"
      // its top sits 1 cm above the wall below the window and it stops 1 cm short of the inside face, so it never
      // shares a face with the wall (shared faces flicker)
      ? [[f[0] - 0.05, Math.min(f[1], f[3]) + (out < 0 ? -0.05 : 0.01), o.z0 - 0.05], [f[2] + 0.05, Math.max(f[1], f[3]) + (out > 0 ? 0.05 : -0.01), o.z0 + 0.01]]
      : [[Math.min(f[0], f[2]) + (out < 0 ? -0.05 : 0.01), f[1] - 0.05, o.z0 - 0.05], [Math.max(f[0], f[2]) + (out > 0 ? 0.05 : -0.01), f[3] + 0.05, o.z0 + 0.01]];
    add({ kind: "box", name: `Sill_${o.id}`, group: "windows", mat: "Stone_Sill", min: sill[0], max: sill[1] });
    // weathering: faint grime streaks running down the wall from the sill, fading out (live 3D view only)
    if (weather) {
      const zt = o.z0 - 0.055, zb = Math.max(0.05, zt - 1.1), face = o.axis === "h" ? (out > 0 ? Math.max(f[1], f[3]) : Math.min(f[1], f[3])) : (out > 0 ? Math.max(f[0], f[2]) : Math.min(f[0], f[2]));
      const t0 = face + out * 0.004, t1 = face + out * 0.006;
      if (zt - zb > 0.2) add({ kind: "box", name: `Stain_${o.id}`, group: "fittings", mat: "Stain", min: o.axis === "h" ? [f[0] + 0.02, Math.min(t0, t1), zb] : [Math.min(t0, t1), f[1] + 0.02, zb], max: o.axis === "h" ? [f[2] - 0.02, Math.max(t0, t1), zt] : [Math.max(t0, t1), f[3] - 0.02, zt], clip: false });
    }
  }

  // ---- curtains: a pleated panel gathered at each side of every window and sliding door, just inside the glass, so
  // a window reads as a lived-in room from outside (the room itself stays the model's own furniture). Only in the live
  // 3D view (opts.curtains): drawings, IFC and BREPcode describe the building, not its soft furnishings ----
  for (const o of curtains ? ops.filter((x) => !x.isDoor || x.type === "slider") : []) {
    const f = o.foot, v = o.axis === "v", out = o.toSide < 0 ? 1 : -1;
    const span = v ? [f[1], f[3]] : [f[0], f[2]], W = span[1] - span[0];
    if (W < 0.5) continue;
    const inner = v ? (out > 0 ? f[0] : f[2]) : (out > 0 ? f[1] : f[3]), t0 = inner - out * 0.07;   // 7 cm into the room
    const isDoor = o.type === "slider", zb = isDoor ? 0.02 : Math.max(0.02, (o.z0 || 0) - 0.12), zt0 = isDoor ? o.h + 0.06 : (o.z0 || 0) + o.h + 0.1;
    const zt = view === "cut" ? Math.min(zt0, top) : zt0;
    if (zt - zb < 0.3) continue;
    const pw = Math.min(0.6, Math.max(0.22, W * 0.2));
    for (const [a0, a1] of [[span[0] - 0.04, span[0] - 0.04 + pw], [span[1] + 0.04 - pw, span[1] + 0.04]]) {
      const n = Math.max(3, Math.round((a1 - a0) / 0.07)), verts = [], faces = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n, t = t0 - out * (i % 2 ? 0.035 : 0);
        for (const z of [zb, zt]) verts.push(v ? [t, a, z] : [a, t, z]);
      }
      for (let i = 0; i < n; i++) { const b = i * 2; faces.push([b, b + 2, b + 3, b + 1]); }   // drawn double-sided
      parts.push({ kind: "poly", name: `Curtain_${o.id}`, group: "fittings", mat: "Curtain", verts, faces });
    }
  }

  // ---- sliding doors: two glazed panels in the wall, one in front of the other, closed ----
  for (const o of ops.filter((x) => x.type === "slider")) {
    const f = o.foot, h = o.h - 0.01, fr = 0.06, v = o.axis === "v";
    const span = v ? [f[1], f[3]] : [f[0], f[2]], th = v ? [f[0], f[2]] : [f[1], f[3]], mid = (span[0] + span[1]) / 2;
    const box = (a0, a1, t0, t1, z0, z1, mat) => add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat, min: v ? [t0, a0, z0] : [a0, t0, z0], max: v ? [t1, a1, z1] : [a1, t1, z1] });
    const tm = (th[0] + th[1]) / 2;
    for (const [a0, a1, t0, t1] of [[span[0], mid + 0.03, tm - 0.05, tm - 0.01], [mid - 0.03, span[1], tm + 0.01, tm + 0.05]]) {
      box(a0 + fr, a1 - fr, t0 + 0.012, t1 - 0.012, fr, h - fr, "Glass");
      for (const [b0, b1, z0, z1] of [[a0, a0 + fr, 0, h], [a1 - fr, a1, 0, h], [a0, a1, 0, fr], [a0, a1, h - fr, h]]) box(b0, b1, t0, t1, z0, z1, "Metal_Dark");
    }
    // the threshold: a little proud of the slab and of both wall faces, so none of its faces lies on theirs
    box(span[0] + 0.005, span[1] - 0.005, th[0] - 0.015, th[1] + 0.015, -0.02, 0.012, "Metal_Dark");
  }

  // ---- door leaves, open against the wall ----
  for (const o of ops.filter((x) => x.isDoor && x.type !== "slider")) {
    // a front door is shown shut in its opening (an open one showed a hole into the room and threw an odd shadow on
    // the step); doors inside the house stay open against the wall, so the rooms read through them
    // a front door is shown shut in its opening: a glazed door, a dark metal frame round tinted glass over a solid kick
    // panel (a solid dark slab read as a black hole), the room behind showing through; a wide one is a pair with a
    // meeting stile. Doors inside the house stay open against the wall, so the rooms read through them.
    if (o.type === "garage") {
      // a roll-up door: ribbed steel filling the opening, set a little back in it
      const f = o.foot, v = o.axis === "v", mid = v ? (f[0] + f[2]) / 2 : (f[1] + f[3]) / 2, a0 = v ? f[1] : f[0], a1 = v ? f[3] : f[2];
      add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat: "Metal_Corrugated", min: v ? [mid - 0.03, a0, 0] : [a0, mid - 0.03, 0], max: v ? [mid + 0.03, a1, o.h - 0.01] : [a1, mid + 0.03, o.h - 0.01] });
      continue;
    }
    if (o.type === "entry" || o.type === "shopfront") {
      const f = o.foot, v = o.axis === "v", span = v ? [f[1], f[3]] : [f[0], f[2]], mid = v ? (f[0] + f[2]) / 2 : (f[1] + f[3]) / 2, h = o.h - 0.01;
      const piece = (a0, a1, t, z0, z1, mat) => add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat, min: v ? [mid - t, a0, z0] : [a0, mid - t, z0], max: v ? [mid + t, a1, z1] : [a1, mid + t, z1] });
      const fr = 0.07, kick = 0.3, W = span[1] - span[0], pair = W >= 1.3;
      const leaves = pair ? [[span[0], (span[0] + span[1]) / 2], [(span[0] + span[1]) / 2, span[1]]] : [span];
      for (const [a0, a1] of leaves) {
        piece(a0 + fr, a1 - fr, 0.008, kick, h - fr, "Glass");
        piece(a0, a0 + fr, 0.025, 0, h, "Metal_Dark"); piece(a1 - fr, a1, 0.025, 0, h, "Metal_Dark");
        piece(a0, a1, 0.025, h - fr, h, "Metal_Dark"); piece(a0, a1, 0.025, 0, kick, "Metal_Dark");
        // a pull handle, a vertical bar near the meeting edge
        const hx = pair && a0 > span[0] ? a0 + fr + 0.06 : a1 - fr - 0.06;
        for (const t of [0.045, -0.045]) add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat: "Metal_Handle", min: v ? [mid + t - 0.01, hx - 0.012, 0.85] : [hx - 0.012, mid + t - 0.01, 0.85], max: v ? [mid + t + 0.01, hx + 0.012, 1.55] : [hx + 0.012, mid + t + 0.01, 1.55] });
      }
      continue;
    }
    for (const r of doorLeaves(o)) {
      if (o.type === "patio") {
        // glazed leaf: a white frame round a glass pane
        const fr = 0.07, z1 = o.h - 0.01, long = r[2] - r[0] > r[3] - r[1];
        add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat: "Glass", min: [r[0], r[1], fr], max: [r[2], r[3], z1 - fr] });
        const strips = long
          ? [[[r[0], r[1], 0], [r[0] + fr, r[3], z1]], [[r[2] - fr, r[1], 0], [r[2], r[3], z1]], [[r[0], r[1], 0], [r[2], r[3], fr]], [[r[0], r[1], z1 - fr], [r[2], r[3], z1]]]
          : [[[r[0], r[1], 0], [r[2], r[1] + fr, z1]], [[r[0], r[3] - fr, 0], [r[2], r[3], z1]], [[r[0], r[1], 0], [r[2], r[3], fr]], [[r[0], r[1], z1 - fr], [r[2], r[3], z1]]];
        for (const [mn, mx] of strips) add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat: "Frame_White", min: mn, max: mx });
      } else add({ kind: "box", name: `Door_${o.id}`, group: "doors", mat: "Door_White", min: [r[0], r[1], 0], max: [r[2], r[3], o.h - 0.01] });
    }
  }

  // ---- decks: boards running along the house, a fascia round the edge, posts down to the ground ----
  for (const dk of M.plan.decks || []) {
    const r = dk.rect, top = dk.top ?? -0.05, bt = 0.025, ground = -0.25;
    const along = (dk.boards || (r[2] - r[0] >= r[3] - r[1] ? "x" : "y")) === "x";
    const pitch = 0.15, n = Math.floor(((along ? r[3] - r[1] : r[2] - r[0]) - 0.02) / pitch);
    for (let i = 0; i < n; i++) {
      const a = (along ? r[1] : r[0]) + 0.01 + i * pitch, b = a + pitch - 0.006;
      add({ kind: "box", name: `Deck_${dk.id}`, group: "deck", mat: "Deck_Timber", clip: false, min: along ? [r[0], a, top - bt] : [a, r[1], top - bt], max: along ? [r[2], b, top] : [b, r[3], top] });
    }
    const fz = [top - bt - 0.15, top - bt];
    for (const [mn, mx] of [[[r[0], r[1] - 0.025], [r[2], r[1]]], [[r[0], r[3]], [r[2], r[3] + 0.025]], [[r[0] - 0.025, r[1] - 0.025], [r[0], r[3] + 0.025]], [[r[2], r[1] - 0.025], [r[2] + 0.025, r[3] + 0.025]]])
      add({ kind: "box", name: `Deck_${dk.id}`, group: "deck", mat: "Deck_Fascia", clip: false, min: [mn[0], mn[1], fz[0]], max: [mx[0], mx[1], fz[1]] });
    const nx = Math.max(2, Math.ceil((r[2] - r[0]) / 1.8) + 1), ny = Math.max(2, Math.ceil((r[3] - r[1]) / 1.8) + 1);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = r[0] + 0.06 + (i * (r[2] - r[0] - 0.12)) / (nx - 1), y = r[1] + 0.06 + (j * (r[3] - r[1] - 0.12)) / (ny - 1);
      add({ kind: "box", name: `Deck_${dk.id}`, group: "deck", mat: "Deck_Fascia", clip: false, min: [x - 0.045, y - 0.045, ground], max: [x + 0.045, y + 0.045, fz[0]] });
    }
  }

  // ---- fittings ----
  for (const fx of (M.plan.fixtures || []).filter((f) => !f.hide)) {
    const r = fx.rect, z0 = fx.z || 0, z1 = z0 + fx.h;
    const nm = `Fitting_${fx.id}`;
    if (fx.type === "stair") {
      // each step a solid block from the floor to its tread; risers and treads come from the stair rules
      const L = stairLayout(fx, S, S.use);
      for (const st of L.steps) add({ kind: "box", name: nm, group: "fittings", mat: "Stair_Oak", min: [st.rect[0], st.rect[1], 0], max: [st.rect[2], st.rect[3], st.z], clip: view === "cut" });
      if (L.landing) add({ kind: "box", name: nm, group: "fittings", mat: "Stair_Oak", min: [L.landing.rect[0], L.landing.rect[1], 0], max: [L.landing.rect[2], L.landing.rect[3], L.landing.z], clip: view === "cut" });
      continue;
    }
    if (fx.type === "bath") {
      const wl = 0.06;
      add({ kind: "box", name: nm, group: "fittings", mat: "Ceramic_White", min: [r[0], r[1], z0], max: [r[2], r[3], z0 + 0.15] });
      for (const [a, b] of [[[r[0], r[1]], [r[0] + wl, r[3]]], [[r[2] - wl, r[1]], [r[2], r[3]]], [[r[0], r[1]], [r[2], r[1] + wl]], [[r[0], r[3] - wl], [r[2], r[3]]]])
        add({ kind: "box", name: nm, group: "fittings", mat: "Ceramic_White", min: [a[0], a[1], z0], max: [b[0], b[1], z1] });
    } else if (fx.type === "counter") {
      add({ kind: "box", name: nm, group: "fittings", mat: "Cabinet_Grey", min: [r[0], r[1], 0.1], max: [r[2], r[3], z1 - 0.04] });
      add({ kind: "box", name: nm, group: "fittings", mat: "Worktop_Stone", min: [r[0] - 0.01, r[1] - 0.01, z1 - 0.04], max: [r[2] + 0.01, r[3] + 0.01, z1] });
      add({ kind: "box", name: nm, group: "fittings", mat: "Plinth_Dark", min: [r[0] + 0.05, r[1] + 0.05, 0], max: [r[2] - 0.05, r[3] - 0.05, 0.1] });
    } else if (fx.type === "cylinder") {
      const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
      parts.push({ kind: "cyl", name: nm, group: "fittings", mat: "Copper", c: [cx, cy, z0], r: Math.min(r[2] - r[0], r[3] - r[1]) / 2, h: view === "cut" ? Math.min(fx.h, top - z0) : fx.h });
    } else {
      const mat = { wc: "Ceramic_White", basin: "Ceramic_White", tall: "Cabinet_Grey", boiler: "Metal_White" }[fx.type] || "Ceramic_White";
      add({ kind: "box", name: nm, group: "fittings", mat, min: [r[0], r[1], z0], max: [r[2], r[3], z1] });
    }
  }

  // ---- furniture ----
  if (furnish) for (const it of M.furniture || []) {
    const cat = CATALOG[it.type];
    for (const p of cat.parts(it.w, it.d)) {
      if (p.kind === "box") {
        const [a, b] = rotRect(p.c[0] - p.s[0] / 2, p.c[1] - p.s[1] / 2, p.c[0] + p.s[0] / 2, p.c[1] + p.s[1] / 2, it.rot);
        const z = it.z || 0;
        parts.push({ kind: "box", name: `Furniture_${it.id}`, group: "furniture", mat: p.mat, min: [it.x + a[0], it.y + a[1], z + p.c[2] - p.s[2] / 2], max: [it.x + b[0], it.y + b[1], z + p.c[2] + p.s[2] / 2] });
      } else {
        const [cx, cy] = rot2(p.c[0], p.c[1], it.rot);
        parts.push({ kind: "cyl", name: `Furniture_${it.id}`, group: "furniture", mat: p.mat, c: [it.x + cx, it.y + cy, (it.z || 0) + p.c[2] - p.h / 2], r: p.r, h: p.h });
      }
    }
  }

  return parts;
}

/** The leaves of a door: one, or two meeting in the middle (leaves: 2). hc = hinge coordinate along the wall. */
export function leavesOf(o) {
  const W = o.width;
  if ((o.leaves || 1) >= 2) return [{ w: W / 2, hc: o.c - W / 2, fc: o.c, high: false }, { w: W / 2, hc: o.c + W / 2, fc: o.c, high: true }];
  const high = o.hinge === "high";
  return [{ w: W, hc: high ? o.c + W / 2 : o.c - W / 2, fc: high ? o.c - W / 2 : o.c + W / 2, high }];
}

/** Each leaf drawn open 90 degrees against its jamb, as a footprint rectangle. */
export function doorLeaves(o) {
  const f = o.foot, t = 0.04;
  const face = o.toSide > 0 ? (o.axis === "v" ? f[2] : f[3]) : (o.axis === "v" ? f[0] : f[1]);
  return leavesOf(o).map(({ w, hc, high }) => {
    const s0 = high ? hc - t : hc;
    return o.axis === "v"
      ? [Math.min(face, face + o.toSide * w), s0, Math.max(face, face + o.toSide * w), s0 + t]
      : [s0, Math.min(face, face + o.toSide * w), s0 + t, Math.max(face, face + o.toSide * w)];
  });
}

function roofParts(rf, S, holes = []) {
  const parts = [];
  for (const [k, pc] of rf.pieces.entries()) {
    for (const [fi, face] of pc.faces.entries()) {
      // overlapping roof pieces share slope planes; lift each later piece 4 mm so one surface always wins (no z-fighting)
      const topPts = face.map((i) => [pc.verts[i][0], pc.verts[i][1], pc.verts[i][2] + k * 0.004]);
      parts.push({ kind: "poly", name: `Roof_${k}_${fi}`, group: "roof", mat: "Roof_Tile", level: rf.level, ...slab(topPts, pc.thick) });
    }
    for (const [gi, gb] of pc.gables.entries()) parts.push({ kind: "poly", name: `Gable_${k}_${gi}`, group: "roof", mat: "Wall_Render", level: rf.level, ...gb });
  }
  // a stair from the top floor comes up through a hole in a flat roof
  // each wing's roof is grown by the overhang, so neighbouring wings overlap: cut each by the ones before it, so no
  // two membrane tops lie in the same plane (they flicker)
  for (const [i, r] of rf.flat.entries()) for (const q of subtractRects(r, [...holes, ...rf.flat.slice(0, i)])) parts.push({ kind: "box", name: "Roof_flat", group: "roof", mat: "Roof_Membrane", level: rf.level, min: [q[0], q[1], rf.z0], max: [q[2], q[3], rf.z0 + 0.3] });
  return parts;
}

/** Stairs on the top floor lead up onto the roof: their footprints are holes in a flat roof and its deck. */
export function roofStairHoles(M) {
  const top = (M.levels || [M]).at(-1);
  return (top.plan.fixtures || []).filter((f) => f.type === "stair" && !f.hide).map((f) => [...f.rect]);
}

function uniq(a) { return [...new Set(a.map((v) => Math.round(v * 10000) / 10000))].sort((p, q) => p - q); }

/** Merge grid cells with the same key into rectangles: runs along x, then stack runs with equal extents. */
function mergeGrid(grid, xs, ys) {
  const runs = [];
  for (let j = 0; j < ys.length - 1; j++) {
    let i = 0;
    while (i < xs.length - 1) {
      const k = grid[i][j];
      if (!k) { i++; continue; }
      let e = i;
      while (e + 1 < xs.length - 1 && grid[e + 1][j] === k) e++;
      runs.push({ key: k, i0: i, i1: e + 1, j0: j, j1: j + 1 });
      i = e + 1;
    }
  }
  // stack runs upward when they have the same key and the same x extent
  const open = [];
  const done = [];
  for (const r of runs) {
    const prev = open.find((o) => o.key === r.key && o.i0 === r.i0 && o.i1 === r.i1 && o.j1 === r.j0);
    if (prev) prev.j1 = r.j1; else open.push({ ...r });
  }
  for (const o of open) done.push({ key: o.key, x0: xs[o.i0], x1: xs[o.i1], y0: ys[o.j0], y1: ys[o.j1] });
  return done;
}

const rot2 = (x, y, deg) => {
  const q = ((deg % 360) + 360) % 360;
  return q === 0 ? [x, y] : q === 90 ? [-y, x] : q === 180 ? [-x, -y] : [y, -x];
};
function rotRect(x0, y0, x1, y1, deg) {
  const a = rot2(x0, y0, deg), b = rot2(x1, y1, deg);
  return [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]];
}

/** A roof slope as a closed slab: its top face and the same face dropped by the roof thickness. */
function slab(topPts, thick) {
  const n = topPts.length;
  const verts = [...topPts, ...topPts.map(([x, y, z]) => [x, y, z - thick])];
  const faces = [topPts.map((_, i) => i), topPts.map((_, i) => n + (n - 1 - i))];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([j, i, n + i, n + j]); }
  return { verts, faces };
}
