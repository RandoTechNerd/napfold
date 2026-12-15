// FloorPlanLab core. One plan JSON in (rooms as rectangles of interior floor, openings, fixtures, written labels),
import { stairLayout } from "./stairs.js";
// everything else out: resolved walls and openings, a blueprint sheet (SVG), a BREPcode model, a material list
// and the walkthrough questions. Pure JS, no dependencies, runs in Node and in the browser.
// Units: metres in the plan, millimetres in the BREPcode model, paper millimetres in the SVG.

import { buildRoof, endsInsideOthers } from "./roof.js";
import { STANDARDS } from "./library.js";
import { moveWall } from "./editops.js";
import { roomUse } from "./furnish.js";
import { placeFurniture, CATALOG } from "./furnish.js";
import { itemParts } from "./items.js";
import { footprint } from "./propsplan.js";
import { buildScene, leavesOf, MATERIALS } from "./scene.js";
import { materials, materialsMarkdown, materialsCSV } from "./materials.js";
export { materials, materialsMarkdown, materialsCSV, buildScene, CATALOG, MATERIALS };

export const DEFAULT_SETTINGS = {
  ceiling: 2.4, extWall: 0.3, extType: "cavity", intType: "stud", doorH: 2.04, sill: 0.9, head: 2.1, waste: 0.1,
  region: "us", furnish: true, roof: { type: "gable", pitch: 35, overhang: 0.3, thick: 0.2 },
};

const EPS = 1e-6;
const r2 = (v) => Math.round(v * 100) / 100;
const fmt = (v) => r2(v).toFixed(2);

// ---------- plan edits (the walkthrough applies answers with these) ----------
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function setPath(obj, path, value) {
  const segs = path.split(".");
  let cur = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    const next = Array.isArray(cur) ? cur.find((e) => e.id === s) : cur[s];
    if (next === undefined) {
      if (Array.isArray(cur)) throw new Error(`no item "${s}" in ${segs.slice(0, i).join(".")}`);
      cur[s] = {};
    }
    cur = Array.isArray(cur) ? next : cur[s];
  }
  const last = segs[segs.length - 1];
  if (Array.isArray(cur)) throw new Error(`cannot set a whole item: ${path}`);
  cur[last] = value;
}

/** Apply every answered question (plan.answers = { questionId: optionIndex }) to a copy of the plan. */
export function applyAnswers(plan, answers = plan.answers || {}) {
  const p = clone(plan);
  const qs = allQuestions(p, { skipAuto: false });
  for (const q of qs) {
    const a = answers[q.id];
    if (a === undefined || a === null) continue;
    const opt = q.options[a];
    if (!opt) continue;
    for (const [k, v] of Object.entries(opt.set || {})) {
      if (k === "__resize") { resizeToLabel(p, v); continue; }
      setPath(p, k, v);
    }
  }
  p.answers = { ...answers };
  return p;
}

/**
 * "The written size is right": move the room's right (x) or top (y) wall so the measured size matches the label.
 * Uses the same wall move as the editor, so whatever is fixed to that wall moves too. A move that can't be made
 * (it would crush a neighbour) is noted in plan.redraw instead.
 */
function resizeToLabel(p, { target, axis, value }) {
  let M;
  try { M = resolve(clone(p)); } catch { return; }
  let lo, hi;
  if (target === "overall") { lo = axis === "x" ? M.inner[0] : M.inner[1]; hi = axis === "x" ? M.inner[2] : M.inner[3]; }
  else {
    const [id, idx] = target.split("#"), rm = M.byId[id];
    if (!rm) return;
    const r = idx !== undefined ? rm.rects[+idx] : rm.box;
    lo = axis === "x" ? r[0] : r[1]; hi = axis === "x" ? r[2] : r[3];
  }
  const delta = Math.round((value - (hi - lo)) * 100) / 100;
  if (Math.abs(delta) < 0.005) return;
  const res = moveWall(p, 0, axis, hi, delta);
  const key = `${target}-${axis}`;
  p.redraw = { ...(p.redraw || {}) };
  if (res.error) { p.redraw[key] = `could not apply ${value} m: ${res.error}`; return; }
  for (const k of Object.keys(p)) delete p[k];
  Object.assign(p, res.plan);
  p.redraw = { ...(p.redraw || {}) }; delete p.redraw[key];
}

// ---------- rectangles ----------
const rw = (r) => r[2] - r[0];
const rh = (r) => r[3] - r[1];
const grow = (r, d) => [r[0] - d, r[1] - d, r[2] + d, r[3] + d];

