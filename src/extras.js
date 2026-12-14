import { toRects } from "./site.js";
// The things that make a building more than a box, as scene parts (same list as walls and floors, so they reach
// the viewer, the GLB for Blender and BREPcode): balconies with glass rails, corrugated metal awnings with sign
// boards, a rooftop terrace, and the site round it (pavement, curb, street trees, a ramp down to a garage).
//
// plan.extras = {
//   balconies: [{ level, side: "bottom"|"top"|"left"|"right", at, width, depth }],
//   awnings:   [{ side, at, width, depth, z, sign }],          z = height of the awning's wall edge above the floor
//   roof:      { rail: true | "deck", deck: [x0,y0,x1,y1], items: [{ type: "pavilion"|"turf"|"planter"|"lift"|"solar", rect }, { type: "umbrella"|"grill"|"firepit"|"hvac", at: [x, y] }] },
//   site:      { paving: 3, curb: true, trees: [[x, y]], ramp: { side, at, width, length, depth } }
// }
// Sides are the faces of the outside walls; `at` runs along that face in plan metres.

import { stairLayout } from "./stairs.js";
import { heightFn } from "./terrain.js";
import { outlineSegments } from "./roof.js";

const GROUND = -0.25;
/** A pavement ring only where the plan asks for one (a city building); a house with a garden has none. */
const pavingOf = (S) => S.paving ?? (S.ramp ? 3 : 0);

/** Where a side's outside face is, which way is out, and which axis runs along it. */
function face(o, side) {
  return {
    bottom: { c: o[1], out: -1, along: "x" }, top: { c: o[3], out: 1, along: "x" },
    left: { c: o[0], out: -1, along: "y" }, right: { c: o[2], out: 1, along: "y" },
  }[side] || { c: o[1], out: -1, along: "x" };
}
/** A plan rectangle against a side: along [a0, a1], from d0 to d1 metres out from the face. */
function against(o, side, a0, a1, d0, d1) {
  const f = face(o, side), p0 = f.c + f.out * d0, p1 = f.c + f.out * d1;
  return f.along === "x" ? [a0, Math.min(p0, p1), a1, Math.max(p0, p1)] : [Math.min(p0, p1), a0, Math.max(p0, p1), a1];
}
const box = (name, group, mat, r, z0, z1) => ({ kind: "box", name, group, mat, min: [r[0], r[1], z0], max: [r[2], r[3], z1] });
const cyl = (name, group, mat, x, y, z, r, h) => ({ kind: "cyl", name, group, mat, c: [x, y, z], r, h });

/** A sloped sheet: rect along a side, its wall edge at zIn and its outer edge at zOut. */
function slopedSheet(o, side, a0, a1, d0, d1, zIn, zOut, thick) {
  const f = face(o, side), P = (a, d, z) => (f.along === "x" ? [a, f.c + f.out * d, z] : [f.c + f.out * d, a, z]);
  const zAt = (d) => zIn + ((zOut - zIn) * (d - d0)) / (d1 - d0);
  const top = [P(a0, d0, zAt(d0)), P(a1, d0, zAt(d0)), P(a1, d1, zAt(d1)), P(a0, d1, zAt(d1))];
  const verts = [...top, ...top.map(([x, y, z]) => [x, y, z - thick])];
  return { verts, faces: [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]] };
}

/** Where a blade sign can stand on a wall: the nearest point to `want` where nothing that sticks out of that wall
 *  between heights z0 and z1 is in its way (balconies, awnings, the cut corner) and, if any such point is free of
 *  them too, where it covers no window or door. Searched outwards in 10 cm steps along the wall. */
function clearSpot(M, X, o, side, want, levelZ, z0, z1, out) {
  const along = side === "bottom" || side === "top", lo = (along ? o[0] : o[1]) + 0.4, hi = (along ? o[2] : o[3]) - 0.4;
  const hard = [], soft = [];
  // balconies on that wall whose slab or rail is within the sign's height
  for (const b of X.balconies || []) if (!b.rect && b.side === side && (levelZ(b.level) + 1.1 > z0 && levelZ(b.level) - 0.25 < z1) && (b.depth ?? 1.3) > 0) hard.push([b.at - b.width / 2 - 0.35, b.at + b.width / 2 + 0.35]);
  // awnings over the ground floor, if the sign comes down that far
  for (const a of X.awnings || []) if (a.side === side && levelZ(0) + (a.z ?? 2.9) + 0.5 > z0) hard.push([a.at - a.width / 2 - 0.2, a.at + a.width / 2 + 0.2]);
  // a diagonal corner cut takes the end of the wall
  for (const c of X.chamfer || []) {
    const right = /right/.test(c.corner), bottom = /bottom/.test(c.corner);
    if ((side === "bottom" && bottom) || (side === "top" && !bottom)) hard.push(right ? [o[2] - c.a - 0.6, o[2]] : [o[0], o[0] + c.a + 0.6]);
    if ((side === "left" && !right) || (side === "right" && right)) hard.push(bottom ? [o[1], o[1] + c.b + 0.6] : [o[3] - c.b - 0.6, o[3]]);
  }
  // windows and doors on the floors the sign passes: best not covered, but a sign may stand over a pier between them
  [M.plan, ...(M.plan.levels || [])].forEach((L, i) => { const z = levelZ(i); if (z + 2.6 < z0 || z > z1) return;
    for (const op of L.openings || []) if (op.side === side) soft.push([op.at - (op.width || 1) / 2 - 0.15, op.at + (op.width || 1) / 2 + 0.15]); });
  const free = (x, list) => x >= lo && x <= hi && !list.some(([a, b]) => x > a && x < b);
  for (const list of [[...hard, ...soft], hard]) for (let d = 0; d <= hi - lo; d += 0.1) for (const x of [want + d, want - d]) if (free(x, list)) return Math.round(x * 100) / 100;
  return want;
}

/** Glass rail panels with a metal top rail along a list of plan segments [[x0,y0],[x1,y1]]. */
function rail(parts, name, segs, z0, h = 1.05) {
  for (const [[x0, y0], [x1, y1]] of segs) {
    const hz = Math.abs(y1 - y0) < 1e-6, t = 0.012;
    const r = hz ? [Math.min(x0, x1), y0 - t, Math.max(x0, x1), y0 + t] : [x0 - t, Math.min(y0, y1), x0 + t, Math.max(y0, y1)];
    parts.push(box(name, "extras", "Rail_Glass", r, z0 + 0.06, z0 + h - 0.04));
    const tr = hz ? [r[0], y0 - 0.025, r[2], y0 + 0.025] : [x0 - 0.025, r[1], x0 + 0.025, r[3]];
    parts.push(box(name, "extras", "Metal_Dark", tr, z0 + h - 0.04, z0 + h));
    parts.push(box(name, "extras", "Metal_Dark", tr, z0, z0 + 0.06));
  }
}

