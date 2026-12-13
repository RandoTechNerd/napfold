// A model to 3D print: the building (and trees) from the viewer, standing on a solid base whose top follows the
// ground (slopes included), scaled to fit the bed or to a chosen scale. STL (one mesh) or 3MF (one coloured part per
// material, millimetres, so a multi-colour printer can print it in colour).
import { heightFn } from "./terrain.js";
import { zipStored } from "./bim.js";

/** parts = viewer.printMesh(...) ([{ color, tris }] in plan metres, z up from the ground). size: { fit: mm } or { scale: 100 } (1:100). */
export function printModel(M, parts, { size = { fit: 180 }, base = true, baseMM = 3 } = {}) {
  // footprint of everything, plus a margin for the base
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, zMax = 0;
  for (const p of parts) for (let i = 0; i < p.tris.length; i += 3) { const x = p.tris[i], y = p.tris[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (p.tris[i + 2] > zMax) zMax = p.tris[i + 2]; }
  const m = 1.0; x0 -= m; y0 -= m; x1 += m; y1 += m;
  const mmPerM = size.scale ? 1000 / size.scale : size.fit / Math.max(x1 - x0, y1 - y0);
  const H = heightFn(M) || (() => 0), t = baseMM / mmPerM;
  const out = parts.map((p) => ({ color: p.color, tris: p.tris }));
  if (base) {
    // a solid block: a grid on top that follows the ground, a flat bottom, four sides
    const N = 48, tri = [], lo = Math.min(0, ...Array.from({ length: (N + 1) * (N + 1) }, (_, k) => H(x0 + ((x1 - x0) * (k % (N + 1))) / N, y0 + ((y1 - y0) * Math.floor(k / (N + 1))) / N))) - t;
    const P = (i, j) => { const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N; return [x, y, H(x, y)]; };
    const push = (...v) => v.forEach((q) => tri.push(...q));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1); push(a, b, c, a, c, d); }
    const B = (x, y) => [x, y, lo];
    push(B(x0, y0), B(x1, y1), B(x1, y0), B(x0, y0), B(x0, y1), B(x1, y1));
    for (let k = 0; k < N; k++) {
      const s = [[P(k, 0), P(k + 1, 0)], [P(N, k), P(N, k + 1)], [P(k + 1, N), P(k, N)], [P(0, k + 1), P(0, k)]];
      for (const [a, b] of s) push(a, B(a[0], a[1]), B(b[0], b[1]), a, B(b[0], b[1]), b);
    }
    out.push({ color: "#6f9a45", tris: new Float32Array(tri), base: true });
    zMax = Math.max(zMax, 0);
  }
  // to millimetres, sitting on the bed (z = 0 at the bottom of the base), centred
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let zMin = Infinity; for (const p of out) for (let i = 2; i < p.tris.length; i += 3) if (p.tris[i] < zMin) zMin = p.tris[i];
  for (const p of out) { const a = new Float32Array(p.tris.length); for (let i = 0; i < a.length; i += 3) { a[i] = (p.tris[i] - cx) * mmPerM; a[i + 1] = (p.tris[i + 1] - cy) * mmPerM; a[i + 2] = (p.tris[i + 2] - zMin) * mmPerM; } p.tris = a; }
  return { parts: out, mmPerM, scale: Math.round(1000 / mmPerM), sizeMM: [(x1 - x0) * mmPerM, (y1 - y0) * mmPerM, (zMax - zMin) * mmPerM].map((v) => Math.round(v)) };
}

/** Binary STL: every part in one file. */
export function toSTL(model) {
  const n = model.parts.reduce((s, p) => s + p.tris.length / 9, 0), buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = "Napfold 3D print model"; for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (const p of model.parts) for (let i = 0; i < p.tris.length; i += 9) {
    const a = p.tris, ux = a[i + 3] - a[i], uy = a[i + 4] - a[i + 1], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vy = a[i + 7] - a[i + 1], vz = a[i + 8] - a[i + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true); o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, a[i + k], true); o += 4; }
    o += 2;
  }
  return new Blob([buf], { type: "model/stl" });
}

/** 3MF: one object per colour, shared vertices, millimetres; slicers (Bambu Studio, PrusaSlicer, Cura) open it as parts. */
export function to3MF(model, { title = "Napfold model" } = {}) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const objs = [];
  model.parts.forEach((p, k) => {
    const map = new Map(), verts = [], tris = [];
    const vid = (x, y, z) => { const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`; let i = map.get(key); if (i === undefined) { i = verts.length; map.set(key, i); verts.push(key); } return i; };
    for (let i = 0; i < p.tris.length; i += 9) {
      const a = vid(p.tris[i], p.tris[i + 1], p.tris[i + 2]), b = vid(p.tris[i + 3], p.tris[i + 4], p.tris[i + 5]), c = vid(p.tris[i + 6], p.tris[i + 7], p.tris[i + 8]);
      if (a !== b && b !== c && a !== c) tris.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
    }
    if (!tris.length) return;
    objs.push({ id: k + 2, name: p.base ? "Base" : `Part ${k + 1}`, color: p.color, xml: `<mesh><vertices>${verts.map((s) => { const [x, y, z] = s.split(","); return `<vertex x="${x}" y="${y}" z="${z}"/>`; }).join("")}</vertices><triangles>${tris.join("")}</triangles></mesh>` });
  });
  const model3 = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${esc(title)}</metadata><metadata name="Application">Napfold</metadata>
<resources><basematerials id="1">${objs.map((o) => `<base name="${esc(o.name)}" displaycolor="${o.color.toUpperCase()}FF"/>`).join("")}</basematerials>
${objs.map((o, i) => `<object id="${o.id}" name="${esc(o.name)}" type="model" pid="1" pindex="${i}">${o.xml}</object>`).join("\n")}
</resources>
<build>${objs.map((o) => `<item objectid="${o.id}"/>`).join("")}</build>
</model>`;
  const enc = new TextEncoder();
  return zipStored([
    ["[Content_Types].xml", enc.encode(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`)],
    ["_rels/.rels", enc.encode(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`)],
    ["3D/3dmodel.model", enc.encode(model3)],
  ], "model/3mf");
}
