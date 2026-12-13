// Editing operations on a plan: pure functions, no DOM. The page's editor, agents and tests all call these.
// Every op takes the plan and a floor index (0 = ground) and returns { plan, error?, note?, select? }.
// The plan passed in is copied first, so a refused edit never leaves a half-changed plan behind.
import { stairSize } from "./stairs.js";
import { resolve } from "./floorplan.js";
import { STANDARDS } from "./library.js";

export const SNAP = 0.05, MIN_ROOM = 0.6, GAP = 0.1, BAND = 0.11;
const clone = (o) => JSON.parse(JSON.stringify(o));
export const floorsOf = (plan) => [plan, ...(plan.levels || [])];
const bigRect = (rm) => [...rm.rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
const overlap1 = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
const newId = (prefix, taken) => { let i = 1; while (taken.has(`${prefix}${i}`)) i++; return `${prefix}${i}`; };
const allIds = (plan) => new Set(floorsOf(plan).flatMap((F) => [...(F.rooms || []), ...(F.openings || []), ...(F.fixtures || []), ...(F.parked || [])].map((x) => x.id)));
export const snap = (v, s = SNAP) => Math.round(v / s) * s;

/** Refuse anything too small or that no longer builds. Returns an error string or null. */
export function checkPlan(plan) {
  for (const F of floorsOf(plan)) for (const rm of F.rooms || []) for (const r of rm.rects)
    if (r[2] - r[0] < MIN_ROOM - 1e-6 || r[3] - r[1] < MIN_ROOM - 1e-6) return `${rm.name} would be under ${MIN_ROOM} m`;
  // stairs and fittings have to stay inside their own room
  for (const F of floorsOf(plan)) for (const fx of F.fixtures || []) {
    if (fx.hide || fx.type !== "stair") continue;
    const rm = (F.rooms || []).find((r) => r.id === fx.room), q = fx.rect;
    const pts = [[q[0] + 0.02, q[1] + 0.02], [q[2] - 0.02, q[1] + 0.02], [q[2] - 0.02, q[3] - 0.02], [q[0] + 0.02, q[3] - 0.02], [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]];
    if (!rm || !pts.every(([x, y]) => rm.rects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]))) return `The stairs would run into a wall of ${rm?.name || "the room"}`;
  }
  try { resolve(clone(plan)); } catch (e) { return e.message; }
  return null;
}

/**
 * After rooms change shape, a door or window may no longer sit on a shared wall. Re-point it at the room that
 * now owns that wall (renamed: { oldId: [newIds] }), and drop it only if nothing fits. Returns the dropped ids.
 */
export function repairOpenings(plan, level, renamed = {}) {
  const F = floorsOf(plan)[level], dropped = [];
  for (let guard = 0; guard < 60; guard++) {
    let msg;
    try { resolve(clone(plan)); return dropped; } catch (e) { msg = e.message; }
    const m = /^opening ([^:]+):/.exec(msg);
    if (!m) return dropped;
    const o = (F.openings || []).find((x) => x.id === m[1]);
    if (!o) { for (const G of floorsOf(plan)) G.openings = (G.openings || []).filter((x) => x.id !== m[1]); continue; }
    let fixed = false;
    for (const key of ["from", "to", "room"]) {
      for (const alt of renamed[o[key]] || []) {
        const save = o[key]; o[key] = alt;
        try { resolve(clone(plan)); fixed = true; break; } catch (e) { if (!new RegExp(`^opening ${o.id}:`).test(e.message)) { fixed = true; break; } o[key] = save; }
      }
      if (fixed) break;
    }
    if (!fixed) { F.openings = F.openings.filter((x) => x !== o); dropped.push(o.id); }
  }
  return dropped;
}

