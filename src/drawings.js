// Elevations and a section, drawn from the same 3D scene as everything else, plus DXF of the floor plans.
// Hidden lines are handled by painting far surfaces first and near ones over them (each surface filled with the
// paper colour and outlined), which is exact for the box-and-slab shapes the house is made of.
import { buildScene, FLOOR_DEPTH } from "./floorplan.js";

const LINE = "#eaf3ff", BG = "#0f3461", FAINT = "#7fa8d8", GLASS = "#2c6aa8", ROOFL = "#9dbbe3";
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const r2 = (v) => Math.round(v * 100) / 100;

// the four elevations: which way the viewer looks, and how plan x / y map to the drawing's left-right
const VIEWS = {
  front: { title: "FRONT ELEVATION", u: (x, y) => x, depth: (x, y) => y, face: "y0" },
  back: { title: "BACK ELEVATION", u: (x, y) => -x, depth: (x, y) => -y, face: "y1" },
  left: { title: "LEFT ELEVATION", u: (x, y) => -y, depth: (x, y) => x, face: "x0" },
  right: { title: "RIGHT ELEVATION", u: (x, y) => y, depth: (x, y) => -x, face: "x1" },
};

/** Surfaces of the house as seen from one side: [{ pts: [[u, z]...], depth, kind }] */
function surfaces(parts, V) {
  const out = [];
  for (const p of parts) {
    if (["furniture", "floors", "fittings"].includes(p.group)) continue;
    // a neighbour's house and the lot fence are context, not the design: drawn faint, never sized or dimensioned
    const ctx = /^(Neighbour|Demolish)_/.test(p.name || "") ? "neighbour" : p.name === "Lot_fence" ? "fence" : null;
    const kind = p.group === "roof" ? (p.mat === "Roof_Tile" || p.mat === "Roof_Membrane" ? "roof" : "wall") : p.mat === "Glass" ? "glass" : p.group === "deck" ? "deck" : p.group === "structure" ? "slab" : "wall";
    if (p.kind === "box") {
      const [x0, y0, z0] = p.min, [x1, y1, z1] = p.max;
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const us = corners.map(([x, y]) => V.u(x, y)), ds = corners.map(([x, y]) => V.depth(x, y));
      out.push({ pts: [[Math.min(...us), z0], [Math.max(...us), z0], [Math.max(...us), z1], [Math.min(...us), z1]], depth: Math.min(...ds), kind, opening: p.group !== "walls", level: p.level || 0, isWall: p.group === "walls", ctx });
    } else if (p.kind === "poly") {
      const c = p.verts.reduce((a, v) => [a[0] + v[0] / p.verts.length, a[1] + v[1] / p.verts.length, a[2] + v[2] / p.verts.length], [0, 0, 0]);
      for (const f of p.faces) {
        const P = f.map((i) => p.verts[i]);
        const n = cross(sub(P[1], P[0]), sub(P[2], P[0]));
        const fc = P.reduce((a, v) => [a[0] + v[0] / P.length, a[1] + v[1] / P.length, a[2] + v[2] / P.length], [0, 0, 0]);
        if (dot(n, sub(fc, c)) < 0) n.forEach((_, k) => (n[k] = -n[k]));
        // keep faces turned toward the viewer: moving along the outward normal brings it closer
        const towards = V.depth(fc[0] + n[0], fc[1] + n[1]) - V.depth(fc[0], fc[1]);
        if (towards >= -1e-9) continue;
        out.push({ pts: P.map(([x, y, z]) => [V.u(x, y), z]), depth: Math.min(...P.map(([x, y]) => V.depth(x, y))), kind, ctx });
      }
    }
  }
  return out.sort((a, b) => b.depth - a.depth);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function frame(title, sheet, M, body, notes = []) {
  const W = 420, H = 297, m = 6, tbX = 300;
  const s = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">`,
    `<defs><pattern id="g" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#1d4a80" stroke-width="0.15"/></pattern>
     <pattern id="rh" width="2" height="2" patternUnits="userSpaceOnUse"><line x1="0" y1="1.6" x2="2" y2="1.6" stroke="${ROOFL}" stroke-width="0.25"/></pattern>
     <pattern id="br" width="3" height="1.4" patternUnits="userSpaceOnUse"><path d="M0 0.7H3M1.5 0V0.7M0 0.7V1.4" stroke="#3d6696" stroke-width="0.12" fill="none"/></pattern>
     <pattern id="cut" width="1.6" height="1.6" patternUnits="userSpaceOnUse"><path d="M0 1.6L1.6 0M-0.4 0.4L0.4 -0.4M1.2 2L2 1.2" stroke="${LINE}" stroke-width="0.3"/></pattern></defs>`,
    `<rect width="${W}" height="${H}" fill="${BG}"/><rect width="${W}" height="${H}" fill="url(#g)"/>`,
    `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${LINE}" stroke-width="0.7"/>`,
    `<line x1="${tbX}" y1="${H - m - 34}" x2="${W - m}" y2="${H - m - 34}" stroke="${LINE}" stroke-width="0.5"/><line x1="${tbX}" y1="${H - m - 34}" x2="${tbX}" y2="${H - m}" stroke="${LINE}" stroke-width="0.5"/>`,
    `<text x="${tbX + 5}" y="${H - m - 25}" font-size="4.4" font-weight="bold" fill="${LINE}">${esc((M.plan.name || "").toUpperCase())}</text>`,
    `<text x="${tbX + 5}" y="${H - m - 18}" font-size="3" fill="#9fd8ff" font-weight="bold">${esc(title)}</text>`,
    `<text x="${tbX + 5}" y="${H - m - 11}" font-size="2.3" fill="#ffb347" font-weight="bold">DRAFT FROM A HAND SKETCH. NOT FOR CONSTRUCTION.</text>`,
    `<text x="${tbX + 5}" y="${H - m - 5}" font-size="2.3" fill="${FAINT}">Napfold</text>`,
    `<text x="${W - m - 5}" y="${H - m - 8}" font-size="6" font-weight="bold" fill="${LINE}" text-anchor="end">${sheet}</text>`,
    ...notes.map((t, i) => `<text x="${m + 6}" y="${H - m - 6 - (notes.length - 1 - i) * 3.6}" font-size="2.3" fill="${FAINT}">${esc(t)}</text>`),
    body, `</svg>`];
  return s.join("\n");
}

