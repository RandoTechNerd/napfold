// Roofs over any rectilinear footprint. The footprint (outside wall rectangles) is covered by a few overlapping
// MAXIMAL rectangles, and each gets its own gable or hip roof at one shared pitch. Overlapping roofs of equal
// pitch meet in proper valleys, so an L-shaped plan comes out as a cross-gable house without special cases.
//
// Every roof piece is a convex polyhedron (6 corners), so the same numbers feed the live viewer (mesh), the
// BREPcode model (exact prisms and an intersection for hips) and the quantity take-off.

const EPS = 1e-6;

/** Cover the union of rects with a few maximal rectangles (largest first). */
export function roofRects(rects) {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const inside = [];
  for (let i = 0; i < nx; i++) {
    inside[i] = [];
    for (let j = 0; j < ny; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
      inside[i][j] = rects.some((r) => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3]);
    }
  }
  const full = (i0, i1, j0, j1) => {
    if (i0 < 0 || j0 < 0 || i1 > nx || j1 > ny) return false;
    for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (!inside[i][j]) return false;
    return true;
  };
  const maximal = [];
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) {
    if (!inside[i0][j0]) continue;
    for (let i1 = i0 + 1; i1 <= nx; i1++) {
      if (!full(i0, i1, j0, j0 + 1)) break;
      for (let j1 = j0 + 1; j1 <= ny; j1++) {
        if (!full(i0, i1, j0, j1)) break;
        const grows = full(i0 - 1, i1, j0, j1) || full(i0, i1 + 1, j0, j1) || full(i0, i1, j0 - 1, j1) || full(i0, i1, j0, j1 + 1);
        if (!grows) maximal.push([i0, i1, j0, j1]);
      }
    }
  }
  // greedy cover: each step takes the maximal rectangle that covers the most still-uncovered area
  const covered = inside.map((col) => col.map(() => false));
  const cellArea = (i, j) => (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
  const picked = [];
  for (;;) {
    let best = null, bestGain = 1e-4;
    for (const m of maximal) {
      let gain = 0;
      for (let i = m[0]; i < m[1]; i++) for (let j = m[2]; j < m[3]; j++) if (!covered[i][j]) gain += cellArea(i, j);
      if (gain > bestGain) { bestGain = gain; best = m; }
    }
    if (!best) break;
    for (let i = best[0]; i < best[1]; i++) for (let j = best[2]; j < best[3]; j++) covered[i][j] = true;
    picked.push([xs[best[0]], ys[best[2]], xs[best[1]], ys[best[3]]]);
  }
  return picked;
}

/**
 * One roof piece over wall rect R. Returns the outer surface corners and the slope faces (as corner index lists),
 * plus the gable-end infill triangles for gable roofs. z0 is the top of the walls.
 */
export function roofPiece(R, { type = "gable", pitch = 35, overhang = 0.3, thick = 0.2, wall = 0.3 }, z0, hipEnds = null) {
  const t = Math.tan((pitch * Math.PI) / 180);
  const W = R[2] - R[0], D = R[3] - R[1];
  const alongX = W >= D; // ridge runs along the longer side
  const span = alongX ? D : W, len = alongX ? W : D;
  const a = span / 2 + overhang;                 // eave to ridge, horizontally
  const zE = z0 - overhang * t + thick;           // outer surface height at the eave line
  const zR = zE + a * t;                          // outer surface height at the ridge
  const L = len + 2 * overhang, S = span + 2 * overhang;
  // each end of the ridge is hipped or gabled: a hip roof hips both, a gable roof hips only an end that runs into another roof
  const hip = hipEnds || (type === "hip" ? [true, true] : [false, false]);
  const i0 = hip[0] ? Math.min(a, L / 2) : 0, i1 = hip[1] ? Math.min(a, L / 2) : 0;
  const local = [[0, 0, zE], [L, 0, zE], [L, S, zE], [0, S, zE], [i0, S / 2, zR], [L - i1, S / 2, zR]];
  const ox = R[0] - overhang, oy = R[1] - overhang;
  const toWorld = ([u, v, z]) => (alongX ? [ox + u, oy + v, z] : [ox + v, oy + u, z]);
  const verts = local.map(toWorld);
  const faces = [[0, 1, 5, 4], [2, 3, 4, 5]];
  if (hip[0]) faces.push([3, 0, 4]);
  if (hip[1]) faces.push([1, 2, 5]);
  // gable ends: a wall-thick triangle of wall from the wall top up to the roof underside, at each un-hipped end
  const gables = [];
  const zW = z0, pk = z0 + (span / 2) * t, half = span / 2;
  const wallTri = (u0, u1) => {
    const c = [[u0, overhang, zW], [u0, overhang + span, zW], [u0, overhang + half, pk], [u1, overhang, zW], [u1, overhang + span, zW], [u1, overhang + half, pk]];
    return { verts: c.map(toWorld), faces: [[0, 2, 1], [3, 4, 5], [0, 3, 5, 2], [1, 2, 5, 4], [0, 1, 4, 3]] };
  };
  if (!hip[0]) gables.push(wallTri(overhang, overhang + wall));
  if (!hip[1]) gables.push(wallTri(L - overhang - wall, L - overhang));
  const ridge = Math.max(0, L - i0 - i1);
  const hipLen = (hip[0] + hip[1]) * 2 * a * Math.sqrt(2 + t * t);   // two hip lines per hipped end
  return { R, verts, faces, gables, hip, alongX, a, t, L, S, zE, zR, ridge, hipLen, thick, type, span };
}

