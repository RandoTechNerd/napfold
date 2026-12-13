// Exports for architects and engineers, all from the same resolved model as the 3D view:
//   gbXML     energy and HVAC tools (OpenStudio, IES VE, Trane TRACE, Revit systems analysis): spaces, walls, floors,
//             roofs, windows and doors as surfaces with the spaces each side, plus constructions with U-values
//   COBie     the handover spreadsheet (.xlsx): Contact, Facility, Floor, Space, Type, Component
//   COLLADA   (.dae) the 3D model for SketchUp (File > Import), Rhino, 3ds Max; one mesh per material, metres, Z up
// The U-values and fire ratings are typical figures for each build-up, labelled as assumptions everywhere they appear.
import { buildScene, MATERIALS } from "./floorplan.js";

// ------------------------------------------------------------------ assumed performance, per build-up
export const ASSUMED = {
  note: "Typical values for this build-up, assumed by Napfold from the sketch. Check with your designer.",
  wall: {
    cavity: { name: "Cavity wall: brick, 100 mm full-fill insulation, 100 mm block", u: 0.28, fire: "60 min", load: true },
    timber: { name: "Timber frame: 140 mm studs, mineral wool, OSB, cladding", u: 0.25, fire: "30 min", load: true },
    solid: { name: "Solid brick wall, one brick thick, uninsulated", u: 2.1, fire: "60 min", load: true },
  },
  internal: { stud: { name: "Internal partition: timber studs, plasterboard both sides", u: null, fire: "", load: false },
    block: { name: "Internal block wall, plastered", u: null, fire: "60 min", load: true } },
  roofPitched: { name: "Pitched roof: tiles, 270 mm quilt at ceiling", u: 0.16 },
  roofFlat: { name: "Flat roof: membrane, deck, 150 mm PIR", u: 0.18 },
  groundFloor: { name: "Ground floor slab, 100 mm PIR", u: 0.22 },
  upperFloor: { name: "Upper floor: joists, boards, plasterboard ceiling", u: null },
  window: { name: "Double glazed window", u: 1.4, shgc: 0.63 },
  door: { name: "Insulated door", u: 1.6 },
};
export function wallSpec(S) { return ASSUMED.wall[S.extType] || ASSUMED.wall.cavity; }
export function partitionSpec(S) { return ASSUMED.internal[S.intType] || ASSUMED.internal.stud; }

const levelsOf = (M) => M.levels || [M];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
const inside = (r, x, y) => x > r[0] + 1e-6 && x < r[2] - 1e-6 && y > r[1] + 1e-6 && y < r[3] - 1e-6;

/** Is the wall block (a plan rect) on the outside of this storey? True when a point just past one of its sides is
 *  outside the envelope. */
export function wallIsExternal(L, r) {
  const e = 0.03, mx = (r[0] + r[2]) / 2, my = (r[1] + r[3]) / 2;
  const probes = [[r[0] - e, my], [r[2] + e, my], [mx, r[1] - e], [mx, r[3] + e]];
  return probes.some(([x, y]) => !L.env.some((q) => x > q[0] - 1e-6 && x < q[2] + 1e-6 && y > q[1] - 1e-6 && y < q[3] + 1e-6));
}

// the room outline as one loop of points (the biggest, if the edges make more than one)
function outline(rm) {
  const k = (p) => `${f3(p[0])},${f3(p[1])}`;
  const segs = rm.edges.map((e) => (e.axis === "h" ? [[e.a, e.c], [e.b, e.c]] : [[e.c, e.a], [e.c, e.b]]));
  const at = new Map();
  for (const s of segs) for (const p of s) { const kk = k(p); if (!at.has(kk)) at.set(kk, []); at.get(kk).push(s); }
  const used = new Set(), loops = [];
  for (const s0 of segs) {
    if (used.has(s0)) continue;
    const loop = [s0[0]]; let cur = s0, end = s0[1]; used.add(s0);
    for (let guard = 0; guard < 500; guard++) {
      loop.push(end);
      const nxt = (at.get(k(end)) || []).find((s) => !used.has(s));
      if (!nxt) break;
      used.add(nxt); cur = nxt; end = k(nxt[0]) === k(end) ? nxt[1] : nxt[0];
    }
    if (k(loop[0]) === k(loop.at(-1))) loop.pop();
    loops.push(loop);
  }
  const area = (P) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const best = loops.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0] || [];
  // drop points in the middle of straight runs, and wind it anticlockwise (seen from above)
  const P = best.filter((p, i) => { const a = best[(i - 1 + best.length) % best.length], b = best[(i + 1) % best.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9; });
  return area(P) < 0 ? P.reverse() : P;
}