// ---------------------------------------------------------------- parked fittings
// A fitting never blocks a wall edit. Whatever no longer sits inside its own room after an edit is lifted off the
// plan into the floor's `parked` list (which the model, drawings and take-off ignore) and can be placed again.
export const FIXTURE_NAMES = { stair: "Stairs", bath: "Bath", wc: "WC", basin: "Basin", counter: "Kitchen run", tall: "Tall unit", boiler: "Boiler", cylinder: "Hot-water cylinder", shower: "Shower" };
const insideRoom = (rm, q, tol = 0.02) => !!rm && [[q[0] + tol, q[1] + tol], [q[2] - tol, q[1] + tol], [q[2] - tol, q[3] - tol], [q[0] + tol, q[3] - tol]]
  .every(([x, y]) => rm.rects.some((r) => x >= r[0] - 1e-6 && x <= r[2] + 1e-6 && y >= r[1] - 1e-6 && y <= r[3] + 1e-6));
/** Park every fitting that is no longer inside its room (mutates plan). Returns the names parked. */
export function parkStrays(plan, levels = null) {
  const names = [];
  floorsOf(plan).forEach((F, i) => {
    if (levels && !levels.includes(i)) return;
    const keep = [];
    for (const fx of F.fixtures || []) {
      if (fx.hide || insideRoom((F.rooms || []).find((r) => r.id === fx.room), fx.rect)) keep.push(fx);
      else { F.parked = [...(F.parked || []), fx]; names.push(FIXTURE_NAMES[fx.type] || fx.type); }
    }
    F.fixtures = keep;
  });
  return names;
}
const parkedNote = (names) => names.length ? `${names.join(", ")} moved to Removed. Drag ${names.length > 1 ? "them" : "it"} back from the side panel.` : undefined;

/** Set a fitting aside: off the plan, into the Removed list. */
export function parkFixture(plan0, level, id) {
  const plan = clone(plan0), F = floorsOf(plan)[level], fx = (F.fixtures || []).find((f) => f.id === id);
  if (!fx) return { plan: plan0, error: "Not found" };
  F.fixtures = F.fixtures.filter((f) => f.id !== id); F.parked = [...(F.parked || []), fx];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, note: parkedNote([FIXTURE_NAMES[fx.type] || fx.type]) };
}

/** Put a parked fitting back, centred where it is dropped, inside the room under that point. */
export function placeParked(plan0, level, id, p) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  const fx = (F.parked || []).find((f) => f.id === id);
  if (!fx) return { plan: plan0, error: "Not found" };
  const rm = (F.rooms || []).find((r) => r.rects.some((q) => p[0] > q[0] && p[0] < q[2] && p[1] > q[1] && p[1] < q[3]));
  if (!rm) return { plan: plan0, error: "Drop it inside a room" };
  const q = rm.rects.find((q) => p[0] > q[0] && p[0] < q[2] && p[1] > q[1] && p[1] < q[3]);
  const w = fx.rect[2] - fx.rect[0], h = fx.rect[3] - fx.rect[1];
  if (w > q[2] - q[0] || h > q[3] - q[1]) return { plan: plan0, error: `${FIXTURE_NAMES[fx.type] || fx.type} does not fit in ${rm.name}` };
  // centre on the drop point, nudged inside the room, snapped
  let x0 = snap(p[0] - w / 2, 0.05), y0 = snap(p[1] - h / 2, 0.05);
  x0 = Math.min(Math.max(x0, q[0]), q[2] - w); y0 = Math.min(Math.max(y0, q[1]), q[3] - h);
  fx.rect = [x0, y0, x0 + w, y0 + h].map((v) => Math.round(v * 1000) / 1000); fx.room = rm.id;
  F.parked = F.parked.filter((f) => f.id !== id); F.fixtures = [...(F.fixtures || []), fx];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, select: { kind: "fixture", id } };
}

