// Real ground slope from an address (opt-in): the house centre and a point 8 m beyond each outside wall, turned into
// compass offsets with the plan's north arrow, sent to the reader's /terrain route, and the height differences written
// into plan.extras.site.terrain. Only relative heights are kept; the address and coordinates are never stored.
const SIDES = { top: [0, 1], right: [1, 0], bottom: [0, -1], left: [-1, 0] };
const NORTH = { up: 0, right: 90, down: 180, left: 270 };   // which way the plan's north arrow points on the page
export const OUT = 8;

function bounds(plan) {
  const rs = (plan.rooms || []).filter((r) => r.phase !== "new").flatMap((r) => r.rects || []);
  const t = plan.settings?.extWall ?? 0.3;
  return [Math.min(...rs.map((r) => r[0])) - t, Math.min(...rs.map((r) => r[1])) - t, Math.max(...rs.map((r) => r[2])) + t, Math.max(...rs.map((r) => r[3])) + t];
}

/** The points to ask about, as [east, north] metres from the house centre: the centre first, then each side. */
export function groundPoints(plan) {
  const o = bounds(plan), cx = (o[0] + o[2]) / 2, cy = (o[1] + o[3]) / 2, n = ((NORTH[plan.north] ?? 0) * Math.PI) / 180;
  const pts = [[0, 0]], sides = [];
  for (const [side, [dx, dy]] of Object.entries(SIDES)) {
    // page offset from the centre to 8 m beyond that wall
    const px = dx ? (dx > 0 ? o[2] - cx : o[0] - cx) + dx * OUT : 0, py = dy ? (dy > 0 ? o[3] - cy : o[1] - cy) + dy * OUT : 0;
    // page -> compass: north points n radians clockwise from page up, so page up is n anticlockwise of north
    const east = px * Math.cos(n) - py * Math.sin(n), north = px * Math.sin(n) + py * Math.cos(n);
    pts.push([Math.round(east * 10) / 10, Math.round(north * 10) / 10]); sides.push(side);
  }
  return { points: pts, sides };
}

/** Write the answer into the plan: a slope for every side that rises or falls by 15 cm or more. */
export function applyGround(plan, sides, res) {
  plan.extras = plan.extras || {}; const site = (plan.extras.site = plan.extras.site || {});
  const rises = Object.fromEntries(sides.map((s, i) => [s, res.heights[i + 1]]));
  site.terrain = sides.filter((s) => Math.abs(rises[s]) >= 0.15).map((s) => ({ side: s, rise: rises[s], length: OUT, source: res.source }));
  site.ground = { source: res.source, resolution: res.resolution, rises };
  const word = { top: "behind (top of the plan)", bottom: "in front (bottom)", left: "to the left", right: "to the right" };
  const say = sides.map((s) => `${Math.abs(rises[s]) < 0.15 ? "level" : rises[s] > 0 ? `up ${rises[s].toFixed(1)} m` : `down ${(-rises[s]).toFixed(1)} m`} ${word[s]}`).join(", ");
  const coarse = res.resolution > 10 ? " The height data here is coarse (about 90 m), so small garden slopes will not show; tell Napfold if you know better." : "";
  plan.reading = [...(plan.reading || []), `Ground from the address (${res.source}): 8 m out from the walls the ground is ${say}.${coarse} ${res.attribution}`];
  return site.terrain;
}

/** Ask the reader. pass = the unlock pass; proxy = https://api.napfold.com */
export async function lookupGround(plan, address, { proxy, pass }) {
  const { points, sides } = groundPoints(plan);
  const r = await fetch(proxy.replace(/\/$/, "") + "/terrain", { method: "POST", headers: { "content-type": "application/json", "x-napfold-token": pass || "" }, body: JSON.stringify({ address, points }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Ground lookup failed (${r.status})`);
  return { sides, res: d };
}