// ------------------------------------------------------------------ gbXML
export function gbXML(M, { name } = {}) {
  const S = M.S, title = name || M.plan.name || "Building", levels = levelsOf(M);
  const ext = wallSpec(S), part = partitionSpec(S);
  const roofSpec = S.roof?.type === "flat" ? ASSUMED.roofFlat : ASSUMED.roofPitched;
  const spaceId = (i, rm) => `sp-${i}-${String(rm.id).replace(/[^\w-]/g, "_")}`;
  const surfaces = [], spaces = [];
  let n = 0;
  const poly = (pts) => `<PlanarGeometry><PolyLoop>${pts.map((p) => `<CartesianPoint><Coordinate>${f3(p[0])}</Coordinate><Coordinate>${f3(p[1])}</Coordinate><Coordinate>${f3(p[2])}</Coordinate></CartesianPoint>`).join("")}</PolyLoop></PlanarGeometry>`;
  const surface = (type, cons, adj, pts, openings = "") => {
    surfaces.push(`<Surface id="su-${++n}" surfaceType="${type}" constructionIdRef="${cons}">${adj.map((a) => `<AdjacentSpaceId spaceIdRef="${a}"/>`).join("")}${poly(pts)}${openings}</Surface>`);
  };
  levels.forEach((L, li) => {
    const z0 = L.z || 0, h = S.ceiling, z1 = z0 + h, top = li === levels.length - 1;
    const roomAt = (x, y, self) => L.rooms.find((rm) => rm !== self && rm.rects.some((r) => inside(r, x, y)));
    const inEnv = (x, y) => L.env.some((q) => x > q[0] - 1e-6 && x < q[2] + 1e-6 && y > q[1] - 1e-6 && y < q[3] + 1e-6);
    const seen = new Set();
    for (const rm of L.rooms) {
      const P = outline(rm), sid = spaceId(li, rm);
      spaces.push(`<Space id="${sid}" buildingStoreyIdRef="st-${li}"><Name>${esc(rm.name)}</Name><Area>${f3(rm.area)}</Area><Volume>${f3(rm.area * h)}</Volume>${poly(P.map((p) => [p[0], p[1], z0]))}</Space>`);
      // walls: each outline edge, cut where its neighbour changes, classed by what is on the other side
      const cx = (rm.box[0] + rm.box[2]) / 2, cy = (rm.box[1] + rm.box[3]) / 2;
      for (const e of rm.edges) {
        const xs = new Set([e.a, e.b]);
        for (const o of L.rooms) for (const r of o.rects) for (const v of e.axis === "h" ? [r[0], r[2]] : [r[1], r[3]]) if (v > e.a + 1e-6 && v < e.b - 1e-6) xs.add(v);
        const cuts = [...xs].sort((a, b) => a - b);
        // which way is out of this room? probe both sides of the edge
        const mid = (e.a + e.b) / 2, pIn = (d) => (e.axis === "h" ? [mid, e.c + d] : [e.c + d, mid]);
        const outSign = rm.rects.some((r) => inside(r, ...pIn(0.02))) ? -1 : 1;
        const runs = [];
        for (let i = 0; i < cuts.length - 1; i++) {
          const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2;
          let kind = "ext", other = null;
          for (let d = 0.04; d <= 0.62; d += 0.04) {
            const [x, y] = e.axis === "h" ? [m, e.c + outSign * d] : [e.c + outSign * d, m];
            const o = roomAt(x, y, rm);
            if (o) { kind = "int"; other = o; break; }
            if (!inEnv(x, y)) break;
          }
          const last = runs.at(-1);
          if (last && last.kind === kind && last.other === other && Math.abs(last.b - a) < 1e-6) last.b = b; else runs.push({ a, b, kind, other });
        }
        for (const R of runs) {
          // points ordered so the normal points out of this room: (dy, -dx) along the outward direction
          let p0, p1;
          if (e.axis === "h") { const dir = outSign > 0 ? -1 : 1; [p0, p1] = dir > 0 ? [[R.a, e.c], [R.b, e.c]] : [[R.b, e.c], [R.a, e.c]]; }
          else { const dir = outSign > 0 ? 1 : -1; [p0, p1] = dir > 0 ? [[e.c, R.a], [e.c, R.b]] : [[e.c, R.b], [e.c, R.a]]; }
          const pts = [[...p0, z0], [...p1, z0], [...p1, z1], [...p0, z1]];
          if (R.kind === "int") {
            const key = [sid, spaceId(li, R.other)].sort().join("|") + `|${e.axis}|${f3(e.c)}|${f3(R.a)}`;
            const key2 = [sid, spaceId(li, R.other)].sort().join("|") + `|${e.axis}|${f3(R.a)}`;
            if (seen.has(key2)) continue; seen.add(key2); void key;
            surface("InteriorWall", "c-part", [sid, spaceId(li, R.other)], pts);
            continue;
          }
          // windows and doors in this stretch of outside wall
          const ops = L.openings.filter((o) => o.kind === "ext" && o.axis === (e.axis === "h" ? "h" : "v") && e.c >= o.wall[0] - 1e-6 && e.c <= o.wall[1] + 1e-6 && o.c > R.a && o.c < R.b);
          const opXML = ops.map((o) => {
            const w = o.width, a0 = o.c - w / 2, a1 = o.c + w / 2, oz0 = z0 + o.z0, oz1 = oz0 + o.h;
            const q = (u, zz) => (e.axis === "h" ? [u, e.c, zz] : [e.c, u, zz]);
            const ord = p0[e.axis === "h" ? 0 : 1] < p1[e.axis === "h" ? 0 : 1];
            const [u0, u1] = ord ? [a0, a1] : [a1, a0];
            const type = o.isDoor ? (o.type === "patio" || o.type === "slider" ? "SlidingDoor" : "NonSlidingDoor") : "OperableWindow";
            return `<Opening id="op-${li}-${String(o.id).replace(/[^\w-]/g, "_")}" openingType="${type}" ${o.isDoor ? 'constructionIdRef="c-door"' : 'windowTypeIdRef="w-1"'}>${poly([q(u0, oz0), q(u1, oz0), q(u1, oz1), q(u0, oz1)])}</Opening>`;
          }).join("");
          surface("ExteriorWall", "c-ext", [sid], pts, opXML);
        }
      }
      // floor: on the ground, or over the rooms below
      if (li === 0) surface("SlabOnGrade", "c-ground", [sid], [...P].reverse().map((p) => [p[0], p[1], z0]));
      else {
        const below = levels[li - 1];
        for (const r of rm.rects) for (const lo of below.rooms) for (const q of lo.rects) {
          const x0 = Math.max(r[0], q[0]), y0 = Math.max(r[1], q[1]), x1 = Math.min(r[2], q[2]), y1 = Math.min(r[3], q[3]);
          if (x1 - x0 > 0.05 && y1 - y0 > 0.05) surface("InteriorFloor", "c-upper", [sid, spaceId(li - 1, lo)], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]);
        }
      }
      // the top storey's ceilings are the roof (pitched roofs are given as their flat ceiling plane)
      if (top) surface("Roof", "c-roof", [sid], P.map((p) => [p[0], p[1], z1]));
    }
  });
  const storeys = levels.map((L, i) => `<BuildingStorey id="st-${i}"><Name>${esc(L.name || "Ground floor")}</Name><Level>${f3(L.z || 0)}</Level></BuildingStorey>`).join("");
  const totalArea = levels.reduce((s, L) => s + L.rooms.reduce((t, r) => t + r.area, 0), 0);
  const cons = (id, spec) => `<Construction id="${id}">${spec.u != null ? `<U-value unit="WPerSquareMeterK">${spec.u}</U-value>` : ""}<Name>${esc(spec.name)}</Name><Description>${esc(ASSUMED.note)}</Description></Construction>`;
  const today = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gbXML xmlns="http://www.gbxml.org/schema" version="7.03" temperatureUnit="C" lengthUnit="Meters" areaUnit="SquareMeters" volumeUnit="CubicMeters" useSIUnitsForResults="true">