// ---------------------------------------------------------------- walls
/** Move the wall line at c on axis ("x" = a vertical wall, "y" = horizontal) by delta metres. */
export function moveLine(plan0, level, axis, c, delta, { outside = false, ext = 0.3 } = {}) {
  const plan = clone(plan0);
  const k0 = axis === "x" ? 0 : 1, k1 = k0 + 2;
  const near = (v) => Math.abs(v - c) <= BAND;
  for (const F of outside ? floorsOf(plan) : [floorsOf(plan)[level]]) {
    for (const rm of F.rooms || []) for (const r of rm.rects) { if (near(r[k0])) r[k0] += delta; if (near(r[k1])) r[k1] += delta; }
    for (const fx of F.fixtures || []) if (near(fx.rect[k0]) || near(fx.rect[k1])) { fx.rect[k0] += delta; fx.rect[k1] += delta; }
    for (const v of F.voids || []) if (near(v[k0]) || near(v[k1])) { v[k0] += delta; v[k1] += delta; }
    for (const o of F.openings || []) {
      const along = o.side ? (o.side === "top" || o.side === "bottom" ? "x" : "y") : null;
      if (along === axis && near(o.at)) o.at += delta;
    }
  }
  if (outside) for (const d of plan.decks || []) if ([c + ext, c - ext].some((f) => Math.abs(d.rect[k0] - f) <= BAND || Math.abs(d.rect[k1] - f) <= BAND)) { d.rect[k0] += delta; d.rect[k1] += delta; }
  return plan;
}

/** Is the wall line at c on axis part of the outside wall on this floor? */
export function isOutsideLine(plan, level, axis, c) {
  const M = resolve(clone(plan)), L = (M.levels || [M])[level], ext = M.S.extWall;
  return L.envEdges.some((e) => (e.axis === "v") === (axis === "x") && Math.abs((e.side < 0 ? e.c + ext : e.c - ext) - c) < BAND);
}

export function moveWall(plan, level, axis, c, delta) {
  const ext = resolve(clone(plan)).S.extWall, outside = isOutsideLine(plan, level, axis, c);
  const out = moveLine(plan, level, axis, c, delta, { outside, ext });
  const parked = parkStrays(out, outside ? null : [level]);
  const error = checkPlan(out);
  return error ? { plan, error } : { plan: out, note: parkedNote(parked), parked };
}

/** Typed size: width moves the room's right wall, depth its top wall (of its main rectangle). */
export function resizeRoom(plan, level, roomId, which, value) {
  const rm = (floorsOf(plan)[level].rooms || []).find((r) => r.id === roomId);
  if (!rm || !(value > 0)) return { plan, error: "Type a size in metres" };
  const r = bigRect(rm), axis = which === "w" ? "x" : "y", c = which === "w" ? r[2] : r[3], cur = which === "w" ? r[2] - r[0] : r[3] - r[1];
  return moveWall(plan, level, axis, c, Math.round((value - cur) * 100) / 100);
}

// ---------------------------------------------------------------- rooms
/** Draw a new room: refused where it overlaps a room; edges closer than a partition to a neighbour snap to one. */
export function addRoom(plan0, level, rect, name) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  let r = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])].map((v) => snap(v));
  const ext = resolve(clone(plan)).S.extWall;
  // drawn just outside the house: butt it against the outside wall (sharing that wall), never leave a slot
  for (const rm of F.rooms) for (const q of rm.rects) {
    const ox = overlap1(r[0], r[2], q[0], q[2]), oy = overlap1(r[1], r[3], q[1], q[3]);
    if (oy > 0.3) { const g = r[0] - q[2]; if (g > GAP + 1e-6 && g < 0.9) r[0] = q[2] + (g < 0.2 ? GAP : ext); const h = q[0] - r[2]; if (h > GAP + 1e-6 && h < 0.9) r[2] = q[0] - (h < 0.2 ? GAP : ext); }
    if (ox > 0.3) { const g = r[1] - q[3]; if (g > GAP + 1e-6 && g < 0.9) r[1] = q[3] + (g < 0.2 ? GAP : ext); const h = q[1] - r[3]; if (h > GAP + 1e-6 && h < 0.9) r[3] = q[1] - (h < 0.2 ? GAP : ext); }
  }
  for (const rm of F.rooms) for (const q of rm.rects) {
    const ox = overlap1(r[0], r[2], q[0], q[2]), oy = overlap1(r[1], r[3], q[1], q[3]);
    if (ox > 0.05 && oy > 0.05) {
      // overlapping: pull the new room back from whichever side overlaps least, leaving a partition
      const cut = [[r[2] - q[0] + GAP, () => (r[2] = q[0] - GAP)], [q[2] - r[0] + GAP, () => (r[0] = q[2] + GAP)], [r[3] - q[1] + GAP, () => (r[3] = q[1] - GAP)], [q[3] - r[1] + GAP, () => (r[1] = q[3] + GAP)]].sort((a, b) => a[0] - b[0])[0];
      cut[1]();
    } else if (ox > 0.05 && oy > -GAP + 1e-6) { if (r[1] >= q[3] - 0.05) r[1] = q[3] + GAP; else r[3] = q[1] - GAP; }
    else if (oy > 0.05 && ox > -GAP + 1e-6) { if (r[0] >= q[2] - 0.05) r[0] = q[2] + GAP; else r[2] = q[0] - GAP; }
  }
  if (r[2] - r[0] < MIN_ROOM || r[3] - r[1] < MIN_ROOM) return { plan: plan0, error: `A room needs at least ${MIN_ROOM} m each way clear of the rooms around it` };
  const id = newId("room", allIds(plan));
  F.rooms.push({ id, name: name || `Room ${F.rooms.length + 1}`, finish: "laminate", rects: [r.map((v) => Math.round(v * 1000) / 1000)] });
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, select: { kind: "room", id }, note: "New room added. Add a door so it can be reached." };
}

