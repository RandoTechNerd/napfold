// Furniture: a small catalog of real-size pieces built from simple blocks, and a placer that puts a sensible
// set in each room against a wall, clear of doors, fittings and (for tall pieces) windows.
//
// Item frame: width along local x (centred), depth along local y with the BACK at y = -d/2 and the FRONT at
// +d/2, z up from the floor. rot (degrees) turns the item so its front faces into the room:
// 0 = faces +y (back on the bottom wall), 180 = faces -y, 90 = faces -x, 270 = faces +x.
// Sizes in metres. `mat` names become material names in the GLB, so they survive into Blender.

const B = (cx, cy, cz, sx, sy, sz, mat) => ({ kind: "box", c: [cx, cy, cz], s: [sx, sy, sz], mat });
const C = (cx, cy, cz, r, h, mat) => ({ kind: "cyl", c: [cx, cy, cz], r, h, mat });

export const CATALOG = {
  bed_double: { name: "Double bed", w: 1.5, d: 2.05, h: 1.0, clear: 0.6, sides: 0.55, parts: (w, d) => [
    B(0, 0, 0.15, w, d, 0.3, "Wood_Oak"),
    B(0, 0.05, 0.42, w - 0.06, d - 0.16, 0.24, "Fabric_Mattress"),
    B(0, -d / 2 + 0.04, 0.5, w, 0.08, 1.0, "Fabric_Headboard"),
    B(-w / 4, -d / 2 + 0.3, 0.6, w / 2 - 0.12, 0.35, 0.12, "Fabric_Linen"),
    B(w / 4, -d / 2 + 0.3, 0.6, w / 2 - 0.12, 0.35, 0.12, "Fabric_Linen"),
    B(0, 0.25, 0.56, w - 0.02, d * 0.62, 0.05, "Fabric_Throw"),
  ] },
  bed_single: { name: "Single bed", w: 0.95, d: 2.05, h: 0.9, clear: 0.6, sides: 0, parts: (w, d) => [
    B(0, 0, 0.15, w, d, 0.3, "Wood_Oak"),
    B(0, 0.05, 0.42, w - 0.06, d - 0.16, 0.24, "Fabric_Mattress"),
    B(0, -d / 2 + 0.04, 0.45, w, 0.08, 0.9, "Fabric_Headboard"),
    B(0, -d / 2 + 0.3, 0.6, w - 0.24, 0.35, 0.12, "Fabric_Linen"),
    B(0, 0.25, 0.56, w - 0.02, d * 0.62, 0.05, "Fabric_Throw"),
  ] },
  nightstand: { name: "Bedside table", w: 0.45, d: 0.4, h: 0.55, clear: 0, parts: (w, d) => [
    B(0, 0, 0.275, w, d, 0.55, "Wood_Oak"), C(0.08, 0, 0.55 + 0.16, 0.08, 0.32, "Lamp_Shade"),
  ] },
  wardrobe: { name: "Wardrobe", w: 1.0, d: 0.6, h: 2.0, clear: 0.7, tall: true, parts: (w, d) => [
    B(0, 0, 1.0, w, d, 2.0, "Wood_White"), B(0, d / 2 + 0.005, 1.05, 0.01, 0.01, 1.7, "Metal_Handle"),
  ] },
  desk: { name: "Desk + chair", w: 1.1, d: 0.55, h: 0.75, clear: 0.7, parts: (w, d) => [
    B(0, 0, 0.73, w, d, 0.04, "Wood_Oak"), B(-w / 2 + 0.03, 0, 0.36, 0.04, d - 0.04, 0.71, "Wood_Oak"), B(w / 2 - 0.03, 0, 0.36, 0.04, d - 0.04, 0.71, "Wood_Oak"),
    B(0, d / 2 + 0.25, 0.46, 0.45, 0.45, 0.06, "Fabric_Sofa"), B(0, d / 2 + 0.46, 0.75, 0.45, 0.05, 0.55, "Fabric_Sofa"), C(0, d / 2 + 0.25, 0.22, 0.03, 0.44, "Metal_Handle"),
  ] },
  sofa: { name: "Sofa", w: 2.1, d: 0.92, h: 0.85, clear: 0.45, parts: (w, d) => [
    B(0, 0.05, 0.2, w, d - 0.1, 0.4, "Fabric_Sofa"),
    B(0, -d / 2 + 0.11, 0.55, w, 0.22, 0.6, "Fabric_Sofa"),
    B(-w / 2 + 0.1, 0.05, 0.32, 0.2, d - 0.1, 0.64, "Fabric_Sofa"), B(w / 2 - 0.1, 0.05, 0.32, 0.2, d - 0.1, 0.64, "Fabric_Sofa"),
    B(-w / 4 + 0.05, 0.1, 0.47, w / 2 - 0.25, d - 0.36, 0.14, "Fabric_Cushion"), B(w / 4 - 0.05, 0.1, 0.47, w / 2 - 0.25, d - 0.36, 0.14, "Fabric_Cushion"),
  ] },
  armchair: { name: "Armchair", w: 0.85, d: 0.85, h: 0.85, clear: 0.4, parts: (w, d) => [
    B(0, 0.05, 0.2, w, d - 0.1, 0.4, "Fabric_Sofa"), B(0, -d / 2 + 0.1, 0.55, w, 0.2, 0.6, "Fabric_Sofa"),
    B(-w / 2 + 0.08, 0.05, 0.32, 0.16, d - 0.1, 0.64, "Fabric_Sofa"), B(w / 2 - 0.08, 0.05, 0.32, 0.16, d - 0.1, 0.64, "Fabric_Sofa"),
  ] },
  tv_unit: { name: "TV unit + TV", w: 1.6, d: 0.42, h: 1.2, clear: 0, parts: (w, d) => [
    B(0, 0, 0.25, w, d, 0.5, "Wood_Walnut"), B(0, -0.02, 0.85, 1.25, 0.05, 0.72, "Screen_Black"), B(0, 0.02, 0.55, 0.3, 0.2, 0.04, "Screen_Black"),
  ] },
  coffee_table: { name: "Coffee table", w: 1.1, d: 0.55, h: 0.42, clear: 0, parts: (w, d) => [
    B(0, 0, 0.4, w, d, 0.04, "Wood_Walnut"), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => B(sx * (w / 2 - 0.05), sy * (d / 2 - 0.05), 0.19, 0.04, 0.04, 0.38, "Wood_Walnut")),
  ] },
  rug: { name: "Rug", w: 2.0, d: 1.4, h: 0.01, clear: 0, flat: true, parts: (w, d) => [B(0, 0, 0.012, w, d, 0.008, "Fabric_Rug")] },
  dining: { name: "Dining table + 4 chairs", w: 1.4, d: 0.85, h: 0.76, clear: 0, free: true, around: 0.6, parts: (w, d) => [
    B(0, 0, 0.74, w, d, 0.04, "Wood_Oak"), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => B(sx * (w / 2 - 0.06), sy * (d / 2 - 0.06), 0.36, 0.05, 0.05, 0.72, "Wood_Oak")),
    ...[[-0.35, -1], [0.35, -1], [-0.35, 1], [0.35, 1]].flatMap(([x, sy]) => [
      B(x, sy * (d / 2 + 0.2), 0.45, 0.42, 0.42, 0.04, "Wood_Oak"), B(x, sy * (d / 2 + 0.39), 0.68, 0.42, 0.04, 0.46, "Wood_Oak"),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([lx, ly]) => B(x + lx * 0.18, sy * (d / 2 + 0.2) + ly * 0.18, 0.22, 0.03, 0.03, 0.44, "Wood_Oak")),
    ]),
  ] },
  console: { name: "Hall console", w: 0.9, d: 0.3, h: 0.8, clear: 0, parts: (w, d) => [
    B(0, 0, 0.78, w, d, 0.04, "Wood_Walnut"), B(-w / 2 + 0.03, 0, 0.38, 0.04, d, 0.76, "Wood_Walnut"), B(w / 2 - 0.03, 0, 0.38, 0.04, d, 0.76, "Wood_Walnut"),
  ] },
  outdoor_set: { name: "Garden table + 4 chairs", w: 1.0, d: 1.0, h: 0.74, clear: 0, free: true, around: 0.55, parts: (w) => [
    C(0, 0, 0.72, w / 2, 0.04, "Wood_Teak"), C(0, 0, 0.36, 0.04, 0.68, "Metal_Handle"),
    ...[[0, -1], [0, 1], [-1, 0], [1, 0]].flatMap(([sx, sy]) => {
      const cx = sx * (w / 2 + 0.22), cy = sy * (w / 2 + 0.22), back = [sx * 0.2, sy * 0.2];
      return [B(cx, cy, 0.44, 0.44, 0.44, 0.04, "Wood_Teak"),
        B(cx + back[0], cy + back[1], 0.66, sx ? 0.04 : 0.44, sy ? 0.04 : 0.44, 0.4, "Wood_Teak"),
        ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([lx, ly]) => B(cx + lx * 0.19, cy + ly * 0.19, 0.21, 0.035, 0.035, 0.42, "Wood_Teak"))];
    }),
  ] },
  plant: { name: "Plant", w: 0.4, d: 0.4, h: 1.1, clear: 0, parts: () => [C(0, 0, 0.2, 0.17, 0.4, "Ceramic_Pot"), C(0, 0, 0.75, 0.22, 0.7, "Plant_Leaves")] },
};

