// The plan editor UI. Tools: Select (drag walls, doors, windows, fittings; click to edit), Room (draw one), Split
// (draw a new wall through a room), Door, Window, Stairs. All changes go through editops.js, so a change the
// house can't take is refused with the reason instead of breaking the plan.
import { resolve } from "./floorplan.js";
import * as ops from "./editops.js";
import { stairLayout, stairSummary } from "./stairs.js";
import { footprint, moveProp, updateProp, deleteProp } from "./propsplan.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clone = (o) => JSON.parse(JSON.stringify(o));
const bigRect = (rm) => [...rm.rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];

export const TOOLS = [
  { id: "select", label: "Select", key: "V", hint: "Drag a wall, a room corner, a door, window or fitting. Drag the ends of a selected door or window to resize it. Click anything to edit it." },
  { id: "room", label: "Room", key: "M", hint: "Drag out a new room. Next to the house it shares the outside wall." },
  { id: "split", label: "Split", key: "S", hint: "Drag across a room to put a wall there. A click splits it across its long side." },
  { id: "door", label: "Door", key: "D", hint: "Click a wall. Between rooms you get an internal door, on an outside wall a door to the garden." },
  { id: "window", label: "Window", key: "W", hint: "Click an outside wall." },
  { id: "stairs", label: "Stairs", key: "T", hint: "Click inside a room. The floor above gets the hole automatically." },
  { id: "prop", label: "Add item", key: "P", hint: "Click where it stands, then pick from the library: furniture, kitchens, trees and shrubs, cars, sheds, fences. Or bring your own: a free model, a photo, or a 3D file." },
];

/**
 * opts: { host, panel, getPlan, getLevel, commit(plan, note), toast(msg) }
 * commit is called once per finished change; previews while dragging only redraw the editor.
 */
const Y = (v) => -v;
function fixtureDetail(fx) {
  const [x0, y0, x1, y1] = fx.rect, w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = Math.min(w, h);
  const rr = (a, b, c, d, r = 0.06) => `<rect x="${a}" y="${Y(d)}" width="${c - a}" height="${d - b}" rx="${r}" class="d"/>`;
  switch (fx.type) {
    case "bath": return rr(x0 + 0.06, y0 + 0.06, x1 - 0.06, y1 - 0.06, Math.min(0.2, m / 3)) + `<circle cx="${w < h ? cx : x1 - 0.18}" cy="${Y(w < h ? y1 - 0.18 : cy)}" r="0.035" class="d"/>`;
    case "wc": { const along = h >= w; return along ? rr(x0 + 0.04, y1 - 0.16, x1 - 0.04, y1 - 0.02, 0.03) + `<ellipse cx="${cx}" cy="${Y(cy - 0.06)}" rx="${w * 0.36}" ry="${h * 0.3}" class="d"/>` : rr(x1 - 0.16, y0 + 0.04, x1 - 0.02, y1 - 0.04, 0.03) + `<ellipse cx="${cx - 0.06}" cy="${Y(cy)}" rx="${w * 0.3}" ry="${h * 0.36}" class="d"/>`; }
    case "basin": return `<ellipse cx="${cx}" cy="${Y(cy)}" rx="${w * 0.36}" ry="${h * 0.32}" class="d"/><circle cx="${cx}" cy="${Y(cy)}" r="0.025" class="d"/>`;
    case "counter": {
      const long = w >= h, L = long ? w : h, out = [];
      out.push(long ? `<line x1="${x0}" y1="${Y(y0 + 0.03)}" x2="${x1}" y2="${Y(y0 + 0.03)}" class="d"/>` : `<line x1="${x0 + 0.03}" y1="${Y(y0)}" x2="${x0 + 0.03}" y2="${Y(y1)}" class="d"/>`);
      const at = (f) => long ? [x0 + L * f, cy] : [cx, y0 + L * f];
      const [sx, sy] = at(0.3); out.push(rr(sx - (long ? 0.25 : 0.2), sy - (long ? 0.2 : 0.25), sx + (long ? 0.25 : 0.2), sy + (long ? 0.2 : 0.25), 0.06));
      const [hx, hy] = at(0.72); for (const [dx, dy] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) out.push(`<circle cx="${hx + dx}" cy="${Y(hy + dy)}" r="0.07" class="d"/>`);
      return out.join("");
    }
    case "tall": return `<line x1="${x0}" y1="${Y(y0)}" x2="${x1}" y2="${Y(y1)}" class="d"/><line x1="${x0}" y1="${Y(y1)}" x2="${x1}" y2="${Y(y0)}" class="d"/>`;
    case "boiler": case "cylinder": return `<circle cx="${cx}" cy="${Y(cy)}" r="${m * 0.35}" class="d"/>`;
    default: return "";
  }
}
/** a door with its leaf and swing, or a window with its frame lines; plus handles to resize when selected */
function openingDetail(op, raw, on) {
  const [fx0, fy0, fx1, fy1] = op.foot, horiz = op.axis === "h", w = op.width, c = op.c;
  const into = op.toSide >= 0 ? 1 : -1, face = horiz ? (into > 0 ? op.wall[1] : op.wall[0]) : (into > 0 ? op.wall[1] : op.wall[0]);
  const P = (along, across) => horiz ? [along, across] : [across, along];
  const pt = (q) => `${q[0]} ${Y(q[1])}`;
  const out = [`<g class="ed-op ${op.isDoor ? "door" : "win"}${on ? " sel" : ""}" data-op="${op.id}">`];
  out.push(`<rect x="${fx0}" y="${Y(fy1)}" width="${fx1 - fx0}" height="${fy1 - fy0}" class="gap"/>`);
  // a fatter invisible target, so thin internal doors are easy to grab
  const padA = horiz ? 0 : 0.1, padB = horiz ? 0.1 : 0;
  out.push(`<rect x="${fx0 - padA}" y="${Y(fy1 + padB)}" width="${fx1 - fx0 + 2 * padA}" height="${fy1 - fy0 + 2 * padB}" class="hit"/>`);
  if (op.isDoor) {
    const swing = (raw.swing === "out" ? -1 : 1) * into, leaves = raw.leaves || 1, hingeHigh = raw.hinge === "high";
    const fc = swing === into ? face : (horiz ? (into > 0 ? op.wall[0] : op.wall[1]) : (into > 0 ? op.wall[0] : op.wall[1]));
    const legs = leaves >= 2 ? [[c - w / 2, w / 2, 1], [c + w / 2, w / 2, -1]] : [[hingeHigh ? c + w / 2 : c - w / 2, w, hingeHigh ? -1 : 1]];
    for (const [h0, len, dir] of legs) {
      const hinge = P(h0, fc), tipL = P(h0, fc + swing * len), shut = P(h0 + dir * len, fc);
      // arc from the open leaf tip round to the closed position, centred on the hinge: pick the short way round
      const v1 = [tipL[0] - hinge[0], -(tipL[1] - hinge[1])], v2 = [shut[0] - hinge[0], -(shut[1] - hinge[1])];
      const sweep = v1[0] * v2[1] - v1[1] * v2[0] > 0 ? 1 : 0;
      out.push(`<line x1="${hinge[0]}" y1="${Y(hinge[1])}" x2="${tipL[0]}" y2="${Y(tipL[1])}" class="leaf"/>`);
      out.push(`<path d="M${pt(tipL)} A${len} ${len} 0 0 ${sweep} ${pt(shut)}" class="swing"/>`);
    }
  } else {
    const a = horiz ? fy0 : fx0, b = horiz ? fy1 : fx1, t = b - a;
    for (const f of [0.38, 0.62]) { const q0 = P(c - w / 2, a + t * f), q1 = P(c + w / 2, a + t * f); out.push(`<line x1="${q0[0]}" y1="${Y(q0[1])}" x2="${q1[0]}" y2="${Y(q1[1])}" class="pane"/>`); }
  }
  if (on) for (const [end, along] of [["lo", c - w / 2], ["hi", c + w / 2]]) {
    const m = P(along, (horiz ? (fy0 + fy1) : (fx0 + fx1)) / 2);
    out.push(`<rect x="${m[0] - 0.07}" y="${Y(m[1]) - 0.07}" width="0.14" height="0.14" rx="0.03" class="ed-ophandle" data-end="${end}" data-op="${op.id}"/>`);
  }
  out.push(`</g>`);
  return out.join("");
}
/** a dimension line from a to b (plan coords), pushed off by n (unit normal) * off, with its length in the middle */
function dimLine(a, b, n, off, label) {
  const A = [a[0] + n[0] * off, a[1] + n[1] * off], Bp = [b[0] + n[0] * off, b[1] + n[1] * off];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.05) return "";
  const t = label ?? len.toFixed(2), mx = (A[0] + Bp[0]) / 2, my = (A[1] + Bp[1]) / 2, vert = Math.abs(b[0] - a[0]) < 1e-6;
  const tick = (q) => `<line x1="${q[0] - 0.06}" y1="${Y(q[1] - 0.06)}" x2="${q[0] + 0.06}" y2="${Y(q[1] + 0.06)}" class="ed-dim t"/>`;
  const tw = 0.11 * t.length + 0.12;
  return `<g class="ed-dims"><line x1="${a[0]}" y1="${Y(a[1])}" x2="${A[0] + n[0] * 0.06}" y2="${Y(A[1] + n[1] * 0.06)}" class="ed-dim x"/><line x1="${b[0]}" y1="${Y(b[1])}" x2="${Bp[0] + n[0] * 0.06}" y2="${Y(Bp[1] + n[1] * 0.06)}" class="ed-dim x"/>`
    + `<line x1="${A[0]}" y1="${Y(A[1])}" x2="${Bp[0]}" y2="${Y(Bp[1])}" class="ed-dim"/>${tick(A)}${tick(Bp)}`
    + `<g transform="translate(${mx} ${Y(my)})${vert ? " rotate(-90)" : ""}"><rect x="${-tw / 2}" y="-0.13" width="${tw}" height="0.26" rx="0.07" class="ed-dimbg"/><text y="0.065" class="ed-dimtxt">${t}</text></g></g>`;
}

