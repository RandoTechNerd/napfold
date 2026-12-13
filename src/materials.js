// Material take-off: measure the house once (metric), then run the region's parts library over the measures.
import { PRODUCTS, LINES, EACH, REGIONS, LABOUR, areaIn, sizeLabel } from "./library.js";
import { roomUse } from "./furnish.js";

export function measures(M) {
  const { S } = M;
  const H = M.wallH ?? S.ceiling;
  const ops = M.openings;
  const winArea = ops.filter((o) => !o.isDoor).reduce((s, o) => s + o.width * o.h, 0);
  const entry = ops.filter((o) => o.kind === "ext" && o.isDoor);   // front door, patio doors
  const entryArea = entry.reduce((s, o) => s + o.width * o.h, 0);
  const intOps = ops.filter((o) => o.kind === "int");
  const intOpArea = intOps.reduce((s, o) => s + o.width * o.h, 0);
  const ext = ops.filter((o) => o.kind === "ext");
  // all roofs (the top floor's plus any over single-storey parts) add up
  const rq = {};
  for (const rf of M.roofs || (M.roof ? [M.roof] : [])) for (const [k, v] of Object.entries(rf.qty || {})) rq[k] = k === "pitch" ? Math.max(rq[k] || 0, v) : (rq[k] || 0) + v;
  // gable ends add a triangle of outside wall each
  const gableArea = (M.roofs || (M.roof ? [M.roof] : [])).flatMap((rf) => rf.pieces || []).filter((p) => p.gable).reduce((s, p) => {
    const span = p.alongX ? p.R[3] - p.R[1] : p.R[2] - p.R[0];
    return s + 2 * 0.5 * span * (span / 2) * p.t;
  }, 0);
  const extOuterArea = M.outerPerim * H - winArea - entryArea + gableArea;
  const extInnerArea = Math.max(0, (M.outerPerim - 8 * S.extWall) * H - winArea - entryArea);
  const roomWallArea = M.roomPerim * H - winArea - entryArea - 2 * intOpArea;
  const doorWidthFaces = intOps.reduce((s, o) => s + o.width * 2, 0) + entry.reduce((s, o) => s + o.width, 0);
  return {
    extOuterArea, extInnerArea, gableArea, extLen: M.extFoot / S.extWall, extOpenings: ext.length,
    lintelNote: ext.map((o) => `${o.id.toUpperCase()} ${(Math.ceil((o.width + 0.3) / 0.15) * 0.15).toFixed(2)} m`).join(", "),
    partLen: M.intLen, partArea: Math.max(0, M.intLen * H - intOpArea), intDoors: intOps.filter((o) => o.type !== "cupboard").length,
    roomWallArea, ceilArea: M.floorArea, floorArea: M.floorArea,
    skirtLen: M.roomPerim - doorWidthFaces,
    archLen: ops.filter((o) => o.isDoor).reduce((s, o) => s + (2 * o.h + o.width + 0.2) * (o.kind === "int" ? 2 : 1), 0),
    roofPlanArea: rq.roofPlanArea || 0, roofSlopeArea: rq.roofSlopeArea || 0, eavesLen: rq.eavesLen || 0, rakeLen: rq.rakeLen || 0,
    ridgeLen: rq.ridgeLen || 0, hipLen: rq.hipLen || 0, rafterLen: rq.rafterLen || 0, rafterCount: rq.rafterCount || 0,
    flatJoistLen: rq.flatJoistLen || 0, pitch: rq.pitch || 0,
    ...deckMeasures(M.plan.decks || [], M.outer),
  };
}

