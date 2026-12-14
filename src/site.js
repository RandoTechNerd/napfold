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
export async function lookBuilding(res, { proxy, pass, files = [], ids = null, aerial = true, views = [], signal }) {
  // a 360 degree panorama shows the building as a thin slice of a long strip: turn each chosen one into an ordinary
  // camera view aimed at the building and tilted up to take in its height, so the reader sees it large
  const seen = (await Promise.all(views.slice(0, 8).map((v) => panoView(v.url, v.focus, v.dist).then((img) => img && { id: v.id, ...img }).catch(() => null)))).filter(Boolean);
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
    body: JSON.stringify({ look: res?.look || "", poly: res?.building?.poly || [], photos, ...(ids ? { ids } : {}), aerial, views: seen }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || `Photo check failed (${r.status})`);
  return d;
}

/** A flat camera view cut from an equirectangular 360 degree panorama: `focus` is how far across the strip (0 to 1)
 *  the building is, `dist` how far away it is in metres (the nearer, the more it tilts up). 100 degrees wide,
 *  1024 px square, as { mime, data } (base64 JPEG), or null when the picture cannot be read. */
export async function panoView(url, focus = 0.5, dist = 20, { fov = 100, px = 1024 } = {}) {
  if (!url) return null;
  const img = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = url; });
  const SW = img.naturalWidth, SH = img.naturalHeight;
  if (!SW || SW < SH * 1.8) return null; // not a 2:1 panorama
  const sc = Object.assign(document.createElement("canvas"), { width: SW, height: SH }), sx = sc.getContext("2d", { willReadFrequently: true });
  sx.drawImage(img, 0, 0);
  const S = sx.getImageData(0, 0, SW, SH).data;
  const pitch = (Math.min(30, Math.max(8, (Math.atan2(12, Math.max(3, dist)) * 180) / Math.PI)) * Math.PI) / 180;
  const f = px / 2 / Math.tan((fov * Math.PI) / 360), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const out = Object.assign(document.createElement("canvas"), { width: px, height: px }), ox = out.getContext("2d"), O = ox.createImageData(px, px), D = O.data;
  for (let v = 0; v < px; v++) {
    const y = px / 2 - v;
    for (let u = 0; u < px; u++) {
      const x = u - px / 2, dy = y * cp + f * sp, dz = -y * sp + f * cp;
      const lon = Math.atan2(x, dz), lat = Math.atan2(dy, Math.hypot(x, dz));
      let fx = (focus + lon / (2 * Math.PI)) * SW, fy = (0.5 - lat / Math.PI) * SH - 0.5;
      fx = ((fx % SW) + SW) % SW; fy = Math.min(SH - 1.001, Math.max(0, fy));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = (x0 + 1) % SW, ax = fx - x0, ay = fy - y0, o = (v * px + u) * 4;
      const a = (y0 * SW + x0) * 4, b = (y0 * SW + x1) * 4, c = ((y0 + 1) * SW + x0) * 4, e = ((y0 + 1) * SW + x1) * 4;
      for (let k = 0; k < 3; k++) D[o + k] = (S[a + k] * (1 - ax) + S[b + k] * ax) * (1 - ay) + (S[c + k] * (1 - ax) + S[e + k] * ax) * ay;
      D[o + 3] = 255;
    }
  }
  ox.putImageData(O, 0, 0);
  return { mime: "image/jpeg", data: out.toDataURL("image/jpeg", 0.85).split(",")[1] };
}

/** The photos there are to choose from for the photo check, without reading them: { aerial, aerialOutline,
 *  candidates: [{ id, thumb, link, by, at, wall, pano, focus, dist, picked }], credits }. */