/** Outline edges of a set of rectangles: every rect edge, minus the parts that run inside another rect of the set. */
function outlineEdges(rects) {
  const out = [];
  rects.forEach((R, i) => {
    const edges = [
      { axis: "h", c: R[1], a: R[0], b: R[2], side: -1 }, // bottom, outside is below
      { axis: "h", c: R[3], a: R[0], b: R[2], side: 1 },  // top
      { axis: "v", c: R[0], a: R[1], b: R[3], side: -1 }, // left
      { axis: "v", c: R[2], a: R[1], b: R[3], side: 1 },  // right
    ];
    for (const e of edges) {
      let segs = [[e.a, e.b]];
      rects.forEach((S, j) => {
        if (j === i) return;
        // does S cover the outside side of this edge?
        let lo, hi, covers;
        if (e.axis === "h") {
          covers = e.side < 0 ? S[1] < e.c - EPS && S[3] >= e.c - EPS : S[3] > e.c + EPS && S[1] <= e.c + EPS;
          lo = S[0]; hi = S[2];
        } else {
          covers = e.side < 0 ? S[0] < e.c - EPS && S[2] >= e.c - EPS : S[2] > e.c + EPS && S[0] <= e.c + EPS;
          lo = S[1]; hi = S[3];
        }
        if (!covers) return;
        segs = segs.flatMap(([a, b]) => {
          if (hi <= a + EPS || lo >= b - EPS) return [[a, b]];
          const res = [];
          if (lo > a + EPS) res.push([a, lo]);
          if (hi < b - EPS) res.push([hi, b]);
          return res;
        });
      });
      for (const [a, b] of segs) if (b - a > 0.005) out.push({ axis: e.axis, c: e.c, a, b, side: e.side });
    }
  });
  // two rects can share a stretch of the same outline (both bottoms on one line): merge so it counts once
  const groups = new Map();
  for (const e of out) {
    const key = `${e.axis}|${e.c.toFixed(4)}|${e.side}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(e);
  }
  const merged = [];
  for (const list of groups.values()) {
    list.sort((p, q) => p.a - q.a);
    let cur = { ...list[0] };
    for (const e of list.slice(1)) {
      if (e.a <= cur.b + EPS) cur.b = Math.max(cur.b, e.b);
      else { merged.push(cur); cur = { ...e }; }
    }
    merged.push(cur);
  }
  return merged;
}

const bbox = (rects) => rects.reduce((b, r) => [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])], [Infinity, Infinity, -Infinity, -Infinity]);

// ---------- resolve: rooms, envelope, openings, wall quantities ----------
function resolveLevel(plan) {
  const S = { ...DEFAULT_SETTINGS, ...plan.settings, roof: { ...DEFAULT_SETTINGS.roof, ...(plan.settings?.roof || {}) } };
  // a flat roof stops flush with the walls (a parapet roof), whatever the pitched-roof eaves are set to; its own
  // flatOverhang setting gives it an edge if wanted
  if (S.roof.type === "flat") S.roof = { ...S.roof, overhang: Number(S.roof.flatOverhang) || 0 };
  plan.decks =(plan.decks || []).filter((d) => !d.hide);   // a hidden deck is gone everywhere: 3D, drawing, take-off
  const rooms = plan.rooms.map((rm) => {
    const edges = outlineEdges(rm.rects);
    return {
      ...rm,
      area: rm.rects.reduce((s, r) => s + rw(r) * rh(r), 0),
      perim: edges.reduce((s, e) => s + (e.b - e.a), 0),
      box: bbox(rm.rects),
      edges,
    };
  });
  const byId = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const allRects = rooms.flatMap((r) => r.rects);
  const env = allRects.map((r) => grow(r, S.extWall));
  const envEdges = outlineEdges(env);
  // nothing drawn yet (a plan started on the blank grid): a small stand-in box in the middle of the sheet, so the
  // drawings, the 3D view and the garden have somewhere to be; M.empty says it is not a real outline
  const empty = !allRects.length, cv = plan.canvas || [0, 0, 16, 12], mid = [(cv[0] + cv[2]) / 2, (cv[1] + cv[3]) / 2];
  const stand = [mid[0] - 3, mid[1] - 2.5, mid[0] + 3, mid[1] + 2.5];
  const inner = empty ? stand : bbox(allRects);
  const outer = empty ? grow(stand, S.extWall) : bbox(env);

  // openings: find the wall each one sits in
  const openings = plan.openings.map((o) => {
    const w = o.width;
    const isDoor = o.type !== "window";
    // windows may carry their own sill / head (a window over a worktop sits higher); doors their own height
    const sill = o.sill ?? S.sill, head = o.head ?? S.head;
    const h = isDoor ? (o.height ?? (o.type === "cupboard" ? 2.0 : o.type === "shopfront" || o.type === "garage" ? Math.min(2.6, S.ceiling - 0.1) : o.type === "patio" ? 2.1 : o.type === "slider" ? Math.min(2.4, S.ceiling - 0.15) : S.doorH)) : head - sill;
    const z0 = isDoor ? 0 : sill;
    let res = null;
    if (o.from) {
      const A = byId[o.from], B = byId[o.to];
      if (!A || !B) throw new Error(`opening ${o.id}: unknown room ${!A ? o.from : o.to}`);
      for (const ra of A.rects) for (const rb of B.rects) {
        for (const [p, q, flip] of [[ra, rb, 1], [rb, ra, -1]]) {
          // p left of q (vertical wall) ?
          const gx = q[0] - p[2];
          const oy0 = Math.max(p[1], q[1]), oy1 = Math.min(p[3], q[3]);
          if (!res && gx > -EPS && gx < 0.4 && oy1 - oy0 >= w - EPS) {
            const c = Math.min(Math.max(o.at, oy0 + w / 2), oy1 - w / 2);
            res = { axis: "v", wall: [p[2], q[0]], c, toSide: flip > 0 ? 1 : -1 }; // toSide: +1 means "to" room is on +x
          }
          const gy = q[1] - p[3];
          const ox0 = Math.max(p[0], q[0]), ox1 = Math.min(p[2], q[2]);
          if (!res && gy > -EPS && gy < 0.4 && ox1 - ox0 >= w - EPS) {
            const c = Math.min(Math.max(o.at, ox0 + w / 2), ox1 - w / 2);
            res = { axis: "h", wall: [p[3], q[1]], c, toSide: flip > 0 ? 1 : -1 };
          }
        }
      }
      if (!res) throw new Error(`opening ${o.id}: ${o.from} and ${o.to} share no wall wide enough for ${w} m`);
      res.kind = "int";
    } else {
      const R = byId[o.room];
      if (!R) throw new Error(`opening ${o.id}: unknown room ${o.room}`);
      const t = S.extWall;
      const along = o.side === "top" || o.side === "bottom" ? 0 : 1;
      const cands = R.rects.filter((r) => o.at >= r[along] - EPS && o.at <= r[along + 2] + EPS);
      if (!cands.length) throw new Error(`opening ${o.id}: ${o.at} is off the ${o.side} of ${o.room}`);
      const pick = { top: (a, b) => b[3] - a[3], bottom: (a, b) => a[1] - b[1], left: (a, b) => a[0] - b[0], right: (a, b) => b[2] - a[2] }[o.side];
      const r = cands.sort(pick)[0];
      const lo = r[along], hi = r[along + 2];
      const c = Math.min(Math.max(o.at, lo + w / 2), hi - w / 2);
      if (o.side === "top") res = { axis: "h", wall: [r[3], r[3] + t], c, toSide: -1 };
      if (o.side === "bottom") res = { axis: "h", wall: [r[1] - t, r[1]], c, toSide: 1 };
      if (o.side === "left") res = { axis: "v", wall: [r[0] - t, r[0]], c, toSide: 1 };
      if (o.side === "right") res = { axis: "v", wall: [r[2], r[2] + t], c, toSide: -1 };
      res.kind = "ext";
    }
    const foot = res.axis === "v"
      ? [res.wall[0], res.c - w / 2, res.wall[1], res.c + w / 2]
      : [res.c - w / 2, res.wall[0], res.c + w / 2, res.wall[1]];
    if (o.swing === "out") res.toSide = -res.toSide; // swings into the "from" room (cupboards)
    return { ...o, ...res, foot, h, z0, isDoor };
  });

  // wall quantities
  const H = S.ceiling;
  const outerPerim = envEdges.reduce((s, e) => s + (e.b - e.a), 0);
  const roomPerim = rooms.reduce((s, r) => s + r.perim, 0);
  const envArea = areaOfUnion(env);
  const floorArea = rooms.reduce((s, r) => s + r.area, 0);
  const wallFoot = envArea - floorArea;
  // the outside wall's footprint is its centre-line length times its thickness; whatever is left is partition
  // a band of thickness t inside a rectilinear outline of perimeter P has area P t - 4 t^2 (convex minus concave corners = 4)
  const extFoot = Math.min(wallFoot, outerPerim * S.extWall - 4 * S.extWall * S.extWall);
  const intFoot = Math.max(0, wallFoot - extFoot);
  const intLen = intFoot / 0.1;

  S.roof.wall = S.extWall;
  const M = { plan, S, rooms, byId, env, envEdges, inner, outer, openings, H, outerPerim, roomPerim, envArea, floorArea, wallFoot, extFoot, intFoot, intLen };
  M.voids = plan.voids || [];
  if (empty) M.empty = true;
  // things the user placed on this floor take their ground first: the automatic furniture works round them
  M.propBoxes = propBoxes(plan.props, plan._level || 0);
  M.furniture = S.furnish ? placeFurniture(M, swingBox) : [];
  return M;
}

/** Floor boxes [x0, y0, x1, y1] of the placed things on one floor that stand in the way: rugs, ceiling lights and
 * anything else that never comes between 5 cm and 1.9 m above the floor are left out. */
export function propBoxes(props, level) {
  const out = [];
  for (const pr of props || []) {
    if ((pr.level || 0) !== level || !pr.at) continue;
    let pts = [];
    if (pr.src?.kind === "item") {
      for (const p of itemParts(pr, 0)) {
        const zs = p.kind === "box" ? [p.min[2], p.max[2]] : p.kind === "cyl" ? [p.c[2], p.c[2] + p.h] : [p.verts[0][2], p.verts[4][2]];
        if (zs[1] < 0.05 || zs[0] > 1.9) continue;
        if (p.kind === "box") pts.push(p.min, p.max);
        else if (p.kind === "cyl") pts.push([p.c[0] - p.r, p.c[1] - p.r], [p.c[0] + p.r, p.c[1] + p.r]);
        else pts.push(...p.verts);
      }
    } else pts = footprint(pr);
    if (!pts.length) continue;
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return out;
}

export const FLOOR_DEPTH = 0.3;   // joists + floor between storeys

/**
 * Resolve the whole house. The plan's own rooms / openings / fixtures are the ground floor; plan.levels adds
 * floors above, each { id, name, rooms, openings, fixtures, voids } stacked ceiling + FLOOR_DEPTH apart.
 * The returned model is the ground floor, with .levels (every floor, ground first) and the roof on the top floor.
 */
export function resolve(plan) {
  const ground = resolveLevel(plan);
  ground.name = plan.groundName || "Ground floor";
  ground.index = 0; ground.z = 0;
  const levels = [ground];
  let below = plan.fixtures || [];
  for (const L of (plan.levels || []).filter((l) => !l.hide)) {
    // the floor above a stair gets a hole over it automatically, so moving or turning a stair keeps them in step
    const stairHoles = below.filter((f) => f.type === "stair" && !f.hide).map((f) => [...f.rect]);
    const voids = [...(L.voids || []).filter((v) => !stairHoles.some((h) => h.every((x, k) => Math.abs(x - v[k]) < 1e-6))), ...stairHoles];
    below = L.fixtures || [];
    const sub = { ...plan, _level: levels.length, rooms: L.rooms, openings: L.openings || [], fixtures: L.fixtures || [], voids, decks: [], labels: [], levels: [] };
    const Mi = resolveLevel(sub);
    Mi.name = L.name || `Floor ${levels.length}`;
    Mi.index = levels.length;
    Mi.z = levels.length * (ground.S.ceiling + FLOOR_DEPTH);
    Mi.root = ground;
    levels.push(Mi);
  }
  // a floor with another above it carries its walls up through the floor zone
  levels.forEach((L, i) => { L.wallH = ground.S.ceiling + (i < levels.length - 1 ? FLOOR_DEPTH : 0); });
  ground.levels = levels;
  const top = levels.at(-1);
  // a roof over every part of a floor with nothing built on top of it: the whole top floor, plus any single-storey
  // part of a lower floor (an extension, a garage). Each is its own roof at that floor's wall top.
  ground.roofs = levels.map((L, i) => {
    const rects = i === levels.length - 1 ? L.env : exposedRects(L.env, levels[i + 1].env);
    return rects.length ? { level: i, z0: L.z + ground.S.ceiling, ...buildRoof(rects, ground.S.roof, L.z + ground.S.ceiling, areaOfUnion) } : null;
  }).filter(Boolean);
  ground.roof = ground.roofs.find((r) => r.level === levels.length - 1) || ground.roofs[0] || null;
  ground.totalFloorArea = levels.reduce((s, L) => s + L.floorArea, 0);
  return ground;
}

/** The part of `lower` not covered by `upper`, as rectangles at least 0.8 m each way (thin wall slivers dropped). */
function exposedRects(lower, upper) {
  const xs = [...new Set([...lower, ...upper].flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const ys = [...new Set([...lower, ...upper].flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const inR = (rs, x, y) => rs.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]);
  const runs = [];
  for (let j = 0; j < ys.length - 1; j++) {
    let start = null;
    for (let i = 0; i <= xs.length - 1; i++) {
      const on = i < xs.length - 1 && inR(lower, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2) && !inR(upper, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
      if (on && start === null) start = i;
      if (!on && start !== null) { runs.push([xs[start], ys[j], xs[i], ys[j + 1]]); start = null; }
    }
  }
  // stack runs with the same x extent
  const out = [];
  for (const r of runs) { const p = out.find((q) => Math.abs(q[0] - r[0]) < 1e-6 && Math.abs(q[2] - r[2]) < 1e-6 && Math.abs(q[3] - r[1]) < 1e-6); if (p) p[3] = r[3]; else out.push([...r]); }
  return out.filter((r) => r[2] - r[0] >= 0.8 && r[3] - r[1] >= 0.8);
}

/** Area of a union of axis-aligned rectangles (coordinate compression). */
function areaOfUnion(rects) {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], xm = (x0 + x1) / 2;
    const iv = rects.filter((r) => r[0] <= xm && r[2] >= xm).map((r) => [r[1], r[3]]).sort((a, b) => a[0] - b[0]);
    let len = 0, cs = -Infinity, ce = -Infinity;
    for (const [a, b] of iv) {
      if (a > ce) { if (ce > cs) len += ce - cs; cs = a; ce = b; } else ce = Math.max(ce, b);
    }
    if (ce > cs) len += ce - cs;
    area += len * (x1 - x0);
  }
  return area;
}

// ---------- dimension checks -> questions ----------
export function checks(M) {
  const out = [];
  for (const L of M.plan.labels || []) {
    let got;
    if (L.target === "overall") got = L.axis === "x" ? rw(M.inner) : rh(M.inner);
    else {
      const [id, idx] = L.target.split("#");
      const rm = M.byId[id];
      if (!rm) continue;
      const r = idx !== undefined ? rm.rects[+idx] : rm.box;
      got = L.axis === "x" ? rw(r) : rh(r);
    }
    const diff = got - L.value;
    const bad = Math.abs(diff) > 0.06 && Math.abs(diff) / L.value > 0.03;
    out.push({ ...L, got: r2(got), diff: r2(diff), bad });
  }
  return out;
}

export function allQuestions(plan, { skipAuto = false } = {}) {
  const qs = (plan.questions || []).map((q) => ({ ...q, auto: false }));
  if (skipAuto) return qs;
  let M;
  try { M = resolve(plan); } catch { return qs; }
  const autoQs = [];
  for (const c of checks(M).filter((c) => c.bad).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))) {
    autoQs.push({
      id: `dim-${c.target}-${c.axis}`,
      topic: "Sizes that disagree",
      ask: `The sketch says ${c.what} is ${c.text} m, but the rooms around it make it ${fmt(c.got)} m. Which is right?`,
      why: c.target === "recep"
        ? "The rooms down the left side add up to the longer length, so I kept that. If the written length is right, one of those rooms is shorter than written."
        : "Hand sketches are rarely to scale, so the written size usually wins. I kept the drawn size here because the written one does not fit the rooms next to it.",
      options: [
        { label: `${fmt(c.got)} m, keep it as laid out`, set: {} },
        { label: `${c.text} m, the written size is right`, set: { __resize: { target: c.target, axis: c.axis, value: c.value } } },
        { label: "Not sure, I will measure it", set: { [`redraw.${c.target}-${c.axis}`]: "measure" } },
      ],
      auto: true,
      check: c,
    });
  }
  // doors and halls narrower than the usual trade sizes: offer the standard, the user decides
  const region = STANDARDS[plan.settings?.region] ? plan.settings.region : "us";
  const std = STANDARDS[region];
  const stdQs = [];
  for (const o of M.openings) {
    const entry = o.type === "entry";
    if (o.type !== "door" && !entry) continue;
    const want = entry ? std.doorEntry : std.doorInt;
    if (o.width >= want - 0.01) continue;
    const where = entry ? "The front door" : `The door from ${M.byId[o.from]?.name} to ${M.byId[o.to]?.name}`;
    stdQs.push({
      id: `std-${o.id}`, topic: "Standard sizes",
      ask: `${where} is ${fmt(o.width)} m. A standard ${entry ? "front" : "internal"} door is ${entry ? std.doorEntryLabel : std.doorIntLabel}. Widen it?`,
      why: "Standard sizes are cheaper (stock doors and frames) and easier to move furniture through.",
      options: [
        { label: `Widen to ${fmt(want)} m`, set: { [`openings.${o.id}.width`]: want }, std: true },
        { label: `Keep ${fmt(o.width)} m`, set: {} },
      ],
      auto: true,
    });
  }
  for (const rm of M.rooms.filter((r) => roomUse(r) === "hall")) {
    const narrow = Math.min(...rm.rects.map((r) => Math.min(r[2] - r[0], r[3] - r[1])));
    if (narrow >= std.hallMin - 0.01) continue;
    stdQs.push({
      id: `std-hall-${rm.id}`, topic: "Standard sizes",
      ask: `${rm.name} is only ${fmt(narrow)} m wide at its narrowest. The usual minimum is ${std.hallLabel}. Is that right?`,
      why: "Narrow halls make moving furniture hard and can fail accessibility rules.",
      options: [{ label: "Yes, it is that narrow", set: {} }, { label: "No, I will measure it", set: { [`redraw.${rm.id}-hall`]: "measure" } }],
      auto: true,
    });
  }
  return [...autoQs, ...stdQs, ...qs];
}

// the square a door leaf sweeps through, on the side it opens into
function swingBox(o) {
  const f = o.foot, w = o.width, sw = (o.leaves || 1) >= 2 ? w / 2 : w;
  const face = o.toSide > 0 ? (o.axis === "v" ? f[2] : f[3]) : (o.axis === "v" ? f[0] : f[1]);
  const a = o.c - w / 2, b = o.c + w / 2, c = face, d = face + o.toSide * sw;
  return o.axis === "v" ? [Math.min(c, d), a, Math.max(c, d), b] : [a, Math.min(c, d), b, Math.max(c, d)];
}

// ---------- blueprint SVG ----------
const ROOM_FILL = { carpet: "#1c4a85", laminate: "#1a4580", vinyl: "#19427a", "engineered wood": "#1b4783" };

/** One A3 sheet per floor: opts.level = 0 (ground), 1 (first) ... Every sheet uses the same scale and position. */
export function blueprintSVG(root, opts = {}) {
  const levels = root.levels || [root];
  const li = Math.min(opts.level || 0, levels.length - 1);
  return blueprintLevel(levels[li], { ...opts, root, li, count: levels.length });
}

function blueprintLevel(M, opts = {}) {
  const { plan, S } = M;
  const pageW = 420, pageH = 297;
  const margin = 12;
  // what has to fit: the house plus any deck; the largest standard scale that fits the space left of the title block
  const root = opts.root || M;
  // the building there now, to come down (from an address): its outline is drawn on the ground floor only
  const demo = opts.li ? [] : ((root.plan || plan).extras?.site?.demolish || []).filter((d) => (d.poly || []).length >= 3);
  const demoBox = demo.map((d) => [Math.min(...d.poly.map((q) => q[0])), Math.min(...d.poly.map((q) => q[1])), Math.max(...d.poly.map((q) => q[0])), Math.max(...d.poly.map((q) => q[1]))]);
  const E = bbox([root.outer, ...((root.plan || plan).decks || []).map((d) => d.rect), ...demoBox]);
  const scale = [50, 75, 100, 125].find((sc) => rw(E) * (1000 / sc) + 70 <= 262 - 40 && rh(E) * (1000 / sc) + 2 * 22 + 28 <= pageH - 2 * margin) || 150;
  const k = 1000 / scale; // paper mm per metre
  const planW = rw(E) * k, planH = rh(E) * k;
  const dimSpace = 22;
  const ox = margin + dimSpace + 4 + Math.max(0, (262 - 30 - (planW + 70) - (margin + dimSpace + 4)) / 2), oy = margin + 14 + Math.max(0, (pageH - 2 * margin - 28 - planH - 2 * dimSpace) / 2) + dimSpace;
  const X = (x) => ox + (x - E[0]) * k;
  const Y = (y) => oy + (E[3] - y) * k;
  const LINE = "#eaf3ff", BG = "#0f3461", WALL = "#dce9fb", FAINT = "#7fa8d8", WARN = "#ffb347";
  const s = [];
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const text = (x, y, t, size, o = {}) =>
    `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${size}" fill="${o.fill || LINE}" text-anchor="${o.anchor || "middle"}"${o.weight ? ` font-weight="${o.weight}"` : ""}${o.rot ? ` transform="rotate(${o.rot} ${x.toFixed(2)} ${y.toFixed(2)})"` : ""}${o.ls ? ` letter-spacing="${o.ls}"` : ""}>${esc(t)}</text>`;
  const tw = (t, size) => String(t).length * size * 0.62; // text width estimate for a plain sans

  s.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${pageW}mm" height="${pageH}mm" viewBox="0 0 ${pageW} ${pageH}" font-family="Arial, Helvetica, sans-serif">`);
  s.push(`<defs><pattern id="grid" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#1d4a80" stroke-width="0.15"/></pattern>
<pattern id="hatch" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.6" stroke="#9dbbe3" stroke-width="0.35"/></pattern></defs>`);
  s.push(`<rect width="${pageW}" height="${pageH}" fill="${BG}"/><rect width="${pageW}" height="${pageH}" fill="url(#grid)"/>`);
  s.push(`<rect x="${margin / 2}" y="${margin / 2}" width="${pageW - margin}" height="${pageH - margin}" fill="none" stroke="${LINE}" stroke-width="0.7"/>`);
  demo.forEach((d, i) => {
    s.push(`<path d="${d.poly.map(([x, y], j) => `${j ? "L" : "M"}${X(x).toFixed(2)} ${Y(y).toFixed(2)}`).join("")}Z" fill="none" stroke="#ff8a7a" stroke-width="0.45" stroke-dasharray="2.2 1.2"/>`);
    const b = demoBox[i];
    s.push(text(X((b[0] + b[2]) / 2), Y(b[1]) + 4.2, "EXISTING BUILDING, TO BE DEMOLISHED", 1.9, { fill: "#ff8a7a", ls: 0.15 }));
  });

  // walls: envelope, rooms knocked back out of it
  s.push(`<g>${M.env.map((r) => `<rect x="${X(r[0])}" y="${Y(r[3])}" width="${rw(r) * k}" height="${rh(r) * k}" fill="url(#hatch)"/>`).join("")}</g>`);
  // interior walls read solid, the outside wall hatched: paint the interior walls solid by painting each room grown by half a partition
  s.push(`<g>${M.rooms.flatMap((rm) => rm.rects).map((r) => { const g = grow(r, 0.05); return `<rect x="${X(g[0])}" y="${Y(g[3])}" width="${rw(g) * k}" height="${rh(g) * k}" fill="${WALL}"/>`; }).join("")}</g>`);
  s.push(`<g>${M.rooms.map((rm) => rm.rects.map((r) => `<rect x="${X(r[0])}" y="${Y(r[3])}" width="${rw(r) * k}" height="${rh(r) * k}" fill="${ROOM_FILL[rm.finish] || BG}" stroke="${ROOM_FILL[rm.finish] || BG}" stroke-width="0.3"/>`).join("")).join("")}</g>`);

  // outline lines: outside face heavy, room faces medium
  const edgeLine = (e, w) => e.axis === "h"
    ? `<line x1="${X(e.a)}" y1="${Y(e.c)}" x2="${X(e.b)}" y2="${Y(e.c)}" stroke="${LINE}" stroke-width="${w}" stroke-linecap="square"/>`
    : `<line x1="${X(e.c)}" y1="${Y(e.a)}" x2="${X(e.c)}" y2="${Y(e.b)}" stroke="${LINE}" stroke-width="${w}" stroke-linecap="square"/>`;
  s.push(`<g>${M.envEdges.map((e) => edgeLine(e, 0.7)).join("")}${M.rooms.flatMap((rm) => rm.edges).map((e) => edgeLine(e, 0.4)).join("")}</g>`);

  // openings
  for (const o of M.openings) {
    const f = o.foot;
    const pad = 0.4 / k;
    const g = o.axis === "v" ? [f[0] - pad, f[1], f[2] + pad, f[3]] : [f[0], f[1] - pad, f[2], f[3] + pad];
    const fill = o.kind === "int" ? (ROOM_FILL[M.byId[o.to]?.finish] || BG) : BG;
    s.push(`<rect x="${X(g[0])}" y="${Y(g[3])}" width="${rw(g) * k}" height="${rh(g) * k}" fill="${o.isDoor ? fill : BG}"/>`);
    // jambs
    if (o.axis === "v") {
      s.push(`<line x1="${X(f[0])}" y1="${Y(f[1])}" x2="${X(f[2])}" y2="${Y(f[1])}" stroke="${LINE}" stroke-width="0.4"/><line x1="${X(f[0])}" y1="${Y(f[3])}" x2="${X(f[2])}" y2="${Y(f[3])}" stroke="${LINE}" stroke-width="0.4"/>`);
    } else {
      s.push(`<line x1="${X(f[0])}" y1="${Y(f[1])}" x2="${X(f[0])}" y2="${Y(f[3])}" stroke="${LINE}" stroke-width="0.4"/><line x1="${X(f[2])}" y1="${Y(f[1])}" x2="${X(f[2])}" y2="${Y(f[3])}" stroke="${LINE}" stroke-width="0.4"/>`);
    }
    if (!o.isDoor) {
      // window: frame lines on both faces and a glass line in the middle
      const lines = o.axis === "h" ? [f[1], (f[1] + f[3]) / 2, f[3]].map((y, i) => `<line x1="${X(f[0])}" y1="${Y(y)}" x2="${X(f[2])}" y2="${Y(y)}" stroke="${i === 1 ? "#9fd8ff" : LINE}" stroke-width="${i === 1 ? 0.5 : 0.3}"/>`)
        : [f[0], (f[0] + f[2]) / 2, f[2]].map((x, i) => `<line x1="${X(x)}" y1="${Y(f[1])}" x2="${X(x)}" y2="${Y(f[3])}" stroke="${i === 1 ? "#9fd8ff" : LINE}" stroke-width="${i === 1 ? 0.5 : 0.3}"/>`);
      s.push(lines.join(""));
      continue;
    }
    if (o.type === "slider") {
      // sliding door: two glazed panels drawn overlapping in the wall, no swing
      const t = o.axis === "h" ? rh(f) : rw(f), q = (a) => (o.axis === "h" ? f[1] : f[0]) + t * a, half = o.width / 2;
      const pane = (c0, c1, a) => o.axis === "h" ? `<line x1="${X(c0)}" y1="${Y(q(a))}" x2="${X(c1)}" y2="${Y(q(a))}" stroke="${LINE}" stroke-width="0.6"/>` : `<line x1="${X(q(a))}" y1="${Y(c0)}" x2="${X(q(a))}" y2="${Y(c1)}" stroke="${LINE}" stroke-width="0.6"/>`;
      const lo = o.c - half, hi = o.c + half;
      s.push(pane(lo, o.c + 0.05, 0.4) + pane(o.c - 0.05, hi, 0.6));
      s.push(o.axis === "h" ? [f[1], f[3]].map((y) => `<line x1="${X(lo)}" y1="${Y(y)}" x2="${X(hi)}" y2="${Y(y)}" stroke="${LINE}" stroke-width="0.25"/>`).join("") : [f[0], f[2]].map((x) => `<line x1="${X(x)}" y1="${Y(lo)}" x2="${X(x)}" y2="${Y(hi)}" stroke="${LINE}" stroke-width="0.25"/>`).join(""));
      continue;
    }
    // door: each leaf drawn open 90 degrees into the "to" room, with its swing arc
    const face = o.toSide > 0 ? (o.axis === "v" ? f[2] : f[3]) : (o.axis === "v" ? f[0] : f[1]);
    for (const { w, hc, fc } of leavesOf(o)) {
      let hx, hy, lx, ly, tx, ty;
      if (o.axis === "v") { hx = face; hy = hc; lx = face + o.toSide * w; ly = hc; tx = face; ty = fc; }
      else { hx = hc; hy = face; lx = hc; ly = face + o.toSide * w; tx = fc; ty = face; }
      const R = w * k;
      const ax = X(lx) - X(hx), ay = Y(ly) - Y(hy), bx = X(tx) - X(hx), by = Y(ty) - Y(hy);
      const sweep = ax * by - ay * bx > 0 ? 1 : 0;
      s.push(`<line x1="${X(hx)}" y1="${Y(hy)}" x2="${X(lx)}" y2="${Y(ly)}" stroke="${LINE}" stroke-width="0.5"/>`);
      s.push(`<path d="M${X(lx)} ${Y(ly)} A${R} ${R} 0 0 ${sweep} ${X(tx)} ${Y(ty)}" fill="none" stroke="${FAINT}" stroke-width="0.3" stroke-dasharray="1.2 0.8"/>`);
    }
    if (o.type === "entry") {
      if (o.axis === "v") s.push(text(X(f[0]) - 2.6, Y(o.c), "ENTRY", 2, { weight: "bold", rot: -90 }));
      else s.push(text(X(o.c), Y(f[1]) + 4.5, "ENTRY", 2, { weight: "bold" }));
    }
  }

  // fixtures
  for (const fx of plan.fixtures || []) {
    if (fx.hide) continue;
    const r = fx.rect, x = X(r[0]), y = Y(r[3]), w = rw(r) * k, h = rh(r) * k;
    const st = `fill="none" stroke="${LINE}" stroke-width="0.3"`;
    if (fx.type === "bath") s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/><rect x="${x + 1.2}" y="${y + 1.2}" width="${w - 2.4}" height="${h - 2.4}" rx="${Math.min(w, h) / 2 - 1.2}" ${st}/>`);
    else if (fx.type === "wc") s.push(`<rect x="${x}" y="${y + h - 3.2}" width="${w}" height="3.2" ${st}/><ellipse cx="${x + w / 2}" cy="${y + (h - 3.2) / 2 + 0.3}" rx="${w / 2 - 0.6}" ry="${(h - 3.2) / 2}" ${st}/>`);
    else if (fx.type === "basin") s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" ${st}/><ellipse cx="${x + w / 2}" cy="${y + h / 2 - 0.5}" rx="${w / 2 - 1.5}" ry="${h / 2 - 2}" ${st}/>`);
    else if (fx.type === "counter") {
      s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/>`);
      const cx = x + w / 2, cy = y + h * 0.35;
      for (const [dx, dy] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) s.push(`<circle cx="${cx + dx * 0.9}" cy="${cy + dy}" r="1.6" ${st}/>`);
      s.push(`<rect x="${x + 1.2}" y="${y + h * 0.62}" width="${w - 2.4}" height="${h * 0.22}" rx="0.8" ${st}/>`);
    } else if (fx.type === "tall") s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/><line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="${LINE}" stroke-width="0.25"/><line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="${LINE}" stroke-width="0.25"/>`);
    else if (fx.type === "boiler") s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#hatch)" stroke="${LINE}" stroke-width="0.3"/>`);
    else if (fx.type === "stair") {
      // every tread from the stair rules, the half landing of a dog-leg, and an arrow up the flights
      const L = stairLayout(fx, S, S.use), P = (q) => [X(q[0]), Y(q[3]), rw(q) * k, rh(q) * k];
      s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/>`);
      for (const t of L.steps) { const [tx, ty, tw, th] = P(t.rect); s.push(`<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" fill="none" stroke="${LINE}" stroke-width="0.2"/>`); }
      if (L.landing) { const [lx, ly, lw, lh] = P(L.landing.rect); s.push(`<rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" fill="none" stroke="${LINE}" stroke-width="0.3"/>`); }
      const mid = (q) => [X((q[0] + q[2]) / 2), Y((q[1] + q[3]) / 2)];
      const first = L.steps[0], lastF1 = L.landing ? L.steps.filter((t) => t.dir === first.dir).at(-1) : L.steps.at(-1);
      const pts = [mid(first.rect), mid(lastF1.rect)];
      if (L.landing) { const back = L.steps.filter((t) => t.dir !== first.dir); pts.push(mid([back[0].rect[0], back[0].rect[1], back[0].rect[2], back[0].rect[3]]), mid(back.at(-1).rect)); }
      const [ax1, ay1] = pts.at(-1), [px, py] = pts.at(-2), ang = Math.atan2(ay1 - py, ax1 - px);
      s.push(`<polyline points="${pts.map((q) => q.join(",")).join(" ")}" fill="none" stroke="${LINE}" stroke-width="0.35"/><path d="M${ax1} ${ay1} L${ax1 - 2 * Math.cos(ang - 0.45)} ${ay1 - 2 * Math.sin(ang - 0.45)} L${ax1 - 2 * Math.cos(ang + 0.45)} ${ay1 - 2 * Math.sin(ang + 0.45)} Z" fill="${LINE}"/>`);
      s.push(`<rect x="${pts[0][0] - 3.4}" y="${pts[0][1] - 1.5}" width="6.8" height="3" fill="${BG}"/>` + text(pts[0][0], pts[0][1] + 0.9, "UP", 2.2, { weight: "bold" }));
    }
    else if (fx.type === "cylinder") s.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${Math.min(w, h) / 2}" ${st}/>${text(x + w / 2, y + h / 2 + 0.8, "HWC", 2, {})}`);
  }

  // furniture, drawn light so the walls still read first
  const FURN = "#8fb3df";
  for (const it of M.furniture || []) {
    if (it.type === "rug" || it.type === "plant") continue;
    const f = it.foot, x = X(f[0]), y = Y(f[3]), w = rw(f) * k, h = rh(f) * k;
    s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.6" fill="none" stroke="${FURN}" stroke-width="0.25"/>`);
    if (it.type.startsWith("bed")) {
      // pillows at the headboard end
      const q = ((it.rot % 360) + 360) % 360;
      const pl = 0.38 * k, inset = 0.6;
      const pil = { 0: [x + inset, y + h - pl - inset, w - 2 * inset, pl], 180: [x + inset, y + inset, w - 2 * inset, pl], 270: [x + inset, y + inset, pl, h - 2 * inset], 90: [x + w - pl - inset, y + inset, pl, h - 2 * inset] }[q];
      if (pil) s.push(`<rect x="${pil[0]}" y="${pil[1]}" width="${pil[2]}" height="${pil[3]}" rx="0.8" fill="none" stroke="${FURN}" stroke-width="0.2"/>`);
    }
    if (it.type === "dining") s.push(`<rect x="${x - 0.35 * k}" y="${y - 0.35 * k}" width="${w + 0.7 * k}" height="${h + 0.7 * k}" rx="1.5" fill="none" stroke="${FURN}" stroke-width="0.15" stroke-dasharray="0.8 0.8"/>`);
  }
  // decks: boards drawn as lines along the long side, outline, label
  for (const dk of plan.decks || []) {
    const r = dk.rect, x = X(r[0]), y = Y(r[3]), w = rw(r) * k, h = rh(r) * k;
    s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#143f73" stroke="${LINE}" stroke-width="0.45"/>`);
    const along = (dk.boards || (rw(r) >= rh(r) ? "x" : "y")) === "x";
    for (let t = 0.15; t < (along ? rh(r) : rw(r)) - 0.05; t += 0.15)
      s.push(along ? `<line x1="${x}" y1="${y + t * k}" x2="${x + w}" y2="${y + t * k}" stroke="${FAINT}" stroke-width="0.12"/>`
        : `<line x1="${x + t * k}" y1="${y}" x2="${x + t * k}" y2="${y + h}" stroke="${FAINT}" stroke-width="0.12"/>`);
    const lbl = (dk.name || "Deck").toUpperCase();
    s.push(`<rect x="${x + w / 2 - tw(lbl, 2.8) / 2 - 2}" y="${y + h / 2 - 5.4}" width="${tw(lbl, 2.8) + 4}" height="9.6" rx="1" fill="${BG}"/>`);
    s.push(text(x + w / 2, y + h / 2 - 1.2, lbl, 2.8, { weight: "bold" }));
    s.push(text(x + w / 2, y + h / 2 + 2.6, `${fmt(rw(r))} x ${fmt(rh(r))} m`, 2.1));
  }

  // the roof's eaves line, dashed, as it would show on a floor plan
  if (M.roof?.pieces?.length || M.roof?.flat?.length) {
    const o = S.roof.overhang;
    const grownEnv = M.env.map((r) => grow(r, o));
    s.push(`<g>${outlineEdges(grownEnv).map((e) => e.axis === "h"
      ? `<line x1="${X(e.a)}" y1="${Y(e.c)}" x2="${X(e.b)}" y2="${Y(e.c)}" stroke="${FAINT}" stroke-width="0.25" stroke-dasharray="2 1.2"/>`
      : `<line x1="${X(e.c)}" y1="${Y(e.a)}" x2="${X(e.c)}" y2="${Y(e.b)}" stroke="${FAINT}" stroke-width="0.25" stroke-dasharray="2 1.2"/>`).join("")}</g>`);
  }

  // stairwell holes on upper floors: dashed outline, a cross, "DN"
  for (const v of M.voids || []) {
    const x = X(v[0]), y = Y(v[3]), w = rw(v) * k, h = rh(v) * k;
    s.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${BG}" stroke="${LINE}" stroke-width="0.35" stroke-dasharray="1.6 1"/>`);
    s.push(`<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="${FAINT}" stroke-width="0.2"/><line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="${FAINT}" stroke-width="0.2"/>`);
    s.push(`<rect x="${x + w / 2 - 3.6}" y="${y + h / 2 - 2.2}" width="7.2" height="3.4" fill="${BG}"/>` + text(x + w / 2, y + h / 2 + 0.6, "DN", 2.2, { weight: "bold" }));
  }

  // room labels: name, size, area; turned on its side when a narrow room will not take it flat
  for (const rm of M.rooms) {
    // label in the biggest rect of the room
    const r = [...rm.rects].sort((a, b) => rw(b) * rh(b) - rw(a) * rh(a))[0];
    const lines = [[rm.name.toUpperCase(), 3.0, "bold"], [`${fmt(rw(rm.box))} x ${fmt(rh(rm.box))} m`, 2.2], [`${rm.area.toFixed(1)} m²`, 2.2]];
    const wAvail = rw(r) * k - 3, hAvail = rh(r) * k - 3;
    const need = Math.max(...lines.map(([t, sz]) => tw(t, sz)));
    const tall = lines.length * 3.6;
    let rot = 0, f = 1;
    if (need > wAvail) {
      if (hAvail > wAvail) { rot = -90; f = Math.min(1, hAvail / need, wAvail / tall); }
      else f = wAvail / need;
    }
    // find a spot for the text block clear of fittings and door swings, as close to the middle of the room as it goes
    const obst = [
      ...(plan.fixtures || []).filter((f) => !f.hide && f.room === rm.id).map((f) => f.rect),
      ...M.openings.filter((o) => o.isDoor).map(swingBox),
      ...(M.furniture || []).filter((it) => it.type !== "rug" && it.room === rm.id).map((it) => it.foot),
    ];
    const bw = (rot ? tall : need) * f / k + 0.06, bh = (rot ? need : tall) * f / k + 0.06;
    const mx = (r[0] + r[2]) / 2, my = (r[1] + r[3]) / 2;
    let best = [mx, my], bestD = Infinity;
    for (let px = r[0] + bw / 2 + 0.04; px <= r[2] - bw / 2 - 0.04 + 1e-9; px += 0.04)
      for (let py = r[1] + bh / 2 + 0.04; py <= r[3] - bh / 2 - 0.04 + 1e-9; py += 0.04) {
        const tb = [px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2];
        if (obst.some((o) => o[0] < tb[2] && o[2] > tb[0] && o[1] < tb[3] && o[3] > tb[1])) continue;
        const d = (px - mx) ** 2 + (py - my) ** 2;
        if (d < bestD) { bestD = d; best = [px, py]; }
      }
    const cx = X(best[0]), cy = Y(best[1]);
    lines.forEach(([t, sz, wt], i) => {
      const off = (i - (lines.length - 1) / 2) * 3.6 * f + sz * f * 0.35;
      const x = rot ? cx + off : cx, y = rot ? cy : cy + off;
      s.push(text(x, y, t, (sz * f).toFixed(2), { weight: wt, rot, ls: i === 0 ? 0.2 * f : 0 }));
    });
  }

  // dimension strings: outside overall, plus an inside chain on each side
  const dimH = (x0, x1, y, label, warn) => {
    const a = X(x0), b = X(x1);
    const t = `<line x1="${a}" y1="${y}" x2="${b}" y2="${y}" stroke="${FAINT}" stroke-width="0.25"/>`
      + [a, b].map((x) => `<line x1="${x - 0.9}" y1="${y + 0.9}" x2="${x + 0.9}" y2="${y - 0.9}" stroke="${LINE}" stroke-width="0.35"/><line x1="${x}" y1="${y - 1.6}" x2="${x}" y2="${y + 1.6}" stroke="${FAINT}" stroke-width="0.2"/>`).join("");
    const fits = tw(label, 2.2) < b - a - 1;
    return t + (fits ? text((a + b) / 2, y - 1.0, label, 2.2, { fill: warn ? WARN : LINE }) : "");
  };
  const dimV = (y0, y1, x, label, warn) => {
    const a = Y(y1), b = Y(y0);
    const t = `<line x1="${x}" y1="${a}" x2="${x}" y2="${b}" stroke="${FAINT}" stroke-width="0.25"/>`
      + [a, b].map((y) => `<line x1="${x - 0.9}" y1="${y + 0.9}" x2="${x + 0.9}" y2="${y - 0.9}" stroke="${LINE}" stroke-width="0.35"/><line x1="${x - 1.6}" y1="${y}" x2="${x + 1.6}" y2="${y}" stroke="${FAINT}" stroke-width="0.2"/>`).join("");
    const fits = tw(label, 2.2) < b - a - 1;
    return t + (fits ? text(x - 1.0, (a + b) / 2, label, 2.2, { rot: -90, fill: warn ? WARN : LINE }) : "");
  };
  const allRects = M.rooms.flatMap((r) => r.rects);
  const chain = (side) => {
    const pts = new Set();
    for (const r of allRects) {
      const touches = { bottom: r[1] <= M.inner[1] + 0.01, top: r[3] >= M.inner[3] - 0.01, left: r[0] <= M.inner[0] + 0.01, right: r[2] >= M.inner[2] - 0.01 }[side];
      if (!touches) continue;
      if (side === "bottom" || side === "top") { pts.add(r2(r[0])); pts.add(r2(r[2])); } else { pts.add(r2(r[1])); pts.add(r2(r[3])); }
    }
    return [...pts].sort((a, b) => a - b);
  };
  const bad = checks(M).filter((c) => c.bad);
  const eo = (S.roof.type !== "none" ? S.roof.overhang : 0) * k;
  const gap1 = 7 + eo, gap2 = 14 + eo;
  const by = Y(E[1]), ty = Y(E[3]), lx = X(E[0]), rx = X(E[2]);   // outside the deck too, so chains never cross it
  const runs = (pts) => pts.slice(0, -1).map((p, i) => [p, pts[i + 1]]).filter(([a, b]) => b - a > 0.15);
  for (const [a, b] of runs(chain("bottom"))) s.push(dimH(a, b, by + gap1, fmt(b - a)));
  for (const [a, b] of runs(chain("top"))) s.push(dimH(a, b, ty - gap1, fmt(b - a)));
  for (const [a, b] of runs(chain("left"))) s.push(dimV(a, b, lx - gap1, fmt(b - a)));
  for (const [a, b] of runs(chain("right"))) s.push(dimV(a, b, rx + gap1 + 2.2, fmt(b - a), bad.some((c) => c.target === "recep" && c.axis === "y")));
  s.push(dimH(M.outer[0], M.outer[2], by + gap2, `${fmt(rw(M.outer))} overall`));
  s.push(dimV(M.outer[1], M.outer[3], lx - gap2, `${fmt(rh(M.outer))} overall`));

  // open-question markers on the plan
  bad.forEach((c, i) => {
    const rm = M.byId[c.target.split("#")[0]];
    if (!rm) return;
    const idx = c.target.includes("#") ? +c.target.split("#")[1] : 0;
    const r = rm.rects[idx];
    const px = c.axis === "x" ? X((r[0] + r[2]) / 2) + 6 : X(r[0]) + 4;
    const py = c.axis === "x" ? Y(r[1]) - 3.5 : Y((r[1] + r[3]) / 2) - 6;
    s.push(`<circle cx="${px}" cy="${py}" r="2.2" fill="${BG}" stroke="${WARN}" stroke-width="0.4"/>${text(px, py + 0.9, String(i + 1), 2.4, { fill: WARN, weight: "bold" })}`);
  });

  // north arrow (the sketch's arrow points to the right of the page)
  const nAng = { up: 0, right: 90, down: 180, left: 270 }[plan.north || "up"];
  const nx = rx + 30, ny = ty + 8;
  s.push(`<g transform="rotate(${nAng} ${nx} ${ny})"><circle cx="${nx}" cy="${ny}" r="6" fill="none" stroke="${LINE}" stroke-width="0.35"/><path d="M${nx} ${ny - 5.2} L${nx + 2.2} ${ny + 3} L${nx} ${ny + 1.6} L${nx - 2.2} ${ny + 3} Z" fill="${LINE}"/></g>${text(nx, ny + 11, "N", 3, { weight: "bold" })}`);

  // title block and schedules on the right
  const tbX = 262, tbW = pageW - margin / 2 - tbX, tbY = margin / 2;
  s.push(`<line x1="${tbX}" y1="${tbY}" x2="${tbX}" y2="${pageH - margin / 2}" stroke="${LINE}" stroke-width="0.5"/>`);
  let y = tbY + 10;
  const L = (t, sz = 2.6, o = {}) => { s.push(text(tbX + 6, y, t, sz, { anchor: "start", ...o })); y += sz * 1.55; };
  L(plan.name.toUpperCase(), 6, { weight: "bold", ls: 0.4 });
  if (opts.count > 1) L((M.name || "").toUpperCase(), 3.6, { weight: "bold", fill: "#9fd8ff", ls: 0.3 });
  L(plan.subtitle || "", 3.2);
  y += 1;
  L(`FLOOR PLAN  |  1:${scale} @ A3  |  METRES`, 2.4, { fill: FAINT });
  L("DRAFT FROM A HAND SKETCH. NOT FOR CONSTRUCTION.", 2.4, { fill: WARN, weight: "bold" });
  y += 4;
  // room schedule
  L("ROOM SCHEDULE", 2.8, { weight: "bold", ls: 0.3 });
  const cols = [tbX + 6, tbX + 60, tbX + 92, tbX + 120];
  const row = (cells, o = {}) => { cells.forEach((c, i) => s.push(text(cols[i], y, c, 2.3, { anchor: i ? "end" : "start", ...o }))); y += 3.7; };
  cols[1] = tbX + 76; cols[2] = tbX + 104; cols[3] = tbX + tbW - 6;
  row(["Room", "Size (m)", "Area m²", "Floor"], { fill: FAINT });
  for (const rm of M.rooms) row([rm.name, `${fmt(rw(rm.box))} x ${fmt(rh(rm.box))}`, rm.area.toFixed(2), rm.finish || ""]);
  row(["Total floor area", "", M.floorArea.toFixed(2), ""], { weight: "bold" });
  y += 3;
  // opening schedule
  L("DOORS AND WINDOWS", 2.8, { weight: "bold", ls: 0.3 });
  row(["Mark", "Type", "W x H (m)", "Where"], { fill: FAINT });
  M.openings.forEach((o) => {
    const where = o.from ? `${M.byId[o.from].name} to ${M.byId[o.to].name}` : `${M.byId[o.room].name}, ${o.side}`;
    row([o.id.toUpperCase(), o.type, `${fmt(o.width)} x ${fmt(o.h)}`, where.length > 30 ? where.slice(0, 29) + "." : where]);
  });
  y += 3;
  // questions still open
  const open = allQuestions(plan).filter((q) => plan.answers?.[q.id] === undefined);
  L(`OPEN QUESTIONS (${open.length})`, 2.8, { weight: "bold", ls: 0.3, fill: open.length ? WARN : LINE });
  bad.forEach((c, i) => L(`${i + 1}. ${c.what}: written ${c.text}, laid out ${fmt(c.got)}`, 2.2, { fill: WARN }));
  const rest = open.filter((q) => !q.auto).length;
  if (rest) L(`+ ${rest} more in the walkthrough (heights, construction, finishes)`, 2.2, { fill: FAINT });
  y += 3;
  L("WALLS", 2.8, { weight: "bold", ls: 0.3 });
  L(`Outside ${Math.round(S.extWall * 1000)} mm hatched (${{ cavity: "cavity brick + block", timber: "timber frame", solid: "solid brick" }[S.extType]}), inside 100 mm solid`, 2.2);
  L(`Ceiling ${fmt(S.ceiling)} m  |  windows sill ${fmt(S.sill)} m, head ${fmt(S.head)} m`, 2.2);
  if (S.roof.type !== "none" && M.roof) L(`Roof: ${S.roof.type}${S.roof.type === "flat" ? "" : `, ${S.roof.pitch}° pitch`}, eaves ${Math.round(S.roof.overhang * 1000)} mm out (dashed)`, 2.2);

  // sheet number box
  const bY = pageH - margin / 2 - 18;
  s.push(`<line x1="${tbX}" y1="${bY}" x2="${pageW - margin / 2}" y2="${bY}" stroke="${LINE}" stroke-width="0.5"/>`);
  s.push(`<line x1="${tbX + tbW * 0.62}" y1="${bY}" x2="${tbX + tbW * 0.62}" y2="${pageH - margin / 2}" stroke="${LINE}" stroke-width="0.5"/>`);
  s.push(text(tbX + 6, bY + 7, "Napfold", 3.4, { anchor: "start", weight: "bold" }));
  s.push(text(tbX + 6, bY + 12.5, `drawn ${opts.date || new Date().toISOString().slice(0, 10)}`, 2.3, { anchor: "start", fill: FAINT }));
  s.push(text(tbX + tbW * 0.81, bY + 7, "SHEET", 2.2, { fill: FAINT }));
  s.push(text(tbX + tbW * 0.81, bY + 13.5, `A-${101 + (opts.li || 0)}`, 5, { weight: "bold" }));

  // scale bar
  const sbx = ox, sby = pageH - margin / 2 - 6;
  for (let i = 0; i < 5; i++) s.push(`<rect x="${sbx + i * k}" y="${sby}" width="${k}" height="1.6" fill="${i % 2 ? BG : LINE}" stroke="${LINE}" stroke-width="0.25"/>`);
  for (let i = 0; i <= 5; i++) s.push(text(sbx + i * k, sby - 1.2, `${i}`, 2, {}));
  s.push(text(sbx + 5 * k + 3, sby + 1.6, "m", 2.2, { anchor: "start" }));

  s.push(`</svg>`);
  return s.join("\n");
}