/** Which room gets what, decided by the room's use (from `use`, else guessed from its name) and size. */
export function roomUse(rm) {
  if (rm.use) return rm.use;
  const n = (rm.name || rm.id).toLowerCase();
  if (/bed/.test(n)) return "bedroom";
  if (/bath|shower|wc|toilet/.test(n)) return "bath";
  if (/hall|landing|corridor|entry/.test(n)) return "hall";
  if (/study|office/.test(n)) return "study";
  if (/cupboard|closet|store|utility/.test(n)) return "storage";
  if (/kitchen/.test(n) && !/reception|living|lounge|dining/.test(n)) return "kitchen";
  if (/reception|living|lounge|family|sitting|dining/.test(n)) return "living";
  return "other";
}

function wishList(rm) {
  const use = roomUse(rm);
  const box = rm.box, minDim = Math.min(box[2] - box[0], box[3] - box[1]);
  if (use === "bedroom") {
    const double = minDim >= 2.3 && rm.area >= 8;
    return [double ? "bed_double" : "bed_single", "nightstand", double ? "nightstand" : null, "wardrobe", rm.area >= 12 ? "desk" : null, "plant"].filter(Boolean);
  }
  if (use === "living") return ["sofa", "tv_unit", "coffee_table", "rug", "armchair", rm.area >= 22 ? "dining" : null, "plant"].filter(Boolean);
  if (use === "hall") return ["console"];
  if (use === "study") return ["desk", "armchair", "plant"];
  return [];
}