export function mountEditor(opts) {
  const { host, panel, getPlan, getLevel, commit, toast } = opts;
  let tool = "select", sel = null, mergeFrom = null, preview = null, gesture = null;

  const level = () => getLevel();
  const resolved = (plan) => { const M = resolve(clone(plan)); return { M, L: (M.levels || [M])[Math.min(level(), (M.levels || [M]).length - 1)] }; };
  const floor = (plan) => ops.floorsOf(plan)[level()];

  function apply(res, { final = true } = {}) {
    if (res.error) { if (final) toast(res.error, true); return false; }
    if (!final) { preview = res.plan; draw(); return true; }
    preview = null;
    if (res.select) sel = res.select;
    commit(res.plan, res.note);
    return true;
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    const plan = preview || getPlan();
    let M, L;
    try { ({ M, L } = resolved(plan)); } catch { return; }
    const F = floor(plan), ext = M.S.extWall, pad = 1.6;
    // a plan started on the blank grid keeps its sheet (plan.canvas) so there is room to draw; nothing drawn yet = just the sheet
    const has = !M.empty, cv = plan.canvas || (has ? null : [0, 0, 16, 12]);
    const o = !has ? cv : cv ? [Math.min(M.outer[0] - pad, cv[0]) + pad, Math.min(M.outer[1] - pad, cv[1]) + pad, Math.max(M.outer[2] + pad, cv[2]) - pad, Math.max(M.outer[3] + pad, cv[3]) - pad] : M.outer;
    // things placed outside (a car, a shed, a pergola) stay on the sheet too
    const pp = (plan.props || []).filter((x) => (x.level || 0) === level() && x.at).flatMap(footprint);
    const vo = pp.length ? [Math.min(o[0], ...pp.map((q) => q[0])), Math.min(o[1], ...pp.map((q) => q[1])), Math.max(o[2], ...pp.map((q) => q[0])), Math.max(o[3], ...pp.map((q) => q[1]))] : o;
    const vb = [vo[0] - pad, -(vo[3] + pad), vo[2] - vo[0] + 2 * pad, vo[3] - vo[1] + 2 * pad];
    const outX = new Set(), outY = new Set();
    for (const e of L.envEdges) (e.axis === "v" ? outX : outY).add(+(e.side < 0 ? e.c + ext : e.c - ext).toFixed(3));
    const isOut = (axis, c) => [...(axis === "x" ? outX : outY)].some((v) => Math.abs(v - c) < ops.BAND);
    const S = [];
    const takeoff = opts.getMode?.() === "takeoff";
    S.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(" ")}" class="edsvg tool-${tool}${takeoff ? " takeoff" : ""}">`);
    S.push(`<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" class="ed-bg"/>`);
    // a faint 0.5 m grid
    for (let x = Math.ceil(vb[0] / 0.5) * 0.5; x < vb[0] + vb[2]; x += 0.5) S.push(`<line x1="${x}" y1="${vb[1]}" x2="${x}" y2="${vb[1] + vb[3]}" class="ed-grid${Math.abs(x % 1) < 1e-6 ? " m" : ""}"/>`);
    for (let y = Math.ceil(vb[1] / 0.5) * 0.5; y < vb[1] + vb[3]; y += 0.5) S.push(`<line x1="${vb[0]}" y1="${y}" x2="${vb[0] + vb[2]}" y2="${y}" class="ed-grid${Math.abs(y % 1) < 1e-6 ? " m" : ""}"/>`);
    if (!has) S.push(`<text x="${vb[0] + vb[2] / 2}" y="${vb[1] + vb[3] / 2 - 0.2}" text-anchor="middle" font-size="0.5" font-weight="650" fill="#1f4fd8" pointer-events="none">Drag anywhere to draw your first room</text><text x="${vb[0] + vb[2] / 2}" y="${vb[1] + vb[3] / 2 + 0.5}" text-anchor="middle" font-size="0.32" fill="#6b7a99" pointer-events="none">Each square is 0.5 m. Draw more rooms beside it, then add doors, windows and things from the library.</text>`);
    S.push(`<g>${L.env.map((r) => `<rect x="${r[0]}" y="${-r[3]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" class="ed-wall"/>`).join("")}</g>`);
    for (const rm of L.rooms) {
      const on = sel?.kind === "room" && sel.id === rm.id, mf = mergeFrom === rm.id;
      S.push(`<g class="ed-room${on ? " sel" : ""}${mf ? " merge" : ""}" data-room="${rm.id}" data-fin="${esc(rm.finish || "laminate")}">${rm.rects.map((r) => `<rect x="${r[0]}" y="${-r[3]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`).join("")}</g>`);
    }
    for (const v of L.voids || []) S.push(`<rect x="${v[0]}" y="${-v[3]}" width="${v[2] - v[0]}" height="${v[3] - v[1]}" class="ed-void"/>`);
    for (const fx of (F.fixtures || []).filter((f) => !f.hide)) {
      const r = fx.rect, on = sel?.kind === "fixture" && sel.id === fx.id;
      S.push(`<g class="ed-fx${on ? " sel" : ""}" data-fx="${fx.id}"><rect x="${r[0]}" y="${-r[3]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`);
      S.push(fixtureDetail(fx));
      if (fx.type === "stair") {
        // treads, landing and the arrow come from the stair rules, so what you drag is what gets built
        const SL = stairLayout(fx, M.S, M.S.use), mid = (q) => [(q[0] + q[2]) / 2, -(q[1] + q[3]) / 2];
        for (const t of SL.steps) S.push(`<rect x="${t.rect[0]}" y="${-t.rect[3]}" width="${t.rect[2] - t.rect[0]}" height="${t.rect[3] - t.rect[1]}" class="ed-tread"/>`);
        if (SL.landing) { const q = SL.landing.rect; S.push(`<rect x="${q[0]}" y="${-q[3]}" width="${q[2] - q[0]}" height="${q[3] - q[1]}" class="ed-tread"/>`); }
        const f1 = SL.steps.filter((t) => t.dir === SL.steps[0].dir), f2 = SL.steps.filter((t) => t.dir !== SL.steps[0].dir);
        const pts = [mid(f1[0].rect), mid(f1.at(-1).rect), ...(f2.length ? [mid(f2[0].rect), mid(f2.at(-1).rect)] : [])];
        S.push(`<polyline points="${pts.map((q) => q.join(",")).join(" ")}" class="ed-arrow" fill="none"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="0.07" class="ed-arrowhead"/>`);
        if (!SL.ok) S.push(`<rect x="${r[0]}" y="${-r[3]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" class="ed-stairbad"/>`);
      }
      S.push(`</g>`);
    }
    // custom props on this floor: their footprint, turned, with the name
    for (const pr of (plan.props || []).filter((x) => (x.level || 0) === level())) {
      const pts = footprint(pr), on = sel?.kind === "prop" && sel.id === pr.id, fs = 0.16;
      S.push(`<g class="ed-prop${on ? " sel" : ""}" data-prop="${esc(pr.id)}"><polygon points="${pts.map((q) => `${q[0]},${-q[1]}`).join(" ")}"/><line x1="${(pts[0][0] + pts[1][0]) / 2}" y1="${-(pts[0][1] + pts[1][1]) / 2}" x2="${pr.at[0]}" y2="${-pr.at[1]}" class="ed-prop-front"/><text x="${pr.at[0]}" y="${-pr.at[1] + fs * 0.35}" font-size="${fs}" class="ed-prop-name">${esc(pr.name)}</text></g>`);
    }
    for (const rm of L.rooms) {
      const r = bigRect(rm), fs = Math.max(0.14, Math.min(0.3, ((r[2] - r[0]) / Math.max(rm.name.length, 4)) * 1.6));
      S.push(`<text x="${(r[0] + r[2]) / 2}" y="${-(r[1] + r[3]) / 2 - fs * 0.2}" font-size="${fs}" class="ed-name">${esc(rm.name)}</text>`);
      S.push(`<text x="${(r[0] + r[2]) / 2}" y="${-(r[1] + r[3]) / 2 + fs * 1.05}" font-size="${fs * 0.75}" class="ed-size">${(r[2] - r[0]).toFixed(2)} x ${(r[3] - r[1]).toFixed(2)}</text>`);
    }
    if (tool === "select") {
      const seen = new Set();
      for (const rm of L.rooms) for (const r of rm.rects) for (const [axis, c, a, b] of [["x", r[0], r[1], r[3]], ["x", r[2], r[1], r[3]], ["y", r[1], r[0], r[2]], ["y", r[3], r[0], r[2]]]) {
        const key = `${axis}${c.toFixed(3)}${a.toFixed(2)}`;
        if (seen.has(key)) continue; seen.add(key);
        const out = isOut(axis, c);
        const ln = axis === "x" ? `x1="${c}" y1="${-a}" x2="${c}" y2="${-b}"` : `x1="${a}" y1="${-c}" x2="${b}" y2="${-c}"`;
        S.push(`<line ${ln} class="ed-grab ${axis}${out ? " out" : ""}" data-axis="${axis}" data-c="${c}"/>`);
      }
    }
    // doors and windows, drawn the way a plan shows them, on top of the wall grab lines so they can be dragged
    for (const op of L.openings) {
      const on = sel?.kind === "opening" && sel.id === op.id, raw = (F.openings || []).find((x) => x.id === op.id) || {};
      S.push(openingDetail(op, raw, on));
    }
    if (tool === "select") {
      // room corners: drag one to move both of its walls
      const seenC = new Set();
      for (const rm of L.rooms) for (const r of rm.rects) for (const [x, y] of [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]) {
        const k = `${x.toFixed(2)},${y.toFixed(2)}`; if (seenC.has(k)) continue; seenC.add(k);
        S.push(`<rect x="${x - 0.11}" y="${-y - 0.11}" width="0.22" height="0.22" rx="0.05" class="ed-corner" data-x="${x}" data-y="${y}"/>`);
      }
    }
    S.push(dimsFor(plan, L, F));
    if (gesture?.ghost) S.push(gesture.ghost);
    S.push(`</svg><div class="ed-tip hide"></div>`);
    host.innerHTML = S.join("");
    renderPanel(plan, L);
  }

  /** dimensions beside whatever is selected or being dragged, measured from the plan being shown */
  function dimsFor(plan, L, F) {
    const out = [];
    const roomDims = (rm) => { const r = bigRect(rm); out.push(dimLine([r[0], r[3]], [r[2], r[3]], [0, 1], 0.38), dimLine([r[0], r[1]], [r[0], r[3]], [-1, 0], 0.38)); };
    const ids = new Set(gesture?.dimRooms || []);
    if (sel?.kind === "room") ids.add(sel.id);
    for (const rm of L.rooms) if (ids.has(rm.id)) roomDims(rm);
    if (sel?.kind === "opening") {
      const op = L.openings.find((x) => x.id === sel.id);
      if (op) {
        const horiz = op.axis === "h", into = op.toSide >= 0 ? 1 : -1, face = into > 0 ? op.wall[1] : op.wall[0], n = horiz ? [0, into] : [into, 0];
        const P = (along) => horiz ? [along, face] : [face, along];
        const lo = op.c - op.width / 2, hi = op.c + op.width / 2;
        out.push(dimLine(P(lo), P(hi), n, 0.32));
        // how far it sits from the room's corners along that wall
        const rm = L.rooms.find((r) => r.rects.some((q) => horiz ? (q[0] <= lo + 1e-6 && q[2] >= hi - 1e-6 && (Math.abs(q[1] - face) < 0.02 || Math.abs(q[3] - face) < 0.02)) : (q[1] <= lo + 1e-6 && q[3] >= hi - 1e-6 && (Math.abs(q[0] - face) < 0.02 || Math.abs(q[2] - face) < 0.02))));
        const q = rm?.rects.find((q) => horiz ? q[0] <= lo + 1e-6 && q[2] >= hi - 1e-6 : q[1] <= lo + 1e-6 && q[3] >= hi - 1e-6);
        if (q) { const a = horiz ? q[0] : q[1], b = horiz ? q[2] : q[3]; out.push(dimLine(P(a), P(lo), n, 0.32), dimLine(P(hi), P(b), n, 0.32)); }
      }
    }
    if (sel?.kind === "fixture") {
      const fx = (F.fixtures || []).find((x) => x.id === sel.id);
      if (fx) { const r = fx.rect; out.push(dimLine([r[0], r[1]], [r[2], r[1]], [0, -1], 0.25), dimLine([r[2], r[1]], [r[2], r[3]], [1, 0], 0.25)); }
    }
    return out.join("");
  }

  // ------------------------------------------------------------ pointer handling
  const toPlan = (e) => {
    const svg = host.querySelector("svg"), pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, -p.y];
  };
  const tip = (e, text, bad = false) => {
    const t = host.querySelector(".ed-tip"); if (!t) return;
    const b = host.getBoundingClientRect();
    t.classList.remove("hide"); t.classList.toggle("bad", bad);
    t.style.left = `${e.clientX - b.left + 14}px`; t.style.top = `${e.clientY - b.top + 14}px`;
    t.textContent = text;
  };
  const roomAt = (plan, p) => resolved(plan).L.rooms.find((rm) => rm.rects.some((r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3]));

  /** Rooms whose size changed between two plans, as "Name 2.85 x 3.16", for the live readout. */
  function sizeChanges(a, b) {
    const fa = ops.floorsOf(a)[level()], fb = ops.floorsOf(b)[level()];
    return (fb.rooms || []).map((rm) => {
      const old = (fa.rooms || []).find((x) => x.id === rm.id); if (!old) return null;
      const r1 = bigRect(rm), r0 = bigRect(old);
      return Math.abs((r1[2] - r1[0]) - (r0[2] - r0[0])) > 1e-6 || Math.abs((r1[3] - r1[1]) - (r0[3] - r0[1])) > 1e-6 ? `${rm.name} ${(r1[2] - r1[0]).toFixed(2)} x ${(r1[3] - r1[1]).toFixed(2)}` : null;
    }).filter(Boolean).join("   ");
  }

  function drag(e, onMove, onUp) {
    e.preventDefault();
    const move = (ev) => onMove(ev, toPlan(ev));
    const up = (ev) => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); onUp(ev, toPlan(ev)); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  host.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !host.querySelector("svg")) return;
    const plan = getPlan(), p0 = toPlan(e), t = e.target;
    // an empty floor has nothing to select: a drag draws the first room whatever tool is picked
    if (tool === "select" && !floor(plan).rooms.length && !t.closest("[data-prop]")) setTool("room");
    if (tool === "select") {
      const grab = t.closest(".ed-grab"), op = t.closest("[data-op]"), fx = t.closest("[data-fx]"), room = t.closest("[data-room]"), pr = t.closest("[data-prop]");
      const handle = t.closest(".ed-ophandle"), corner = t.closest(".ed-corner");
      if (handle) {
        // drag one end of a door or window: the other end stays put
        const id = handle.dataset.op, end = handle.dataset.end, ro = resolved(plan).L.openings.find((x) => x.id === id);
        const raw = floor(plan).openings.find((x) => x.id === id), w0 = raw.width, at0 = raw.at;
        let last = null;
        drag(e, (ev, p) => {
          let d = ops.snap(ro.axis === "v" ? p[1] - p0[1] : p[0] - p0[0]); if (end === "lo") d = -d;
          const w = Math.max(0.4, Math.round((w0 + d) * 100) / 100); if (w === last) return; last = w;
          const at = Math.round((at0 + (end === "hi" ? 1 : -1) * (w - w0) / 2) * 100) / 100;
          const r = ops.updateOpening(plan, level(), id, { width: w, at });
          tip(ev, r.error ? `Can't: ${r.error}` : `${w.toFixed(2)} m wide`, !!r.error);
          if (!r.error) apply(r, { final: false });
        }, () => { if (last !== null && last !== w0) { const at = Math.round((at0 + (end === "hi" ? 1 : -1) * (last - w0) / 2) * 100) / 100; apply(ops.updateOpening(plan, level(), id, { width: last, at })); } else draw(); });
        return;
      }
      if (corner) {
        // drag a room corner: both of its walls follow
        const cx = +corner.dataset.x, cy = +corner.dataset.y;
        const touching = resolved(plan).L.rooms.filter((rm) => rm.rects.some((r) => [r[0], r[2]].some((v) => Math.abs(v - cx) < ops.BAND) && [r[1], r[3]].some((v) => Math.abs(v - cy) < ops.BAND))).map((rm) => rm.id);
        let last = null;
        const both = (dx, dy) => { let r = dx ? ops.moveWall(plan, level(), "x", cx, dx) : { plan }; if (!r.error && dy) { const r2 = ops.moveWall(r.plan, level(), "y", cy, dy); r = { ...r2, note: [r.note, r2.note].filter(Boolean).join(" ") || undefined }; } return r; };
        drag(e, (ev, p) => {
          const dx = ops.snap(p[0] - p0[0]), dy = ops.snap(p[1] - p0[1]);
          if (last && last[0] === dx && last[1] === dy) return; last = [dx, dy];
          const r = both(dx, dy); gesture = { dimRooms: touching };
          tip(ev, r.error ? `Can't: ${r.error}` : `${dx >= 0 ? "+" : ""}${dx.toFixed(2)}, ${dy >= 0 ? "+" : ""}${dy.toFixed(2)} m`, !!r.error);
          if (!r.error) apply(r, { final: false }); else draw();
        }, () => { gesture = null; if (last && (last[0] || last[1])) apply(both(last[0], last[1])); else draw(); });
        return;
      }
      if (op) {
        sel = { kind: "opening", id: op.dataset.op }; mergeFrom = null;
        const ro = resolved(plan).L.openings.find((x) => x.id === sel.id), at0 = floor(plan).openings.find((x) => x.id === sel.id).at;
        let last = null;
        drag(e, (ev, p) => {
          const d = ops.snap(ro.axis === "v" ? p[1] - p0[1] : p[0] - p0[0]);
          if (d === last) return; last = d;
          const r = ops.updateOpening(plan, level(), sel.id, { at: Math.round((at0 + d) * 100) / 100 });
          tip(ev, r.error ? `Can't: ${r.error}` : `${d >= 0 ? "+" : ""}${d.toFixed(2)} m along the wall`, !!r.error);
          if (!r.error) apply(r, { final: false });
        }, () => { if (last) apply(ops.updateOpening(plan, level(), sel.id, { at: Math.round((at0 + last) * 100) / 100 })); else draw(); });
        draw(); return;
      }
      if (pr) {
        sel = { kind: "prop", id: pr.dataset.prop }; mergeFrom = null;
        let last = null;
        drag(e, (ev, p) => {
          const dx = ops.snap(p[0] - p0[0]), dy = ops.snap(p[1] - p0[1]);
          if (last && last[0] === dx && last[1] === dy) return; last = [dx, dy];
          const r = moveProp(plan, sel.id, dx, dy);
          tip(ev, `${dx.toFixed(2)}, ${dy.toFixed(2)} m`);
          if (!r.error) apply(r, { final: false });
        }, () => { if (last && (last[0] || last[1])) apply(moveProp(plan, sel.id, last[0], last[1])); else draw(); });
        draw(); return;
      }
      if (fx) {
        sel = { kind: "fixture", id: fx.dataset.fx }; mergeFrom = null;
        let last = null;
        drag(e, (ev, p) => {
          const dx = ops.snap(p[0] - p0[0]), dy = ops.snap(p[1] - p0[1]);
          if (last && last[0] === dx && last[1] === dy) return; last = [dx, dy];
          const r = ops.moveFixture(plan, level(), sel.id, dx, dy);
          tip(ev, r.error ? `Can't: ${r.error}` : `${dx.toFixed(2)}, ${dy.toFixed(2)} m`, !!r.error);
          if (!r.error) apply(r, { final: false });
        }, () => { if (last && (last[0] || last[1])) apply(ops.moveFixture(plan, level(), sel.id, last[0], last[1])); else draw(); });
        draw(); return;
      }
      if (grab) {
        const axis = grab.dataset.axis, c = +grab.dataset.c;
        const touching = resolved(plan).L.rooms.filter((rm) => rm.rects.some((r) => (axis === "x" ? [r[0], r[2]] : [r[1], r[3]]).some((v) => Math.abs(v - c) < ops.BAND))).map((rm) => rm.id);
        let last = null;
        drag(e, (ev, p) => {
          const d = ops.snap(axis === "x" ? p[0] - p0[0] : p[1] - p0[1]);
          if (d === last) return; last = d;
          const r = ops.moveWall(plan, level(), axis, c, d); gesture = { dimRooms: touching };
          tip(ev, r.error ? `Can't: ${r.error}` : `${d >= 0 ? "+" : ""}${d.toFixed(2)} m   ${sizeChanges(plan, r.plan)}`, !!r.error);
          if (!r.error) apply(r, { final: false });
        }, () => { gesture = null; if (last) apply(ops.moveWall(plan, level(), axis, c, last)); else draw(); });
        return;
      }
      if (room) {
        const id = room.dataset.room;
        if (mergeFrom && mergeFrom !== id) { const a = mergeFrom; mergeFrom = null; apply(ops.mergeRooms(plan, level(), a, id)); return; }
        sel = { kind: "room", id }; draw(); return;
      }
      sel = null; mergeFrom = null; draw(); return;
    }
    if (tool === "room") {
      drag(e, (ev, p) => {
        const r = [Math.min(p0[0], p[0]), Math.min(p0[1], p[1]), Math.max(p0[0], p[0]), Math.max(p0[1], p[1])].map((v) => ops.snap(v));
        gesture = { ghost: `<rect x="${r[0]}" y="${-r[3]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" class="ed-ghost"/>` };
        draw(); tip(ev, `${(r[2] - r[0]).toFixed(2)} x ${(r[3] - r[1]).toFixed(2)} m`);
      }, (ev, p) => { gesture = null; apply(ops.addRoom(plan, level(), [p0[0], p0[1], p[0], p[1]])); });
      return;
    }
    if (tool === "split") {
      const rm = roomAt(plan, p0);
      if (!rm) { toast("Start inside a room", true); return; }
      const guide = (p) => {
        const dx = Math.abs(p[0] - p0[0]), dy = Math.abs(p[1] - p0[1]);
        const r = rm.rects.find((q) => p0[0] > q[0] && p0[0] < q[2] && p0[1] > q[1] && p0[1] < q[3]) || bigRect(rm);
        // drag direction picks the wall's direction; a plain click cuts across the room's long side
        const axis = dx + dy > 0.2 ? (dx > dy ? "y" : "x") : (r[2] - r[0] > r[3] - r[1] ? "x" : "y");
        const c = ops.snap(axis === "x" ? p0[0] : p0[1]);
        return { axis, c, r };
      };
      const ghostOf = ({ axis, c, r }) => axis === "x" ? `<line x1="${c}" y1="${-r[1]}" x2="${c}" y2="${-r[3]}" class="ed-splitline"/>` : `<line x1="${r[0]}" y1="${-c}" x2="${r[2]}" y2="${-c}" class="ed-splitline"/>`;
      gesture = { ghost: ghostOf(guide(p0)) }; draw();
      drag(e, (ev, p) => { gesture = { ghost: ghostOf(guide(p)) }; draw(); }, (ev, p) => { const g = guide(p); gesture = null; apply(ops.splitRoom(plan, level(), rm.id, g.axis, g.c, p0)); });
      return;
    }
    if (tool === "door" || tool === "window") { apply(ops.addOpening(plan, level(), tool, p0)); return; }
    if (tool === "stairs") { apply(ops.addStair(plan, level(), p0, "n")); return; }
    if (tool === "prop") { opts.onPropAt?.(p0.map((v) => Math.round(v * 100) / 100), level()); return; }
  });

  host.addEventListener("pointermove", (e) => {
    if (!host.querySelector("svg") || (tool !== "door" && tool !== "window" && tool !== "split") || e.buttons) return;
    const p = toPlan(e);
    if (tool === "split") { const rm = roomAt(getPlan(), p); tip(e, rm ? `Split ${rm.name}` : "Start inside a room", !rm); return; }
    const w = ops.wallAt(getPlan(), level(), p);
    tip(e, w ? (w.side ? (tool === "window" ? "Window in the outside wall" : "Door to the garden") : tool === "window" ? "Windows go in outside walls" : "Door between rooms") : "Move onto a wall", !w || (tool === "window" && !w.side));
  });
  host.addEventListener("pointerleave", () => host.querySelector(".ed-tip")?.classList.add("hide"));

  // ------------------------------------------------------------ side panel
  function renderPanel(plan, L) {
    renderPanelMain(plan, L);
    const F = floor(plan), parked = F.parked || [];
    if (!parked.length) return;
    const tray = document.createElement("div"); tray.className = "ep-parked";
    tray.innerHTML = `<h5>Removed (${parked.length})</h5><p class="note">Drag one back onto a room.</p>` + parked.map((fx) =>
      `<div class="pk" data-id="${esc(fx.id)}" title="Drag onto the plan"><span class="grip">⠿</span><span class="nm">${esc(ops.FIXTURE_NAMES[fx.type] || fx.type)}</span><span class="sz">${(fx.rect[2] - fx.rect[0]).toFixed(2)} x ${(fx.rect[3] - fx.rect[1]).toFixed(2)}</span><button class="x" data-del="${esc(fx.id)}" title="Delete for good" aria-label="Delete for good">×</button></div>`).join("");
    panel.append(tray);
    tray.querySelectorAll("[data-del]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); apply(ops.deleteFixture(getPlan(), level(), b.dataset.del)); });
    tray.querySelectorAll(".pk").forEach((item) => item.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("[data-del]")) return;
      e.preventDefault();
      const id = item.dataset.id, plan0 = getPlan();
      const chip = Object.assign(document.createElement("div"), { className: "pk-ghost", textContent: item.querySelector(".nm").textContent });
      document.body.append(chip);
      const overPlan = (ev) => { const b = host.getBoundingClientRect(); return ev.clientX > b.left && ev.clientX < b.right && ev.clientY > b.top && ev.clientY < b.bottom; };
      const move = (ev) => {
        chip.style.left = `${ev.clientX + 12}px`; chip.style.top = `${ev.clientY + 12}px`;
        if (overPlan(ev)) {
          const r = ops.placeParked(plan0, level(), id, toPlan(ev));
          chip.classList.toggle("bad", !!r.error); chip.textContent = r.error || item.querySelector(".nm").textContent;
          if (!r.error) { preview = r.plan; draw(); } else if (preview) { preview = null; draw(); }
        } else if (preview) { preview = null; draw(); }
      };
      const up = (ev) => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); chip.remove();
        preview = null;
        if (overPlan(ev)) apply(ops.placeParked(plan0, level(), id, toPlan(ev))); else draw();
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); move(e);
    }));
  }
  function renderPanelMain(plan, L) {
    const F = floor(plan);
    const tl = TOOLS.find((t) => t.id === tool);
    // Takeoff mode: with nothing selected the panel is the running take-off of the plan being shown (live while dragging)
    if (!sel && opts.getMode?.() === "takeoff" && opts.takeoffPanel) { opts.takeoffPanel(panel, plan); return; }
    if (!sel) { panel.innerHTML = `<h4>${esc(tl.label)}</h4><p class="note">${esc(tl.hint)}</p><p class="note">Keys: ${TOOLS.map((t) => `${t.key} ${t.label.toLowerCase()}`).join(", ")}, Delete removes, Ctrl+Z undoes.</p>`; return; }
    if (sel.kind === "room") {
      const rm = (F.rooms || []).find((r) => r.id === sel.id); if (!rm) { sel = null; return renderPanelMain(plan, L); }
      const r = bigRect(rm);
      panel.innerHTML = `<h4>${esc(rm.name)}</h4>
        <label>Name</label><input id="ep-name" value="${esc(rm.name)}">
        <div class="row2"><div><label>Width (m)</label><input id="ep-w" type="number" step="0.05" value="${(r[2] - r[0]).toFixed(2)}"></div>
        <div><label>Depth (m)</label><input id="ep-d" type="number" step="0.05" value="${(r[3] - r[1]).toFixed(2)}"></div></div>
        <p class="note">Width moves the right-hand wall, depth the top wall${rm.rects.length > 1 ? " (of the main part of this L-shaped room)" : ""}.</p>
        <label>Floor finish</label><select id="ep-fin">${["carpet", "laminate", "engineered wood", "vinyl"].map((f) => `<option ${f === rm.finish ? "selected" : ""}>${f}</option>`).join("")}</select>
        <div class="ep-actions"><button class="btn" id="ep-merge">${mergeFrom ? "Click the room to join..." : "Merge with..."}</button><button class="btn danger" id="ep-del">Delete room</button></div>`;
      panel.querySelector("#ep-name").onchange = (e) => { const p2 = clone(plan); ops.floorsOf(p2)[level()].rooms.find((x) => x.id === rm.id).name = e.target.value.trim() || rm.name; apply({ plan: p2 }); };
      panel.querySelector("#ep-w").onchange = (e) => apply(ops.resizeRoom(plan, level(), rm.id, "w", parseFloat(e.target.value)));
      panel.querySelector("#ep-d").onchange = (e) => apply(ops.resizeRoom(plan, level(), rm.id, "d", parseFloat(e.target.value)));
      panel.querySelector("#ep-fin").onchange = (e) => { const p2 = clone(plan); ops.floorsOf(p2)[level()].rooms.find((x) => x.id === rm.id).finish = e.target.value; apply({ plan: p2 }); };
      panel.querySelector("#ep-merge").onclick = () => { mergeFrom = rm.id; toast(`Now click the room to join to ${rm.name}`); draw(); };
      panel.querySelector("#ep-del").onclick = () => { const r2 = ops.deleteRoom(plan, level(), rm.id); if (apply(r2)) sel = null; };
      return;
    }
    if (sel.kind === "opening") {
      const o = (F.openings || []).find((x) => x.id === sel.id); if (!o) { sel = null; return renderPanelMain(plan, L); }
      const win = o.type === "window", inside = !!o.from;
      const types = inside ? [["door", "Door"], ["cupboard", "Cupboard door"]] : [["window", "Window"], ["entry", "Outside door"], ["patio", "Patio / French doors"], ["slider", "Sliding door"]];
      panel.innerHTML = `<h4>${esc(o.id.toUpperCase())}</h4>
        <label>Type</label><select id="ep-type">${types.map(([v, t]) => `<option value="${v}" ${v === o.type ? "selected" : ""}>${t}</option>`).join("")}</select>
        <label>Width (m)</label><input id="ep-w" type="number" step="0.05" value="${o.width.toFixed(2)}">
        ${win ? `<div class="row2"><div><label>Sill (m)</label><input id="ep-sill" type="number" step="0.05" value="${(o.sill ?? plan.settings?.sill ?? 0.9).toFixed(2)}"></div><div><label>Head (m)</label><input id="ep-head" type="number" step="0.05" value="${(o.head ?? plan.settings?.head ?? 2.1).toFixed(2)}"></div></div>` : `
        <label>Leaves</label><select id="ep-leaves"><option value="1" ${(o.leaves || 1) === 1 ? "selected" : ""}>Single</option><option value="2" ${(o.leaves || 1) === 2 ? "selected" : ""}>Double</option></select>
        <div class="ep-actions"><button class="btn" id="ep-hinge">Flip hinge side</button><button class="btn" id="ep-swing">Flip swing</button></div>`}
        <p class="note">Drag it along the wall to move it.</p>
        <div class="ep-actions"><button class="btn danger" id="ep-del">Delete</button></div>`;
      const up = (patch) => apply(ops.updateOpening(plan, level(), o.id, patch));
      panel.querySelector("#ep-type").onchange = (e) => up({ type: e.target.value, ...(e.target.value === "patio" ? { leaves: 2, width: Math.max(o.width, 1.5) } : {}), ...(e.target.value === "window" ? { leaves: undefined } : {}) });
      panel.querySelector("#ep-w").onchange = (e) => up({ width: parseFloat(e.target.value) });
      if (win) {
        panel.querySelector("#ep-sill").onchange = (e) => up({ sill: parseFloat(e.target.value) });
        panel.querySelector("#ep-head").onchange = (e) => up({ head: parseFloat(e.target.value) });
      } else {
        panel.querySelector("#ep-leaves").onchange = (e) => up({ leaves: +e.target.value === 2 ? 2 : undefined });
        panel.querySelector("#ep-hinge").onclick = () => up({ hinge: o.hinge === "high" ? undefined : "high" });
        panel.querySelector("#ep-swing").onclick = () => up({ swing: o.swing === "out" ? undefined : "out" });
      }
      panel.querySelector("#ep-del").onclick = () => { apply(ops.deleteOpening(plan, level(), o.id)); sel = null; };
      return;
    }
    if (sel.kind === "prop") {
      const pr = (plan.props || []).find((x) => x.id === sel.id); if (!pr) { sel = null; return renderPanelMain(plan, L); }
      const sz = pr.size || {}, num = (v) => (v > 0 ? (+v).toFixed(2) : "");
      const from = { "meshy-text": "Made by Meshy from words", "meshy-image": "Made by Meshy from a photo", polyhaven: "Poly Haven (CC0, free)", file: "Your own model file", item: "From the Napfold library" }[pr.src?.kind] || "";
      panel.innerHTML = `<h4>${esc(pr.name)}</h4>
        <label>Name</label><input id="ep-name" value="${esc(pr.name)}">
        <label>Real size (m): fill in what you know, it keeps its shape</label>
        <div class="row3"><div><label>Width</label><input id="ep-pw" type="number" step="0.05" min="0" value="${num(sz.w)}"></div><div><label>Depth</label><input id="ep-pd" type="number" step="0.05" min="0" value="${num(sz.d)}"></div><div><label>Height</label><input id="ep-ph" type="number" step="0.05" min="0" value="${num(sz.h)}"></div></div>
        <p class="note">${pr.dims ? `Comes out ${pr.dims.map((v) => v.toFixed(2)).join(" x ")} m (w x d x h).` : "No model stored in this browser yet."} ${esc(from)}</p>
        <label>Turn (degrees)</label><input id="ep-rot" type="number" step="15" value="${pr.rot || 0}">
        <p class="note">Drag it to move it. The short line points to its front.</p>
        <div class="ep-actions"><button class="btn" id="ep-turn">Turn 90 (R)</button><button class="btn" id="ep-model">New model...</button><button class="btn danger" id="ep-del">Delete</button></div>`;
      const sizeNow = () => { const v = (id) => parseFloat(panel.querySelector(id).value); const o = {}; for (const [k, id] of [["w", "#ep-pw"], ["d", "#ep-pd"], ["h", "#ep-ph"]]) if (v(id) > 0) o[k] = v(id); return o; };
      panel.querySelector("#ep-name").onchange = (e) => apply(updateProp(plan, pr.id, { name: e.target.value.trim().slice(0, 60) || pr.name }));
      for (const id of ["#ep-pw", "#ep-pd", "#ep-ph"]) panel.querySelector(id).onchange = () => apply(updateProp(plan, pr.id, { size: sizeNow() }));
      panel.querySelector("#ep-rot").onchange = (e) => apply(updateProp(plan, pr.id, { rot: parseFloat(e.target.value) || 0 }));
      panel.querySelector("#ep-turn").onclick = () => apply(updateProp(plan, pr.id, { rot: (pr.rot || 0) + 90 }));
      panel.querySelector("#ep-model").onclick = () => opts.onPropModel?.(pr.id);
      panel.querySelector("#ep-del").onclick = () => { if (apply(deleteProp(plan, pr.id))) { opts.onPropDeleted?.(pr.id); sel = null; } };
      return;
    }
    if (sel.kind === "fixture") {
      const fx = (F.fixtures || []).find((x) => x.id === sel.id); if (!fx) { sel = null; return renderPanelMain(plan, L); }
      let stairInfo = "";
      if (fx.type === "stair") {
        const { M: SM } = resolved(plan), SL = stairLayout(fx, SM.S, SM.S.use);
        stairInfo = `<p class="note ${SL.ok ? "ok" : "warn"}">${esc(stairSummary(SL))}</p>
          <div class="ep-actions"><button class="btn${SL.shape === "straight" ? " on" : ""}" id="ep-straight">Straight</button><button class="btn${SL.shape === "u" ? " on" : ""}" id="ep-dogleg">Dog-leg</button>${SL.ok ? "" : `<button class="btn primary" id="ep-fit">Fit to the rules</button>`}</div>`;
      }
      panel.innerHTML = `<h4>${esc(ops.FIXTURE_NAMES[fx.type] || fx.type)}</h4><p class="note">Drag it to move it, into another room if you like.${fx.type === "stair" ? " The hole in the floor above follows." : ""}</p>${stairInfo}
        <div class="ep-actions">${fx.type === "stair" ? `<button class="btn" id="ep-rot">Turn (R)</button>` : ""}<button class="btn" id="ep-park">Set aside</button><button class="btn danger" id="ep-del">Delete</button></div>`;
      panel.querySelector("#ep-park").onclick = () => { apply(ops.parkFixture(plan, level(), fx.id)); sel = null; };
      panel.querySelector("#ep-rot")?.addEventListener("click", () => apply(ops.rotateStair(plan, level(), fx.id)));
      panel.querySelector("#ep-straight")?.addEventListener("click", () => apply(ops.fitStair(plan, level(), fx.id, "straight")));
      panel.querySelector("#ep-dogleg")?.addEventListener("click", () => apply(ops.fitStair(plan, level(), fx.id, "u")));
      panel.querySelector("#ep-fit")?.addEventListener("click", () => apply(ops.fitStair(plan, level(), fx.id, fx.shape === "u" ? "u" : "straight")));
      panel.querySelector("#ep-del").onclick = () => { apply(ops.deleteFixture(plan, level(), fx.id)); sel = null; };
    }
  }

  // ------------------------------------------------------------ keys
  function onKey(e) {
    if (host.closest(".hide") || /input|select|textarea/i.test(document.activeElement?.tagName || "")) return false;
    const plan = getPlan();
    const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase() && !e.ctrlKey && !e.metaKey);
    if (t) { setTool(t.id); return true; }
    if (e.key === "Escape") { sel = null; mergeFrom = null; setTool("select"); return true; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) {
      if (sel.kind === "prop") { const id = sel.id; if (apply(deleteProp(plan, id))) { opts.onPropDeleted?.(id); sel = null; } return true; }
      const r = sel.kind === "room" ? ops.deleteRoom(plan, level(), sel.id) : sel.kind === "opening" ? ops.deleteOpening(plan, level(), sel.id) : ops.parkFixture(plan, level(), sel.id);
      if (apply(r)) sel = null; return true;
    }
    if (e.key.toLowerCase() === "r" && sel?.kind === "prop") { const pr = (plan.props || []).find((x) => x.id === sel.id); if (pr) apply(updateProp(plan, pr.id, { rot: (pr.rot || 0) + 90 })); return true; }
    if (e.key.toLowerCase() === "r" && sel?.kind === "fixture") { apply(ops.rotateStair(plan, level(), sel.id)); return true; }
    return false;
  }
  function setTool(id) { tool = id; gesture = null; if (id !== "select") { sel = null; mergeFrom = null; } opts.onTool?.(id); draw(); }

  return { draw, setTool, onKey, get tool() { return tool; }, clearSelection() { sel = null; mergeFrom = null; }, select(s) { sel = s; draw(); } };
}