<Campus id="campus-1"><Name>${esc(title)}</Name><Location><Name>Not set</Name></Location>
<Building id="bldg-1" buildingType="${S.use === "commercial" ? "Office" : "SingleFamily"}"><Name>${esc(title)}</Name><Area>${f3(totalArea)}</Area>${storeys}${spaces.join("")}</Building>
${surfaces.join("\n")}
</Campus>
${cons("c-ext", ext)}${cons("c-part", part)}${cons("c-ground", ASSUMED.groundFloor)}${cons("c-upper", ASSUMED.upperFloor)}${cons("c-roof", roofSpec)}${cons("c-door", ASSUMED.door)}
<WindowType id="w-1"><Name>${esc(ASSUMED.window.name)}</Name><U-value unit="WPerSquareMeterK">${ASSUMED.window.u}</U-value><SolarHeatGainCoeff unit="Fraction">${ASSUMED.window.shgc}</SolarHeatGainCoeff></WindowType>
<DocumentHistory><CreatedBy programId="napfold" date="${today}T00:00:00" personId="napfold"/><ProgramInfo id="napfold"><CompanyName>Napfold</CompanyName><ProductName>Napfold</ProductName><Platform>Web</Platform></ProgramInfo><PersonInfo id="napfold"><FirstName>Napfold</FirstName><LastName>export</LastName></PersonInfo></DocumentHistory>
</gbXML>
`;
}

// ------------------------------------------------------------------ COBie (.xlsx)
export function cobieXLSX(M, { name } = {}) {
  const S = M.S, title = name || M.plan.name || "Building", levels = levelsOf(M);
  const by = "owner@example.com", on = new Date().toISOString().slice(0, 19);
  const sheets = [];
  sheets.push(["Contact", ["Email", "CreatedBy", "CreatedOn", "Category", "Company", "Phone", "GivenName", "FamilyName"],
    [[by, by, on, "Owner", "Fill in your company", "", "", ""]]]);
  const total = levels.reduce((s, L) => s + L.rooms.reduce((t, r) => t + r.area, 0), 0);
  sheets.push(["Facility", ["Name", "CreatedBy", "CreatedOn", "Category", "ProjectName", "SiteName", "LinearUnits", "AreaUnits", "VolumeUnits", "CurrencyUnit", "AreaMeasurement", "Description"],
    [[title, by, on, S.use === "commercial" ? "Commercial" : "Residential", title, "Site", "meters", "square meters", "cubic meters", S.region === "us" ? "USD" : "GBP", "Net internal area", `From a hand sketch with Napfold. ${f3(total)} m2. Draft, not for construction.`]]]);
  sheets.push(["Floor", ["Name", "CreatedBy", "CreatedOn", "Category", "ExtSystem", "ExtObject", "ExtIdentifier", "Description", "Elevation", "Height"],
    levels.map((L, i) => [L.name || "Ground floor", by, on, "Floor", "Napfold", "IfcBuildingStorey", `level-${i}`, "", f3(L.z || 0), f3(S.ceiling)])]);
  sheets.push(["Space", ["Name", "CreatedBy", "CreatedOn", "Category", "FloorName", "Description", "ExtSystem", "ExtObject", "ExtIdentifier", "RoomTag", "UsableHeight", "GrossArea", "NetArea"],
    levels.flatMap((L) => L.rooms.map((rm) => [`${L.name || "Ground floor"} ${rm.name}`, by, on, rm.name, L.name || "Ground floor", rm.name, "Napfold", "IfcSpace", rm.id, rm.name, f3(S.ceiling), f3(rm.area), f3(rm.area)]))]);
  // types and components: doors, windows, fixtures, stairs
  const types = new Map(), comps = [];
  const addType = (nm, cat, desc, w, h) => { if (!types.has(nm)) types.set(nm, [nm, by, on, cat, desc, "Fixed", "", "", f3(w || 0), "", f3(h || 0)]); };
  const roomName = (L, id) => { const r = L.rooms.find((x) => x.id === id); return r ? `${L.name || "Ground floor"} ${r.name}` : ""; };
  levels.forEach((L) => {
    for (const o of L.openings) {
      const kind = o.isDoor ? (o.kind === "ext" ? "External door" : "Internal door") : "Window";
      const tn = `${kind} ${Math.round(o.width * 1000)} x ${Math.round(o.h * 1000)}`;
      addType(tn, o.isDoor ? "Door" : "Window", o.isDoor ? (o.kind === "ext" ? ASSUMED.door.name : "Internal door set") : ASSUMED.window.name, o.width, o.h);
      comps.push([`${L.name || "Ground floor"} ${String(o.id).toUpperCase()}`, by, on, tn, roomName(L, o.room || o.from || o.to), "", "Napfold", o.isDoor ? "IfcDoor" : "IfcWindow", o.id, "", ""]);
    }
    for (const fx of (L.plan.fixtures || []).filter((f) => !f.hide)) {
      const tn = fx.type === "stair" ? `Stair (${fx.shape === "u" ? "dog-leg" : "straight"})` : fx.type.replace(/^\w/, (c) => c.toUpperCase());
      addType(tn, fx.type === "stair" ? "Stair" : "Fixture", tn, fx.rect ? fx.rect[2] - fx.rect[0] : 0, fx.h || 0);
      comps.push([`${L.name || "Ground floor"} ${String(fx.id).toUpperCase()}`, by, on, tn, roomName(L, fx.room), "", "Napfold", fx.type === "stair" ? "IfcStair" : "IfcFurnishingElement", fx.id, "", ""]);
    }
  });
  sheets.push(["Type", ["Name", "CreatedBy", "CreatedOn", "Category", "Description", "AssetType", "Manufacturer", "ModelNumber", "NominalWidth", "NominalLength", "NominalHeight"], [...types.values()]]);
  sheets.push(["Component", ["Name", "CreatedBy", "CreatedOn", "TypeName", "Space", "Description", "ExtSystem", "ExtObject", "ExtIdentifier", "SerialNumber", "InstallationDate"], comps]);
  return xlsx(sheets);
}

// a small .xlsx writer: inline strings, numbers where they look like numbers, a stored (uncompressed) zip
function xlsx(sheets) {
  const cellRef = (c, r) => { let s = ""; c++; while (c) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s + r; };
  const sheetXML = (head, rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${[head, ...rows].map((row, ri) => `<row r="${ri + 1}">${row.map((v, ci) => {
    const ref = cellRef(ci, ri + 1);
    if (ri > 0 && v !== "" && /^-?\d+(\.\d+)?$/.test(String(v))) return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t>${esc(v)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map(([, head, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXML(head, rows)]),
  ];
  return zipStored(files.map(([n, t]) => [n, new TextEncoder().encode(t)]));
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zipStored(files, type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
  const enc = new TextEncoder(), chunks = [], central = [];
  let off = 0;
  for (const [name, data] of files) {
    const nm = enc.encode(name), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(8, 0, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true);
    chunks.push(new Uint8Array(lh.buffer), nm, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type });
}

// ------------------------------------------------------------------ COLLADA (.dae) for SketchUp
export function sketchupDAE(M, { name } = {}) {
  const parts = buildScene(M, { view: "full", furnish: !!M.S.furnish });
  const byMat = new Map();
  const tri = (mat, a, b, c) => { if (!byMat.has(mat)) byMat.set(mat, { v: [], i: [] }); const g = byMat.get(mat), base = g.v.length / 3; g.v.push(...a, ...b, ...c); g.i.push(base, base + 1, base + 2); };
  const quad = (mat, a, b, c, d) => { tri(mat, a, b, c); tri(mat, a, c, d); };
  for (const p of parts) {
    const z = 0;
    if (p.kind === "box") {
      const [x0, y0, z0] = p.min, [x1, y1, z1] = p.max;
      if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) continue;
      const c = (x, y, zz) => [x, y, zz + z];
      quad(p.mat, c(x0, y0, z0), c(x0, y1, z0), c(x1, y1, z0), c(x1, y0, z0));   // bottom
      quad(p.mat, c(x0, y0, z1), c(x1, y0, z1), c(x1, y1, z1), c(x0, y1, z1));   // top
      quad(p.mat, c(x0, y0, z0), c(x1, y0, z0), c(x1, y0, z1), c(x0, y0, z1));   // front (-y)
      quad(p.mat, c(x1, y1, z0), c(x0, y1, z0), c(x0, y1, z1), c(x1, y1, z1));   // back
      quad(p.mat, c(x0, y1, z0), c(x0, y0, z0), c(x0, y0, z1), c(x0, y1, z1));   // left
      quad(p.mat, c(x1, y0, z0), c(x1, y1, z0), c(x1, y1, z1), c(x1, y0, z1));   // right
    } else if (p.kind === "cyl") {
      const N = 16, [cx, cy, cz] = p.c, r = p.r, h = p.h;
      for (let k = 0; k < N; k++) {
        const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
        const A = [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r], B = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r];
        quad(p.mat, [A[0], A[1], cz], [B[0], B[1], cz], [B[0], B[1], cz + h], [A[0], A[1], cz + h]);
        tri(p.mat, [cx, cy, cz + h], [A[0], A[1], cz + h], [B[0], B[1], cz + h]);
        tri(p.mat, [cx, cy, cz], [B[0], B[1], cz], [A[0], A[1], cz]);
      }
    } else if (p.kind === "poly") {
      const c = p.verts.reduce((a, v) => [a[0] + v[0] / p.verts.length, a[1] + v[1] / p.verts.length, a[2] + v[2] / p.verts.length], [0, 0, 0]);
      for (const f of p.faces) {
        const P = f.map((i) => p.verts[i]);
        const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
        const nn = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const fc = P.reduce((s, v) => [s[0] + v[0] / P.length, s[1] + v[1] / P.length, s[2] + v[2] / P.length], [0, 0, 0]);
        const Q = nn[0] * (fc[0] - c[0]) + nn[1] * (fc[1] - c[1]) + nn[2] * (fc[2] - c[2]) >= 0 ? P : [...P].reverse();
        for (let k = 1; k < Q.length - 1; k++) tri(p.mat, Q[0], Q[k], Q[k + 1]);
      }
    }
  }
  const id = (s) => String(s).replace(/[^\w-]/g, "_");
  const mats = [...byMat.keys()];
  const color = (m) => { const d = MATERIALS[m] || { color: "#cccccc" }, c = parseInt(d.color.slice(1), 16); return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, d.opacity ?? 1].map((v) => f3(v)).join(" "); };
  const title = name || M.plan.name || "Building";
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><contributor><authoring_tool>Napfold</authoring_tool><comments>${esc(title)}. From a hand sketch. Draft, not for construction.</comments></contributor><created>${new Date().toISOString()}</created><modified>${new Date().toISOString()}</modified><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset>
<library_effects>${mats.map((m) => `<effect id="fx-${id(m)}"><profile_COMMON><technique sid="common"><lambert><diffuse><color>${color(m)}</color></diffuse>${(MATERIALS[m]?.opacity ?? 1) < 1 ? `<transparency><float>${f3(MATERIALS[m].opacity)}</float></transparency>` : ""}</lambert></technique></profile_COMMON></effect>`).join("")}</library_effects>
<library_materials>${mats.map((m) => `<material id="m-${id(m)}" name="${esc(m)}"><instance_effect url="#fx-${id(m)}"/></material>`).join("")}</library_materials>
<library_geometries>${mats.map((m) => {
    const g = byMat.get(m);
    return `<geometry id="g-${id(m)}" name="${esc(m)}"><mesh><source id="g-${id(m)}-pos"><float_array id="g-${id(m)}-arr" count="${g.v.length}">${g.v.map(f3).join(" ")}</float_array><technique_common><accessor source="#g-${id(m)}-arr" count="${g.v.length / 3}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="g-${id(m)}-vtx"><input semantic="POSITION" source="#g-${id(m)}-pos"/></vertices><triangles material="mat" count="${g.i.length / 3}"><input semantic="VERTEX" source="#g-${id(m)}-vtx" offset="0"/><p>${g.i.join(" ")}</p></triangles></mesh></geometry>`;
  }).join("")}</library_geometries>
<library_visual_scenes><visual_scene id="scene" name="${esc(title)}">${mats.map((m) => `<node id="n-${id(m)}" name="${esc(m)}"><instance_geometry url="#g-${id(m)}"><bind_material><technique_common><instance_material symbol="mat" target="#m-${id(m)}"/></technique_common></bind_material></instance_geometry></node>`).join("")}</visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>
`;
}