const overlap = (a, b, pad = 0) => a[0] < b[2] - pad && a[2] > b[0] + pad && a[1] < b[3] - pad && a[3] > b[1] + pad;

/**
 * Place furniture. M = resolved model (rooms, openings, plan fixtures). swingBox(o) gives a door's swing square.
 * Returns [{ id, type, name, room, x, y, rot, w, d, h, foot:[x0,y0,x1,y1] }].
 */
export function placeFurniture(M, swingBox) {
  const out = [];
  const fixtures = (M.plan.fixtures || []).filter((f) => !f.hide);
  const doorBoxes = M.openings.filter((o) => o.isDoor).map((o) => grow(swingBox(o), 0.05));
  // keep a walkway in front of every door opening, on both sides
  const doorways = M.openings.filter((o) => o.isDoor && o.type !== "cupboard").map((o) => {
    const f = o.foot; return o.axis === "v" ? [f[0] - 0.8, f[1] - 0.05, f[2] + 0.8, f[3] + 0.05] : [f[0] - 0.05, f[1] - 0.8, f[2] + 0.05, f[3] + 0.8];
  });
  // things placed by hand (M.propBoxes) are never stood on. A room with three or more of them has been dressed by
  // hand, so it gets no automatic furniture at all; with fewer, the automatic pieces find room round them.
  const props = (M.propBoxes || []).map((b) => grow(b, 0.05));
  const within = (b, rm) => { const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return rm.rects.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]); };
  for (const rm of M.rooms) {
    const wants = wishList(rm);
    if (!wants.length) continue;
    if (props.filter((b) => within(b, rm)).length >= 3) continue;
    const rects = [...rm.rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
    const blocked = [
      ...fixtures.map((f) => grow(f.rect, f.type === "counter" || f.type === "tall" ? 0.0 : 0)),
      ...fixtures.filter((f) => f.type === "counter").map((f) => frontZone(f.rect, rm, 1.0)),
      ...doorBoxes, ...doorways,
      ...(M.voids || []).map((v) => grow(v, 0.1)),   // never furnish the hole over the stairs
      ...props,
    ];
    blocked.solid = props;   // also kept out of the clear space in front of a wardrobe, a desk, a bed
    const windows = M.openings.filter((o) => !o.isDoor);
    let anchor = null; // the sofa or bed, for pieces placed relative to it
    for (const type of wants) {
      const it = CATALOG[type];
      let spot = null;
      if (type === "nightstand" && anchor) spot = besideAnchor(anchor, it, rm, blocked, out, rects);
      else if (type === "coffee_table" && anchor) spot = inFrontOf(anchor, it, 0.45, rm, blocked, out, rects);
      else if (type === "rug" && anchor) spot = inFrontOf(anchor, it, 0.1, rm, [], [], rects, true);
      else if (type === "tv_unit" && anchor) spot = facing(anchor, it, rm, blocked, out, rects, windows) || againstWall(it, rm, rects, blocked, out, windows, "center");
      else if (it.free) spot = freeStanding(it, rm, rects, blocked, out);
      else {
        spot = againstWall(it, rm, rects, blocked, out, windows, type.startsWith("bed") || type === "sofa" ? "center" : "corner");
        if (!spot && it.sides) spot = againstWall({ ...it, sides: 0 }, rm, rects, blocked, out, windows, "corner");
      }
      if (!spot) continue;
      const placed = { id: `${rm.id}-${type}-${out.length}`, type, name: it.name, room: rm.id, ...spot, w: it.w, d: it.d, h: it.h };
      out.push(placed);
      if (type.startsWith("bed") || type === "sofa") anchor = placed;
    }
  }
  // a table and chairs in the middle of each deck, standing on the boards
  for (const dk of M.plan.decks || []) {
    const it = CATALOG.outdoor_set, r = dk.rect;
    const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2;
    if (r[2] - r[0] < it.w + 2 * it.around || r[3] - r[1] < it.d + 2 * it.around) continue;
    out.push({ id: `${dk.id}-outdoor_set-${out.length}`, type: "outdoor_set", name: it.name, room: dk.id, x, y, rot: 0, w: it.w, d: it.d, h: it.h, z: dk.top ?? -0.05, foot: footOf(x, y, 0, it.w, it.d) });
  }
  return out;
}