export function deleteRoom(plan0, level, roomId) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  if (F.rooms.length <= 1) return { plan: plan0, error: "A floor needs at least one room" };
  F.rooms = F.rooms.filter((r) => r.id !== roomId);
  F.openings = (F.openings || []).filter((o) => o.from !== roomId && o.to !== roomId && o.room !== roomId);
  // its fittings are kept: parked, ready to be placed in another room
  const gone = (F.fixtures || []).filter((f) => f.room === roomId);
  F.fixtures = (F.fixtures || []).filter((f) => f.room !== roomId);
  if (gone.length) F.parked = [...(F.parked || []), ...gone];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, note: parkedNote(gone.map((f) => FIXTURE_NAMES[f.type] || f.type)) };
}

/** Split a room with a new wall at c (axis "x" = vertical wall) through the rectangle at point p. */
export function splitRoom(plan0, level, roomId, axis, c, p) {
  const plan = clone(plan0), F = floorsOf(plan)[level], rm = F.rooms.find((r) => r.id === roomId);
  if (!rm) return { plan: plan0, error: "Pick a room to split" };
  c = snap(c);
  const k0 = axis === "x" ? 0 : 1, k1 = k0 + 2, o0 = 1 - k0, o1 = o0 + 2;
  const hit = rm.rects.find((r) => p[o0] >= r[o0] - 1e-6 && p[o0] <= r[o1] + 1e-6 && c > r[k0] && c < r[k1]) || rm.rects.find((r) => c > r[k0] && c < r[k1]);
  if (!hit) return { plan: plan0, error: "The new wall has to cross the room" };
  const a = [...hit], b = [...hit];
  a[k1] = c - GAP / 2; b[k0] = c + GAP / 2;
  if (a[k1] - a[k0] < MIN_ROOM || b[k1] - b[k0] < MIN_ROOM) return { plan: plan0, error: `Each side needs at least ${MIN_ROOM} m` };
  // the side that keeps touching the room's other rectangles stays; the far side becomes a new room
  const others = rm.rects.filter((r) => r !== hit);
  const touches = (q) => others.some((r) => overlap1(r[0], r[2], q[0], q[2]) > -1e-6 && overlap1(r[1], r[3], q[1], q[3]) > -1e-6);
  const keepA = others.length === 0 || touches(a) || !touches(b);
  const stay = keepA ? a : b, go = keepA ? b : a;
  rm.rects = [...others, stay];
  // anything else of this room that only touches the new part goes with it
  const id = newId("room", allIds(plan));
  const moving = others.filter((r) => overlap1(r[0], r[2], go[0], go[2]) > -1e-6 && overlap1(r[1], r[3], go[1], go[3]) > -1e-6 && !(overlap1(r[0], r[2], stay[0], stay[2]) > -1e-6 && overlap1(r[1], r[3], stay[1], stay[3]) > -1e-6));
  rm.rects = rm.rects.filter((r) => !moving.includes(r));
  F.rooms.push({ id, name: `${rm.name} (2)`, finish: rm.finish, rects: [go, ...moving] });
  for (const fx of F.fixtures || []) if (fx.room === roomId) { const cx = (fx.rect[k0] + fx.rect[k1]) / 2; if ((cx > c) === (go[k0] > c)) fx.room = id; }
  const dropped = repairOpenings(plan, level, { [roomId]: [id] });
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, select: { kind: "room", id }, note: dropped.length ? `Removed ${dropped.join(", ")}: no longer on a wall` : "Room split. Add a door to the new room." };
}