function deckMeasures(decks, outer) {
  let deckArea = 0, deckPerim = 0, deckJoists = 0, deckJoistLen = 0, deckPosts = 0, deckLedger = 0;
  for (const d of decks) {
    const r = d.rect, w = r[2] - r[0], h = r[3] - r[1];
    const along = (d.boards || (w >= h ? "x" : "y")) === "x";   // boards run along x, so joists run along y
    const span = along ? w : h, len = along ? h : w;
    deckArea += w * h; deckPerim += 2 * (w + h);
    const n = Math.ceil(span / 0.4) + 1;
    deckJoists += n; deckJoistLen += n * len;
    deckPosts += Math.max(2, Math.ceil(w / 1.8) + 1) * Math.max(2, Math.ceil(h / 1.8) + 1);
    // the side touching the house carries the ledger
    const touch = [Math.abs(r[1] - outer[3]) < 0.05 || Math.abs(r[3] - outer[1]) < 0.05 ? w : 0, Math.abs(r[0] - outer[2]) < 0.05 || Math.abs(r[2] - outer[0]) < 0.05 ? h : 0];
    deckLedger += Math.max(...touch, 0);
  }
  return { deckArea, deckPerim, deckJoists, deckJoistLen, deckPosts, deckLedger };
}

export function materials(M) {
  const S = M.S;
  const region = REGIONS[S.region] ? S.region : "us";
  const waste = 1 + (S.waste ?? 0.1);
  // measure each floor, then add the floors up (roof and deck only come with the ground-floor model)
  const levels = M.levels || [M];
  const per = levels.map((L) => measures(L));
  const m = {};
  for (const x of per) for (const [k, v] of Object.entries(x)) {
    if (typeof v === "number") m[k] = k === "pitch" ? Math.max(m[k] || 0, v) : (m[k] || 0) + v;
    else if (v) m[k] = m[k] ? `${m[k]}, ${v}` : v;
  }
  m.topCeilArea = levels.at(-1).floorArea;
  m.upperFloorArea = levels.slice(1).reduce((s, L) => s + L.envArea - (L.voids || []).reduce((a, v) => a + (v[2] - v[0]) * (v[3] - v[1]), 0), 0);
  m.floors = levels.length;
  const allOpenings = levels.flatMap((L) => L.openings), allRooms = levels.flatMap((L) => L.rooms);
  // ground floor only: foundations and slab
  const G = levels[0];
  m.groundPerim = G.outerPerim; m.groundInner = G.envArea - G.extFoot; m.groundPartLen = G.intLen;
  // services, counted from what each room is for
  const SOCK = { living: 4, kitchen: 4, bedroom: 3, study: 3, hall: 1, bath: 0, storage: 0, other: 2 };
  let sockets = 0, lights = 0, switches = 0, fans = 0, radiators = 0;
  for (const rm of allRooms) {
    const use = roomUse(rm), big = rm.area > 16;
    sockets += SOCK[use] ?? 2; lights += big ? 2 : 1; switches += use === "hall" ? 2 : 1;
    if (use === "bath" || use === "kitchen" || /kitchen/i.test(rm.name)) fans++;
    if (!["storage", "hall"].includes(use) || rm.area > 6) radiators++;
  }
  const fxAll = levels.flatMap((L) => (L.plan.fixtures || []).filter((f) => !f.hide));
  m.sockets = sockets; m.lights = lights; m.switches = switches; m.fans = fans; m.radiators = radiators;
  m.wetPoints = fxAll.filter((f) => ["bath", "wc", "basin", "counter", "shower"].includes(f.type)).length;
  m.alarms = levels.length + 1;
  m.cableLen = (sockets + lights + switches) * 8 * (region === "us" ? 3.28084 : 1);
  m.doorCount = allOpenings.filter((o) => o.isDoor).length;
  const P = PRODUCTS[region];
  const groups = new Map();
  const push = (group, row) => { if (!groups.has(group)) groups.set(group, []); groups.get(group).push(row); };
  const row = (pid, amount, { noWaste = false, note = "", label } = {}) => {
    const p = P[pid];
    if (!p) throw new Error(`library: no product "${pid}" in ${region}`);
    const raw = amount * (noWaste ? 1 : waste);
    const qty = p.pack ? Math.ceil(raw / p.pack - 1e-9) : (p.unit.includes("m²") || p.unit.includes("sq ft") || p.unit === "m" || p.unit.includes("lin ft") ? Math.ceil(raw * 10 - 1e-9) / 10 : Math.ceil(raw - 1e-9));
    return { id: pid, item: label || p.name, qty, unit: p.unit, note, price: p.price, cost: p.price != null ? qty * p.price : null };
  };

  for (const L of LINES[region]) {
    if (L.when && !L.when(S)) continue;
    if (L.each === "doors") {
      const by = new Map();
      for (const o of allOpenings.filter((x) => x.isDoor)) {
        const pid = EACH[region].door[o.type + ((o.leaves || 1) >= 2 && o.type === "cupboard" ? "2" : "")] || EACH[region].door.door;
        const key = `${pid}|${sizeLabel(region, o.width, o.h)}`;
        by.set(key, (by.get(key) || 0) + 1);
      }
      for (const [key, n] of by) { const [pid, size] = key.split("|"); push(L.group, row(pid, n, { noWaste: true, label: `${P[pid].name} ${size}` })); }
    } else if (L.each === "windows") {
      const by = new Map();
      for (const o of allOpenings.filter((x) => !x.isDoor)) { const k = sizeLabel(region, o.width, o.h); by.set(k, (by.get(k) || 0) + 1); }
      for (const [size, n] of by) push(L.group, row(EACH[region].window, n, { noWaste: true, label: `${P[EACH[region].window].name} ${size}` }));
    } else if (L.each === "floors") {
      const fin = new Map();
      for (const rm of allRooms) fin.set(rm.finish || "laminate", [...(fin.get(rm.finish || "laminate") || []), rm]);
      for (const [f, rms] of fin) {
        const pid = EACH[region].floor[f] || EACH[region].floor.laminate;
        const a = rms.reduce((s, r) => s + r.area, 0);
        push(L.group, row(pid, areaIn(region, a), { note: rms.map((r) => r.name).join(", ") }));
      }
    } else {
      const amount = L.q(m, S);
      if (!(amount > 0)) continue;
      const note = typeof L.note === "function" ? L.note(m) : L.note || "";
      push(L.group, row(L.p, amount, { noWaste: L.waste === false, note }));
    }
  }
  const fx = levels.flatMap((L) => (L.plan.fixtures || []).filter((f) => !f.hide));
  const FX = { stair: "Staircase kit, straight flight + handrail", bath: "Bath + taps + panel", wc: "Close-coupled WC", basin: "Basin + pedestal + taps", counter: "Kitchen base units + worktop", tall: "Tall unit / fridge housing", boiler: "Boiler (wall-hung)", cylinder: "Hot-water cylinder" };
  for (const f of fx) {
    const run = Math.max(f.rect[2] - f.rect[0], f.rect[3] - f.rect[1]);
    push("Fittings", { id: f.type, item: FX[f.type] || f.type, qty: f.type === "counter" ? (region === "us" ? Math.round(run * 3.28084 * 10) / 10 : Math.round(run * 100) / 100) : 1, unit: f.type === "counter" ? (region === "us" ? "ft run" : "m run") : region === "us" ? "ea" : "no.", note: "", price: null, cost: null });
  }
  const list = [...groups.entries()].map(([group, items]) => ({ group, items }));
  const labour = LABOUR.map((t) => ({ trade: t.trade, days: Math.max(0.5, Math.ceil(t.days(m, S) * 2) / 2), basis: t.basis })).filter((t) => t.days > 0);
  const priced = list.flatMap((g) => g.items).filter((i) => i.cost != null);
  return {
    region, regionName: REGIONS[region].name, currency: REGIONS[region].currency,
    groups: list, measures: m, labour,
    total: priced.length ? priced.reduce((s, i) => s + i.cost, 0) : null,
    unpriced: list.flatMap((g) => g.items).filter((i) => i.cost == null).length,
    excluded: [
      "Site survey, soil report, drainage runs and connection to mains (foundations assume good ground)",
      "Service design: electrical and plumbing lines are counted allowances, not a layout",
      "Fixings, sealants, tape and filler (except drywall tape where listed)",
      "Furniture, delivery, scaffolding, skips, fees and VAT / sales tax",
      "Deck railings and steps (not needed under 0.6 m high)",
    ],
  };
}

