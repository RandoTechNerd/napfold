// Start from an address (optional): what stands there now, from OpenStreetMap through the reader's /site route,
// turned into a plan. Two ways on from there:
//   keep   - the building that is there becomes the plan (its outline, its storeys, a front door on the street side),
//            ready to add on to or reshape in the editor;
//   clear  - another plan (the one open, or a sketch read next) is put where it stood, and the old outline stays on
//            the site as "existing, to be demolished".
// Either way the houses round it come in as neighbours (context only, never in the floor plans) and the ground's rise
// as the site's slope. Only plan metres are kept: never the address, never coordinates.
import { clone, DEFAULT_SETTINGS } from "./floorplan.js";

const r2 = (v) => Math.round(v * 100) / 100;
const snap = (v, s = 0.05) => r2(Math.round(v / s) * s);

/** Ask the reader. Returns { building: { poly, storeys, kind }, others, north, ground, region, attribution }. */
export async function lookupSite(address, { proxy, pass, pick = null, signal }) {
  const body = pick ? { lat: pick.lat, lon: pick.lon, cc: pick.cc } : { address };
  const r = await fetch(proxy.replace(/\/$/, "") + "/site", { method: "POST", signal, headers: { "content-type": "application/json", "x-napfold-token": pass || "" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || `Site lookup failed (${r.status})`);
  return d;
}

/** Check the building from photos: the aerial photo (US), street photos near it and the owner's own (File objects),
 *  read for storeys, roof, roof terrace, balconies, awnings and walls. Returns { read, aerial, aerialOutline, street,
 *  used, credits }. The owner's photos are shrunk to 1280 px here and are not kept anywhere. */
export async function lookBuilding(res, { proxy, pass, files = [], signal }) {
  const photos = [];
  for (const f of [...files].slice(0, 4)) {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`${f.name} is not a picture this browser can open.`)); i.src = url; });
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      photos.push({ mime: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] });
    } finally { URL.revokeObjectURL(url); }
  }
  const r = await fetch(proxy.replace(/\/$/, "") + "/look", { method: "POST", signal, headers: { "content-type": "application/json", "x-napfold-token": pass || "" },
    body: JSON.stringify({ look: res?.look || "", poly: res?.building?.poly || [], photos }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || `Photo check failed (${r.status})`);
  return d;
}

/** The ground round the site as a picture: the street map, or (US) the aerial photo, `half` metres each way from the
 *  building, laid out in the plan's own metres. Returns { blob (JPEG), rect [x0, y0, x1, y1] in plan metres, credit }.
 *  `at` is plan.extras.site.at (where the lookup's frame sits in the plan). The picture stays on the device. */
export async function groundPicture(res, at, { proxy, pass, kind = "map", half = 90, px = 2048 }) {
  const r = await fetch(proxy.replace(/\/$/, "") + "/groundmap", { method: "POST", headers: { "content-type": "application/json", "x-napfold-token": pass || "" }, body: JSON.stringify({ look: res.look, kind, half }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || `Map ground failed (${r.status})`);
  const c = Object.assign(document.createElement("canvas"), { width: px, height: px }), g = c.getContext("2d"), k = px / (2 * half);
  g.fillStyle = "#d9d6cf"; g.fillRect(0, 0, px, px);
  // plan metres (y up) to canvas pixels (y down), centred on the building
  const P = ([x, y]) => [(x + half) * k, (half - y) * k];
  await Promise.all(d.pieces.map(async (p) => {
    const img = new Image(); img.src = p.img; await img.decode();
    const [o, u, v] = p.at.map(P);   // where the picture's top-left, top-right and bottom-left corners land
    g.setTransform((u[0] - o[0]) / p.w, (u[1] - o[1]) / p.w, (v[0] - o[0]) / p.h, (v[1] - o[1]) / p.h, o[0], o[1]);
    g.drawImage(img, 0, 0, p.w + 0.6, p.h + 0.6);   // a hair over size, so neighbouring tiles leave no seam
    g.setTransform(1, 0, 0, 1, 0, 0);
  }));
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
  return { blob, rect: [at[0] - half, at[1] - half, at[0] + half, at[1] + half], credit: d.credit };
}

/** Address suggestions while typing: up to 5 { label, lat, lon, cc, exact } (exact = a house number matched). */
export async function suggestAddress(q, { proxy, pass, signal }) {
  const r = await fetch(proxy.replace(/\/$/, "") + "/suggest", { method: "POST", signal, headers: { "content-type": "application/json", "x-napfold-token": pass || "" }, body: JSON.stringify({ q }) });
  if (!r.ok) return [];
  return r.json().catch(() => []);
}

/** A street map round a point, for while the site is looked up: OpenStreetMap tiles at zoom 18, centred in the box. */
export function mapTiles(box, lat, lon, z = 18) {
  const n = 2 ** z, fx = ((lon + 180) / 360) * n, la = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n;
  const W = box.clientWidth || 520, H = box.clientHeight || 220, cx = Math.floor(fx), cy = Math.floor(fy);
  const nx = Math.ceil(W / 512) + 1, ny = Math.ceil(H / 512) + 1, imgs = [];
  for (let dy = -ny; dy <= ny; dy++) for (let dx = -nx; dx <= nx; dx++) {
    const x = cx + dx, y = cy + dy; if (y < 0 || y >= n) continue;
    const left = W / 2 + (x - fx) * 256, top = H / 2 + (y - fy) * 256;
    if (left > W || top > H || left < -256 || top < -256) continue;
    imgs.push(`<img alt="" draggable="false" src="https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px">`);
  }
  return imgs.join("");
}

/**
 * A mapped outline is never quite square: make every wall run across or up the page (each run of walls within 20
 * degrees of an axis takes the run's average line), so it can be built from rectangles. Returns the corners.
 */
export function squareUp(poly) {
  const n = poly.length, cls = [];
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; cls.push(Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? "h" : "v"); }
  // runs of same-direction walls, each a line: h -> its y, v -> its x (weighted by length)
  let start = cls.findIndex((c, i) => c !== cls[(i + n - 1) % n]);
  if (start < 0) return null;
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, a = poly[i], b = poly[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), c = cls[i];
    const v = c === "h" ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2;
    if (runs.length && runs.at(-1).c === c) { const R = runs.at(-1); R.sum += v * L; R.len += L; } else runs.push({ c, sum: v * L, len: L });
  }
  if (runs.length % 2) return null;
  const lines = runs.map((R) => ({ c: R.c, v: snap(R.sum / R.len) }));
  // tiny jogs (under 40 cm) are mapping noise: fold them away
  for (let t = 0; t < 4 && lines.length > 4; t++) {
    let changed = false;
    for (let i = 0; i < lines.length && lines.length > 4; i++) {
      const a = lines[i], b = lines[(i + 2) % lines.length];
      if (a.c === b.c && Math.abs(a.v - b.v) < 0.4) { a.v = snap((a.v + b.v) / 2); lines.splice((i + 1) % lines.length, 1); lines.splice((i + 1) % lines.length, 1); changed = true; }
    }
    if (!changed) break;
  }
  const pts = [];
  for (let i = 0; i < lines.length; i++) { const a = lines[i], b = lines[(i + 1) % lines.length]; pts.push(a.c === "h" ? [b.v, a.v] : [a.v, b.v]); }
  return pts;
}

const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };

/** A square-cornered outline as rectangles [x0, y0, x1, y1], shrunk by t on every side (the outside wall). */
export function toRects(P, t = 0) {
  const xs = [...new Set(P.map((p) => r2(p[0])))].sort((a, b) => a - b), ys = [...new Set(P.map((p) => r2(p[1])))].sort((a, b) => a - b);
  const cells = ys.slice(0, -1).map((y, j) => xs.slice(0, -1).map((x, i) => inside(P, (x + xs[i + 1]) / 2, (y + ys[j + 1]) / 2)));
  // rows of cells into bands, then bands with the same span stacked
  let out = [];
  for (let j = 0; j < cells.length; j++) {
    let i = 0;
    while (i < xs.length - 1) { if (!cells[j][i]) { i++; continue; } const a = i; while (i < xs.length - 1 && cells[j][i]) i++; out.push([xs[a], ys[j], xs[i], ys[j + 1]]); }
  }
  let merged = true;
  while (merged) { merged = false;
    for (let a = 0; a < out.length && !merged; a++) for (let b = 0; b < out.length && !merged; b++) {
      if (a === b) continue; const A = out[a], B = out[b];
      if (Math.abs(A[0] - B[0]) < 1e-6 && Math.abs(A[2] - B[2]) < 1e-6 && Math.abs(A[3] - B[1]) < 1e-6) { out[a] = [A[0], A[1], A[2], B[3]]; out.splice(b, 1); merged = true; }
    } }
  if (!t) return out;
  // the wall goes inside the outline: pull in every edge that lies on the outline (shared edges between rectangles stay)
  const onOutline = (x0, y0, x1, y1) => { const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, e = 0.01, nx = y0 === y1 ? 0 : 1, ny = 1 - nx; return inside(P, mx + nx * e, my + ny * e) !== inside(P, mx - nx * e, my - ny * e); };
  out = out.map(([x0, y0, x1, y1]) => [
    onOutline(x0, y0, x0, y1) ? x0 + t : x0, onOutline(x0, y0, x1, y0) ? y0 + t : y0,
    onOutline(x1, y0, x1, y1) ? x1 - t : x1, onOutline(x0, y1, x1, y1) ? y1 - t : y1].map(r2));
  return out.filter((r) => r[2] - r[0] > 0.6 && r[3] - r[1] > 0.6);
}