/** Merge room b into room a: the partition between them goes, the rooms become one. */
export function mergeRooms(plan0, level, aId, bId) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  const A = F.rooms.find((r) => r.id === aId), B = F.rooms.find((r) => r.id === bId);
  if (!A || !B || A === B) return { plan: plan0, error: "Pick two different rooms" };
  let joined = false;
  for (const ra of A.rects) for (const rb of B.rects) {
    for (const [k0, o0] of [[0, 1], [1, 0]]) {
      const k1 = k0 + 2, o1 = o0 + 2;
      if (overlap1(ra[o0], ra[o1], rb[o0], rb[o1]) < 0.3) continue;
      const g1 = rb[k0] - ra[k1], g2 = ra[k0] - rb[k1];
      if (g1 > -1e-6 && g1 < 0.45) { rb[k0] = ra[k1]; joined = true; }
      else if (g2 > -1e-6 && g2 < 0.45) { rb[k1] = ra[k0]; joined = true; }
    }
  }
  if (!joined) return { plan: plan0, error: `${B.name} doesn't share a wall with ${A.name}` };
  A.rects = coalesce([...A.rects, ...B.rects]);
  F.rooms = F.rooms.filter((r) => r !== B);
  F.openings = (F.openings || []).filter((o) => !((o.from === aId && o.to === bId) || (o.from === bId && o.to === aId)));
  for (const o of F.openings) { if (o.from === bId) o.from = aId; if (o.to === bId) o.to = aId; if (o.room === bId) o.room = aId; }
  for (const fx of F.fixtures || []) if (fx.room === bId) fx.room = aId;
  const dropped = repairOpenings(plan, level, {});
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan, select: { kind: "room", id: aId }, note: dropped.length ? `Removed ${dropped.join(", ")}` : `${B.name} merged into ${A.name}` };
}

/** Join rectangles of one room that line up edge to edge into single rectangles. */
export function coalesce(rects) {
  const rs = rects.map((r) => [...r]);
  for (let again = true; again;) {
    again = false;
    outer: for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j], eq = (u, v) => Math.abs(u - v) < 1e-6;
      let m = null;
      if (eq(a[1], b[1]) && eq(a[3], b[3]) && (eq(a[2], b[0]) || eq(b[2], a[0]))) m = [Math.min(a[0], b[0]), a[1], Math.max(a[2], b[2]), a[3]];
      else if (eq(a[0], b[0]) && eq(a[2], b[2]) && (eq(a[3], b[1]) || eq(b[3], a[1]))) m = [a[0], Math.min(a[1], b[1]), a[2], Math.max(a[3], b[3])];
      if (m) { rs.splice(j, 1); rs[i] = m; again = true; break outer; }
    }
  }
  return rs;
}