export function materialsMarkdown(mat, plan) {
  const out = [`# Material list: ${plan.name}`, "", `${mat.regionName}. Draft quantities from the plan, ${Math.round((plan.settings.waste ?? 0.1) * 100)}% waste included, rounded up to whole packs. Check before ordering.`, ""];
  for (const g of mat.groups) {
    if (!g.items.length) continue;
    out.push(`## ${g.group}`, "", "| Item | Qty | Unit | Note |", "|---|---:|---|---|");
    for (const i of g.items) out.push(`| ${i.item} | ${i.qty} | ${i.unit} | ${i.note} |`);
    out.push("");
  }
  if (mat.total != null) out.push(`**Priced items total: ${mat.total.toFixed(2)} ${mat.currency}** (${mat.unpriced} items still unpriced)`, "");
  out.push("## Not included", "", ...mat.excluded.map((e) => `- ${e}`), "");
  return out.join("\n");
}

export function materialsCSV(mat) {
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  return ["Group,Item,Qty,Unit,Note,Product id,Unit price,Cost", ...mat.groups.flatMap((g) => g.items.map((i) => [g.group, i.item, i.qty, i.unit, i.note, i.id, i.price ?? "", i.cost ?? ""].map(q).join(",")))].join("\n");
}

/**
 * Prices and labour are the user's: `prices` maps product id -> unit price, `rates` maps trade -> day rate.
 * Returns rows with cost where a price is known, and totals. Nothing is ever guessed.
 */