function grow(r, d) { return [r[0] - d, r[1] - d, r[2] + d, r[3] + d]; }

function footOf(x, y, rot, w, d) {
  const q = ((rot % 360) + 360) % 360;
  const [hw, hd] = q === 90 || q === 270 ? [d / 2, w / 2] : [w / 2, d / 2];
  return [x - hw, y - hd, x + hw, y + hd];
}
const facingVec = (rot) => ({ 0: [0, 1], 180: [0, -1], 90: [-1, 0], 270: [1, 0] })[((rot % 360) + 360) % 360];

function frontZone(r, rm, depth) {
  // the strip in front of a counter: whichever long side faces into the room
  const w = r[2] - r[0], d = r[3] - r[1];
  const box = rm.box;
  if (w < d) return r[0] - box[0] > box[2] - r[2] ? [r[0] - depth, r[1], r[0], r[3]] : [r[2], r[1], r[2] + depth, r[3]];
  return r[1] - box[1] > box[3] - r[3] ? [r[0], r[1] - depth, r[2], r[1]] : [r[0], r[3], r[2], r[3] + depth];
}

const insideRects = (f, rects) => {
  // the footprint must sit inside the union of the room's rects: check its corners and centre
  const pts = [[f[0] + 0.01, f[1] + 0.01], [f[2] - 0.01, f[1] + 0.01], [f[2] - 0.01, f[3] - 0.01], [f[0] + 0.01, f[3] - 0.01], [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2]];
  return pts.every(([x, y]) => rects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]));
};
const isWallEdge = (rm, axis, c, a, b) => rm.edges.some((e) => e.axis === axis && Math.abs(e.c - c) < 0.01 && e.a <= a + 0.01 && e.b >= b - 0.01);