/** For gable roofs: an end of a ridge that runs inside another roof is hipped, so roofs meet cleanly. */
export function endsInsideOthers(R, others, overhang) {
  const W = R[2] - R[0], D = R[3] - R[1], alongX = W >= D;
  const g = [R[0] - overhang, R[1] - overhang, R[2] + overhang, R[3] + overhang];
  const inside = (x, y) => others.some((q) => x > q[0] - overhang + 1e-6 && x < q[2] + overhang - 1e-6 && y > q[1] - overhang + 1e-6 && y < q[3] + overhang - 1e-6);
  const e = 0.02;
  return alongX
    ? [inside(g[0] + e, (g[1] + g[3]) / 2), inside(g[2] - e, (g[1] + g[3]) / 2)]
    : [inside((g[0] + g[2]) / 2, g[1] + e), inside((g[0] + g[2]) / 2, g[3] - e)];
}

/** All roof pieces for a footprint, plus take-off numbers. */
export function buildRoof(envRects, roof, z0, areaOfUnion) {
  if (!roof || roof.type === "none") return { pieces: [], flat: [], qty: null };
  const parts = roofRects(envRects);
  const o = roof.overhang ?? 0.3;
  const grown = parts.map((r) => [r[0] - o, r[1] - o, r[2] + o, r[3] + o]);
  const plan = areaOfUnion(grown);
  if (roof.type === "flat") {
    const joist = parts.reduce((s, r) => { const w = r[2] - r[0], d = r[3] - r[1]; return s + (Math.max(w, d) / 0.4 + 1) * Math.min(w, d); }, 0);
    return { pieces: [], flat: grown, qty: { roofPlanArea: plan, roofSlopeArea: plan, eavesLen: perimeterOfUnion(grown), rakeLen: 0, ridgeLen: 0, hipLen: 0, rafterLen: 0, rafterCount: 0, flatJoistLen: joist, pitch: 0 } };
  }
  const pieces = parts.map((r, k) => roofPiece(r, { type: roof.type, pitch: roof.pitch ?? 35, overhang: o, thick: roof.thick ?? 0.2, wall: roof.wall ?? 0.3 }, z0,
    roof.type === "hip" ? [true, true] : endsInsideOthers(r, parts.filter((_, j) => j !== k), o)));
  const cos = Math.cos(((roof.pitch ?? 35) * Math.PI) / 180);
  // every outside edge of the roof plan is an eave (parallel to its roof's ridge, or any edge of a hip) or a rake
  let eavesLen = 0, rakeLen = 0;
  for (const e of outlineSegments(grown)) {
    const mid = (e.a + e.b) / 2;
    const owners = pieces.filter((p) => {
      const g = [p.R[0] - o, p.R[1] - o, p.R[2] + o, p.R[3] + o];
      return e.axis === "h" ? (Math.abs(e.c - g[1]) < 1e-6 || Math.abs(e.c - g[3]) < 1e-6) && mid > g[0] && mid < g[2]
        : (Math.abs(e.c - g[0]) < 1e-6 || Math.abs(e.c - g[2]) < 1e-6) && mid > g[1] && mid < g[3];
    });
    const len = e.b - e.a;
    const isEave = (p) => {
      if ((e.axis === "h") === p.alongX) return true;          // runs along the ridge
      const g0 = p.alongX ? p.R[0] - o : p.R[1] - o;            // an end edge: eave only where that end is hipped
      return Math.abs(e.c - g0) < 1e-6 ? p.hip[0] : p.hip[1];
    };
    if (!owners.length || owners.some(isEave)) eavesLen += len;
    else rakeLen += len / cos;
  }
  const rafterCount = pieces.reduce((s, p) => s + 2 * Math.ceil(p.L / 0.4 + 1), 0);
  const rafterLen = pieces.reduce((s, p) => s + 2 * Math.ceil(p.L / 0.4 + 1) * (p.a / cos), 0);
  return {
    pieces, flat: [],
    qty: { roofPlanArea: plan, roofSlopeArea: plan / cos, eavesLen, rakeLen, ridgeLen: pieces.reduce((s, p) => s + p.ridge, 0), hipLen: pieces.reduce((s, p) => s + p.hipLen, 0), rafterLen, rafterCount, flatJoistLen: 0, pitch: roof.pitch ?? 35 },
  };
}

export function outlineSegments(rects) {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const inC = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    return rects.some((r) => cx > r[0] + EPS && cx < r[2] - EPS && cy > r[1] + EPS && cy < r[3] - EPS);
  };
  const segs = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!inC(i, j)) continue;
    if (!inC(i - 1, j)) segs.push({ axis: "v", c: xs[i], a: ys[j], b: ys[j + 1] });
    if (!inC(i + 1, j)) segs.push({ axis: "v", c: xs[i + 1], a: ys[j], b: ys[j + 1] });
    if (!inC(i, j - 1)) segs.push({ axis: "h", c: ys[j], a: xs[i], b: xs[i + 1] });
    if (!inC(i, j + 1)) segs.push({ axis: "h", c: ys[j + 1], a: xs[i], b: xs[i + 1] });
  }
  return segs;
}

function perimeterOfUnion(rects) {
  // boundary length of a union of rects, on a compressed grid
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const inC = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    return rects.some((r) => cx > r[0] + EPS && cx < r[2] - EPS && cy > r[1] + EPS && cy < r[3] - EPS);
  };
  let p = 0;
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!inC(i, j)) continue;
    if (!inC(i - 1, j)) p += ys[j + 1] - ys[j];
    if (!inC(i + 1, j)) p += ys[j + 1] - ys[j];
    if (!inC(i, j - 1)) p += xs[i + 1] - xs[i];
    if (!inC(i, j + 1)) p += xs[i + 1] - xs[i];
  }
  return p;
}