// ---------- BREPcode model ----------
// Walls are exact booleans (shell of grown rooms minus rooms minus openings). Roofs are exact triangular prisms,
// a hip is two of them intersected. Everything else comes from the shared scene as boxes and cylinders.
export function brepcodeModel(M) {
  const { plan, S } = M;
  const mm = (v) => Math.round(v * 1000);
  const out = [];
  const L = (t) => out.push(t);
  const sc = buildScene(M, { view: "open", furnish: true });
  L(`// From FloorPlanLab: ${plan.name}. ${plan.subtitle || ""}`);
  L(`// Generated from the plan JSON: change the plan and rebuild rather than this code. Units mm.`);
  L(`const VIEW = 0;       // [0:1:2] 0 = whole house with its roof, 1 = roof off to look in, 2 = plan cut at CUT height`);
  L(`const CUT = 1200;     // [300:50:2400] where VIEW 2 slices the house, like a floor plan`);
  L(`const FURNISH = ${S.furnish ? 1 : 0};   // [0:1:1] 1 = show the furniture`);
  L(`const PITCH = ${S.roof.pitch};    // [10:1:55] roof pitch in degrees`);
  L(`const ROOF = ${{ gable: 1, hip: 2, flat: 3 }[S.roof.type] || 0};     // [0:1:3] 0 = none, 1 = gable, 2 = hip, 3 = flat`);
  const levels = M.levels || [M], N = levels.length;
  L(`const LEVELS = ${N};   // [1:1:${N}] how many floors to show; roof off and cut look at the top floor shown`);
  L(`const CEILING = ${mm(S.ceiling)}, FLOOR = ${mm(FLOOR_DEPTH)};`);
  L(`const Z = [${levels.map((l) => mm(l.z)).join(", ")}];   // floor level of each storey`);
  L(`const OVER = ${mm(S.roof.overhang)}, TH = ${mm(S.roof.thick)}, SLAB = 250;`);
  L(`/* [Hidden] */`);
  L(`const RZ = Z[${N - 1}] + CEILING;   // top of the walls the roof sits on`);
  L(`// a storey's walls: cut short on the floor being cut, carried up through the floor zone where a floor sits above`);
  L(`const wallH = (i) => VIEW === 2 && i === LEVELS - 1 ? Math.min(CUT, CEILING) : CEILING + (i < LEVELS - 1 ? FLOOR : 0);`);
  L(`const T = Math.tan(PITCH * Math.PI / 180);`);
  L(`const box = (x0, y0, z0, x1, y1, z1, clip = true, lvl = 0) => { const top = clip && VIEW === 2 && lvl === LEVELS - 1 ? Math.min(z1, Z[lvl] + CUT) : z1; return top - z0 > 1 ? translate([x0, y0, z0], cube([x1 - x0, y1 - y0, top - z0])) : null; };`);
  L(`const cyl = (x, y, z0, r, h) => translate([x, y, z0], cylinder({ r, h }));`);
  L(`const join = (list) => { const l = list.filter(Boolean); return l.length ? (l.length === 1 ? l[0] : union(...l)) : null; };`);
  L(``);
  L(`// ---- walls, one storey at a time: every room grown by the outside wall, minus the rooms, minus the openings ----`);
  L(`// ENV / ROOMS: [x, y, w, d]; HOLES: [x, y, z, w, d, h], all relative to the storey's floor`);
  L(`const storey = (i, env, rooms, holes) => [`);
  L(`  ...rooms.map(([x, y, w, d]) => translate([x, y, Z[i] - 1], cube([w, d, CEILING + FLOOR + 2]))),`);
  L(`  ...holes.map(([x, y, z, w, d, h]) => translate([x, y, Z[i] + z], cube([w, d, h]))),`);
  L(`].reduce((b, c) => difference(b, c), union(...env.map(([x, y, w, d]) => translate([x, y, Z[i]], cube([w, d, wallH(i)])))));`);
  levels.forEach((Lv, i) => {
    L(`// ${Lv.name || "Ground floor"}`);
    L(`const ENV_${i} = [${Lv.env.map((r) => `[${mm(r[0])}, ${mm(r[1])}, ${mm(rw(r))}, ${mm(rh(r))}]`).join(", ")}];`);
    L(`const ROOMS_${i} = [${Lv.rooms.flatMap((rm) => rm.rects.map((r) => `[${mm(r[0])}, ${mm(r[1])}, ${mm(rw(r))}, ${mm(rh(r))}]`)).join(", ")}];`);
    L(`const HOLES_${i} = [${Lv.openings.map((o) => {
      const f = o.foot, ov = 0.05;
      const g = o.axis === "v" ? [f[0] - ov, f[1], f[2] + ov, f[3]] : [f[0], f[1] - ov, f[2], f[3] + ov];
      return `[${mm(g[0])}, ${mm(g[1])}, ${mm(o.z0)}, ${mm(rw(g))}, ${mm(rh(g))}, ${mm(o.h)}]`;
    }).join(", ")}];`);
    L(`const walls_${i} = LEVELS > ${i} ? storey(${i}, ENV_${i}, ROOMS_${i}, HOLES_${i}) : null;`);
  });
  L(`const slab = union(\n${M.env.map((r) => `  translate([${mm(r[0])}, ${mm(r[1])}, -SLAB], cube([${mm(rw(r))}, ${mm(rh(r))}, SLAB]))`).join(",\n")}\n);`);
  L(``);
  // roof
  L(`// ---- roof: one roof per rectangle of the footprint, all at one pitch, so they meet in valleys ----`);
  L(`// a triangular prism over a rectangle: L along the ridge, S across it, rising at slope T from height z0`);
  L(`const prism = (x0, y0, len, span, z0, alongX) => {`);
  L(`  const a = span / 2, p = rotate([90, 0, 0], linearExtrude({ h: len }, polygon([[-a, 0], [a, 0], [0, a * T]])));`);
  L(`  return alongX ? translate([x0, y0 + a, z0], rotate([0, 0, 90], p)) : translate([x0 + a, y0 + len, z0], p);`);
  L(`};`);
  L(`// half: a prism whose one eave line sits at "at" along the ridge, used to hip just that end`);
  L(`const endCut = (x0, y0, len, span, z, alongX, atEnd) => {`);
  L(`  const B = len + span;`);
  L(`  return alongX ? prism(atEnd ? x0 + len - 2 * B : x0, y0 - B, 2 * B, 2 * B + span, z, false) : prism(x0 - B, atEnd ? y0 + len - 2 * B : y0, 2 * B, 2 * B + span, z, true);`);
  L(`};`);
  L(`const roofOver = (R, hip0, hip1) => {   // R = outside wall rectangle; hip0 / hip1 = hip that end of the ridge; R[6] = wall top`);
  L(`  const RZ = R[6];`);
  L(`  const W = R[2] - R[0], D = R[3] - R[1], alongX = W >= D;`);
  L(`  const len = (alongX ? W : D) + 2 * OVER, span = (alongX ? D : W) + 2 * OVER, x0 = R[0] - OVER, y0 = R[1] - OVER, zE = RZ - OVER * T;`);
  L(`  const solid = (z, ext) => {`);
  L(`    let s = alongX ? prism(x0 - ext, y0, len + 2 * ext, span, z, true) : prism(x0, y0 - ext, len + 2 * ext, span, z, false);`);
  L(`    if (hip0) s = intersection(s, endCut(x0, y0, len, span, z, alongX, false));`);
  L(`    if (hip1) s = intersection(s, endCut(x0, y0, len, span, z, alongX, true));`);
  L(`    return s;`);
  L(`  };`);
  L(`  const skin = difference(solid(zE + TH, 0), solid(zE, 50));`);
  L(`  // gable ends: a wall-thick triangle of wall under the roof at each end that is not hipped`);
  L(`  const sp = alongX ? D : W, L0 = alongX ? R[0] : R[1];`);
  L(`  const tri = (at) => alongX ? prism(at, R[1], WALL_T, sp, RZ, true) : prism(R[0], at, WALL_T, sp, RZ, false);`);
  L(`  const ends = [hip0 ? null : tri(L0), hip1 ? null : tri(L0 + (alongX ? W : D) - WALL_T)].filter(Boolean);`);
  L(`  return { skin, gable: ends.length ? union(...ends) : null };`);
  L(`};`);
  const rr = (M.roofs || []).flatMap((rf) => rf.pieces?.length ? rf.pieces.map((p, k, all) => { const h = endsInsideOthers(p.R, all.filter((_, j) => j !== k).map((q) => q.R), S.roof.overhang); return [...p.R.map(mm), h[0] ? 1 : 0, h[1] ? 1 : 0, mm(rf.z0)]; }) : (rf.flat || []).map((r) => [...grow(r, -S.roof.overhang).map(mm), 0, 0, mm(rf.z0)]));
  L(`const WALL_T = ${mm(S.extWall)};`);
  L(`// [x0, y0, x1, y1, hip one end, hip other end, wall top]: on a gable roof, an end that runs into another roof is hipped`);
  L(`const ROOF_RECTS = [${rr.map((r) => `[${r.join(", ")}]`).join(", ")}];`);
  L(`const roofs = ROOF === 1 || ROOF === 2 ? ROOF_RECTS.map((R) => roofOver(R, ROOF === 2 || R[4] === 1, ROOF === 2 || R[5] === 1)) : [];`);
  L(`const roofSkin = ROOF === 3 ? join(ROOF_RECTS.map((R) => box(R[0] - OVER, R[1] - OVER, R[6], R[2] + OVER, R[3] + OVER, R[6] + 300, false))) : join(roofs.map((r) => r.skin));`);
  L(`const gables = join(roofs.map((r) => r.gable));`);
  L(``);
  // scene parts by material
  const byMat = new Map();
  const T = (p) => {
    const clip = p.group !== "furniture";
    if (p.kind === "box") return `box(${p.min.map(mm).join(", ")}, ${p.max.map(mm).join(", ")}, ${clip}, ${p.level || 0})`;
    if (p.kind === "cyl") return `cyl(${mm(p.c[0])}, ${mm(p.c[1])}, ${mm(p.c[2])}, ${mm(p.r)}, ${mm(p.h)})`;
    return null;
  };
  for (const p of sc) {
    if (["walls", "roof"].includes(p.group) || (p.group === "structure" && !p.level)) continue;
    const key = `${p.level || 0}:${p.group === "furniture" ? "furniture" : p.group}:${p.mat}`;
    if (!byMat.has(key)) byMat.set(key, []);
    const t = T(p); if (t) byMat.get(key).push(t);
  }
  L(`// ---- windows, doors, fittings and furniture, one part per material ----`);
  const entries = [];
  for (const [key, list] of byMat) {
    const [lvl, grp, mat] = key.split(":");
    const name = `${grp}_${mat}${N > 1 ? `_f${lvl}` : ""}`.toLowerCase();
    L(`const ${name} = LEVELS > ${lvl} ? join([\n  ${list.join(",\n  ")},\n]) : null;`);
    entries.push({ name, mat, furn: grp === "furniture" });
  }
  L(``);
  L(`const parts = {`);
  levels.forEach((Lv, i) => L(`  walls${N > 1 ? `_f${i}` : ""}: { shape: walls_${i}, color: "${MATERIALS.Wall_Plaster.color}" },`));
  L(`  slab: { shape: slab, color: "${MATERIALS.Concrete.color}" },`);
  for (const e of entries) L(`  ${e.name}: { shape: ${e.furn ? `FURNISH ? ${e.name} : null` : e.name}, color: "${MATERIALS[e.mat]?.color || "#cccccc"}" },`);
  L(`  roof: { shape: VIEW === 0 && LEVELS === ${N} ? roofSkin : null, color: "${MATERIALS[S.roof.type === "flat" ? "Roof_Membrane" : "Roof_Tile"].color}" },`);
  L(`  gable_walls: { shape: VIEW === 0 && LEVELS === ${N} ? gables : null, color: "${MATERIALS.Wall_Render.color}" },`);
  L(`};`);
  L(`return assembly(Object.fromEntries(Object.entries(parts).filter(([, p]) => p.shape)));`);
  return out.join("\n");
}