function fits(f, clearZone, rm, rects, blocked, out, flat) {
  if (!insideRects(f, rects)) return false;
  if (!flat && blocked.some((b) => overlap(f, b, 0.001))) return false;
  if (!flat && out.some((p) => !CATALOG[p.type].flat && overlap(f, p.foot, 0.001))) return false;
  // the space kept clear in front of an earlier piece (a desk's chair, a wardrobe's doors) stays clear
  if (!flat && out.some((p) => p.keep && overlap(f, p.keep, 0.02))) return false;
  if (clearZone) {
    if (!insideRects(clearZone, rects)) return false;
    if (out.some((p) => !CATALOG[p.type].flat && overlap(clearZone, p.foot, 0.02))) return false;
    if ((blocked.solid || []).some((b) => overlap(clearZone, b, 0.02))) return false;
  }
  return true;
}

function againstWall(it, rm, rects, blocked, out, windows, prefer) {
  const cands = [];
  for (const r of rects) {
    const sides = [
      { rot: 0, axis: "h", c: r[1], lo: r[0], hi: r[2] },
      { rot: 180, axis: "h", c: r[3], lo: r[0], hi: r[2] },
      { rot: 270, axis: "v", c: r[0], lo: r[1], hi: r[3] },
      { rot: 90, axis: "v", c: r[2], lo: r[1], hi: r[3] },
    ];
    for (const s of sides) {
      const across = it.w, deep = it.d;
      for (let p = s.lo + across / 2; p <= s.hi - across / 2 + 1e-9; p += 0.05) {
        const inward = s.rot === 0 || s.rot === 270 ? 1 : -1;
        const centreOff = s.c + inward * deep / 2;
        const [x, y] = s.axis === "h" ? [p, centreOff] : [centreOff, p];
        const f = footOf(x, y, s.rot, it.w, it.d);
        if (!isWallEdge(rm, s.axis, s.c, p - across / 2, p + across / 2)) continue;
        if (it.tall && windows.some((o) => o.axis === s.axis && Math.abs((o.axis === "h" ? (o.foot[1] + o.foot[3]) / 2 : (o.foot[0] + o.foot[2]) / 2) - s.c) < 0.4 && o.c + o.width / 2 > p - across / 2 && o.c - o.width / 2 < p + across / 2)) continue;
        const v = facingVec(s.rot);
        const sideW = it.sides || 0;
        const cz = it.clear ? (s.axis === "h"
          ? [p - across / 2 - sideW, Math.min(centreOff + v[1] * deep / 2, centreOff + v[1] * (deep / 2 + it.clear)), p + across / 2 + sideW, Math.max(centreOff + v[1] * deep / 2, centreOff + v[1] * (deep / 2 + it.clear))]
          : [Math.min(centreOff + v[0] * deep / 2, centreOff + v[0] * (deep / 2 + it.clear)), p - across / 2 - sideW, Math.max(centreOff + v[0] * deep / 2, centreOff + v[0] * (deep / 2 + it.clear)), p + across / 2 + sideW]) : null;
        if (!fits(f, cz, rm, rects, blocked, out)) continue;
        const mid = (s.lo + s.hi) / 2;
        const score = prefer === "center" ? Math.abs(p - mid) - (s.hi - s.lo) * 0.3 : Math.min(p - across / 2 - s.lo, s.hi - p - across / 2);
        cands.push({ x, y, rot: s.rot, foot: f, score, wall: s, along: p, ...(cz ? { keep: cz } : {}) });
      }
    }
  }
  cands.sort((a, b) => a.score - b.score);
  return cands[0] || null;
}