/** Price the list. prices/rates are the user's own; avg (an AVERAGES entry, for the Instant estimate) fills only the blanks,
 *  and each row it fills is marked avg: { src }. */
export function costed(mat, prices = {}, rates = {}, avg = null) {
  const groups = mat.groups.map((g) => ({ group: g.group, items: g.items.map((i) => {
    const own = prices[i.id] ?? i.price ?? null, a = own == null ? avg?.prices?.[i.id] : null;
    const price = own ?? a?.price ?? null;
    return { ...i, price, avg: a?.price != null ? { src: a.src } : null, cost: price != null ? Math.round(i.qty * price * 100) / 100 : null };
  }) }));
  const items = groups.flatMap((g) => g.items);
  const labour = mat.labour.map((t) => {
    const own = rates[t.trade] ?? null, a = own == null ? avg?.rates?.[t.trade] : null, rate = own ?? a?.rate ?? null;
    return { ...t, rate, avg: a?.rate != null ? { src: a.src } : null, cost: rate != null ? t.days * rate : null };
  });
  const sum = (xs) => xs.reduce((s, x) => s + (x.cost || 0), 0);
  return {
    groups, labour,
    materialTotal: sum(items), labourTotal: sum(labour),
    unpriced: items.filter((i) => i.cost == null).length, unratedTrades: labour.filter((t) => t.cost == null).length,
    priced: items.filter((i) => i.cost != null).length, count: items.length,
    avgItems: items.filter((i) => i.avg).length, avgTrades: labour.filter((t) => t.avg).length, asOf: avg?.asOf || null,
  };
}

/** Read "id,price" (or the material CSV's own columns) into a price map. */
export function parsePriceCSV(text) {
  const rows = text.split(/\r?\n/).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')) || []);
  const head = rows[0]?.map((h) => h.trim().toLowerCase()) || [];
  let ci = head.indexOf("product id"), pi = head.indexOf("unit price");
  if (ci < 0) { ci = head.indexOf("id"); pi = head.indexOf("price"); }
  const start = ci >= 0 ? 1 : 0; if (ci < 0) { ci = 0; pi = 1; }
  const out = {};
  for (const r of rows.slice(start)) { const v = parseFloat(String(r[pi] ?? "").replace(/[^0-9.\-]/g, "")); if (r[ci] && Number.isFinite(v)) out[r[ci].trim()] = v; }
  return out;
}