export async function lookCandidates(res, { proxy, pass, signal }) {
  const r = await fetch(proxy.replace(/\/$/, "") + "/look", { method: "POST", signal, headers: { "content-type": "application/json", "x-napfold-token": pass || "" },
    body: JSON.stringify({ look: res?.look || "", poly: res?.building?.poly || [], list: true }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || `Finding photos failed (${r.status})`);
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
  // a corner cut on the diagonal in the mapped outline (squaring it up would lose it): a short slanted wall at a corner
  const W2 = Math.max(...outline.map((p) => p[0])), H2 = Math.max(...outline.map((p) => p[1])), raw = res.building.poly.map(sh), chamfer = [];
  raw.forEach((p, i) => {
    const q = raw[(i + 1) % raw.length], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), ang = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
    if (L < 1.5 || L > 14 || ang < 25 || ang > 65) return;
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, right = mx > W2 / 2, bottom = my < H2 / 2;
    const cxn = right ? W2 : 0, cyn = bottom ? 0 : H2;
    if (Math.hypot(mx - cxn, my - cyn) > L * 1.2) return;   // a slanted wall, but not at a corner
    const corner = `${bottom ? "bottom" : "top"}-${right ? "right" : "left"}`;
    if (!chamfer.some((c) => c.corner === corner)) chamfer.push({ corner, a: r2(Math.max(1.5, Math.abs(dx))), b: r2(Math.max(1.5, Math.abs(dy))) });
  });
  return { outline, others: near.filter((o) => o.rect[2] - o.rect[0] > 1 && o.rect[3] - o.rect[1] > 1), storeys: storeysOf(res.building), map, shift: [-x0, -y0], chamfer };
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
  if (roofOf({ kind: res.building.kind, rect: [Math.min(...xs0), Math.min(...ys0), Math.max(...xs0), Math.max(...ys0)] }) === "flat") { S.roof = { ...S.roof, type: "flat", overhang: 0 }; S.looks = { ...(S.looks || {}), wall: "render" }; }
  if (roof === "flat" || roof === "gable" || roof === "hip") S.roof = { ...S.roof, type: roof, ...(roof === "flat" ? { overhang: 0 } : {}) };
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
    let big = [...rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
    // where the aerial photo shows the terrace: that box (moved into the plan), cut to the part of the roof it sits on most
    const tr = details?.terraceRect;
    if (Array.isArray(tr) && tr.length === 4) {
      const t = [tr[0] + shift[0], tr[1] + shift[1], tr[2] + shift[0], tr[3] + shift[1]];
      const cut = rects.map((q) => [Math.max(q[0], t[0]), Math.max(q[1], t[1]), Math.min(q[2], t[2]), Math.min(q[3], t[3])]).filter((q) => q[2] - q[0] > 2 && q[3] - q[1] > 2)
        .sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
      if (cut) big = cut;
    }
    plan.extras.roof = { rail: rects.length > 1 || tr ? "deck" : true, deck: [r2(big[0] + 0.1), r2(big[1] + 0.1), r2(big[2] - 0.1), r2(big[3] - 0.1)], items: [] };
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
  if (parts.chamfer.length) plan.extras.chamfer = parts.chamfer.map((c) => ({ ...c, balconies: !!balconies }));
  if (details) applyDetails(plan, details, { rects, storeys, BB });
  clearChamfers(plan, BB);
  return plan;
}

/** Nothing stands on a wall that a diagonal corner cut takes away: windows, doors, balconies and signs there go. */
function clearChamfers(plan, BB) {
  const cuts = plan.extras?.chamfer || []; if (!cuts.length) return;
  const gone = (side, at) => cuts.some((c) => {
    const right = /right/.test(c.corner), bottom = /bottom/.test(c.corner);
    if ((side === "bottom" && bottom) || (side === "top" && !bottom)) return right ? at > BB[2] - c.a - 0.9 : at < BB[0] + c.a + 0.9;
    if ((side === "left" && !right) || (side === "right" && right)) return bottom ? at < BB[1] + c.b + 0.9 : at > BB[3] - c.b - 0.9;
    return false;
  });
  for (const L of [plan, ...(plan.levels || [])]) L.openings = (L.openings || []).filter((o) => !gone(o.side, o.at));
  const X = plan.extras;
  if (X.balconies) X.balconies = X.balconies.filter((b) => b.rect || !gone(b.side, b.at));
  if (X.awnings) X.awnings = X.awnings.filter((a) => !gone(a.side, a.at));
  for (const sg of X.signs || []) if (gone(sg.side, sg.at)) { const c = cuts[0], along = sg.side === "bottom" || sg.side === "top"; sg.at = r2(along ? (/right/.test(c.corner) ? BB[2] - c.a - 1 : BB[0] + c.a + 1) : (/bottom/.test(c.corner) ? BB[1] + c.b + 1 : BB[3] - c.b - 1)); }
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
  // a corner cut on the diagonal: from the map outline when it has one, else 4 m each way, a balcony on every upper
  // floor standing out from the cut
  if (d.corner) {
    const sides = d.corner.walls.map((w) => SIDE[w]), v = sides.includes("bottom") ? "bottom" : sides.includes("top") ? "top" : null, h = sides.includes("right") ? "right" : sides.includes("left") ? "left" : null;
    if (v && h) {
      const corner = `${v}-${h}`, list = (X.chamfer ||= []), have = list.find((c) => c.corner === corner);
      if (have) have.balconies = d.corner.balcony !== false; else list.push({ corner, a: 4, b: 4, balconies: d.corner.balcony !== false });
      clearChamfers(plan, BB);
    }
  }
  // each wall as the photos counted it: on every upper floor, that many balconies spaced evenly, and that many windows
  // fitted into the gaps between their doors (an apartment has both)
  // a wall with balconies always keeps windows too: no count from the photos means one either side of each door
  const WALL = { bottom: "front", top: "back", left: "left", right: "right" };
  const onWall = (side) => (X.balconies || []).filter((b) => !b.rect && b.level === 1 && b.side === side).length;
  const facade = (d.facade || []).map((f) => (f.windowsPerFloor > 0 ? f : { ...f, windowsPerFloor: 2 * (f.balconiesPerFloor || onWall(SIDE[f.wall])) }));
  for (const side of ["bottom", "right", "left", "top"]) if (onWall(side) && !facade.some((f) => SIDE[f.wall] === side)) facade.push({ wall: WALL[side], balconiesPerFloor: onWall(side), windowsPerFloor: 2 * onWall(side) });
  for (const f of facade) {
    const side = SIDE[f.wall], along = side === "bottom" || side === "top";
    const edge = rects.filter((q) => (side === "bottom" ? Math.abs(q[1] - BB[1]) < 1e-6 : side === "top" ? Math.abs(q[3] - BB[3]) < 1e-6 : side === "left" ? Math.abs(q[0] - BB[0]) < 1e-6 : Math.abs(q[2] - BB[2]) < 1e-6));
    if (!edge.length) continue;
    let a0 = Math.min(...edge.map((q) => (along ? q[0] : q[1]))), a1 = Math.max(...edge.map((q) => (along ? q[2] : q[3])));
    // a diagonal corner cut takes the end of the wall: space everything along what is left
    for (const c of X.chamfer || []) {
      const right = /right/.test(c.corner), bottom = /bottom/.test(c.corner);
      if ((side === "bottom" && bottom) || (side === "top" && !bottom)) { if (right) a1 = Math.min(a1, BB[2] - c.a - 0.9); else a0 = Math.max(a0, BB[0] + c.a + 0.9); }
      if ((side === "left" && !right) || (side === "right" && right)) { if (bottom) a0 = Math.max(a0, BB[1] + c.b + 0.9); else a1 = Math.min(a1, BB[3] - c.b - 0.9); }
    }
    const nb = f.balconiesPerFloor, nw = f.windowsPerFloor, ww = { tall: 1.0, square: 1.2, wide: 1.8 }[f.windowShape] || 1.2;
    if (nb > 0 && storeys > 1) {
      X.balconies = (X.balconies || []).filter((b) => b.rect || b.side !== side);
      for (let lv = 1; lv < storeys; lv++) for (let i = 0; i < nb; i++) X.balconies.push({ level: lv, side, at: r2(a0 + ((i + 0.5) * (a1 - a0)) / nb), width: 2.6, depth: 1.3 });
    }
    if (nw > 0) for (let lv = 1; lv < storeys; lv++) {
      const L = levels[lv]; if (!L) continue;
      const doors = (X.balconies || []).filter((b) => !b.rect && b.level === lv && b.side === side).map((b) => b.at).sort((p, q) => p - q);
      if (nb > 0 && doors.length === nb) {
        // bays: the wall in as many equal stretches as balconies, each door in the middle of its bay, the bay's share of
        // the windows either side of it (the way most blocks of flats repeat along a street)
        L.openings = (L.openings || []).filter((o) => !(o.type === "window" && o.side === side));
        const W = (a1 - a0) / nb, edge = d.piers ? 0.45 : 0.15;
        if (d.piers && lv === 1) for (let i = 0; i <= nb; i++) (X.piers ||= []).push({ side, at: r2(a0 + i * W), width: 0.6 });
        for (let i = 0; i < nb; i++) {
          const k = Math.floor(nw / nb) + (i < nw % nb ? 1 : 0), c = doors[i], halves = [[a0 + i * W + edge, c - 1.15], [c + 1.15, a0 + (i + 1) * W - edge]];
          [Math.ceil(k / 2), Math.floor(k / 2)].forEach((m, h) => {
            // narrow bays get narrower windows (down to 0.6 m) rather than none: every flat keeps its windows
            const [g0, g1] = halves[h], room = g1 - g0; if (m <= 0 || room < 0.7) return;
            const fit = Math.min(m, Math.floor(room / 0.75)), w = r2(Math.max(0.6, Math.min(ww, room / fit - 0.15)));
            for (let j = 0; j < fit; j++) L.openings.push({ id: `w${lv}-${side}-b${i}-${h}${j}`, type: "window", room: L.rooms[0].id, side, at: r2(g0 + ((j + 0.5) * room) / fit), width: w });
          });
        }
        continue;
      }
      // no balconies to work round (or not the counted number): the stretches of wall between any doors, shared out
      const cuts = [a0 + 0.3, ...doors.flatMap((at) => [at - 1.3, at + 1.3]), a1 - 0.3], gaps = [];
      for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > ww + 0.2) gaps.push([cuts[i], cuts[i + 1]]);
      const total = gaps.reduce((t, g) => t + g[1] - g[0], 0); if (!total) continue;
      L.openings = (L.openings || []).filter((o) => !(o.type === "window" && o.side === side));
      // share the windows out one at a time, each to the gap with the most wall per window so far (never past what fits)
      const cap = gaps.map((g) => Math.floor((g[1] - g[0]) / (ww + 0.25))), got = gaps.map(() => 0);
      for (let n = 0; n < nw; n++) {
        let best = -1; gaps.forEach((g, gi) => { if (got[gi] < cap[gi] && (best < 0 || (g[1] - g[0]) / (got[gi] + 1) > (gaps[best][1] - gaps[best][0]) / (got[best] + 1))) best = gi; });
        if (best < 0) break; got[best]++;
      }
      gaps.forEach((g, gi) => { for (let j = 0; j < got[gi]; j++) L.openings.push({ id: `w${lv}-${side}-f${gi}-${j}`, type: "window", room: L.rooms[0].id, side, at: r2(g[0] + ((j + 0.5) * (g[1] - g[0])) / got[gi]), width: ww }); });
    }
  }
  // sliding glass doors out onto each balcony (unless the photos said otherwise)
  if (d.slidingDoors !== false) for (const b of X.balconies || []) {
    if (b.rect) continue;
    const L = levels[b.level]; if (!L) continue;
    // a window in the door's way moves over beside it (an apartment keeps its windows); one with no room left goes
    const taken = (L.openings || []).filter((o) => o.side === b.side && o.type !== "window").map((o) => o.at);
    L.openings = (L.openings || []).flatMap((o) => {
      if (o.side !== b.side || o.type !== "window" || Math.abs(o.at - b.at) >= 1.6) return [o];
      const at = r2(b.at + (o.at >= b.at ? 1 : -1) * (1.0 + (o.width || 1.2) / 2 + 0.3)), along = b.side === "bottom" || b.side === "top";
      const inWall = at - (o.width || 1.2) / 2 > (along ? BB[0] : BB[1]) + 0.3 && at + (o.width || 1.2) / 2 < (along ? BB[2] : BB[3]) - 0.3;
      const clash = taken.some((t) => Math.abs(t - at) < 1.7) || L.openings.some((x) => x !== o && x.side === b.side && x.type === "window" && Math.abs(x.at - at) < 1.3);
      return inWall && !clash ? [{ ...o, at }] : [];
    });
    taken.push(b.at);
    L.openings.push({ id: `slide-${b.level}-${b.side}-${b.at}`, type: "slider", room: L.rooms[0].id, side: b.side, at: b.at, width: 2.0 });
  }
  // window sizes as the photos saw them, left to right along each wall (as seen from outside), on every upper floor;
  // each window kept clear of whatever stands next to it
  const SZ = { wide: 1.8, square: 1.2, narrow: 0.7, tall: 0.9 };
  for (const f of d.facade || []) {
    if (!f.windowSizes?.length) continue;
    const side = SIDE[f.wall], flip = side === "top" || side === "left";
    for (let lv = 1; lv < storeys; lv++) {
      const L = levels[lv]; if (!L) continue;
      const mine = (L.openings || []).filter((o) => o.side === side), wins = mine.filter((o) => o.type === "window").sort((p, q) => (flip ? q.at - p.at : p.at - q.at));
      wins.forEach((o, i) => {
        const want = SZ[f.windowSizes[i % f.windowSizes.length]] || o.width || 1.2;
        const room = Math.min(...mine.filter((x) => x !== o).map((x) => Math.abs(x.at - o.at) - (x.width || 1) / 2), 9) - 0.2;
        o.width = r2(Math.max(0.6, Math.min(want, room * 2)));
      });
    }
  }
  // stretches of wall in another finish (a white section between charcoal bays), each edge moved onto a pier when one
  // stands within 1.5 m (on a real building the finish changes behind the pier, so the seam is hidden)
  const zones = [], mainWall = d.wall || plan.settings?.looks?.wall;
  for (const f of d.facade || []) for (const z of f.zones || []) {
    if (z.finish === mainWall) continue;
    const p0 = atOf(f.wall, z.from), p1 = atOf(f.wall, z.to), side = p0.side;
    const snap = (a) => { const near = (X.piers || []).filter((q) => q.side === side).sort((q, r) => Math.abs(q.at - a) - Math.abs(r.at - a))[0]; return near && Math.abs(near.at - a) < 1.5 ? near.at : a; };
    const from = snap(Math.min(p0.at, p1.at)), to = snap(Math.max(p0.at, p1.at));
    if (to - from > 0.8) zones.push({ side, from: r2(from), to: r2(to), look: z.finish });
  }
  if (zones.length) X.zones = zones; else delete X.zones;
  // a modern panel or siding block has dark metal balcony slabs, not timber decking
  if (["siding", "charcoal", "white", "render"].includes(mainWall)) X.balconyDeck = "Metal_Dark"; else delete X.balconyDeck;
  // awnings and canopies where the photos saw them (in place of the ones guessed from the entrance and shop fronts)
  if (d.awningList?.length) {
    const sign = (X.awnings || []).find((a) => a.sign)?.sign;
    X.awnings = d.awningList.map((a) => { const p = atOf(a.wall, a.where); return { side: p.side, at: clamp(p.side, p.at, a.length / 2), width: r2(a.length), depth: 1.4, z: 3.0 }; });
    if (sign && !(X.signs || []).length) X.awnings[0].sign = sign;
  }
  // planting along the walls: shrub beds and planters at the foot of the building, a line of shrubs where it is shrubs
  for (const pl of d.planting || []) {
    const s0 = atOf(pl.wall, pl.from), s1 = atOf(pl.wall, pl.to), side = s0.side, lo = Math.min(s0.at, s1.at), hi = Math.max(s0.at, s1.at);
    const G = (X.garden ||= {}); if (!Array.isArray(G.shrubs)) G.shrubs = [];
    const out = (d0, d1) => (side === "bottom" ? [lo, BB[1] - d1, hi, BB[1] - d0] : side === "top" ? [lo, BB[3] + d0, hi, BB[3] + d1] : side === "left" ? [BB[0] - d1, lo, BB[0] - d0, hi] : [BB[2] + d0, lo, BB[2] + d1, hi]);
    if (pl.kind !== "shrubs") (G.beds ||= []).push(out(0.4, 1.5).map(r2));
    if (pl.kind !== "planters") for (let a = lo + 0.6; a < hi - 0.3; a += 1.4) {
      const d1 = 0.95, xy = side === "bottom" ? [a, BB[1] - d1] : side === "top" ? [a, BB[3] + d1] : side === "left" ? [BB[0] - d1, a] : [BB[2] + d1, a];
      G.shrubs.push([r2(xy[0]), r2(xy[1]), 0.9]);
    }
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
    const SIZE = { solar: [5, 4], glass_lift: [4, 4], lift: [3, 2.6], dog_patch: [4, 3], fire_table: [2.6, 2.6], lounge: [2.6, 2.6], umbrella: [2.6, 2.6], planter: [2.5, 0.6], hvac: [1.8, 1.2] };
    const TYPE = { solar: "solar", glass_lift: "pavilion", lift: "lift", dog_patch: "turf", fire_table: "firepit", lounge: "umbrella", umbrella: "umbrella", planter: "planter", hvac: "hvac" };
    const put = (t, rect) => { const type = TYPE[t]; R.items.push(["pavilion", "lift", "turf", "planter", "solar"].includes(type) ? { type, rect: rect.map(r2), ...(type === "pavilion" ? { h: 2.9 } : {}) } : { type, at: [r2((rect[0] + rect[2]) / 2), r2((rect[1] + rect[3]) / 2)] }); };
    // with a terrace, the plant (AC units, a plain lift overrun, solar panels) stands on the bare roof beside it, the
    // furniture on the deck; each kept on the roof (an L-shaped roof is several rectangles) and off everything placed
    const SERVICE = new Set(["hvac", "lift", "solar"]), taken = [];
    const clearOf = (q, m) => !taken.some((o) => q[0] < o[2] + m && q[2] > o[0] - m && q[1] < o[3] + m && q[3] > o[1] - m);
    const onRoof = (q) => rects.some((r) => q[0] >= r[0] + 0.5 && q[1] >= r[1] + 0.5 && q[2] <= r[2] - 0.5 && q[3] <= r[3] - 0.5);
    if (R.deck) taken.push(R.deck);
    const spare = [];
    if (R.deck) {
      // the plant: scanned in 1 m steps from the roof corner farthest from the deck, the first free spot for each
      const dc = [(R.deck[0] + R.deck[2]) / 2, (R.deck[1] + R.deck[3]) / 2], fx = dc[0] < (BB[0] + BB[2]) / 2 ? 1 : -1, fy = dc[1] < (BB[1] + BB[3]) / 2 ? 1 : -1;
      for (const t of d.roofItems.filter((t) => SERVICE.has(t))) {
        const [w, h] = SIZE[t];
        let ok = false;
        found: for (let j = 0; j < 60; j++) for (let i = 0; i < 80; i++) {
          const x0 = fx > 0 ? BB[2] - 1 - w - i : BB[0] + 1 + i, y0 = fy > 0 ? BB[3] - 1 - h - j : BB[1] + 1 + j, q = [x0, y0, x0 + w, y0 + h];
          if (onRoof(q) && clearOf(q, 1)) { put(t, q); taken.push(q); ok = true; break found; }
        }
        if (!ok) spare.push(t);
      }
    }
    let x = area[0] + 1, y = area[3] - 1, rowH = 0;
    for (const t of [...d.roofItems.filter((t) => !(R.deck && SERVICE.has(t))), ...spare]) {
      const [w, h] = SIZE[t];
      if (x + w > area[2] - 1) { x = area[0] + 1; y -= rowH + 1.2; rowH = 0; }
      if (y - h < area[1] + 1) break;
      put(t, [x, y - h, x + w, y]);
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