function besideAnchor(anchor, it, rm, blocked, out, rects) {
  const v = facingVec(anchor.rot), side = [v[1], -v[0]];
  for (const sgn of [1, -1]) {
    const off = anchor.w / 2 + 0.05 + it.w / 2;
    const back = -anchor.d / 2 + it.d / 2;
    const x = anchor.x + side[0] * sgn * off + v[0] * back, y = anchor.y + side[1] * sgn * off + v[1] * back;
    const f = footOf(x, y, anchor.rot, it.w, it.d);
    if (fits(f, null, rm, rects, blocked, out)) return { x, y, rot: anchor.rot, foot: f };
  }
  return null;
}

function inFrontOf(anchor, it, gap, rm, blocked, out, rects, flat = false) {
  const v = facingVec(anchor.rot);
  const dist = anchor.d / 2 + gap + it.d / 2;
  const x = anchor.x + v[0] * dist, y = anchor.y + v[1] * dist;
  const f = footOf(x, y, anchor.rot, it.w, it.d);
  return fits(f, null, rm, rects, blocked, flat ? [] : out, flat) ? { x, y, rot: anchor.rot, foot: f } : null;
}

function facing(anchor, it, rm, blocked, out, rects, windows) {
  // the TV goes on the wall the sofa looks at: walk along the line of sight to that wall, then slide sideways
  const v = facingVec(anchor.rot), side = [v[1], -v[0]];
  const rot = (anchor.rot + 180) % 360;
  let wallDist = null;
  for (let dist = anchor.d / 2 + 1.2; dist <= 8; dist += 0.02) {
    const bx = anchor.x + v[0] * (dist + it.d / 2 + 0.03), by = anchor.y + v[1] * (dist + it.d / 2 + 0.03);
    if (!rects.some((r) => bx > r[0] && bx < r[2] && by > r[1] && by < r[3])) { wallDist = dist; break; }
  }
  if (wallDist == null || wallDist < anchor.d / 2 + 1.8) return null;
  for (const off of [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.75, -0.75, 1.0, -1.0]) {
    const x = anchor.x + v[0] * wallDist + side[0] * off, y = anchor.y + v[1] * wallDist + side[1] * off;
    const f = footOf(x, y, rot, it.w, it.d);
    if (fits(f, null, rm, rects, blocked, out)) return { x, y, rot, foot: f };
  }
  return null;
}

function freeStanding(it, rm, rects, blocked, out) {
  let best = null;
  for (const r of rects) {
    const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
    for (const rot of [0, 90]) {
      for (let dx = -1.5; dx <= 1.5; dx += 0.1) for (let dy = -1.5; dy <= 1.5; dy += 0.1) {
        const x = cx + dx, y = cy + dy;
        const f = footOf(x, y, rot, it.w, it.d);
        const reach = grow(f, it.around || 0);
        if (!fits(reach, null, rm, rects, blocked, out)) continue;
        const score = dx * dx + dy * dy;
        if (!best || score < best.score) best = { x, y, rot, foot: f, score };
      }
    }
    if (best) return best;
  }
  return best;
}