/** Everything at once. */
// questions are asked of the plan as read (answers not applied), so an answered question stays listed and can be changed
export function buildAll(plan, opts = {}) {
  const p = applyAnswers(plan, plan.answers || {});
  const M = resolve(p);
  const mat = materials(M);
  return { plan: p, model: M, svg: blueprintSVG(M, opts), code: brepcodeModel(M), materials: mat, md: materialsMarkdown(mat, p), csv: materialsCSV(mat), questions: allQuestions({ ...plan, answers: {} }), checks: checks(M), scene: buildScene(M, { view: opts.view || "full", cutH: opts.cutH ?? 1.2, furnish: M.S.furnish }) };
}

// ---------- additions: rooms, openings, fixtures, decks and whole storeys marked "phase": "new" ----------
/** Does this plan carry an addition (anything marked new)? */
export function hasAddition(plan) {
  const lv = [plan, ...(plan.levels || [])];
  return lv.some((L) => L.phase === "new" || (L.rooms || []).some((r) => r.phase === "new") || (L.openings || []).some((o) => o.phase === "new") || (L.fixtures || []).some((f) => f.phase === "new"))
    || (plan.decks || []).some((d) => d.phase === "new");
}
/** The plan with the addition built: anything marked "removed" (a back door the addition covers) taken out. */
export function withAddition(plan) {
  const p = structuredClone(plan);
  const strip = (L) => { L.openings = (L.openings || []).filter((o) => o.phase !== "removed"); L.fixtures = (L.fixtures || []).filter((f) => f.phase !== "removed"); L.rooms = (L.rooms || []).filter((r) => r.phase !== "removed"); };
  strip(p); (p.levels || []).forEach(strip);
  return p;
}
/** The plan as the house stands today: everything marked new taken out, with the openings and fixtures that belong to it. */
export function existingOnly(plan) {
  const p = structuredClone(plan);
  const strip = (L) => {
    const gone = new Set((L.rooms || []).filter((r) => r.phase === "new").map((r) => r.id));
    L.rooms = (L.rooms || []).filter((r) => !gone.has(r.id));
    L.openings = (L.openings || []).filter((o) => o.phase !== "new" && !gone.has(o.from) && !gone.has(o.to) && !gone.has(o.room));
    L.fixtures = (L.fixtures || []).filter((f) => f.phase !== "new" && !gone.has(f.room));
    if (L.labels) L.labels = L.labels.filter((l) => !gone.has(String(l.target || "").split("#")[0]));
  };
  strip(p);
  p.decks = (p.decks || []).filter((d) => d.phase !== "new");
  p.levels = (p.levels || []).filter((L) => L.phase !== "new").map((L) => { strip(L); return L; }).filter((L) => L.rooms.length);
  return p;
}