/** One elevation drawn into box [bx, by, bw, bh] (paper mm) at scale k (paper mm per metre). Returns svg text. */
function elevation(parts, M, key, bx, by, bw, bh, k, { neighbours = false } = {}) {
  const V = VIEWS[key], all = surfaces(parts, V).filter((f) => f.ctx !== "neighbour" || neighbours), house = all.filter((f) => !f.ctx);
  if (!house.length) return "";
  // placed and sized by the house alone; whatever reaches past the drawing's box (a neighbour, a long fence) is cut off
  // at it, so nothing runs over the next drawing or the sheet's border
  const surf = all;
  const us = house.flatMap((s) => s.pts.map((p) => p[0])), zs = house.flatMap((s) => s.pts.map((p) => p[1]));
  const u0 = Math.min(...us), u1 = Math.max(...us), z0 = Math.min(...zs, -0.25), z1 = Math.max(...zs);
  const ox = bx + (bw - (u1 - u0) * k) / 2, oy = by + bh - 10;
  const X = (u) => ox + (u - u0) * k, Y = (z) => oy - (z - z0) * k;
  const fill = { wall: "url(#br)", roof: "url(#rh)", glass: GLASS, deck: BG, slab: BG };
  // drawn in layers (data-layer 1..4): construction lines, the drawing proper, labels, dimensions.
  // A viewer can reveal them one after another; printed, they simply stack.
  const wire = [], s = [], txt = [], dim = [];
  const CTX = "#4f77a6", ctxS = [];
  for (const f of surf) {
    const d = f.pts.map(([u, z], i) => `${i ? "L" : "M"}${X(u).toFixed(2)} ${Y(z).toFixed(2)}`).join("") + "Z";
    if (f.ctx) { ctxS.push(`<path d="${d}" fill="${BG}" stroke="${CTX}" stroke-width="0.2" stroke-dasharray="${f.ctx === "neighbour" ? "1.2 0.8" : "none"}" stroke-linejoin="round"/>`); continue; }
    if (f.kind !== "wall" || f.opening) wire.push(`<path d="${d}" fill="none" stroke="${FAINT}" stroke-width="0.18"/>`);
    s.push(`<path d="${d}" fill="${BG}"/>`);
    // walls are built from many blocks: draw their joins as faint joints, everything else in full line
    const st = f.kind === "wall" && !f.opening ? `stroke="#3d6696" stroke-width="0.12"` : `stroke="${LINE}" stroke-width="${f.kind === "glass" ? 0.2 : 0.3}"`;
    s.push(`<path d="${d}" fill="${fill[f.kind]}" ${st} stroke-linejoin="round"/>`);
  }
  // a firm outline round each storey's walls
  for (const lv of [...new Set(house.filter((f) => f.isWall).map((f) => f.level))]) {
    const ws = house.filter((f) => f.isWall && f.level === lv), uu = ws.flatMap((f) => f.pts.map((q) => q[0])), zz = ws.flatMap((f) => f.pts.map((q) => q[1]));
    const r = `x="${X(Math.min(...uu))}" y="${Y(Math.max(...zz))}" width="${(Math.max(...uu) - Math.min(...uu)) * k}" height="${(Math.max(...zz) - Math.min(...zz)) * k}" fill="none"`;
    wire.push(`<rect ${r} stroke="${FAINT}" stroke-width="0.25"/>`);
    s.push(`<rect ${r} stroke="${LINE}" stroke-width="0.4"/>`);
  }
  // ground line and storey levels
  wire.push(`<line x1="${X(u0) - 8}" y1="${Y(-0.25)}" x2="${X(u1) + 8}" y2="${Y(-0.25)}" stroke="${FAINT}" stroke-width="0.4"/>`);
  s.push(`<line x1="${X(u0) - 8}" y1="${Y(-0.25)}" x2="${X(u1) + 8}" y2="${Y(-0.25)}" stroke="${LINE}" stroke-width="0.9"/>`);
  const levels = M.levels || [M];
  levels.forEach((L) => {
    const y = Y(L.z || 0);
    txt.push(`<line x1="${X(u1) + 2}" y1="${y}" x2="${X(u1) + 14}" y2="${y}" stroke="${FAINT}" stroke-width="0.25" stroke-dasharray="1 0.8"/><path d="M${X(u1) + 14} ${y} l2 -2 h12" fill="none" stroke="${FAINT}" stroke-width="0.25"/>`);
    txt.push(`<text x="${X(u1) + 16.5}" y="${y - 2.6}" font-size="2" fill="${LINE}">${esc((L.name || "Ground floor").toUpperCase())} +${(L.z || 0).toFixed(2)}</text>`);
  });
  const ridge = z1;
  txt.push(`<text x="${X(u1) + 16.5}" y="${Y(ridge) - 0.6}" font-size="2" fill="${LINE}">RIDGE +${ridge.toFixed(2)}</text><line x1="${X(u1) + 2}" y1="${Y(ridge)}" x2="${X(u1) + 14}" y2="${Y(ridge)}" stroke="${FAINT}" stroke-width="0.25" stroke-dasharray="1 0.8"/>`);
  txt.push(`<text x="${(X(u0) + X(u1)) / 2}" y="${oy + 10}" font-size="2.8" font-weight="bold" fill="${LINE}" text-anchor="middle" letter-spacing="0.3">${V.title}</text>`);
  // dimensions: overall width under the ground line, heights up the left (ground, each floor, eaves, ridge)
  const tick = (x, y) => `<path d="M${x - 0.8} ${y + 0.8}L${x + 0.8} ${y - 0.8}" stroke="${LINE}" stroke-width="0.3"/>`;
  const walls = house.filter((f) => f.isWall), wu = walls.flatMap((f) => f.pts.map((q) => q[0]));
  const w0 = Math.min(...wu), w1 = Math.max(...wu), dy = Y(-0.25) + 4.5;
  dim.push(`<line x1="${X(w0)}" y1="${dy}" x2="${X(w1)}" y2="${dy}" stroke="${LINE}" stroke-width="0.25"/>`, tick(X(w0), dy), tick(X(w1), dy),
    `<line x1="${X(w0)}" y1="${Y(-0.25) + 1}" x2="${X(w0)}" y2="${dy + 1}" stroke="${FAINT}" stroke-width="0.15"/><line x1="${X(w1)}" y1="${Y(-0.25) + 1}" x2="${X(w1)}" y2="${dy + 1}" stroke="${FAINT}" stroke-width="0.15"/>`,
    `<text x="${(X(w0) + X(w1)) / 2}" y="${dy - 0.9}" font-size="2" fill="${LINE}" text-anchor="middle">${Math.round((w1 - w0) * 1000)}</text>`);
  const eaves = Math.max(...walls.flatMap((f) => f.pts.map((q) => q[1])));
  const stops = [...new Set([0, ...levels.map((L) => L.z || 0), eaves, ridge].map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
  const dx = X(u0) - 6;
  dim.push(`<line x1="${dx}" y1="${Y(stops[0])}" x2="${dx}" y2="${Y(stops.at(-1))}" stroke="${LINE}" stroke-width="0.25"/>`);
  stops.forEach((z, i) => {
    dim.push(tick(dx, Y(z)), `<line x1="${dx - 1}" y1="${Y(z)}" x2="${X(w0) - 1}" y2="${Y(z)}" stroke="${FAINT}" stroke-width="0.12"/>`);
    if (i) { const ym = (Y(z) + Y(stops[i - 1])) / 2; dim.push(`<text x="${dx - 1.2}" y="${ym}" font-size="1.8" fill="${LINE}" text-anchor="middle" transform="rotate(-90 ${dx - 1.2} ${ym})">${Math.round((z - stops[i - 1]) * 1000)}</text>`); }
  });
  // a neighbour shown is named as one, so nobody takes it for part of the job
  const nbs = surf.filter((f) => f.ctx === "neighbour");
  if (nbs.length) {
    const nu = nbs.flatMap((f) => f.pts.map((q) => q[0])), nz = nbs.flatMap((f) => f.pts.map((q) => q[1]));
    const cx = Math.min(bx + bw - 12, Math.max(bx + 12, (X(Math.min(...nu)) + X(Math.max(...nu))) / 2)), cy = Math.max(by + 4, Y(Math.max(...nz)) - 1.5);
    ctxS.push(`<text x="${cx}" y="${cy}" font-size="1.8" fill="${CTX}" text-anchor="middle">NEIGHBOUR (EXISTING, NOT IN THIS WORK)</text>`);
  }
  const id = `clip-${key}-${Math.round(bx)}-${Math.round(by)}`;
  // context first and cut to the drawing's box, so the house is always drawn over it (a neighbour nearer the viewer
  // never hides the design) and it never runs over the next drawing or the border
  return `<defs><clipPath id="${id}"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}"/></clipPath></defs><g data-layer="2" clip-path="url(#${id})">${ctxS.join("")}</g><g data-layer="1">${wire.join("")}</g><g data-layer="2">${s.join("")}</g><g data-layer="3">${txt.join("")}</g><g data-layer="4">${dim.join("")}</g>`;
}

/** Sheet A-201: the four elevations at one scale. */
export function elevationsSVG(M, { neighbours = false } = {}) {
  const parts = buildScene(M, { view: "full", furnish: false });
  const o = M.outer, span = Math.max(o[2] - o[0], o[3] - o[1]) + 1;
  // the tallest thing drawn, not just the roof: a rooftop pavilion or a rail stands above it and would run off the sheet
  const top = Math.max(...parts.filter((p) => !["furniture", "floors", "fittings"].includes(p.group) && p.group !== "site").flatMap((p) => (p.verts || (p.max ? [p.max] : [])).map((v) => v[2])), (M.levels || [M]).at(-1).z + M.S.ceiling);
  const cellW = 140, cellH = 125;
  const sc = [50, 75, 100, 125, 150, 200].find((s) => span * (1000 / s) <= cellW - 40 && (top + 0.6) * (1000 / s) <= cellH - 22) || 250;
  const k = 1000 / sc;
  const body = [
    elevation(parts, M, "front", 14, 12, cellW, cellH, k, { neighbours }), elevation(parts, M, "right", 14 + cellW + 8, 12, cellW, cellH, k, { neighbours }),
    elevation(parts, M, "back", 14, 12 + cellH + 6, cellW, cellH, k, { neighbours }), elevation(parts, M, "left", 14 + cellW + 8, 12 + cellH + 6, cellW, cellH, k, { neighbours }),
  ].join("");
  const hasNb = (M.plan.extras?.site?.neighbours || []).length > 0;
  return frame("ELEVATIONS", "A-201", M, body, [`Scale 1:${sc} @ A3. Front = the bottom of the floor plan. Brick and tiles shown as hatching. Dimensions in mm.`,
    ...(hasNb && neighbours ? ["Neighbours' houses dashed and faint, for scale only: existing, not part of this work."] : [])]);
}

/**
 * Sheet A-301: a section cut through the house. axis "x" cuts across at plan x = at, looking toward +x (the cut
 * goes through the stairs by default). Cut walls and floors are hatched; what lies beyond is drawn in outline.
 */
export function sectionSVG(M, { axis = "x", at = null } = {}) {
  const parts = buildScene(M, { view: "full", furnish: true }).filter((p) => p.group !== "site").map((p) => p.kind === "cyl" ? { ...p, kind: "box", min: [p.c[0] - p.r, p.c[1] - p.r, p.c[2]], max: [p.c[0] + p.r, p.c[1] + p.r, p.c[2] + p.h] } : p);
  const stair = (M.plan.fixtures || []).find((f) => f.type === "stair");
  const c = at ?? (stair ? (stair.rect[0] + stair.rect[2]) / 2 : (M.outer[0] + M.outer[2]) / 2);
  const k0 = axis === "x" ? 0 : 1, o0 = 1 - k0;
  const u = (p) => (axis === "x" ? -p[1] : p[0]);   // drawing left-right
  const cutItems = [], beyond = [];
  for (const p of parts) {
    if (p.kind === "box") {
      if (p.min[k0] < c && p.max[k0] > c) cutItems.push({ pts: [[u([0, p.min[1]].map((v, i) => (i === o0 ? p.min[o0] : v))), p.min[2]]], p });
      else if (p.min[k0] >= c) beyond.push(p);
    } else if (p.kind === "poly") {
      const xs = p.verts.map((v) => v[k0]);
      if (Math.min(...xs) < c && Math.max(...xs) > c) cutItems.push({ poly: slicePoly(p, k0, c), p });
      else if (Math.min(...xs) >= c) beyond.push(p);
    }
  }
  const allU = parts.flatMap((p) => p.kind === "box" ? [p.min[o0], p.max[o0]] : p.verts.map((v) => v[o0])).map((v) => (axis === "x" ? -v : v));
  const allZ = parts.flatMap((p) => p.kind === "box" ? [p.min[2], p.max[2]] : p.verts.map((v) => v[2]));
  const u0 = Math.min(...allU), u1 = Math.max(...allU), z0 = Math.min(...allZ), z1 = Math.max(...allZ);
  const sc = [50, 75, 100, 125, 150].find((s) => (u1 - u0) * (1000 / s) <= 250 && (z1 - z0) * (1000 / s) <= 200) || 200;
  const k = 1000 / sc, ox = 40 + (250 - (u1 - u0) * k) / 2, oy = 230;
  const X = (v) => ox + (v - u0) * k, Y = (z) => oy - (z - z0) * k;
  const s = [];
  // beyond: elevation-style, far first
  const V = axis === "x" ? { u: (x, y) => -y, depth: (x, y) => x } : { u: (x, y) => x, depth: (x, y) => y };
  for (const f of surfaces(beyond.filter((p) => p.group !== "floors"), V)) {
    const d = f.pts.map(([uu, z], i) => `${i ? "L" : "M"}${X(uu).toFixed(2)} ${Y(z).toFixed(2)}`).join("") + "Z";
    s.push(`<path d="${d}" fill="${BG}" stroke="${FAINT}" stroke-width="0.2"/>`);
  }
  for (const it of cutItems) {
    const p = it.p;
    if (it.poly) {
      if (it.poly.length < 3) continue;
      const d = it.poly.map(([a, z], i) => `${i ? "L" : "M"}${X(axis === "x" ? -a : a).toFixed(2)} ${Y(z).toFixed(2)}`).join("") + "Z";
      s.push(`<path d="${d}" fill="url(#cut)" stroke="${LINE}" stroke-width="0.45"/>`);
      continue;
    }
    const a = axis === "x" ? -p.max[1] : p.min[0], b = axis === "x" ? -p.min[1] : p.max[0];
    const heavy = ["walls", "structure", "roof"].includes(p.group);
    s.push(`<rect x="${X(a)}" y="${Y(p.max[2])}" width="${(b - a) * k}" height="${(p.max[2] - p.min[2]) * k}" fill="${heavy ? "url(#cut)" : p.mat === "Glass" ? GLASS : BG}" stroke="${LINE}" stroke-width="${heavy ? 0.45 : 0.25}"/>`);
  }
  s.push(`<line x1="${X(u0) - 8}" y1="${Y(-0.25)}" x2="${X(u1) + 8}" y2="${Y(-0.25)}" stroke="${LINE}" stroke-width="0.9"/>`);
  for (const L of M.levels || [M]) {
    const y = Y(L.z || 0);
    s.push(`<line x1="${X(u0) - 14}" y1="${y}" x2="${X(u0) - 2}" y2="${y}" stroke="${FAINT}" stroke-width="0.25" stroke-dasharray="1 0.8"/><text x="${X(u0) - 14}" y="${y - 1}" font-size="2" fill="${LINE}">+${(L.z || 0).toFixed(2)}</text>`);
    const ceil = (L.z || 0) + M.S.ceiling;
    s.push(`<line x1="${X(u1) + 4}" y1="${y}" x2="${X(u1) + 4}" y2="${Y(ceil)}" stroke="${FAINT}" stroke-width="0.25"/><text x="${X(u1) + 6}" y="${(y + Y(ceil)) / 2}" font-size="2" fill="${LINE}">${M.S.ceiling.toFixed(2)} ceiling</text>`);
  }
  s.push(`<text x="${(X(u0) + X(u1)) / 2}" y="${oy + 9}" font-size="2.8" font-weight="bold" fill="${LINE}" text-anchor="middle" letter-spacing="0.3">SECTION A-A</text>`);
  return frame("SECTION A-A", "A-301", M, s.join(""), [`Scale 1:${sc} @ A3. Cut at ${axis} = ${r2(c)} m${stair ? " through the stairs" : ""}, looking ${axis === "x" ? "toward the right of the plan" : "toward the top of the plan"}. Cut parts hatched.`, `Floor zone ${FLOOR_DEPTH * 1000} mm between storeys.`]);
}

/** Cross-section of a convex solid by the plane (axis k0) = c, as [[u, z]...] in order. */
function slicePoly(p, k0, c) {
  const o0 = 1 - k0, pts = [];
  const edges = new Set();
  for (const f of p.faces) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; edges.add(a < b ? `${a},${b}` : `${b},${a}`); }
  for (const e of edges) {
    const [a, b] = e.split(",").map(Number), A = p.verts[a], B = p.verts[b];
    if ((A[k0] - c) * (B[k0] - c) > 0 || A[k0] === B[k0]) continue;
    const t = (c - A[k0]) / (B[k0] - A[k0]);
    pts.push([A[o0] + t * (B[o0] - A[o0]), A[2] + t * (B[2] - A[2])]);
  }
  const cu = pts.reduce((s, q) => s + q[0], 0) / pts.length, cz = pts.reduce((s, q) => s + q[1], 0) / pts.length;
  return pts.sort((a, b) => Math.atan2(a[1] - cz, a[0] - cu) - Math.atan2(b[1] - cz, b[0] - cu));
}

// ------------------------------------------------------------------ DXF (AutoCAD R12, millimetres)
/** Floor plans as DXF: one block of lines per floor, side by side, on layers WALLS / ROOMS / DOORS / WINDOWS / TEXT. */
export function planDXF(M) {
  const levels = M.levels || [M], mm = (v) => Math.round(v * 1000);
  const o = M.outer, gapX = (o[2] - o[0]) + 3;
  const L = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "5"];
  for (const [name, col] of [["WALLS", 7], ["ROOMS", 8], ["DOORS", 4], ["WINDOWS", 5], ["TEXT", 2]]) L.push("0", "LAYER", "2", name, "70", "0", "62", String(col), "6", "CONTINUOUS");
  L.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
  const line = (layer, x1, y1, x2, y2) => L.push("0", "LINE", "8", layer, "10", String(mm(x1)), "20", String(mm(y1)), "11", String(mm(x2)), "21", String(mm(y2)));
  const text = (layer, x, y, h, t) => L.push("0", "TEXT", "8", layer, "10", String(mm(x)), "20", String(mm(y)), "40", String(mm(h)), "1", String(t).replace(/[^\x20-\x7e]/g, ""));
  levels.forEach((Lv, i) => {
    const dx = i * gapX;
    for (const e of Lv.envEdges) e.axis === "h" ? line("WALLS", e.a + dx, e.c, e.b + dx, e.c) : line("WALLS", e.c + dx, e.a, e.c + dx, e.b);
    for (const rm of Lv.rooms) for (const e of rm.edges) e.axis === "h" ? line("WALLS", e.a + dx, e.c, e.b + dx, e.c) : line("WALLS", e.c + dx, e.a, e.c + dx, e.b);
    for (const op of Lv.openings) {
      const f = op.foot, layer = op.isDoor ? "DOORS" : "WINDOWS";
      line(layer, f[0] + dx, f[1], f[2] + dx, f[1]); line(layer, f[2] + dx, f[1], f[2] + dx, f[3]); line(layer, f[2] + dx, f[3], f[0] + dx, f[3]); line(layer, f[0] + dx, f[3], f[0] + dx, f[1]);
    }
    for (const rm of Lv.rooms) {
      const r = [...rm.rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
      text("TEXT", r[0] + 0.15 + dx, (r[1] + r[3]) / 2, 0.18, rm.name);
      text("TEXT", r[0] + 0.15 + dx, (r[1] + r[3]) / 2 - 0.3, 0.12, `${rm.area.toFixed(1)} m2`);
    }
    text("TEXT", o[0] + dx, o[1] - 0.8, 0.3, (Lv.name || "Ground floor").toUpperCase());
  });
  L.push("0", "ENDSEC", "0", "EOF");
  return L.join("\r\n");
}
