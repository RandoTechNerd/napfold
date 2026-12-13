// Stairs that follow the rules. One place works out how many risers a storey needs, how deep each tread is, the
// pitch, whether that passes, and how the flights sit in the stair's rectangle; the 3D, the plan drawing and the
// editor all draw from it.
//
// Rules used (UK Approved Document K, close to the US IRC/IBC):
//   home (private stair):        rise 150-220 mm, going >= 220 mm, pitch <= 42 deg, 2R + G between 550 and 700 mm
//   commercial (general access): rise 150-170 mm, going >= 250 mm, 2R + G between 550 and 700 mm
// Shapes: "straight" (one flight) or "u" (dog-leg: two flights side by side with a half landing at the far end).

import { FLOOR_DEPTH } from "./floorplan.js";

export const STAIR_RULES = {
  home: { label: "a home", maxRise: 0.22, idealRise: 0.19, minGoing: 0.22, idealGoing: 0.25, maxPitch: 42 },
  commercial: { label: "a commercial building", maxRise: 0.17, idealRise: 0.165, minGoing: 0.25, idealGoing: 0.28, maxPitch: 38 },
};

const r3 = (v) => Math.round(v * 1000) / 1000;

/** Everything about one stair: risers, treads, pitch, pass/fail, and its flights and landing as plan rectangles. */
export function stairLayout(fx, S, use = "home") {
  const R = STAIR_RULES[use] || STAIR_RULES.home;
  const rise = fx.rise ?? S.ceiling + FLOOR_DEPTH;
  const n = Math.max(2, Math.ceil(rise / R.idealRise - 1e-6));
  const riseH = rise / n;
  const dir = fx.dir || "n", vert = dir === "n" || dir === "s", up = dir === "n" || dir === "e" ? 1 : -1;
  const r = fx.rect, len = vert ? r[3] - r[1] : r[2] - r[0], wid = vert ? r[2] - r[0] : r[3] - r[1];
  const shape = fx.shape === "u" ? "u" : "straight";
  // a rectangle given as (along a..b from the start end, across c..d from the left side looking up the stair)
  const start = vert ? (up > 0 ? r[1] : r[3]) : (up > 0 ? r[0] : r[2]);
  const left = vert ? (up > 0 ? r[0] : r[2]) : (up > 0 ? r[3] : r[1]);
  const side = vert ? (up > 0 ? 1 : -1) : (up > 0 ? -1 : 1);
  const at = (a, b, c, d) => {
    const s0 = start + up * a, s1 = start + up * b, c0 = left + side * c, c1 = left + side * d;
    return vert ? [Math.min(c0, c1), Math.min(s0, s1), Math.max(c0, c1), Math.max(s0, s1)] : [Math.min(s0, s1), Math.min(c0, c1), Math.max(s0, s1), Math.max(c0, c1)];
  };
  const steps = [];   // { rect, z }: each step a block from the floor to its tread at height z
  let going, landing = null, flightW = wid;
  if (shape === "straight") {
    going = len / n;
    for (let i = 0; i < n; i++) steps.push({ rect: at(i * going, (i + 1) * going, 0, wid), z: (i + 1) * riseH, dir: up });
  } else {
    const gap = 0.1;
    flightW = (wid - gap) / 2;
    const n1 = Math.ceil(n / 2), n2 = n - n1, land = Math.max(flightW, 0.9);
    // flight 1 has n1 - 1 treads then the landing; flight 2 has n2 treads, its top one at floor level above
    going = (len - land) / Math.max(n1 - 1, n2);
    for (let i = 0; i < n1 - 1; i++) steps.push({ rect: at(i * going, (i + 1) * going, 0, flightW), z: (i + 1) * riseH, dir: up });
    landing = { rect: at(len - land, len, 0, wid), z: n1 * riseH };
    for (let i = 0; i < n2; i++) steps.push({ rect: at(len - land - (i + 1) * going, len - land - i * going, wid - flightW, wid), z: (n1 + i + 1) * riseH, dir: -up });
  }
  const pitch = (Math.atan2(riseH, going) * 180) / Math.PI, twoRG = 2 * riseH + going;
  const problems = [];
  if (riseH > R.maxRise + 1e-4) problems.push(`each step rises ${Math.round(riseH * 1000)} mm (most ${R.maxRise * 1000} mm)`);
  if (going < R.minGoing - 1e-4) problems.push(`treads are ${Math.round(going * 1000)} mm deep (at least ${R.minGoing * 1000} mm)`);
  if (pitch > R.maxPitch + 0.05) problems.push(`it is ${pitch.toFixed(0)} degrees steep (most ${R.maxPitch})`);
  if (twoRG < 0.55 - 1e-3 || twoRG > 0.7 + 1e-3) problems.push(`2 x rise + going is ${Math.round(twoRG * 1000)} mm (550 to 700)`);
  if (flightW < (use === "commercial" ? 1.0 : 0.8) - 1e-3) problems.push(`the flight is ${Math.round(flightW * 1000)} mm wide (at least ${use === "commercial" ? 1000 : 800} mm)`);
  return { n, rise: r3(rise), riseH: r3(riseH), going: r3(going), pitch: Math.round(pitch * 10) / 10, shape, flightW: r3(flightW), steps, landing, ok: !problems.length, problems, rules: R, use };
}

/** The rectangle (length along the climb, width across) for this storey height and shape. comfy: 250-280 mm treads;
 *  otherwise the tightest tread that still passes the rules. */
export function stairSize(S, use = "home", shape = "straight", { comfy = true } = {}) {
  const R = STAIR_RULES[use] || STAIR_RULES.home;
  const rise = S.ceiling + FLOOR_DEPTH, n = Math.ceil(rise / R.idealRise - 1e-6), riseH = rise / n;
  const fw = use === "commercial" ? 1.0 : 0.9;
  const tight = Math.ceil(Math.max(R.minGoing, 0.55 - 2 * riseH, riseH / Math.tan((R.maxPitch * Math.PI) / 180)) * 200) / 200 + 0.005;
  const g = comfy ? Math.max(R.idealGoing, tight) : tight;
  if (shape === "u") { const n1 = Math.ceil(n / 2), n2 = n - n1, land = Math.max(fw, 0.9); return { length: r3(Math.max(n1 - 1, n2) * g + land), width: r3(fw * 2 + 0.1), n }; }
  return { length: r3(n * g), width: fw, n };
}

/** One line for people: "20 risers of 175 mm, 250 mm treads, 35 degrees. Meets the rules for a home." */
export function stairSummary(L) {
  const base = `${L.n} risers of ${Math.round(L.riseH * 1000)} mm, ${Math.round(L.going * 1000)} mm treads, ${L.pitch.toFixed(0)} degrees${L.shape === "u" ? ", dog-leg with a half landing" : ""}.`;
  return L.ok ? `${base} Meets the rules for ${L.rules.label}.` : `${base} Too tight for ${L.rules.label}: ${L.problems.join("; ")}.`;
}