/**
 * Parts for the extras on the floors being shown. levelZ(i) = floor height of level i; show(i) = is it shown;
 * roofZ = top of the roof (null when the roof is off); groundOnly = the site and pavement only.
 */
export function extrasParts(M, { levelZ, show, roofZ = null }) {
  const X = M.plan.extras || {}, o = M.outer, parts = [];

  for (const [k, b] of (X.balconies || []).entries()) {
    if (!show(b.level)) continue;
    if (b.rect) {
      // a balcony in a cut corner or a recess: the slab fills the rect, glass rails along its open sides
      const z = levelZ(b.level), r = b.rect, nm = `Balcony_${k}`;
      parts.push(box(nm, "extras", "Concrete", r, z - 0.2, z - 0.02));
      parts.push(box(nm, "extras", X.balconyDeck || "Deck_Timber", [r[0] + 0.04, r[1] + 0.04, r[2] - 0.04, r[3] - 0.04], z - 0.02, z + 0.01));
      const e = 0.02, segs = { bottom: [[r[0] + e, r[1] + e], [r[2] - e, r[1] + e]], top: [[r[0] + e, r[3] - e], [r[2] - e, r[3] - e]], left: [[r[0] + e, r[1] + e], [r[0] + e, r[3] - e]], right: [[r[2] - e, r[1] + e], [r[2] - e, r[3] - e]] };
      rail(parts, nm, (b.rails || ["bottom", "right"]).map((sd) => segs[sd]).filter(Boolean), z + 0.01);
      continue;
    }
    const z = levelZ(b.level), d = b.depth ?? 1.3, a0 = b.at - b.width / 2, a1 = b.at + b.width / 2, nm = `Balcony_${k}`;
    parts.push(box(nm, "extras", "Concrete", against(o, b.side, a0, a1, 0, d), z - 0.2, z - 0.02));
    // the decking: one surface, its boards drawn by the timber texture (separate boards with real gaps showed as a dot
    // pattern under ambient occlusion)
    parts.push(box(nm, "extras", X.balconyDeck || "Deck_Timber", against(o, b.side, a0 + 0.04, a1 - 0.04, 0.02, d - 0.04), z - 0.02, z + 0.01));
    const c = against(o, b.side, a0 + 0.02, a1 - 0.02, 0, d - 0.02), f = face(o, b.side);
    const outer = f.along === "x" ? (f.out < 0 ? c[1] : c[3]) : (f.out < 0 ? c[0] : c[2]);
    const segs = f.along === "x"
      ? [[[c[0], outer], [c[2], outer]], [[c[0], c[1]], [c[0], c[3]]], [[c[2], c[1]], [c[2], c[3]]]]
      : [[[outer, c[1]], [outer, c[3]]], [[c[0], c[1]], [c[2], c[1]]], [[c[0], c[3]], [c[2], c[3]]]];
    rail(parts, nm, segs, z + 0.01);
  }

  if (show(0)) for (const [k, a] of (X.awnings || []).entries()) {
    const z = levelZ(0) + (a.z ?? 2.9), d = a.depth ?? 1.1, a0 = a.at - a.width / 2, a1 = a.at + a.width / 2, drop = 0.28, nm = `Awning_${k}`;
    // corrugated sheet: ribs alternating up and down, sloping away from the wall
    const ribs = Math.max(6, Math.round(a.width / 0.09));
    for (let i = 0; i < ribs; i++) {
      const b0 = a0 + (i * a.width) / ribs, b1 = a0 + ((i + 1) * a.width) / ribs, lift = i % 2 ? 0.025 : 0;
      parts.push({ kind: "poly", name: nm, group: "extras", mat: "Metal_Corrugated", ...slopedSheet(o, a.side, b0, b1, 0, d, z + lift, z - drop + lift, 0.012) });
    }
    // sign board along the front edge, and two tie rods back to the wall
    const sideName = a.sign ? `Sign_${a.side}_${String(a.sign).replace(/[^A-Za-z0-9 +&]/g, "").slice(0, 24).replace(/ /g, "~")}` : nm;
    parts.push(box(sideName, "extras", "Sign_Board", against(o, a.side, a0, a1, d - 0.03, d), z - drop - 0.3, z - drop + 0.02));
    for (const t of [a0 + 0.15, a1 - 0.15]) parts.push(box(nm, "extras", "Metal_Dark", against(o, a.side, t - 0.015, t + 0.015, 0, d - 0.03), z + 0.45, z + 0.48));
  }

  // a corner cut on the diagonal (chamfer: [{ corner: "bottom-right"|..., a, b, balconies }], a along x, b along y):
  // the viewer clips the square corner of the building away (see viewer3d clipping); these parts close the cut with a
  // glazed face on every floor, a solid band between floors, and a balcony standing out on each upper floor
  for (const [k, ch] of (X.chamfer || []).entries()) {
    const right = /right/.test(ch.corner), bottom = /bottom/.test(ch.corner), cx = right ? o[2] : o[0], cy = bottom ? o[1] : o[3];
    const ux = right ? -1 : 1, uy = bottom ? 1 : -1, a = ch.a || 4, b = ch.b || 4;
    const P1 = [cx + ux * a, cy], P2 = [cx, cy + uy * b];
    const nl = Math.hypot(1 / a, 1 / b), n = [ux / a / nl, uy / b / nl];   // into the building, square to the cut
    const off = (p, d) => [p[0] + n[0] * d, p[1] + n[1] * d];
    const band = (d0, d1) => [off(P1, d0), off(P2, d0), off(P2, d1), off(P1, d1)];
    const poly = (nm, mat, pts, z0, z1) => { const pr = prism(nm, mat, pts, z0, z1); pr.group = "extras"; parts.push(pr); };
    const L = (i) => levelZ(i), H = (i) => (show(i + 1) || roofZ !== null ? (levelZ(i + 1) || L(i) + (M.S?.ceiling ?? 2.4) + 0.3) - L(i) : (M.S?.ceiling ?? 2.4));
    let i = 0;
    for (; show(i) && i < 60; i++) {
      const z = L(i), top = z + (roofZ !== null && !show(i + 1) ? Math.max(roofZ - z, H(i)) : H(i)), gl = Math.min(top - 0.25, z + (i ? 2.45 : 2.9));
      void gl;
      // the face is wall like the rest of the building (Chamfer_wall takes the facade finish), with real openings:
      // upstairs a sliding door out to the balcony and a window either side, on the ground floor shop glazing
      const Lc = Math.hypot(P2[0] - P1[0], P2[1] - P1[1]), at = (t) => [P1[0] + ((P2[0] - P1[0]) * t) / Lc, P1[1] + ((P2[1] - P1[1]) * t) / Lc];
      const strip = (t0, t1, d0, d1) => { const A = at(t0), B = at(t1); return [off(A, d0), off(B, d0), off(B, d1), off(A, d1)]; };
      const mid = Lc / 2, openings = [];
      if (i === 0) openings.push([0.4, Lc - 0.4, z + 0.05, z + Math.min(2.9, H(0) - 0.4), "shop"]);
      else {
        openings.push([mid - 1.0, mid + 1.0, z + 0.05, z + 2.3, "door"]);
        if (Lc >= 5.6) for (const s of [-1, 1]) { const c = mid + s * (1.0 + 0.45 + 0.6); openings.push([c - 0.6, c + 0.6, z + 0.9, z + 2.1, "win"]); }
      }
      // wall: full height between the openings, and below and above each one
      let t = 0;
      for (const [t0, t1, z0, z1] of openings.sort((p, q) => p[0] - q[0])) {
        if (t0 > t + 0.01) poly(`Chamfer_wall_${k}`, "Wall_Plaster", strip(t, t0, 0, 0.3), z, top);
        if (z0 > z + 0.06) poly(`Chamfer_wall_${k}`, "Wall_Plaster", strip(t0, t1, 0, 0.3), z, z0);
        poly(`Chamfer_wall_${k}`, "Wall_Plaster", strip(t0, t1, 0, 0.3), z1, top);
        poly(`Chamfer_glass_${k}`, "Glass", strip(t0 + 0.05, t1 - 0.05, 0.12, 0.15), z0 + 0.05, z1 - 0.05);
        // a slim dark frame round the glass
        for (const [u0, u1, w0, w1] of [[t0, t0 + 0.05, z0, z1], [t1 - 0.05, t1, z0, z1], [t0, t1, z0, z0 + 0.05], [t0, t1, z1 - 0.05, z1]]) poly(`Chamfer_frame_${k}`, "Metal_Dark", strip(u0, u1, 0.1, 0.17), w0, w1);
        t = t1;
      }
      if (t < Lc - 0.01) poly(`Chamfer_wall_${k}`, "Wall_Plaster", strip(t, Lc, 0, 0.3), z, top);
      poly(`Chamfer_floor_${k}`, "Concrete", band(0.15, 0.3), z - 0.2, z + 0.05);
      if (i && ch.balconies !== false) {
        // the balcony: centred on the cut, a little wider than its door, its front bowed out in a curve (deepest 1.4 m in
        // the middle), a glass rail along the curve
        const bw = Math.min(Lc - 0.6, 3.6), b0 = mid - bw / 2, b1 = mid + bw / 2, N = 14, curve = [];
        for (let j = 0; j <= N; j++) { const f = j / N, d = 0.25 + 1.15 * Math.sin(Math.PI * f); curve.push(off(at(b0 + bw * f), -d)); }
        const slab = [at(b0), at(b1), ...curve.slice().reverse()];
        poly(`Chamfer_balcony_${k}`, "Concrete", slab, z - 0.2, z - 0.02);
        poly(`Chamfer_balcony_${k}`, X.balconyDeck || "Deck_Timber", slab, z - 0.02, z + 0.01);
        for (const [s0, s1] of [[at(b0), curve[0]], [at(b1), curve[N]], ...curve.slice(0, -1).map((p, j) => [p, curve[j + 1]])]) {
          const dx = s1[0] - s0[0], dy = s1[1] - s0[1], l = Math.hypot(dx, dy) || 1, q = [(-dy / l) * 0.012, (dx / l) * 0.012], q2 = [q[0] * 2, q[1] * 2];
          poly(`Chamfer_rail_${k}`, "Rail_Glass", [[s0[0] - q[0], s0[1] - q[1]], [s1[0] - q[0], s1[1] - q[1]], [s1[0] + q[0], s1[1] + q[1]], [s0[0] + q[0], s0[1] + q[1]]], z + 0.07, z + 1.01);
          poly(`Chamfer_rail_${k}`, "Metal_Dark", [[s0[0] - q2[0], s0[1] - q2[1]], [s1[0] - q2[0], s1[1] - q2[1]], [s1[0] + q2[0], s1[1] + q2[1]], [s0[0] + q2[0], s0[1] + q2[1]]], z + 1.01, z + 1.05);
        }
      }
    }
  }

  // brick piers between the bays (piers: [{ side, at, width }]): full height, standing 0.15 m proud of the wall
  if (show(0)) for (const [k, pr] of (X.piers || []).entries()) {
    const Ls = (M.levels || [M]); let top = 0; for (let i = 0; show(i) && i < Ls.length; i++) top = levelZ(i) + (Ls[i].wallH ?? M.S?.ceiling ?? 2.4);
    if (roofZ !== null) top = Math.max(top, roofZ);
    const w = pr.width ?? 0.6;
    parts.push(box(`Pier_${k}`, "extras", "Wall_Plaster", against(o, pr.side, pr.at - w / 2, pr.at + w / 2, -0.02, 0.15), levelZ(0) - 0.25, top + 0.05));
  }

  // a blade sign: a tall board standing out from the wall, letters running down both faces (signs: [{ side, at,
  // z0, z1, text, out }], heights above the ground floor's floor)
  for (const [k, sg] of (X.signs || []).entries()) {
    if (!show(0)) break;
    const out = sg.out ?? 1.1, t = 0.14, z0 = levelZ(0) + (sg.z0 ?? 3.2), z1 = levelZ(0) + (sg.z1 ?? 12);
    const txt = String(sg.text || "").replace(/[^A-Za-z0-9 +&]/g, "").slice(0, 20).replace(/ /g, "~") || "_";
    const at = clearSpot(M, X, o, sg.side, sg.at, levelZ, z0, z1, out);
    parts.push(box(`Blade_${sg.side}_${txt}_${k}`, "extras", "Sign_Board", against(o, sg.side, at - t / 2, at + t / 2, 0.15, 0.15 + out), z0, z1));
    for (const zz of [z0 + 0.4, z1 - 0.4]) parts.push(box(`Sign_bracket_${k}`, "extras", "Metal_Dark", against(o, sg.side, at - 0.03, at + 0.03, 0, 0.2), zz - 0.05, zz + 0.05));
  }

  if (roofZ !== null && X.roof) {
    const R = X.roof, z = roofZ, inset = 0.12;
    // stairs on the top floor come up through the roof: holes in the deck, and the way out of the last step
    const topL = (M.levels || [M]).at(-1), roofStairs = (topL.plan.fixtures || []).filter((f) => f.type === "stair" && !f.hide);
    const holes = roofStairs.map((f) => [...f.rect]);
    // the roof as it really is (the top floor's flat roof, which can be L-shaped or stepped), not its bounding box:
    // the deck is cut to it and the railing follows its edge, so neither hangs out past the walls
    const flats = (M.roof?.flat?.length ? M.roof.flat : [[o[0], o[1], o[2], o[3]]]).map((r) => [...r]);
    const clipTo = (q, f) => [Math.max(q[0], f[0]), Math.max(q[1], f[1]), Math.min(q[2], f[2]), Math.min(q[3], f[3])];
    if (R.deck) flats.forEach((f, i) => {
      const q = clipTo(R.deck, f); if (q[2] - q[0] < 0.05 || q[3] - q[1] < 0.05) return;
      for (const piece of cut(q, [...holes, ...flats.slice(0, i)])) parts.push(box("Roof_deck", "extras", "Deck_Timber", piece, z, z + 0.04));   // one surface, boards in the texture
    });
    if (R.rail !== false) {
      // round the roof's own edge, or (rail: "deck") round the terrace deck only, each kept a little in from the edge
      const D = R.rail === "deck" && R.deck ? R.deck : null;
      if (D) rail(parts, "Roof_rail", [[[D[0], D[1]], [D[2], D[1]]], [[D[2], D[1]], [D[2], D[3]]], [[D[2], D[3]], [D[0], D[3]]], [[D[0], D[3]], [D[0], D[1]]]], z, 1.1);
      else {
        const inside = (x, y) => flats.some((f) => x > f[0] && x < f[2] && y > f[1] && y < f[3]);
        const segs = outlineSegments(flats).map((e) => {
          const m = (e.a + e.b) / 2, dIn = e.axis === "h" ? (inside(m, e.c + 0.05) ? inset : -inset) : (inside(e.c + 0.05, m) ? inset : -inset);
          return e.axis === "h" ? [[e.a, e.c + dIn], [e.b, e.c + dIn]] : [[e.c + dIn, e.a], [e.c + dIn, e.b]];
        });
        rail(parts, "Roof_rail", segs, z, 1.1);
      }
    }
    for (const [k, it] of (R.items || []).entries()) {
      const nm = `Roof_${it.type}_${k}`, top = z + (R.deck ? 0.04 : 0);
      if (it.type === "pavilion") {
        const r = it.rect, h = it.h ?? 2.7, t = 0.05;
        // a stair arriving inside the pavilion: a door in the wall it walks out towards, lined up with the top step
        const st = roofStairs.find((f) => f.rect[0] < r[2] && f.rect[2] > r[0] && f.rect[1] < r[3] && f.rect[3] > r[1]);
        let door = null;
        if (st) {
          const last = stairLayout(st, M.S, M.S.use).steps.at(-1), q = last.rect, vert = st.dir === "n" || st.dir === "s" || !st.dir;
          const goes = vert ? (last.dir > 0 ? "n" : "s") : (last.dir > 0 ? "e" : "w");
          door = { side: { n: "top", s: "bottom", e: "right", w: "left" }[goes], c: vert ? (q[0] + q[2]) / 2 : (q[1] + q[3]) / 2, w: 0.95 };
        }
        for (const [x, y] of [[r[0], r[1]], [r[2] - t, r[1]], [r[2] - t, r[3] - t], [r[0], r[3] - t]]) parts.push(box(nm, "extras", "Metal_Dark", [x, y, x + t, y + t], top, top + h));
        const walls = { bottom: [r[0] + t, r[1], r[2] - t, r[1] + 0.02], top: [r[0] + t, r[3] - 0.02, r[2] - t, r[3]], left: [r[0], r[1] + t, r[0] + 0.02, r[3] - t], right: [r[2] - 0.02, r[1] + t, r[2], r[3] - t] };
        for (const [side, g] of Object.entries(walls)) {
          if (!door || door.side !== side) { parts.push(box(nm, "extras", "Glass", g, top, top + h)); continue; }
          // the doorway: glass either side and over the head, a dark frame, the glass leaf standing open
          const along = side === "bottom" || side === "top", a0 = door.c - door.w / 2, a1 = door.c + door.w / 2, hd = Math.min(2.1, h - 0.2);
          const span = (u0, u1) => (along ? [u0, g[1], u1, g[3]] : [g[0], u0, g[2], u1]);
          const lo = along ? g[0] : g[1], hi = along ? g[2] : g[3];
          if (a0 - 0.05 > lo) parts.push(box(nm, "extras", "Glass", span(lo, a0 - 0.05), top, top + h));
          if (a1 + 0.05 < hi) parts.push(box(nm, "extras", "Glass", span(a1 + 0.05, hi), top, top + h));
          parts.push(box(nm, "extras", "Glass", span(a0 - 0.05, a1 + 0.05), top + hd + 0.06, top + h));
          for (const u of [a0 - 0.05, a1]) parts.push(box(nm, "extras", "Metal_Dark", span(u, u + 0.05), top, top + hd + 0.06));
          parts.push(box(nm, "extras", "Metal_Dark", span(a0 - 0.05, a1 + 0.05), top + hd, top + hd + 0.06));
          // the leaf, swung open 90 degrees outwards on its left hinge
          const out = { bottom: [0, -1], top: [0, 1], left: [-1, 0], right: [1, 0] }[side];
          const hx = along ? a0 : (out[0] > 0 ? g[2] : g[0]), hy = along ? (out[1] > 0 ? g[3] : g[1]) : a0;
          const leaf = along ? [hx, Math.min(hy, hy + out[1] * door.w), hx + 0.04, Math.max(hy, hy + out[1] * door.w)] : [Math.min(hx, hx + out[0] * door.w), hy, Math.max(hx, hx + out[0] * door.w), hy + 0.04];
          parts.push(box(nm, "extras", "Glass", leaf, top + 0.02, top + hd - 0.02));
          parts.push(box(nm, "extras", "Metal_Dark", leaf, top + hd - 0.06, top + hd - 0.02));
        }
        parts.push(box(nm, "extras", "Wall_Render", [r[0] - 0.15, r[1] - 0.15, r[2] + 0.15, r[3] + 0.15], top + h, top + h + 0.18));
        // the lift shaft, unless the stair needs the room
        const shaft = [r[0] + 0.1, r[3] - 1.1, r[0] + 1.3, r[3] - 0.1];
        if (!holes.some((q) => q[0] < shaft[2] && q[2] > shaft[0] && q[1] < shaft[3] && q[3] > shaft[1])) parts.push(box(nm, "extras", "Wall_Render", shaft, top, top + h));
      } else if (it.type === "solar") {
        // solar panels: dark glass modules in rows on low frames, tilted a little to the south (the plan's bottom)
        const r = it.rect, pw = 1.05, pd = 1.7, gap = 0.08;
        for (let x = r[0]; x + pw <= r[2] + 1e-6; x += pw + gap) for (let y = r[1]; y + pd <= r[3] + 1e-6; y += pd + 0.5) {
          parts.push({ kind: "poly", name: nm, group: "extras", mat: "Solar_Panel", ...slopedSheet(o, "bottom", x, x + pw, -(y - o[1]) , -(y + pd - o[1]), top + 0.25, top + 0.55, 0.04) });
          parts.push(box(nm, "extras", "Metal_Dark", [x + 0.1, y + 0.1, x + 0.15, y + pd - 0.1], top, top + 0.3));
          parts.push(box(nm, "extras", "Metal_Dark", [x + pw - 0.15, y + 0.1, x + pw - 0.1, y + pd - 0.1], top, top + 0.3));
        }
      } else if (it.type === "hvac") {
        // a packaged air-conditioning unit: a pale steel box on rails, two round fans on top
        const [x, y] = it.at;
        for (const dy of [-0.38, 0.38]) parts.push(box(nm, "extras", "Metal_Dark", [x - 0.75, y + dy - 0.04, x + 0.75, y + dy + 0.04], top, top + 0.12));
        parts.push(box(nm, "extras", "Metal_White", [x - 0.7, y - 0.45, x + 0.7, y + 0.45], top + 0.12, top + 1.05));
        for (const dx of [-0.33, 0.33]) { parts.push(cyl(nm, "extras", "Metal_Dark", x + dx, y, top + 1.05, 0.26, 0.04)); parts.push(cyl(nm, "extras", "Metal_White", x + dx, y, top + 1.09, 0.05, 0.02)); }
      } else if (it.type === "lift") {
        // the lift overrun and stair head: a rendered box with a flat cap and a steel door on its longer side
        const r = it.rect, h = it.h ?? 3.2;
        parts.push(box(nm, "extras", "Wall_Render", r, top, top + h));
        parts.push(box(nm, "extras", "Roof_Membrane", [r[0] - 0.12, r[1] - 0.12, r[2] + 0.12, r[3] + 0.12], top + h, top + h + 0.15));
        const wide = r[2] - r[0] >= r[3] - r[1], c = wide ? (r[0] + r[2]) / 2 : (r[1] + r[3]) / 2;
        parts.push(box(nm, "extras", "Metal_Dark", wide ? [c - 0.48, r[1] - 0.04, c + 0.48, r[1]] : [r[0] - 0.04, c - 0.48, r[0], c + 0.48], top, top + 2.1));
      } else if (it.type === "turf") {
        const r = it.rect; parts.push(box(nm, "extras", "Turf", r, top, top + 0.05));
        for (const e of [[r[0] - 0.08, r[1] - 0.08, r[2] + 0.08, r[1]], [r[0] - 0.08, r[3], r[2] + 0.08, r[3] + 0.08], [r[0] - 0.08, r[1], r[0], r[3]], [r[2], r[1], r[2] + 0.08, r[3]]]) parts.push(box(nm, "extras", "Wood_Teak", e, top, top + 0.3));
      } else if (it.type === "planter") {
        const r = it.rect; parts.push(box(nm, "extras", "Wood_Teak", r, top, top + 0.45)); parts.push(box(nm, "extras", "Plant_Leaves", [r[0] + 0.05, r[1] + 0.05, r[2] - 0.05, r[3] - 0.05], top + 0.45, top + 0.6));
      } else if (it.type === "umbrella") {
        const [x, y] = it.at, rad = it.r ?? 1.1, ch = top + 2.3;
        parts.push(cyl(nm, "extras", "Metal_Dark", x, y, top, 0.03, 2.35));
        parts.push({ kind: "poly", name: nm, group: "extras", mat: it.color === "orange" ? "Canvas_Orange" : it.color === "white" ? "Canvas_White" : "Canvas_Blue", verts: [[x - rad, y - rad, ch - 0.3], [x + rad, y - rad, ch - 0.3], [x + rad, y + rad, ch - 0.3], [x - rad, y + rad, ch - 0.3], [x, y, ch + 0.05]], faces: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [3, 2, 1, 0]] });
        parts.push(cyl(nm, "extras", "Wood_Teak", x, y, top + 0.7, 0.45, 0.04)); parts.push(cyl(nm, "extras", "Metal_Dark", x, y, top, 0.04, 0.7));
        for (const [dx, dy] of [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]]) { parts.push(box(nm, "extras", "Wood_Teak", [x + dx - 0.2, y + dy - 0.2, x + dx + 0.2, y + dy + 0.2], top + 0.42, top + 0.46)); parts.push(box(nm, "extras", "Metal_Dark", [x + dx - 0.02, y + dy - 0.02, x + dx + 0.02, y + dy + 0.02], top, top + 0.42)); }
      } else if (it.type === "grill") {
        const [x, y] = it.at; parts.push(box(nm, "extras", "Metal_Dark", [x - 0.45, y - 0.28, x + 0.45, y + 0.28], top, top + 0.9)); parts.push(box(nm, "extras", "Metal_White", [x - 0.4, y - 0.24, x + 0.4, y + 0.24], top + 0.9, top + 1.05));
      } else if (it.type === "firepit") {
        const [x, y] = it.at; parts.push(cyl(nm, "extras", "Concrete", x, y, top, 0.5, 0.4)); parts.push(cyl(nm, "extras", "Copper", x, y, top + 0.4, 0.32, 0.06));
        for (const [dx, dy, w, d] of [[0, 1.05, 1.4, 0.4], [0, -1.05, 1.4, 0.4]]) parts.push(box(nm, "extras", "Wood_Teak", [x + dx - w / 2, y + dy - d / 2, x + dx + w / 2, y + dy + d / 2], top, top + 0.45));
      }
    }
  }

  const S = X.site;
  if (S) {
    const P = pavingOf(S), ramp = S.ramp, holes = [];
    let rampRect = null;
    if (ramp) { rampRect = against(o, ramp.side, ramp.at - ramp.width / 2, ramp.at + ramp.width / 2, 0, ramp.length); holes.push(rampRect); }
    // pavement all round, with the ramp cut out of it
    const ring = P > 0 ? [[o[0] - P, o[1] - P, o[2] + P, o[1]], [o[0] - P, o[3], o[2] + P, o[3] + P], [o[0] - P, o[1], o[0], o[3]], [o[2], o[1], o[2] + P, o[3]]] : [];
    // on a street that runs downhill along a wall (site.fall) the pavement and curb step down with the ground, in
    // 1.5 m slabs, and the concrete plinth under the wall shows the drop below the level floor
    const Hs = S.fall ? heightFn(M) || (() => 0) : () => 0;
    const laid = (name, mat, q, z0, z1) => {
      if (!S.fall) { parts.push(box(name, "site", mat, q, z0, z1)); return; }
      const alongX = q[2] - q[0] >= q[3] - q[1], L = alongX ? q[2] - q[0] : q[3] - q[1], n = Math.max(1, Math.ceil(L / 1.5));
      for (let i = 0; i < n; i++) {
        const a0 = (alongX ? q[0] : q[1]) + (L * i) / n, a1 = a0 + L / n, r = alongX ? [a0, q[1], a1, q[3]] : [q[0], a0, q[2], a1], dz = Hs((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
        parts.push(box(name, "site", mat, r, z0 + dz, z1 + dz));
      }
    };
    for (const r of ring) for (const q of cut(r, holes)) laid("Pavement", "Paving", q, GROUND - 0.05, GROUND + 0.02);
    if (S.fall) for (const side of ["bottom", "top", "left", "right"]) {
      const alongX = side === "bottom" || side === "top", u0 = alongX ? o[0] : o[1], u1 = alongX ? o[2] : o[3], n = Math.ceil((u1 - u0) / 1);
      for (let i = 0; i < n; i++) {
        const a0 = u0 + ((u1 - u0) * i) / n, a1 = u0 + ((u1 - u0) * (i + 1)) / n, at = (a) => (alongX ? [a, side === "bottom" ? o[1] - 0.2 : o[3] + 0.2] : [side === "left" ? o[0] - 0.2 : o[2] + 0.2, a]);
        const low = Math.min(Hs(...at(a0)), Hs(...at(a1)));
        if (low < -0.03) parts.push(box("Plinth", "site", "Concrete", against(o, side, a0, a1, -0.35, 0.02), GROUND + low - 0.1, GROUND + 0.03));
      }
    }
    // paving joints, a slab every 1.2 m along the front
    if (P > 0) for (let x = o[0] - P + 1.2; x < o[2] + P; x += 1.2) parts.push(box("Pavement_joints", "site", "Curb", [x - 0.01, o[1] - P, x + 0.01, o[1] - 0.2], GROUND + 0.02, GROUND + 0.021));
    if (P > 0 && S.curb !== false) {
      const c = 0.16, e = [o[0] - P - c, o[1] - P - c, o[2] + P + c, o[3] + P + c];
      for (const r of [[e[0], e[1], e[2], e[1] + c], [e[0], e[3] - c, e[2], e[3]], [e[0], e[1] + c, e[0] + c, e[3] - c], [e[2] - c, e[1] + c, e[2], e[3] - c]]) for (const q of cut(r, holes)) laid("Curb", "Curb", q, GROUND - 0.05, GROUND + 0.13);
    }
    if (ramp) {
      const dep = ramp.depth ?? 3, f = face(o, ramp.side), zLow = GROUND - dep;
      // the ramp floor: down from the pavement edge to the garage door at the building face
      parts.push({ kind: "poly", name: "Ramp", group: "site", mat: "Tarmac", ...slopedSheet(o, ramp.side, ramp.at - ramp.width / 2, ramp.at + ramp.width / 2, 0, ramp.length, zLow, GROUND, 0.2) });
      // retaining walls each side, a little proud of the pavement
      for (const s of [-1, 1]) {
        const a = ramp.at + s * (ramp.width / 2 + 0.1);
        parts.push(box("Ramp_walls", "site", "Concrete", against(o, ramp.side, a - 0.1, a + 0.1, 0, ramp.length), zLow - 0.2, GROUND + 0.35));
      }
      // the basement wall and garage door at the building face
      parts.push(box("Ramp_walls", "site", "Concrete", against(o, ramp.side, ramp.at - ramp.width / 2 - 0.2, ramp.at + ramp.width / 2 + 0.2, -0.3, 0), zLow - 0.2, GROUND));
      // railings along the top of both side walls and across the back wall, 1 m high: posts, a top rail, a mid rail
      // and bars every 12 cm (a drop this deep needs a guard; they are real, so they stand up in any view)
      const rail = (a0, a1, d0, d1, zTop, alongWall) => {
        const len = alongWall ? d1 - d0 : a1 - a0, H = 1.0;
        const piece = (t0, t1, z0, z1, w) => { const [b0, b1, e0, e1] = alongWall ? [a0 + (a1 - a0) / 2 - w, a0 + (a1 - a0) / 2 + w, d0 + t0, d0 + t1] : [a0 + t0, a0 + t1, d0 + (d1 - d0) / 2 - w, d0 + (d1 - d0) / 2 + w];
          parts.push(box("Ramp_rails", "site", "Metal_Dark", against(o, ramp.side, b0, b1, e0, e1), z0, z1)); };
        piece(0, len, zTop + H - 0.05, zTop + H, 0.025);              // top rail
        piece(0, len, zTop + 0.1, zTop + 0.14, 0.015);                // bottom rail
        for (let t = 0; t <= len + 1e-6; t += len / Math.max(1, Math.round(len / 1.5))) piece(Math.max(0, t - 0.025), Math.min(len, t + 0.025), zTop, zTop + H, 0.025);   // posts
        for (let t = 0.12; t < len - 0.06; t += 0.12) piece(t - 0.008, t + 0.008, zTop + 0.14, zTop + H - 0.05, 0.008);                                        // bars
      };
      for (const s of [-1, 1]) { const a = ramp.at + s * (ramp.width / 2 + 0.1); rail(a - 0.1, a + 0.1, 0, ramp.length, GROUND + 0.35, true); }
      rail(ramp.at - ramp.width / 2 - 0.2, ramp.at + ramp.width / 2 + 0.2, -0.3, 0, GROUND, false);
      parts.push(box("Garage_door", "site", "Metal_Corrugated", against(o, ramp.side, ramp.at - ramp.width / 2 + 0.25, ramp.at + ramp.width / 2 - 0.25, 0, 0.03), zLow, zLow + Math.min(2.3, dep - 0.2)));
      parts.push(box(`Sign_${ramp.side}_P`, "site", "Sign_Board", against(o, ramp.side, ramp.at - 0.3, ramp.at + 0.3, 0, 0.04), zLow + Math.min(2.3, dep - 0.2) + 0.05, zLow + Math.min(2.3, dep - 0.2) + 0.45));
      void f;
    }
    if (P > 0) for (const [x, y] of S.trees || []) {
      parts.push(box("Tree_pits", "site", "Curb", [x - 0.6, y - 0.6, x + 0.6, y + 0.6], GROUND + 0.02, GROUND + 0.05));
    }
    siteContext(parts, S, o, P, heightFn(M) || (() => 0));
  }
  return parts;
}

// an outline stood up from z0 to z1 (plan metres): meshes.js extrudes it exactly; verts/faces describe the same solid
// for the drawings and BIM export, which only need its outline and heights
function prism(name, mat, pts, z0, z1) {
  const n = pts.length, verts = [...pts.map(([x, y]) => [x, y, z0]), ...pts.map(([x, y]) => [x, y, z1])];
  const faces = [pts.map((_, i) => n - 1 - i), pts.map((_, i) => n + i), ...pts.map((_, i) => [i, (i + 1) % n, n + ((i + 1) % n), n + i])];
  return { kind: "poly", name, group: "site", mat, verts, faces, prism: { pts, z0, z1 } };
}

/** The neighbourhood the owner describes: neighbours' houses, a slope in the garden, the lot line. */
function siteContext(parts, S, o, P, H) {
  // neighbours: plain houses, so the addition can be judged against them (walls, a band of windows per storey, a roof)
  // the ground as the map draws it: green areas, then streets, then paths and pavements on top, each a thin slab
  // following the slope; a disc at each bend so the pieces join without gaps
  for (const g of S.greens || []) if (g.length >= 3) { const z = GROUND + H(...g[0]); parts.push(prism("Map_green", "Lawn", g, z + 0.004, z + 0.012)); }
  for (const w of [...(S.streets || [])].sort((a, b) => (a.kind === "path") - (b.kind === "path"))) {
    // one continuous strip per street: its two edges offset from the centre line, mitred at each bend, every corner
    // lifted to the ground's own height there, so it lies on a slope with no steps (paths a little above the road)
    const path = w.kind === "path", mat = path ? "Sidewalk" : "Asphalt", lift = path ? 0.08 : 0.05, hw = w.w / 2, nm = path ? "Map_paths" : "Map_streets";
    const P = w.pts.filter((p, i) => i === 0 || Math.hypot(p[0] - w.pts[i - 1][0], p[1] - w.pts[i - 1][1]) > 0.05);
    if (P.length < 2) continue;
    const dir = (i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const seg = (i) => { const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const edges = P.map((p, i) => {
      // the mitre: the normal of the averaged direction, lengthened so the edge keeps its width round the bend
      // (capped, so a hairpin does not throw a spike)
      const d = dir(i), n = [-d[1], d[0]], s0 = seg(Math.min(i, P.length - 2)), k = Math.min(2.5, 1 / Math.max(0.4, Math.abs(n[0] * -s0[1] + n[1] * s0[0])));
      const L = [p[0] + n[0] * hw * k, p[1] + n[1] * hw * k], R = [p[0] - n[0] * hw * k, p[1] - n[1] * hw * k];
      return [[...L, GROUND + H(...L) + lift], [...R, GROUND + H(...R) + lift]];
    });
    for (let i = 0; i + 1 < edges.length; i++) {
      const [l0, r0] = edges[i], [l1, r1] = edges[i + 1];
      parts.push({ kind: "poly", name: nm, group: "site", mat, verts: [l0, r0, r1, l1], faces: [[0, 1, 2, 3], [3, 2, 1, 0]] });
    }
  }
  for (const [k, n] of (S.neighbours || []).entries()) {
    const r = n.rect, st = Math.max(1, Math.min(12, n.storeys || 2)), h = st * 2.7 + (st - 1) * 0.3, nm = `Neighbour_${k}`;
    if (!r || r[2] - r[0] < 1 || r[3] - r[1] < 1) continue;
    // a mapped outline of any shape: walls stood up from it, a band of windows per storey on each long wall, then a
    // flat roof, or a hipped one on a house
    if (n.poly && n.poly.length >= 3) {
      const P = n.poly, cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length;
      const G0 = GROUND + H(cx, cy), low = Math.min(...P.map(([x, y]) => GROUND + H(x, y)));
      parts.push(prism(nm, "Wall_Render", P, Math.min(low, G0) - 0.1, G0 + h));
      const ccw = P.reduce((a, p, i) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0) > 0;
      for (let i = 0; i < P.length; i++) {
        const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, by - ay); if (L < 2.4) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L, ox = (ccw ? uy : -uy) * 0.03, oy = (ccw ? -ux : ux) * 0.03;
        const p0 = [ax + ux * 0.6 + ox, ay + uy * 0.6 + oy], p1 = [bx - ux * 0.6 + ox, by - uy * 0.6 + oy];
        for (let f = 0; f < st; f++) { const z = G0 + f * 3 + 0.9; parts.push({ kind: "poly", name: nm, group: "site", mat: "Glass", verts: [[...p0, z], [...p1, z], [...p1, z + 1.2], [...p0, z + 1.2]], faces: [[0, 1, 2, 3], [3, 2, 1, 0]] }); }
      }
      if (n.roof === "flat" || Math.min(r[2] - r[0], r[3] - r[1]) > 14) parts.push(prism(nm, "Roof_Membrane", P, G0 + h, G0 + h + 0.25));
      else {
        const rise = Math.min(r[2] - r[0], r[3] - r[1]) * 0.35, v = [...P.map(([x, y]) => [x, y, G0 + h]), [cx, cy, G0 + h + rise]], a = P.length;
        parts.push({ kind: "poly", name: nm, group: "site", mat: "Roof_Tile", verts: v, faces: [...P.map((_, i) => [i, (i + 1) % a, a]), P.map((_, i) => a - 1 - i)] });
      }
      continue;
    }
    // on sloping ground it stands at the height of its middle, its walls carried down past the lowest corner
    const G0 = GROUND + H((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), low = Math.min(...[[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(([x, y]) => GROUND + H(x, y)));
    const GROUND_ = G0;
    parts.push(box(nm, "site", "Wall_Render", r, Math.min(low, G0) - 0.1, G0 + h));
    for (let i = 0; i < st; i++) {
      const z = GROUND_ + i * 3 + 0.9;
      parts.push(box(nm, "site", "Glass", [r[0] + 0.6, r[1] - 0.03, r[2] - 0.6, r[1]], z, z + 1.2));
      parts.push(box(nm, "site", "Glass", [r[0] + 0.6, r[3], r[2] - 0.6, r[3] + 0.03], z, z + 1.2));
    }
    if (n.roof === "flat" || Math.min(r[2] - r[0], r[3] - r[1]) > 14) { parts.push(box(nm, "site", "Roof_Membrane", [r[0] - 0.2, r[1] - 0.2, r[2] + 0.2, r[3] + 0.2], GROUND_ + h, GROUND_ + h + 0.25)); continue; }
    // a gable along the longer side, 35 degrees
    const along = r[2] - r[0] >= r[3] - r[1], span = along ? r[3] - r[1] : r[2] - r[0], rise = (span / 2) * Math.tan((35 * Math.PI) / 180), z0 = GROUND_ + h, e = 0.3;
    const v = along
      ? [[r[0] - e, r[1] - e, z0], [r[2] + e, r[1] - e, z0], [r[2] + e, r[3] + e, z0], [r[0] - e, r[3] + e, z0], [r[0] - e, (r[1] + r[3]) / 2, z0 + rise], [r[2] + e, (r[1] + r[3]) / 2, z0 + rise]]
      : [[r[0] - e, r[1] - e, z0], [r[2] + e, r[1] - e, z0], [r[2] + e, r[3] + e, z0], [r[0] - e, r[3] + e, z0], [(r[0] + r[2]) / 2, r[1] - e, z0 + rise], [(r[0] + r[2]) / 2, r[3] + e, z0 + rise]];
    const f = along ? [[0, 1, 5, 4], [2, 3, 4, 5], [0, 4, 3], [1, 2, 5], [3, 2, 1, 0]] : [[0, 4, 5, 3], [1, 2, 5, 4], [0, 1, 4], [3, 5, 2], [3, 2, 1, 0]];
    parts.push({ kind: "poly", name: nm, group: "site", mat: "Roof_Tile", verts: v, faces: f });
  }
  // the building that stands on the site now and is to come down: a faint red ghost of its outline and storeys
  for (const [k, d] of (S.demolish || []).entries()) {
    const st = Math.max(1, Math.min(8, d.storeys || 2));
    for (const r of toRects(d.poly || [], 0)) parts.push(box(`Demolish_${k}`, "site", "Demolish", r, GROUND - 0.05, GROUND + st * 3));
  }
  // the lot line: a timber fence, posts every 2.4 m
  const L = S.lot;
  if (L && L[2] - L[0] > 2 && L[3] - L[1] > 2) {
    const segs = [[[L[0], L[1]], [L[2], L[1]]], [[L[2], L[1]], [L[2], L[3]]], [[L[2], L[3]], [L[0], L[3]]], [[L[0], L[3]], [L[0], L[1]]]];
    for (const [[x0, y0], [x1, y1]] of segs) {
      const hz = Math.abs(y1 - y0) < 1e-6, len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / 2.4));
      // posts every 2.4 m standing on the ground, a board between each pair following the slope in steps
      const pts = Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
      pts.forEach(([x, y]) => parts.push(box("Lot_fence", "site", "Wood_Teak", [x - 0.05, y - 0.05, x + 0.05, y + 0.05], GROUND + H(x, y) - 0.1, GROUND + H(x, y) + 1.3)));
      for (let i = 0; i < n; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], g = GROUND + Math.min(H(ax, ay), H(bx, by));
        parts.push(box("Lot_fence", "site", "Wood_Teak", hz ? [Math.min(ax, bx), ay - 0.02, Math.max(ax, bx), ay + 0.02] : [ax - 0.02, Math.min(ay, by), ax + 0.02, Math.max(ay, by)], g + 0.1, g + 1.2));
      }
    }
  }
}

/** Where the grass must not grow (and the ground needs a hole): the pavement and the ramp. */
export function siteFootprint(M) {
  const S = M.plan.extras?.site, o = M.outer;
  if (!S) return { keepOut: [], holes: [], trees: [] };
  if (!pavingOf(S)) return { keepOut: (S.neighbours || []).map((n) => n.rect).filter(Boolean), holes: [], trees: S.trees || [] };
  const P = pavingOf(S) + 0.2, holes = [];
  if (S.ramp) holes.push(against(o, S.ramp.side, S.ramp.at - S.ramp.width / 2 - 0.25, S.ramp.at + S.ramp.width / 2 + 0.25, 0, S.ramp.length));
  return { keepOut: [[o[0] - P, o[1] - P, o[2] + P, o[3] + P]], holes, trees: S.trees || [] };
}

function cut(r, holes) {
  let pieces = [r];
  for (const h of holes) pieces = pieces.flatMap((q) => {
    if (h[0] >= q[2] || h[2] <= q[0] || h[1] >= q[3] || h[3] <= q[1]) return [q];
    const out = [];
    if (h[0] > q[0]) out.push([q[0], q[1], h[0], q[3]]);
    if (h[2] < q[2]) out.push([h[2], q[1], q[2], q[3]]);
    const x0 = Math.max(q[0], h[0]), x1 = Math.min(q[2], h[2]);
    if (h[1] > q[1]) out.push([x0, q[1], x1, h[1]]);
    if (h[3] < q[3]) out.push([x0, h[3], x1, q[3]]);
    return out;
  });
  return pieces.filter((q) => q[2] - q[0] > 1e-3 && q[3] - q[1] > 1e-3);
}