const HOUSEY = /^(house|detached|semidetached_house|terrace|residential|bungalow|farm|apartments|cabin|static_caravan|yes)$/;
// unmapped storeys: a guess from what the building is (flats and offices are rarely one or two storeys)
const TALL = /^(apartments|residential|dormitory|hotel|office|commercial|hospital|university|college)$/;
function storeysOf(b, area = 0) { return b.storeys || (TALL.test(b.kind || "") || area > 400 ? 4 : HOUSEY.test(b.kind || "yes") ? 2 : 1); }
// a pitched roof only on something house-sized: a block wider than 14 m, or flats, shops and offices, are flat-roofed
const roofOf = (o) => (TALL.test(o.kind || "") || /^(retail|industrial|warehouse|supermarket|school|church|garage|garages)$/.test(o.kind || "") || Math.min(o.rect[2] - o.rect[0], o.rect[3] - o.rect[1]) > 14 ? "flat" : "gable");

/** The site, shifted so the building's outline starts at x = 0, y = 0 (the plan's own origin). */
function siteParts(res) {
  const sq = squareUp(res.building.poly) || res.building.poly;
  const x0 = Math.min(...sq.map((p) => p[0])), y0 = Math.min(...sq.map((p) => p[1]));
  const sh = ([x, y]) => [r2(x - x0), r2(y - y0)];
  const outline = sq.map(sh);
  const others = (res.others || []).map((o, i) => { const pts = o.pts.map(sh), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r2), poly: pts, storeys: storeysOf(o, polyArea(pts)), kind: o.kind, i }; })
    .filter((o) => o.rect[2] - o.rect[0] > 2 && o.rect[3] - o.rect[1] > 2);
  // everything within 60 m (up to 40 buildings): the block as the map shows it, so the 3D view reads like the street
  const W = Math.max(...outline.map((p) => p[0])), H = Math.max(...outline.map((p) => p[1]));
  const gap = (r) => Math.hypot(Math.max(0, r[0] - W, -r[2]), Math.max(0, r[1] - H, -r[3]));
  const near = others.filter((o) => gap(o.rect) < 60).sort((a, b) => gap(a.rect) - gap(b.rect)).slice(0, 40);
  // a house joined on (row houses) is mapped a few cm into this one: cut it back to meet the wall
  for (const o of near) {
    const r = o.rect, ox = Math.min(r[2], W) - Math.max(r[0], 0), oy = Math.min(r[3], H) - Math.max(r[1], 0);
    if (ox <= 0 || oy <= 0) continue;
    // only a box-shaped neighbour is cut back like this; a real outline that overlaps is left as mapped
    if (o.poly.length > 5) continue;
    if (ox < oy) { if (r[0] < 0) r[2] = Math.min(r[2], 0); else r[0] = Math.max(r[0], W); }
    else { if (r[1] < 0) r[3] = Math.min(r[3], 0); else r[1] = Math.max(r[1], H); }
    o.poly = null;
  }
  // the ground as the map draws it (streets and paths, trees, green areas), shifted the same way
  const map = { ways: (res.ways || []).map((w) => ({ w: w.w, kind: w.kind, pts: w.pts.map(sh) })), greens: (res.greens || []).map((g) => g.map(sh)), trees: (res.trees || []).map(sh) };
  return { outline, others: near.filter((o) => o.rect[2] - o.rect[0] > 1 && o.rect[3] - o.rect[1] > 1), storeys: storeysOf(res.building), map, shift: [-x0, -y0] };
}

const polyArea = (P) => Math.abs(P.reduce((a, p, i) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0)) / 2;

/** The map's streets, paths, trees and green areas for plan.extras.site, moved by (dx, dy). A site among big
 *  buildings (flats, offices, shops) is paved, not lawn. */
function mapOf(map, others, mainKind, dx = 0, dy = 0) {
  const m = ([x, y]) => [r2(x + dx), r2(y + dy)];
  const big = others.filter((o) => (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) > 300).length;
  const paved = TALL.test(mainKind || "") || (others.length >= 3 && big >= others.length / 2);
  return { streets: map.ways.map((w) => ({ w: w.w, kind: w.kind, pts: w.pts.map(m) })), greens: map.greens.map((g) => g.map(m)), trees: map.trees.map((t) => [...m(t), null]), paved };
}