// ---------------------------------------------------------------- doors and windows
/** Which wall is at point p? Returns { from, to, axis, at } for a partition or { room, side, at } for an outside wall. */
export function wallAt(plan, level, p) {
  const M = resolve(clone(plan)), L = (M.levels || [M])[level], ext = M.S.extWall;
  let best = null;
  const consider = (d, w) => { if (d < 0.35 && (!best || d < best.d)) best = { d, ...w }; };
  for (const A of L.rooms) for (const B of L.rooms) {
    if (A === B) continue;
    for (const ra of A.rects) for (const rb of B.rects) {
      const gx = rb[0] - ra[2];
      if (gx > -1e-6 && gx < 0.45 && p[1] > Math.max(ra[1], rb[1]) && p[1] < Math.min(ra[3], rb[3])) consider(Math.abs(p[0] - (ra[2] + rb[0]) / 2), { from: A.id, to: B.id, axis: "v", at: p[1] });
      const gy = rb[1] - ra[3];
      if (gy > -1e-6 && gy < 0.45 && p[0] > Math.max(ra[0], rb[0]) && p[0] < Math.min(ra[2], rb[2])) consider(Math.abs(p[1] - (ra[3] + rb[1]) / 2), { from: A.id, to: B.id, axis: "h", at: p[0] });
    }
  }
  const outsideAt = (x, y) => !L.env.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]);
  for (const R of L.rooms) for (const r of R.rects) {
    if (p[1] > r[1] && p[1] < r[3]) {
      if (outsideAt(r[0] - ext - 0.02, p[1])) consider(Math.abs(p[0] - (r[0] - ext / 2)), { room: R.id, side: "left", at: p[1] });
      if (outsideAt(r[2] + ext + 0.02, p[1])) consider(Math.abs(p[0] - (r[2] + ext / 2)), { room: R.id, side: "right", at: p[1] });
    }
    if (p[0] > r[0] && p[0] < r[2]) {
      if (outsideAt(p[0], r[1] - ext - 0.02)) consider(Math.abs(p[1] - (r[1] - ext / 2)), { room: R.id, side: "bottom", at: p[0] });
      if (outsideAt(p[0], r[3] + ext + 0.02)) consider(Math.abs(p[1] - (r[3] + ext / 2)), { room: R.id, side: "top", at: p[0] });
    }
  }
  return best;
}

export function addOpening(plan0, level, kind, p) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  const w = wallAt(plan, level, p);
  if (!w) return { plan: plan0, error: "Click on a wall" };
  const std = STANDARDS[plan.settings?.region] || STANDARDS.uk;
  const ids = allIds(plan);
  let o;
  if (kind === "window") {
    if (!w.side) return { plan: plan0, error: "Windows go in outside walls" };
    o = { id: newId("w", ids), type: "window", room: w.room, side: w.side, at: snap(w.at), width: 1.0 };
  } else if (w.side) o = { id: newId("d", ids), type: "entry", room: w.room, side: w.side, at: snap(w.at), width: std.doorEntry };
  else o = { id: newId("d", ids), type: "door", from: w.from, to: w.to, at: snap(w.at), width: std.doorInt };
  F.openings = [...(F.openings || []), o];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error: error.replace(/^opening [^:]+: /, "") } : { plan, select: { kind: "opening", id: o.id } };
}

export function updateOpening(plan0, level, id, patch) {
  const plan = clone(plan0), o = (floorsOf(plan)[level].openings || []).find((x) => x.id === id);
  if (!o) return { plan: plan0, error: "Not found" };
  Object.assign(o, patch);
  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete o[k];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error: error.replace(/^opening [^:]+: /, "") } : { plan };
}

export function deleteOpening(plan0, level, id) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  F.openings = (F.openings || []).filter((o) => o.id !== id);
  return { plan };
}

// ---------------------------------------------------------------- fittings and stairs
export function moveFixture(plan0, level, id, dx, dy) {
  const plan = clone(plan0), fx = (floorsOf(plan)[level].fixtures || []).find((f) => f.id === id);
  if (!fx) return { plan: plan0, error: "Not found" };
  fx.rect = [fx.rect[0] + dx, fx.rect[1] + dy, fx.rect[2] + dx, fx.rect[3] + dy];
  const F = floorsOf(plan)[level], into = (F.rooms || []).find((r) => insideRoom(r, fx.rect));
  if (!into) return { plan: plan0, error: "Keep it inside a room, or press Delete to set it aside" };
  fx.room = into.id;
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan };
}

export function deleteFixture(plan0, level, id) {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  F.fixtures = (F.fixtures || []).filter((f) => f.id !== id);
  F.parked = (F.parked || []).filter((f) => f.id !== id);
  return { plan };
}

