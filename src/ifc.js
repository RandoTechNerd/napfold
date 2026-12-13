// IFC4 export: the house as BIM elements on storeys, for Revit, ArchiCAD, BIMvision and other IFC viewers.
// Built from the same scene parts as the 3D view: walls -> IfcWall, floors and slabs -> IfcSlab, roof -> IfcSlab
// (ROOF), windows -> IfcWindow, doors -> IfcDoor, stairs -> IfcStair, fittings and furniture -> IfcFurniture.
// Boxes become extruded rectangles, roof slopes faceted breps. Units: metres.
import { buildScene, MATERIALS } from "./floorplan.js";
import { ASSUMED, wallSpec, partitionSpec, wallIsExternal } from "./bim.js";

const CH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
const guid = () => Array.from({ length: 22 }, (_, i) => CH[i === 0 ? Math.floor(Math.random() * 4) : Math.floor(Math.random() * 64)]).join("");
const str = (s) => `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/[^\x20-\x7e]/g, "")}'`;
const num = (v) => { const t = (Math.round(v * 1e6) / 1e6).toString(); return t.includes(".") || t.includes("e") ? t : t + "."; };

export function houseIFC(M, { name } = {}) {
  const lines = [];
  let n = 0;
  const add = (e) => { lines.push(`#${++n}=${e};`); return `#${n}`; };
  const pt = (x, y, z) => add(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
  const dir = (x, y, z) => add(`IFCDIRECTION((${num(x)},${num(y)},${num(z)}))`);
  const origin = pt(0, 0, 0), zAxis = dir(0, 0, 1), xAxis = dir(1, 0, 0);
  const axis3 = (x, y, z) => add(`IFCAXIS2PLACEMENT3D(${x || y || z ? pt(x, y, z) : origin},${zAxis},${xAxis})`);
  const placement = (rel, x = 0, y = 0, z = 0) => add(`IFCLOCALPLACEMENT(${rel || "$"},${axis3(x, y, z)})`);

  const title = name || M.plan.name || "House";
  const units = add(`IFCUNITASSIGNMENT((${add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)")},${add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)")},${add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)")},${add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")}))`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${axis3(0, 0, 0)},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const project = add(`IFCPROJECT('${guid()}',$,${str(title)},${str("From a hand sketch, Napfold. Draft, not for construction.")},$,$,$,(${ctx}),${units})`);
  const sitePl = placement(null), site = add(`IFCSITE('${guid()}',$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = placement(sitePl), bld = add(`IFCBUILDING('${guid()}',$,${str(title)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${site},(${bld}))`);

  const levels = M.levels || [M];
  const storeys = levels.map((L) => {
    const pl = placement(bldPl, 0, 0, L.z || 0);
    return { pl, id: add(`IFCBUILDINGSTOREY('${guid()}',$,${str(L.name || "Ground floor")},$,$,${pl},$,$,.ELEMENT.,${num(L.z || 0)})`), items: [], z: L.z || 0 };
  });
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${bld},(${storeys.map((s) => s.id).join(",")}))`);

  // one surface style per material, shared
  const styles = {};
  const styleFor = (mat) => {
    if (styles[mat]) return styles[mat];
    const d = MATERIALS[mat] || { color: "#cccccc" }, c = parseInt(d.color.slice(1), 16);
    const rgb = add(`IFCCOLOURRGB($,${num(((c >> 16) & 255) / 255)},${num(((c >> 8) & 255) / 255)},${num((c & 255) / 255)})`);
    return (styles[mat] = add(`IFCSURFACESTYLE(${str(mat)},.BOTH.,(${add(`IFCSURFACESTYLESHADING(${rgb},${num(1 - (d.opacity ?? 1))})`)}))`));
  };

  const solidOf = (p, zBase) => {
    if (p.kind === "box" || p.kind === "cyl") {
      const b = p.kind === "cyl" ? { min: [p.c[0] - p.r, p.c[1] - p.r, p.c[2]], max: [p.c[0] + p.r, p.c[1] + p.r, p.c[2] + p.h] } : p;
      const w = b.max[0] - b.min[0], d = b.max[1] - b.min[1], h = b.max[2] - b.min[2];
      if (w < 1e-4 || d < 1e-4 || h < 1e-4) return null;
      const prof = p.kind === "cyl"
        ? add(`IFCCIRCLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${add(`IFCCARTESIANPOINT((0.,0.))`)},$)`)},${num(p.r)})`)
        : add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${add(`IFCCARTESIANPOINT((0.,0.))`)},$)`)},${num(w)},${num(d)})`);
      return add(`IFCEXTRUDEDAREASOLID(${prof},${axis3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2] - zBase)},${zAxis},${num(h)})`);
    }
    if (p.kind === "poly") {
      const c = p.verts.reduce((a, v) => [a[0] + v[0] / p.verts.length, a[1] + v[1] / p.verts.length, a[2] + v[2] / p.verts.length], [0, 0, 0]);
      const vp = p.verts.map(([x, y, z]) => pt(x, y, z - zBase));
      const faces = p.faces.map((f) => {
        const P = f.map((i) => p.verts[i]);
        const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
        const nn = [a[1] * b2[2] - a[2] * b2[1], a[2] * b2[0] - a[0] * b2[2], a[0] * b2[1] - a[1] * b2[0]];
        const fc = P.reduce((s, v) => [s[0] + v[0] / P.length, s[1] + v[1] / P.length, s[2] + v[2] / P.length], [0, 0, 0]);
        const outward = nn[0] * (fc[0] - c[0]) + nn[1] * (fc[1] - c[1]) + nn[2] * (fc[2] - c[2]) >= 0;
        const idx = outward ? f : [...f].reverse();
        return add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${idx.map((i) => vp[i]).join(",")}))`)},.T.)`)}))`);
      });
      return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${faces.join(",")}))`)})`);
    }
    return null;
  };

  // property sets, wall types and materials, so Revit and ArchiCAD can schedule what they import.
  // The figures are typical for each build-up (ASSUMED in bim.js) and every set says so.
  const S = M.S, extW = wallSpec(S), intW = partitionSpec(S);
  const roofSpec = S.roof?.type === "flat" ? ASSUMED.roofFlat : ASSUMED.roofPitched;
  const val = (v) => (typeof v === "boolean" ? `IFCBOOLEAN(.${v ? "T" : "F"}.)` : typeof v === "number" ? `IFCTHERMALTRANSMITTANCEMEASURE(${num(v)})` : `IFCLABEL(${str(v)})`);
  const psets = new Map();   // "name|json" -> { name, props, elems }
  const pset = (elem, name, props) => {
    const clean = props.filter(([, v]) => v !== null && v !== undefined && v !== "");
    const k = name + "|" + JSON.stringify(clean);
    if (!psets.has(k)) psets.set(k, { name, props: clean, elems: [] });
    psets.get(k).elems.push(elem);
  };
  const byMaterial = new Map(), byType = new Map();
  const tag = (elem, matName, typeKey) => {
    if (matName) { if (!byMaterial.has(matName)) byMaterial.set(matName, []); byMaterial.get(matName).push(elem); }
    if (typeKey) { if (!byType.has(typeKey)) byType.set(typeKey, []); byType.get(typeKey).push(elem); }
  };

  // group scene parts into elements: one wall block = one IfcWall; a window's glass + frame + sill = one IfcWindow
  const parts = buildScene(M, { view: "full", furnish: !!M.S.furnish });
  const groups = new Map();
  for (const p of parts) {
    const lv = p.level || 0;
    let key, cls, label;
    if (p.group === "walls") { key = `wall${groups.size}`; cls = "IFCWALL"; label = "Wall"; }
    else if (p.group === "windows") { key = `${lv}:${p.name.replace(/^(Glass|Frame|Sill)_/, "")}`; cls = "IFCWINDOW"; label = p.name.replace(/^(Glass|Frame|Sill)_/, "").toUpperCase(); }
    else if (p.group === "doors") { key = `${lv}:${p.name}`; cls = "IFCDOOR"; label = p.name.replace(/^Door_/, "").toUpperCase(); }
    else if (p.group === "roof") { key = `${lv}:roof:${p.name}`; cls = p.mat === "Wall_Render" ? "IFCWALL" : "IFCSLAB-ROOF"; label = p.mat === "Wall_Render" ? "Gable wall" : "Roof slope"; }
    else if (p.group === "floors" || p.group === "structure") { key = `${lv}:${p.name}`; cls = "IFCSLAB-FLOOR"; label = p.name.replace(/_/g, " "); }
    else if (p.group === "deck") { key = `${lv}:deck`; cls = "IFCSLAB-FLOOR"; label = "Deck"; }
    else if (p.group === "fittings") { key = `${lv}:${p.name}`; cls = p.mat === "Stair_Oak" ? "IFCSTAIR" : "IFCFURNITURE"; label = p.name.replace(/^Fitting_/, ""); }
    else { key = `${lv}:${p.name}`; cls = "IFCFURNITURE"; label = p.name.replace(/^Furniture_/, ""); }
    if (!groups.has(key)) groups.set(key, { cls, label, lv, parts: [] });
    groups.get(key).parts.push(p);
  }
  for (const g of groups.values()) {
    const st = storeys[Math.min(g.lv, storeys.length - 1)];
    const items = [];
    for (const p of g.parts) {
      const s = solidOf(p, st.z);
      if (!s) continue;
      add(`IFCSTYLEDITEM(${s},(${styleFor(p.mat)}),$)`);
      items.push(s);
    }
    if (!items.length) continue;
    const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body',${g.parts.some((p) => p.kind === "poly") ? "'Brep'" : "'SweptSolid'"},(${items.join(",")}))`);
    const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
    const pl = placement(st.pl);
    const nm = str(g.label);
    let e;
    if (g.cls === "IFCWALL") e = add(`IFCWALL('${guid()}',$,${nm},$,$,${pl},${shape},$,.NOTDEFINED.)`);
    else if (g.cls === "IFCWINDOW") e = add(`IFCWINDOW('${guid()}',$,${nm},$,$,${pl},${shape},$,$,$,.WINDOW.,.NOTDEFINED.,$)`);
    else if (g.cls === "IFCDOOR") e = add(`IFCDOOR('${guid()}',$,${nm},$,$,${pl},${shape},$,$,$,.DOOR.,.NOTDEFINED.,$)`);
    else if (g.cls === "IFCSLAB-ROOF") e = add(`IFCSLAB('${guid()}',$,${nm},$,$,${pl},${shape},$,.ROOF.)`);
    else if (g.cls === "IFCSLAB-FLOOR") e = add(`IFCSLAB('${guid()}',$,${nm},$,$,${pl},${shape},$,.FLOOR.)`);
    else if (g.cls === "IFCSTAIR") e = add(`IFCSTAIR('${guid()}',$,${nm},$,$,${pl},${shape},$,.STRAIGHT_RUN_STAIR.)`);
    else e = add(`IFCFURNITURE('${guid()}',$,${nm},$,$,${pl},${shape},$,$)`);
    st.items.push(e);
    // what Revit and ArchiCAD schedule by: external or not, load bearing, U-value, fire rating, plus the type and material
    const lvM = levels[Math.min(g.lv, levels.length - 1)];
    if (g.cls === "IFCWALL") {
      const p0 = g.parts[0], isExt = g.label === "Gable wall" || (p0.kind === "box" && wallIsExternal(lvM, [p0.min[0], p0.min[1], p0.max[0], p0.max[1]]));
      const spec = isExt ? extW : intW;
      pset(e, "Pset_WallCommon", [["Reference", spec.name], ["IsExternal", isExt], ["LoadBearing", !!spec.load], ["ThermalTransmittance", spec.u], ["FireRating", spec.fire]]);
      tag(e, spec.name, `WALL|${spec.name}`);
    } else if (g.cls === "IFCSLAB-ROOF") {
      pset(e, "Pset_SlabCommon", [["Reference", roofSpec.name], ["IsExternal", true], ["ThermalTransmittance", roofSpec.u]]);
      tag(e, roofSpec.name);
    } else if (g.cls === "IFCSLAB-FLOOR") {
      const spec = g.lv === 0 ? ASSUMED.groundFloor : ASSUMED.upperFloor;
      pset(e, "Pset_SlabCommon", [["Reference", spec.name], ["IsExternal", g.lv === 0], ["LoadBearing", true], ["ThermalTransmittance", spec.u]]);
      tag(e, spec.name);
    } else if (g.cls === "IFCWINDOW") {
      pset(e, "Pset_WindowCommon", [["Reference", ASSUMED.window.name], ["IsExternal", true], ["ThermalTransmittance", ASSUMED.window.u]]);
    } else if (g.cls === "IFCDOOR") {
      const op = lvM.openings?.find((o) => o.id && g.label === String(o.id).toUpperCase());
      const isExt = op ? op.kind === "ext" : false;
      pset(e, "Pset_DoorCommon", [["Reference", isExt ? ASSUMED.door.name : "Internal door set"], ["IsExternal", isExt], ["ThermalTransmittance", isExt ? ASSUMED.door.u : null]]);
    }
    if (["IFCWALL", "IFCSLAB-ROOF", "IFCSLAB-FLOOR", "IFCWINDOW", "IFCDOOR"].includes(g.cls)) pset(e, "Napfold_Assumptions", [["Source", ASSUMED.note]]);
  }
  for (const { name: pn, props, elems } of psets.values()) {
    const ps = props.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE(${str(k)},$,${val(v)},$)`));
    const set = add(`IFCPROPERTYSET('${guid()}',$,${str(pn)},$,(${ps.join(",")}))`);
    add(`IFCRELDEFINESBYPROPERTIES('${guid()}',$,$,$,(${elems.join(",")}),${set})`);
  }
  for (const [mn, elems] of byMaterial) add(`IFCRELASSOCIATESMATERIAL('${guid()}',$,$,$,(${elems.join(",")}),${add(`IFCMATERIAL(${str(mn)},$,$)`)})`);
  for (const [tk, elems] of byType) {
    const tn = tk.split("|")[1];
    const t = add(`IFCWALLTYPE('${guid()}',$,${str(tn)},$,$,$,$,$,$,.STANDARD.)`);
    add(`IFCRELDEFINESBYTYPE('${guid()}',$,$,$,(${elems.join(",")}),${t})`);
  }
  for (const st of storeys) if (st.items.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid()}',$,$,$,(${st.items.join(",")}),${st.id})`);

  const now = new Date().toISOString().slice(0, 19);
  return [
    "ISO-10303-21;", "HEADER;",
    `FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');`,
    `FILE_NAME(${str(title + ".ifc")},'${now}',('Napfold'),('Napfold'),'Napfold','Napfold','');`,
    "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;", ...lines, "ENDSEC;", "END-ISO-10303-21;",
  ].join("\n");
}

/** Quick self-check: every #ref used is defined, and entity counts by type. */
export function checkIFC(text) {
  const defined = new Set([...text.matchAll(/^#(\d+)=/gm)].map((m) => m[1]));
  const missing = [...new Set([...text.matchAll(/#(\d+)(?!=)/g)].map((m) => m[1]))].filter((r) => !defined.has(r));
  const counts = {};
  for (const m of text.matchAll(/^#\d+=(IFC[A-Z]+)\(/gm)) counts[m[1]] = (counts[m[1]] || 0) + 1;
  return { entities: defined.size, missing, counts };
}