function groundOf(res) {
  if (!res.ground) return null;
  const R = res.ground.rises;
  return { terrain: Object.keys(R).filter((s) => Math.abs(R[s]) >= 0.15).map((s) => ({ side: s, rise: R[s], length: res.ground.length || 8, source: res.ground.source })),
    ground: { source: res.ground.source, resolution: res.ground.resolution, rises: R } };
}

const overlaps = (a, b, m = 0) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;

/** Keep it: the building that stands there, as a plan to add on to. */
export function existingPlan(res, { terrace = false, balconies = false, storeys: told = 0, roof = null, wall = null, details = null } = {}) {
  const parts = siteParts(res), { outline, others, map, shift } = parts, S = { ...clone(DEFAULT_SETTINGS), region: res.region || "us" };
  // storeys, roof and walls the owner gave (or confirmed from photos) win over the map's guess
  const storeys = told >= 1 ? Math.min(60, Math.round(told)) : parts.storeys;
  const rects = toRects(outline, S.extWall);
  if (!rects.length) throw new Error("The mapped outline is too small to build from.");
  const BB = [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
  // the same roof rule as the neighbours: flats, offices and anything wider than a house get a flat roof
  const xs0 = outline.map((p) => p[0]), ys0 = outline.map((p) => p[1]);
  // ... and pale render walls, as most blocks of flats and offices are, rather than the house default of red brick
  if (roofOf({ kind: res.building.kind, rect: [Math.min(...xs0), Math.min(...ys0), Math.max(...xs0), Math.max(...ys0)] }) === "flat") { S.roof = { ...S.roof, type: "flat" }; S.looks = { ...(S.looks || {}), wall: "render" }; }
  if (roof === "flat" || roof === "gable" || roof === "hip") S.roof = { ...S.roof, type: roof };
  if (wall) S.looks = { ...(S.looks || {}), wall };
  const name = (k) => (k === 0 ? "Ground floor (existing)" : `Floor ${k + 1} (existing)`);
  const room = (k) => ({ id: k ? `existing-${k}` : "existing", name: name(k), finish: "laminate", rects: rects.map((r) => [...r]) });
  // a front door on the street side (the bottom of the plan), on the widest rectangle that reaches it; windows every
  // 3 m or so along each straight outside wall, so the house reads as one in 3D
  const bot = Math.min(...rects.map((r) => r[1])), front = rects.filter((r) => Math.abs(r[1] - bot) < 1e-6).sort((a, b) => (b[2] - b[0]) - (a[2] - a[0]))[0];
  const door = r2((front[0] + front[2]) / 2);
  const windows = (k, roomId) => {
    const ws = [], bb = [Math.min(...rects.map((r) => r[0])), bot, Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
    const along = (side, lo, hi, avoid) => { const n = Math.floor((hi - lo) / 3); for (let i = 0; i < n; i++) { const at = r2(lo + (hi - lo) * (i + 0.5) / n); if (avoid != null && Math.abs(at - avoid) < 1.2) continue; ws.push({ id: `w${k}-${side}-${ws.length}`, type: "window", room: roomId, side, at, width: 1.2 }); } };
    for (const r of rects) {
      if (Math.abs(r[1] - bb[1]) < 1e-6) along("bottom", r[0], r[2], k === 0 && r === front ? door : null);
      if (Math.abs(r[3] - bb[3]) < 1e-6) along("top", r[0], r[2]);
      if (Math.abs(r[0] - bb[0]) < 1e-6) along("left", r[1], r[3]);
      if (Math.abs(r[2] - bb[2]) < 1e-6) along("right", r[1], r[3]);
    }
    return ws;
  };
  const plan = {
    name: "Existing building", subtitle: "Started from the address: the outline and storeys as OpenStreetMap has them",
    units: "m", north: res.north || "up", settings: S,
    reading: [`The outline, storeys and the houses round it come from OpenStreetMap (${storeys} storey${storeys > 1 ? "s" : ""}${told >= 1 ? ", as you gave it" : res.building.storeys ? "" : ", a guess: the map does not say"}). Rooms inside are not mapped, so each floor is one open space: draw the rooms in Edit, or read a sketch onto this site.`, res.attribution],
    rooms: [room(0)], openings: [{ id: "entry", type: "entry", room: "existing", side: "bottom", at: door, width: S.region === "us" ? 0.914 : 0.838 }, ...windows(0, "existing")],
    fixtures: [], labels: [], questions: [], decks: [], groundName: name(0),
    levels: Array.from({ length: storeys - 1 }, (_, i) => ({ id: `l${i + 1}`, name: name(i + 1), rooms: [room(i + 1)], openings: windows(i + 1, `existing-${i + 1}`), fixtures: [] })),
    extras: { site: { neighbours: others.map((o) => ({ rect: o.rect, poly: o.poly || undefined, storeys: o.storeys, roof: roofOf(o) })), ...mapOf(map, others, res.building.kind), ...(groundOf(res) || {}), from: "address", at: shift.map(r2) } },
  };
  // what the map cannot say, the owner can: a roof terrace (a deck with a rail on the biggest flat part of the roof,
  // ready for the Rooftop menu's furniture) and balconies along the street side on every upper floor
  if (terrace && S.roof.type === "flat") {
    const big = [...rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
    plan.extras.roof = { rail: rects.length > 1 ? "deck" : true, deck: [r2(big[0] + 0.1), r2(big[1] + 0.1), r2(big[2] - 0.1), r2(big[3] - 0.1)], items: [] };
  }
  if (balconies && storeys > 1) {
    // along every wall the photos saw balconies on (the street front when they did not say), every 6 m, each with a
    // sliding glass door out onto it
    const walls = (details?.balconyWalls?.length ? details.balconyWalls : ["front"]).map((w) => SIDE[w]);
    const list = [];
    for (const side of walls) {
      const edge = { bottom: (q) => Math.abs(q[1] - BB[1]) < 1e-6, top: (q) => Math.abs(q[3] - BB[3]) < 1e-6, left: (q) => Math.abs(q[0] - BB[0]) < 1e-6, right: (q) => Math.abs(q[2] - BB[2]) < 1e-6 }[side];
      const along = side === "bottom" || side === "top";
      for (let lv = 1; lv < storeys; lv++) for (const r of rects.filter(edge)) {
        const a0 = along ? r[0] : r[1], a1 = along ? r[2] : r[3];
        for (let at = a0 + 3; at <= a1 - 2.5; at += 6) list.push({ level: lv, side, at: r2(at), width: 2.6, depth: 1.3 });
      }
    }
    if (list.length) plan.extras.balconies = list;
  }
  if (details) applyDetails(plan, details, { rects, storeys, BB });
  return plan;
}

// what the photo check calls the walls, and the plan's sides
const SIDE = { front: "bottom", back: "top", left: "left", right: "right" };

/** The finer points the photos showed (see the worker's /look): the entrance, a parking entrance, shop fronts on a
 *  commercial ground floor, a sign, canopies, street trees, a cut corner with its balcony, sliding doors behind the
 *  balconies, the street's fall along a wall, and what stands on the roof. Positions come as a wall and 0..1 along it,
 *  left to right as seen from outside. Changes `plan` in place. */
export function applyDetails(plan, d, { rects, storeys, BB }) {
  const X = (plan.extras ||= {}), site = (X.site ||= {});
  // a point on a wall from "where" (0 = the left end as seen from outside facing it)
  const atOf = (wall, u) => {
    const side = SIDE[wall];
    if (side === "bottom") return { side, at: r2(BB[0] + u * (BB[2] - BB[0])) };
    if (side === "top") return { side, at: r2(BB[2] - u * (BB[2] - BB[0])) };
    if (side === "left") return { side, at: r2(BB[3] - u * (BB[3] - BB[1])) };
    return { side, at: r2(BB[1] + u * (BB[3] - BB[1])) };
  };
  const clamp = (side, at, half) => { const along = side === "bottom" || side === "top"; return r2(Math.min((along ? BB[2] : BB[3]) - half - 0.3, Math.max((along ? BB[0] : BB[1]) + half + 0.3, at))); };
  const clear = (list, side, at, gap) => list.filter((o) => !(o.side === side && Math.abs(o.at - at) < gap && o.type !== "entry"));
  const levels = [plan, ...(plan.levels || [])];
  // ground floor: shop fronts in place of windows on a commercial ground floor, on the walls facing the streets
  if (d.groundFloor === "commercial") {
    plan.rooms[0].name = "Commercial (existing)"; if (plan.groundName) plan.groundName = "Ground floor: commercial (existing)";
    const street = new Set(["bottom", ...(d.balconyWalls || []).map((w) => SIDE[w]), d.entrance && SIDE[d.entrance.wall]].filter(Boolean));
    plan.openings = plan.openings.map((o) => (o.type === "window" && street.has(o.side) ? { ...o, type: "shopfront", width: 2.4 } : o));
    (plan.levels || []).forEach((L) => L.rooms.forEach((r) => (r.name = r.name.replace(/^Floor (\d+) \(existing\)$/, "Floor $1: flats (existing)"))));
  }
  // the main entrance, then a parking entrance, each clearing the windows where it goes
  if (d.entrance) {
    const p = atOf(d.entrance.wall, d.entrance.where), at = clamp(p.side, p.at, 1);
    plan.openings = clear(plan.openings, p.side, at, 1.8).map((o) => (o.type === "entry" ? { ...o, side: p.side, at, width: 1.8 } : o));
  }
  if (d.garage) {
    const p = atOf(d.garage.wall, d.garage.where), at = clamp(p.side, p.at, 2.5);
    plan.openings = clear(plan.openings, p.side, at, 3.6).filter((o) => !(o.type === "entry" && o.side === p.side && Math.abs(o.at - at) < 3.6));
    plan.openings.push({ id: "garage", type: "garage", room: plan.rooms[0].id, side: p.side, at, width: 4.6 });
  }
  // canopies over the entrance and along a commercial front
  if (d.awnings !== false && (d.awnings || d.groundFloor === "commercial")) {
    const e = plan.openings.find((o) => o.type === "entry"), list = [];
    if (e) list.push({ side: e.side, at: e.at, width: 5, depth: 1.6, z: 3.0 });
    if (d.groundFloor === "commercial") for (const o of plan.openings.filter((x) => x.type === "shopfront")) if (!list.some((a) => a.side === o.side && Math.abs(a.at - o.at) < 4)) list.push({ side: o.side, at: o.at, width: 3.6, depth: 1.4, z: 3.0 });
    if (list.length) X.awnings = list;
  }
  // the sign: a tall blade up the wall, or the building's name on the entrance canopy
  if (d.sign) {
    const p = atOf(d.sign.wall, d.sign.where);
    if (d.sign.vertical) X.signs = [{ side: p.side, at: clamp(p.side, p.at, 0.5), z0: 3.4, z1: r2(Math.max(6, Math.min(3.4 + (storeys - 1) * 2.7 * 0.75, storeys * 2.8 - 1))), text: d.sign.text, out: 1.1 }];
    else if (X.awnings?.length) X.awnings[0].sign = d.sign.text;
  }
  // street trees, 2.5 m out from the wall
  for (const t of d.trees || []) {
    const p = atOf(t.wall, t.where), out = 2.5;
    const xy = p.side === "bottom" ? [p.at, BB[1] - out] : p.side === "top" ? [p.at, BB[3] + out] : p.side === "left" ? [BB[0] - out, p.at] : [BB[2] + out, p.at];
    (site.trees ||= []).push([r2(xy[0]), r2(xy[1]), null]);
  }
  // a cut corner: a 4 m square taken out of every upper floor at that corner, a balcony filling it
  if (d.corner && storeys > 1) {
    const sides = d.corner.walls.map((w) => SIDE[w]), cx = sides.includes("left") ? BB[0] : sides.includes("right") ? BB[2] : null, cy = sides.includes("bottom") ? BB[1] : sides.includes("top") ? BB[3] : null;
    if (cx !== null && cy !== null) {
      const k = 4, sq = [cx === BB[0] ? cx : cx - k, cy === BB[1] ? cy : cy - k, cx === BB[0] ? cx + k : cx, cy === BB[1] ? cy + k : cy].map(r2);
      const minus = (r) => { if (r[0] >= sq[2] || r[2] <= sq[0] || r[1] >= sq[3] || r[3] <= sq[1]) return [r]; const out = [];
        if (r[1] < sq[1]) out.push([r[0], r[1], r[2], sq[1]]); if (r[3] > sq[3]) out.push([r[0], sq[3], r[2], r[3]]);
        const y0 = Math.max(r[1], sq[1]), y1 = Math.min(r[3], sq[3]); if (r[0] < sq[0]) out.push([r[0], y0, sq[0], y1]); if (r[2] > sq[2]) out.push([sq[2], y0, r[2], y1]);
        return out.filter((q) => q[2] - q[0] > 0.5 && q[3] - q[1] > 0.5).map((q) => q.map(r2)); };
      const inCut = (o) => (o.side === "bottom" || o.side === "top" ? o.at > sq[0] - 1.4 && o.at < sq[2] + 1.4 : o.at > sq[1] - 1.4 && o.at < sq[3] + 1.4) && sides.includes(o.side);
      (plan.levels || []).forEach((L) => { L.rooms.forEach((r) => (r.rects = r.rects.flatMap(minus))); L.openings = (L.openings || []).filter((o) => !inCut(o)); });
      X.balconies = (X.balconies || []).filter((b) => !(b.level >= 1 && inCut(b)));
      if (d.corner.balcony) for (let lv = 1; lv < storeys; lv++) X.balconies.push({ level: lv, rect: sq, rails: sides });
      // a blade sign in the cut would hang in mid-air: it moves onto the wall just beside the cut
      for (const sg of X.signs || []) if (sides.includes(sg.side)) {
        const along = sg.side === "bottom" || sg.side === "top", lo = along ? sq[0] : sq[1], hi = along ? sq[2] : sq[3];
        if (sg.at > lo - 0.6 && sg.at < hi + 0.6) sg.at = r2((along ? (cx === BB[0] ? hi + 0.6 : lo - 0.6) : (cy === BB[1] ? hi + 0.6 : lo - 0.6)));
      }
    }
  }
  // sliding glass doors out onto each balcony (unless the photos said otherwise)
  if (d.slidingDoors !== false) for (const b of X.balconies || []) {
    if (b.rect) continue;
    const L = levels[b.level]; if (!L) continue;
    L.openings = clear(L.openings || [], b.side, b.at, 1.6);
    L.openings.push({ id: `slide-${b.level}-${b.side}-${b.at}`, type: "slider", room: L.rooms[0].id, side: b.side, at: b.at, width: 2.0 });
  }
  // the street's fall along a wall: the floor stays level, the plinth shows under the low end
  if (d.slope) {
    const side = SIDE[d.slope.wall], rightPlus = side === "bottom" || side === "right";
    site.fall = { side, drop: d.slope.drop, dir: (d.slope.lowEnd === "right") === rightPlus ? 1 : -1 };
  }
  // the roof: each thing the photos saw, laid out across the deck (or the whole roof) in rows
  if (d.roofItems?.length && plan.settings.roof.type === "flat") {
    const R = (X.roof ||= { rail: true, items: [] }); R.items ||= [];
    const area = R.deck || [BB[0] + 0.3, BB[1] + 0.3, BB[2] - 0.3, BB[3] - 0.3];
    const SIZE = { glass_lift: [4, 4], lift: [3, 2.6], dog_patch: [4, 3], fire_table: [2.6, 2.6], lounge: [2.6, 2.6], umbrella: [2.6, 2.6], planter: [2.5, 0.6], hvac: [1.8, 1.2] };
    const TYPE = { glass_lift: "pavilion", lift: "lift", dog_patch: "turf", fire_table: "firepit", lounge: "umbrella", umbrella: "umbrella", planter: "planter", hvac: "hvac" };
    let x = area[0] + 1, y = area[3] - 1, rowH = 0;
    for (const t of d.roofItems) {
      const [w, h] = SIZE[t];
      if (x + w > area[2] - 1) { x = area[0] + 1; y -= rowH + 1.2; rowH = 0; }
      if (y - h < area[1] + 1) break;
      const rect = [x, y - h, x + w, y].map(r2), type = TYPE[t];
      R.items.push(["pavilion", "lift", "turf", "planter"].includes(type) ? { type, rect, ...(type === "pavilion" ? { h: 2.9 } : {}) } : { type, at: [r2((rect[0] + rect[2]) / 2), r2((rect[1] + rect[3]) / 2)] });
      x += w + 1.2; rowH = Math.max(rowH, h);
    }
  }
}

/** Clear it: put `plan` where the old building stood (centre on centre), old outline marked to be demolished. */
export function placeOnSite(plan0, res) {
  const plan = clone(plan0), { outline, others, storeys, map, shift } = siteParts(res);
  const rs = [plan, ...(plan.levels || [])].flatMap((L) => (L.rooms || []).flatMap((r) => r.rects || []));
  const t = plan.settings?.extWall ?? 0.3;
  const bb = [Math.min(...rs.map((r) => r[0])) - t, Math.min(...rs.map((r) => r[1])) - t, Math.max(...rs.map((r) => r[2])) + t, Math.max(...rs.map((r) => r[3])) + t];
  const ox = Math.max(...outline.map((p) => p[0])), oy = Math.max(...outline.map((p) => p[1]));
  // the site moves to the plan (the plan's own coordinates, and everything tied to them, stay as they are)
  const dx = r2((bb[0] + bb[2]) / 2 - ox / 2), dy = r2((bb[1] + bb[3]) / 2 - oy / 2);
  const mv = (r) => [r2(r[0] + dx), r2(r[1] + dy), r2(r[2] + dx), r2(r[3] + dy)];
  plan.extras = plan.extras || {};
  const site = (plan.extras.site = { ...(plan.extras.site || {}) });
  // the houses round it all stay, even one the new plan runs into: that is worth seeing, not hiding
  site.neighbours = others.map((o) => ({ rect: mv(o.rect), poly: o.poly ? o.poly.map(([x, y]) => [r2(x + dx), r2(y + dy)]) : undefined, storeys: o.storeys, roof: roofOf(o) }));
  Object.assign(site, mapOf(map, others, res.building.kind, dx, dy));
  const clash = site.neighbours.filter((o) => overlaps(o.rect, bb, -0.1)).length;
  site.demolish = [{ poly: outline.map(([x, y]) => [r2(x + dx), r2(y + dy)]), storeys }];
  delete site.lot;   // a lot line drawn round the old plan no longer fits the real site
  const g = groundOf(res); if (g) Object.assign(site, g); else { delete site.terrain; delete site.ground; }
  site.from = "address";
  site.at = [r2(shift[0] + dx), r2(shift[1] + dy)];   // where the lookup's frame (building centre at 0, 0) sits in the plan
  plan.north = res.north || plan.north;
  site.clash = clash;
  if (res.region) plan.settings = { ...(plan.settings || {}), region: res.region };
  if (clash) plan.reading = [...(plan.reading || []), `The new building is bigger than the one it replaces (${r2(bb[2] - bb[0])} x ${r2(bb[3] - bb[1])} m against ${r2(ox)} x ${r2(oy)} m) and runs into ${clash} neighbouring building${clash > 1 ? "s" : ""}: move or reshape it in Edit, or check the lot.`];
  plan.reading = [...(plan.reading || []), `Put on the site from the address: the building that stands there now (${storeys} storey${storeys > 1 ? "s" : ""}) is shown as existing, to be demolished, and the houses round it as neighbours. ${res.attribution}`];
  return plan;
}

/** For the preview: the outline and the houses round it as a small SVG (plan metres, y up). */
/** The map's storeys for the building, or the guess used when it has none. */
export const storeysFor = (res) => storeysOf(res.building);

/** What "Keep it" builds before anyone says otherwise: storeys, roof and walls, and whether the map said the storeys. */
export function siteGuess(res) {
  const P = res.building.poly, xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const roof = roofOf({ kind: res.building.kind, rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  return { storeys: storeysOf(res.building), mapped: !!res.building.storeys, roof, wall: roof === "flat" ? "render" : "red" };
}

/** The owner says another building on the map is theirs: it becomes the building, the old one a neighbour. */
export function pickBuilding(res, i) {
  const o = res.others[i]; if (!o) return res;
  const others = res.others.filter((_, j) => j !== i).concat([{ pts: res.building.poly, storeys: res.building.storeys, kind: res.building.kind }]);
  return { ...res, building: { poly: o.pts, storeys: o.storeys, kind: o.kind }, others };
}

export function previewSVG(res, w = 320, h = 220) {
  const { outline, others } = siteParts(res), all = [...outline, ...others.flatMap((o) => [[o.rect[0], o.rect[1]], [o.rect[2], o.rect[3]]])];
  const cx = (Math.min(...outline.map((p) => p[0])) + Math.max(...outline.map((p) => p[0]))) / 2, cy = (Math.min(...outline.map((p) => p[1])) + Math.max(...outline.map((p) => p[1]))) / 2;
  const span = Math.min(80, Math.max(30, ...all.map(([x, y]) => 2.2 * Math.max(Math.abs(x - cx), Math.abs(y - cy)))));
  const k = Math.min(w, h) / span, X = (x) => w / 2 + (x - cx) * k, Y = (y) => h / 2 - (y - cy) * k;
  // each neighbour carries its index in res.others, so the page can let the owner click the right building
  const nb = others.map((o) => `<rect data-i="${o.i}" style="cursor:pointer" x="${X(o.rect[0])}" y="${Y(o.rect[3])}" width="${(o.rect[2] - o.rect[0]) * k}" height="${(o.rect[3] - o.rect[1]) * k}" fill="#d9dee5" stroke="#9aa5b3" stroke-width="1"><title>This one is mine</title></rect>`).join("");
  const me = `<path d="${outline.map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join("")}Z" fill="#4f5bd5" fill-opacity="0.25" stroke="#4f5bd5" stroke-width="2"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#f4f6f8"/>${nb}${me}<text x="${w / 2}" y="${h - 6}" font-size="11" text-anchor="middle" fill="#56616f" font-family="sans-serif">street side</text></svg>`;
}