/** A stair sized by the rules for the storey height: straight if it fits the room, else a dog-leg. Centred on p. */
export function addStair(plan0, level, p, dir = "n") {
  const plan = clone(plan0), F = floorsOf(plan)[level];
  if (level >= floorsOf(plan).length - 1) return { plan: plan0, error: "Stairs go on a floor with another floor above it" };
  const M = resolve(clone(plan)), L = (M.levels || [M])[level], S = M.S;
  const room = L.rooms.find((rm) => rm.rects.some((r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3]));
  if (!room) return { plan: plan0, error: "Click inside a room" };
  const vert = dir === "n" || dir === "s", id = newId("stairs", allIds(plan));
  let note = "Stairs added, sized for the storey height. The floor above gets the hole automatically.";
  for (const [shape, comfy] of [["straight", true], ["straight", false], ["u", true], ["u", false]]) {
    const { length, width } = stairSize(S, S.use, shape, { comfy });
    const rect = (vert ? [p[0] - width / 2, p[1] - length / 2, p[0] + width / 2, p[1] + length / 2] : [p[0] - length / 2, p[1] - width / 2, p[0] + length / 2, p[1] + width / 2]).map((v) => snap(v, 0.01));
    const fx = { id, type: "stair", room: room.id, rect, dir, ...(shape === "u" ? { shape } : {}) };
    const trial = clone(plan); floorsOf(trial)[level].fixtures = [...(floorsOf(trial)[level].fixtures || []), fx];
    if (!checkPlan(trial)) return { plan: trial, select: { kind: "fixture", id }, note: shape === "u" ? note.replace("Stairs added", "A straight flight would not fit, so a dog-leg stair was added") : note };
  }
  return { plan: plan0, error: `A stair for a ${(S.ceiling + 0.3).toFixed(2)} m storey needs about ${stairSize(S, S.use, "u").length} x ${stairSize(S, S.use, "u").width} m. Make room first.` };
}

/** Resize a stair to pass the rules as a straight flight or a dog-leg, keeping its bottom step where it is. */
export function fitStair(plan0, level, id, shape = "straight") {
  const fx0 = (floorsOf(plan0)[level].fixtures || []).find((f) => f.id === id);
  if (!fx0 || fx0.type !== "stair") return { plan: plan0, error: "Not a stair" };
  const S = resolve(clone(plan0)).S;
  let last = null;
  for (const comfy of [true, false]) {
    const plan = clone(plan0), fx = (floorsOf(plan)[level].fixtures || []).find((f) => f.id === id);
    const { length, width } = stairSize(S, S.use, shape, { comfy }), r = fx.rect, dir = fx.dir || "n";
    const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
    fx.rect = ({ n: [cx - width / 2, r[1], cx + width / 2, r[1] + length], s: [cx - width / 2, r[3] - length, cx + width / 2, r[3]],
      e: [r[0], cy - width / 2, r[0] + length, cy + width / 2], w: [r[2] - length, cy - width / 2, r[2], cy + width / 2] })[dir].map((v) => snap(v, 0.01));
    if (shape === "u") fx.shape = "u"; else delete fx.shape;
    const error = checkPlan(plan);
    if (!error) return { plan, note: `Stairs resized to ${length} x ${width} m${comfy ? "" : " (the tightest size the rules allow)"}.` };
    last = `${error}. It needs at least ${length} x ${width} m: move it, or make the room bigger first.`;
  }
  return { plan: plan0, error: last };
}

/** Turn a stair a quarter turn clockwise about its centre (n -> e -> s -> w). */
export function rotateStair(plan0, level, id) {
  const plan = clone(plan0), fx = (floorsOf(plan)[level].fixtures || []).find((f) => f.id === id);
  if (!fx || fx.type !== "stair") return { plan: plan0, error: "Not a stair" };
  const r = fx.rect, cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, hw = (r[2] - r[0]) / 2, hh = (r[3] - r[1]) / 2;
  fx.rect = [cx - hh, cy - hw, cx + hh, cy + hw].map((v) => snap(v, 0.01));
  fx.dir = { n: "e", e: "s", s: "w", w: "n" }[fx.dir || "n"];
  const error = checkPlan(plan);
  return error ? { plan: plan0, error } : { plan };
}
