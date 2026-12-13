// "Make it 3D" for a picture made in the Photo studio: Gemini paints three edits of the same picture, and they become
// the turn view's layers, so what a turn reveals was painted rather than guessed. The browser twin of
// tools/demo-layers.mjs + tools/demo-layers.py (same prompts, same steps, minus the sub-pixel alignment, which came out
// at a tenth of a pixel on every demo picture).
//   matte  the building alone (things in front removed, the wall behind them finished), the rest flat green
//   plate  the picture with the building and everything in front of it removed
//   fore   only what stands in front of the building, the rest flat green
// Returns { back, bld, fore } as data URLs: back is the picture with the plate where the building stood, bld the
// building cut out (PNG with alpha), fore what stands in front (PNG with alpha) or null.
import { geminiImage } from "./render.js";

const SAME = " This is an edit of the given image: keep the exact same framing, camera, size and position of everything you keep. Do not move, resize, crop, tilt or redraw anything you keep.";
export const LAYER_PROMPTS = {
  matte: "Keep only the building in this image: every wall, window, door, balcony, railing, awning, sign and everything standing on its roof (pavilion, umbrellas, furniture, plants, railings), exactly as it is. Where something in front of the building hides part of it (a tree, a person, a lamp post, a car), remove that thing and finish the building behind it as it would look. Things at ground level beside the building are not the building: a garage ramp or sunken entrance with its walls and railings, paving, steps, kerbs. Replace everything that is not the building (sky, ground, pavement, a garage ramp and its railings, street, grass, trees, people, cars, water, hills, other buildings) with flat pure green, #00FF00, with no shading or texture." + SAME,
  // the plate is what a turn uncovers behind the walls, pixel next to pixel with the picture: so it must take away the
  // building alone and leave the ground exactly as painted (paving, a garage ramp or pit, kerbs, lawn edges), with
  // only what was hidden behind the walls newly painted, carrying on the lines that run behind it
  plate: "Remove only the building from this image: its walls, windows, balconies, awnings, signs and everything on its roof. Keep everything that is part of the ground exactly as it is, pixel for pixel: paving, paths, kerbs, steps, a garage ramp or sunken entrance with its walls and railings, lawn edges, planting beds, the street. Also remove the trees, shrubs, people, cars and lamp posts standing in front of where the building was. Where the building stood, paint what was hidden behind it: carry every line that runs behind it straight on (the paving edge, the ramp walls and railings, kerbs, fences, the horizon, rows of far trees), with the same textures, light and shadow direction, as a real photograph of the empty site would show. No new objects there, no blur, no smudges." + SAME,
  fore: "Keep only the things in this image that stand on the ground in front of the building, between the camera and the building: trees, shrubs, people, cars, bicycles, lamp posts, benches, signs. Keep them exactly as they are. Replace everything else (the building itself, the ground, pavement, road, grass, sky, water, hills, far trees and other buildings) with flat pure green, #00FF00, with no shading or texture. If nothing stands in front of the building, return the whole image as flat pure green.",
};
LAYER_PROMPTS.fore += SAME;

/** Ask Gemini for the three edits (at once) and make the layers. onStep(text) reports progress. */
export async function makeLayers({ image, aspect = "16:9", key = "", proxy = "", pass = "", turn = null, onStep = () => {} }) {
  const mime = image.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  let done = 0;
  onStep("Gemini is painting the three layers (building, background, what stands in front). This takes 20 to 60 seconds.");
  const ask = async (kind) => {
    let last;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await geminiImage({ image, mime, prompt: LAYER_PROMPTS[kind], aspect, key, proxy, pass, keepBuilding: false });
        onStep(`Gemini is painting the layers: ${++done} of 3 done.`);
        return out;
      } catch (e) { last = e; }
    }
    throw last;
  };
  const [matte, plate, fore] = await Promise.all([ask("matte"), ask("plate"), ask("fore")]);
  onStep("Cutting the layers out.");
  await new Promise((r) => setTimeout(r, 30));
  return composeLayers(image, { matte, plate, fore }, turn);
}

const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
function rgbOf(img, W, H) {
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, out = new Float32Array(W * H * 3);
  for (let k = 0; k < W * H; k++) { out[k * 3] = d[k * 4]; out[k * 3 + 1] = d[k * 4 + 1]; out[k * 3 + 2] = d[k * 4 + 2]; }
  return out;
}

/** The processing alone (also used by tests): picture + three raw edits (URLs) -> { back, bld, fore } data URLs. */
export async function composeLayers(image, raw, turn = null) {
  const o = await loadImg(image), s = Math.min(1, 1600 / Math.max(o.naturalWidth, o.naturalHeight));
  const W = Math.round(o.naturalWidth * s), H = Math.round(o.naturalHeight * s), N = W * H, area = N / (1600 * 900);
  const orig = rgbOf(o, W, H);
  const [matte, plate0, fore] = await Promise.all([raw.matte, raw.plate, raw.fore].map(async (u) => rgbOf(await loadImg(u), W, H)));
  const M = mask(W, H);

  // 1 where an edit kept something, 0 on its flat green
  const keyed = (im) => { const a = new Float32Array(N); for (let k = 0; k < N; k++) { const r = im[k * 3], g = im[k * 3 + 1], b = im[k * 3 + 2]; a[k] = Math.min(1, Math.max(0, (110 - (g - Math.max(r, b))) / 60)); } return a; };
  const above = (a, t) => { const m = new Uint8Array(N); for (let k = 0; k < N; k++) m[k] = a[k] > t ? 1 : 0; return m; };

  // the building, with glass railings and see-through windows (green in the cut-out) closed and filled
  const mAlpha = keyed(matte);
  // only near where the model has the building (with turn = { depth, depthBg, info, align }): Gemini's cut-out
  // sometimes keeps a ramp railing or a strip of paving, which would swing with the house and tear off the ground
  const nb = turn ? await nearBuilding(turn, W, H, M) : null, nearb = nb ? nb.near : new Uint8Array(N).fill(1), ground = nb ? nb.ground : null;
  const and = (a, b) => { const o = new Uint8Array(N); for (let k = 0; k < N; k++) o[k] = a[k] && b[k] ? 1 : 0; return o; };
  let bld = M.clean(and(M.fillHoles(M.close(above(mAlpha, 0.5), 4)), nearb), 4000 * area);
  // what stands in front
  let fa = M.clean(above(keyed(fore), 0.5), 120 * area);
  const hasFore = M.count(fa) > 600 * area;
  if (!hasFore) fa = new Uint8Array(N);

  // the outline of the building is its convex hull (glass rails against the sky come back green)
  const hull = M.dilate(M.hull(bld), 3), fa2 = M.dilate(fa, 2), hullIn = new Uint8Array(N);
  for (let k = 0; k < N; k++) { hullIn[k] = hull[k] && !fa2[k] && nearb[k] ? 1 : 0; if (hullIn[k]) bld[k] = 1; }

  // Gemini repaints the whole plate, so its light drifts: match it to the picture locally, using the difference
  // measured all round the building, carried smoothly into its place
  const plate = matchColour(orig, plate0, M.not(M.dilate(M.or(bld, fa), 6)), W, H);

  // what is really building inside that outline: where the picture differs from the empty background (glass tints
  // the sky and stays; open sky matches the plate and drops out)
  const diff = new Float32Array(N);
  for (let k = 0; k < N; k++) diff[k] = Math.max(Math.abs(orig[k * 3] - plate[k * 3]), Math.abs(orig[k * 3 + 1] - plate[k * 3 + 1]), Math.abs(orig[k * 3 + 2] - plate[k * 3 + 2]));
  const dB = M.blur(diff, 1.2), solidF = M.blur(M.float(and(M.erode(above(mAlpha, 0.5), 1), nearb)), 0.8), faF = M.blur(M.float(fa2), 0.8);
  let soft = new Float32Array(N);
  for (let k = 0; k < N; k++) { const dm = Math.min(1, Math.max(0, (dB[k] - 14) / 22)); soft[k] = Math.max(solidF[k], dm * hullIn[k]) * (1 - faF[k]); }
  const keep = M.blur(M.float(M.dilate(M.clean(above(soft, 0.35), 60 * area), 2)), 1.0);
  for (let k = 0; k < N; k++) soft[k] = Math.min(1, soft[k] * keep[k]);

  // the back: the picture, and behind the building its whole outline (the glass rails, umbrellas and the open sky
  // between them too: left in, they showed twice), grown in from the edge where a turn uncovers it and crossfaded
  // row by row from left and right deeper in, so the ground and sky carry on from beside the building (Gemini's plate
  // painted its own things there, a planter or a wall that showed as a sliver; a mirrored fill made a second ramp wall);
  // under the things in front, the ground beside them
  const hb0 = above(soft, 0.05); for (let k = 0; k < N; k++) if (hullIn[k]) hb0[k] = 1;
  const holeB = M.dilate(hb0, 3), back = new Float32Array(orig);
  edgeFill(back, holeB, W, H, Math.max(12, Math.round(48 * W / 1600)), ground, M);
  // then Gemini's own empty background behind the building, its colours carried to meet the picture exactly at the
  // edge (the browser's stand-in for tools/demo-layers.py's seamless clone): real ground and sky behind the walls
  plateBlend(back, plate, M.dilate(holeB, 6), W, H, orig, M);
  const d4 = M.dilate(fa, 4), holeF = new Uint8Array(N); for (let k = 0; k < N; k++) holeF[k] = d4[k] && !holeB[k] ? 1 : 0;
  mirrorFill(back, holeF, W, H);

  // the building's colour is the picture's own, except where something in front hid it: there, Gemini's wall
  const bldRGB = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) for (let c = 0; c < 3; c++) bldRGB[k * 3 + c] = fa2[k] ? matte[k * 3 + c] : orig[k * 3 + c];
  const out = { back: toURL(back, null, W, H, "image/jpeg"), bld: toURL(bldRGB, soft, W, H, "image/png"), fore: null };
  if (hasFore) out.fore = toURL(orig, M.blur(M.float(fa), 0.8), W, H, "image/png");
  return out;
}

// where the model has the building, in picture pixels, reaching up about 3 m (umbrellas and rails are not in the
// model's depth) and 14 px round, never down onto the ground
async function nearBuilding(turn, W, H, M) {
  const { info } = turn, m = turn.align && turn.align.length === 6 ? turn.align : [1, 0, 0, 0, 1, 0];
  const read = async (u) => { const im = await loadImg(u), w = im.naturalWidth, h = im.naturalHeight, c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, w, h).data, z = new Float32Array(w * h);
    for (let k = 0; k < w * h; k++) { const v = info.precise ? (d[k * 4] + d[k * 4 + 1] / 255) / 255 : d[k * 4] / 255; z[k] = v <= 0.004 ? 1e9 : info.near + (1 - v) * (info.far - info.near); }
    return { z, w, h }; };
  const [T, B] = await Promise.all([read(turn.depth), read(turn.depthBg)]), hm = new Uint8Array(W * H), ground = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = x / (W - 1), v = y / (H - 1);
    const dx = Math.min(T.w - 1, Math.max(0, Math.round((m[0] * u + m[1] * v + m[2]) * (T.w - 1)))), dy = Math.min(T.h - 1, Math.max(0, Math.round((m[3] * u + m[4] * v + m[5]) * (T.h - 1))));
    const k = dy * T.w + dx; hm[y * W + x] = T.z[k] < B.z[k] - 0.2 ? 1 : 0; ground[y * W + x] = B.z[k] < 1e8 ? 1 : 0; }   // absolute margin: at the foot of a wall the ground is only cm behind
  const up = new Uint8Array(hm), reach = Math.round(130 * H / 900);
  for (let x = 0; x < W; x++) { let last = -1e9; for (let y = H - 1; y >= 0; y--) { if (hm[y * W + x]) last = y; if (last - y <= reach && last >= y) up[y * W + x] = 1; } }
  return { near: M.dilate(up, Math.max(4, Math.round(14 * W / 1600))), ground };
}

function toURL(rgb, alpha, W, H, type) {
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d"), im = g.createImageData(W, H), d = im.data;
  for (let k = 0; k < W * H; k++) { d[k * 4] = rgb[k * 3]; d[k * 4 + 1] = rgb[k * 3 + 1]; d[k * 4 + 2] = rgb[k * 3 + 2]; d[k * 4 + 3] = alpha ? Math.round(Math.min(1, Math.max(0, alpha[k])) * 255) : 255; }
  g.putImageData(im, 0, 0);
  return c.toDataURL(type, 0.88);
}

// each row's hidden run takes the visible pixels beside it, mirrored from both sides and crossfaded across the run
// (no seam where the two sides' light differs); a mirror that runs off the picture stops at its edge
function mirrorFill(img, hole, W, H) {
  const src = new Float32Array(img);
  for (let y = 0; y < H; y++) {
    let x = 0; const r = y * W;
    while (x < W) {
      if (!hole[r + x]) { x++; continue; }
      const a = x; while (x < W && hole[r + x]) x++; const b = x - 1;
      for (let xx = a; xx <= b; xx++) {
        const sl = Math.min(W - 1, Math.max(0, a - 1 - (xx - a))), sr = Math.min(W - 1, Math.max(0, b + 1 + (b - xx)));
        const okl = a > 0 && !hole[r + sl], okr = b < W - 1 && !hole[r + sr]; if (!okl && !okr) continue;
        const t = okl && okr ? (xx - a + 1) / (b - a + 2) : okl ? 0 : 1;
        for (let c = 0; c < 3; c++) img[(r + xx) * 3 + c] = src[(r + sl) * 3 + c] * (1 - t) + src[(r + sr) * 3 + c] * t;
      }
    }
  }
}

// paste the plate into the hole, plus a smooth correction (a membrane) that is exactly the picture-minus-plate
// difference all round the hole's edge, so the plate's texture comes in with no seam. Solved at a quarter size.
function plateBlend(img, plate, hole, W, H, orig = null, M = null) {
  const s = 4, w = Math.ceil(W / s), h = Math.ceil(H / s), D = new Float32Array(w * h * 3), cnt = new Float32Array(w * h), fixed = new Uint8Array(w * h), inH = new Uint8Array(w * h);
  // the difference along the ring just outside the hole, averaged into the small grid
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (hole[k]) { inH[((y / s) | 0) * w + ((x / s) | 0)] = 1; continue; }
    const edge = (x > 0 && hole[k - 1]) || (x < W - 1 && hole[k + 1]) || (y > 0 && hole[k - W]) || (y < H - 1 && hole[k + W]); if (!edge) continue;
    const c = ((y / s) | 0) * w + ((x / s) | 0); for (let ch = 0; ch < 3; ch++) D[c * 3 + ch] += img[k * 3 + ch] - plate[k * 3 + ch]; cnt[c]++; }
  for (let c = 0; c < w * h; c++) if (cnt[c]) { fixed[c] = 1; for (let ch = 0; ch < 3; ch++) D[c * 3 + ch] /= cnt[c]; }
  if (!fixed.some(Boolean)) return;
  // relax the rest (cells in or round the hole) to the average of their neighbours, the edge cells held
  const T = new Float32Array(D);
  for (let it = 0; it < 400; it++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = y * w + x; if (fixed[c] || !inH[c]) continue;
      let n = 0, a0 = 0, a1 = 0, a2 = 0; const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const q of nb) if (q >= 0 && (fixed[q] || inH[q])) { n++; a0 += D[q * 3]; a1 += D[q * 3 + 1]; a2 += D[q * 3 + 2]; }
      if (n) { T[c * 3] = a0 / n; T[c * 3 + 1] = a1 / n; T[c * 3 + 2] = a2 / n; } }
    for (let c = 0; c < w * h; c++) if (!fixed[c] && inH[c]) { D[c * 3] = T[c * 3]; D[c * 3 + 1] = T[c * 3 + 1]; D[c * 3 + 2] = T[c * 3 + 2]; }
  }
  // only where the plate agrees with the picture round the hole (Gemini sometimes clears the paving or a garage pit
  // too, and its lawn tinted to meet the paving smears): elsewhere the edge fill already in img stays
  let wpl = null;
  if (orig && M) {
    const grown = M.dilate(hole, 3), rC = new Float32Array(w * h), aC = new Float32Array(w * h);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!grown[k] || hole[k]) continue; const c = ((y / s) | 0) * w + ((x / s) | 0); rC[c]++;
      if (Math.max(Math.abs(orig[k * 3] - plate[k * 3]), Math.abs(orig[k * 3 + 1] - plate[k * 3 + 1]), Math.abs(orig[k * 3 + 2] - plate[k * 3 + 2])) < 30) aC[c]++; }
    // a gaussian of about 25 px at 1600 wide, run on the quarter grid
    const sg = (25 * W / 1600) / s, r = Math.ceil(sg * 3), g = []; for (let i = -r; i <= r; i++) g.push(Math.exp(-(i * i) / (2 * sg * sg)));
    const blur = (A) => { const T = new Float32Array(w * h), O = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) { const xx = x + i; if (xx >= 0 && xx < w) v += A[y * w + xx] * g[i + r]; } T[y * w + x] = v; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) { const yy = y + i; if (yy >= 0 && yy < h) v += T[yy * w + x] * g[i + r]; } O[y * w + x] = v; }
      return O; };
    const bA = blur(aC), bR = blur(rC);
    wpl = new Float32Array(w * h); for (let c = 0; c < w * h; c++) wpl[c] = bR[c] < 1e-3 ? 1 : Math.min(1, Math.max(0, (bA[c] / bR[c] - 0.45) / 0.3));
  }
  // back to full size (bilinear), plate + correction inside the hole
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!hole[k]) continue;
    const fx = Math.min(w - 1.001, Math.max(0, x / s - 0.5)), fy = Math.min(h - 1.001, Math.max(0, y / s - 0.5)), x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
    for (let ch = 0; ch < 3; ch++) { const g = (xx, yy) => D[((yy) * w + xx) * 3 + ch];
      const v = (g(x0, y0) * (1 - tx) + g(Math.min(w - 1, x0 + 1), y0) * tx) * (1 - ty) + (g(x0, Math.min(h - 1, y0 + 1)) * (1 - tx) + g(Math.min(w - 1, x0 + 1), Math.min(h - 1, y0 + 1)) * tx) * ty;
      const pv = Math.min(255, Math.max(0, plate[k * 3 + ch] + v)), a = wpl ? wpl[y0 * w + x0] : 1; img[k * 3 + ch] = a * pv + (1 - a) * img[k * 3 + ch]; } }
}

// the first few dozen pixels inside a hole (all a turn uncovers) grow in from its edge, ring by ring, each the mean of
// the filled pixels in the 5 x 5 round it; deeper in, the row crossfade. Same as tools/demo-layers.py edge_fill.
function edgeFill(img, hole, W, H, reach, ground = null, M = null) {
  const RW = [0.15, 0.4, 1, 0.4, 0.15];   // rows weighted to the middle: a kerb carries on level
  const gw = ground && M ? M.blur(M.float(ground), 6 * W / 1600) : null;
  const N = W * H, val = new Float32Array(img), have = new Uint8Array(N), ring = new Int16Array(N).fill(-1);
  for (let k = 0; k < N; k++) have[k] = hole[k] ? 0 : 1;
  mirrorFill(img, hole, W, H);
  // only the hole's pixels next to filled ones are looked at each ring (the hole is mostly deep inside)
  const mark = new Int16Array(N).fill(-1), near = (k, it, out) => { const x = k % W, y = (k / W) | 0;
    for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const q = yy * W + xx; if (!have[q] && mark[q] !== it) { mark[q] = it; out.push(q); } } } };
  let front = [];
  for (let k = 0; k < N; k++) if (!have[k]) { const x = k % W, y = (k / W) | 0;
    if ((x > 0 && have[k - 1]) || (x < W - 1 && have[k + 1]) || (y > 0 && have[k - W]) || (y < H - 1 && have[k + W])) near(k, 0, front); }
  for (let it = 0; it < reach && front.length; it++) {
    const add = [], rgb = [];
    for (const k of front) { const x = k % W, y = (k / W) | 0; let n = 0, s0 = 0, s1 = 0, s2 = 0;
      for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
        const wy = RW[dy + 2]; for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const q = yy * W + xx; if (!have[q]) continue; n += wy; s0 += wy * val[q * 3]; s1 += wy * val[q * 3 + 1]; s2 += wy * val[q * 3 + 2]; } }
      if (n) { add.push(k); rgb.push(s0 / n, s1 / n, s2 / n); } }
    for (let i = 0; i < add.length; i++) { const k = add[i]; val[k * 3] = rgb[i * 3]; val[k * 3 + 1] = rgb[i * 3 + 1]; val[k * 3 + 2] = rgb[i * 3 + 2]; have[k] = 1; ring[k] = it; }
    front = []; for (const k of add) near(k, it + 1, front);
  }
  for (let k = 0; k < N; k++) { if (ring[k] < 0) continue; const d = 2 * ring[k] + 1, w = Math.min(1, Math.max(0, (reach - d) / (reach * 0.4))) * (gw ? gw[k] : 1);
    for (let c = 0; c < 3; c++) img[k * 3 + c] = w * val[k * 3 + c] + (1 - w) * img[k * 3 + c]; }
}

// the plate's colour drift, measured where the plate shows the same place as the picture (Mk = 1), at low resolution
function matchColour(orig, plate, Mk, W, H) {
  const f = 8, w = Math.ceil(W / f), h = Math.ceil(H / f), num = [0, 1, 2].map(() => new Float32Array(w * h)), den = new Float32Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!Mk[k]) continue; const q = ((y / f) | 0) * w + ((x / f) | 0);
    den[q]++; for (let c = 0; c < 3; c++) num[c][q] += orig[k * 3 + c] - plate[k * 3 + c]; }
  const B = mask(w, h).blur;
  // near: what the edge right round the building says; far: the same carried well into a big hole
  const nN = num.map((a) => B(a, 28 / f)), nD = B(den, 28 / f);
  let fN = nN, fD = nD; for (let i = 0; i < 4; i++) { fN = fN.map((a) => B(a, 40 / f)); fD = B(fD, 40 / f); }
  const out = new Float32Array(plate);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // bilinear from the small grid
    const gx = Math.min(w - 1.001, Math.max(0, x / f - 0.5)), gy = Math.min(h - 1.001, Math.max(0, y / f - 0.5)), x0 = gx | 0, y0 = gy | 0, tx = gx - x0, ty = gy - y0;
    const at = (a) => { const i = y0 * w + x0; return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + w] * (1 - tx) + a[i + w + 1] * tx) * ty; };
    const dn = at(nD), df = at(fD), wn = Math.min(1, (dn / (f * f)) * 3), k = y * W + x;
    for (let c = 0; c < 3; c++) {
      const near = at(nN[c]) / Math.max(dn, 1e-4), far = at(fN[c]) / Math.max(df, 1e-4);
      out[k * 3 + c] = Math.min(255, Math.max(0, plate[k * 3 + c] + wn * near + (1 - wn) * far));
    }
  }
  return out;
}

// binary and float image helpers on W x H grids (masks are Uint8Array of 0/1)
function mask(W, H) {
  const N = W * H;
  // 3x3 cross, as scipy's binary_dilation / erosion with iterations
  const grow = (m, it, on) => { let a = m; for (let i = 0; i < it; i++) { const b = new Uint8Array(a);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (a[k] === on) continue;
      if ((x > 0 && a[k - 1] === on) || (x < W - 1 && a[k + 1] === on) || (y > 0 && a[k - W] === on) || (y < H - 1 && a[k + W] === on)) b[k] = on; }
    a = b; } return a; };
  // square r: separable running max / min
  const sq = (m, r, on) => { const t = new Uint8Array(N), o = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 1 - on; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < W && m[y * W + xx] === on) { v = on; break; } } t[y * W + x] = v; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 1 - on; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < H && t[yy * W + x] === on) { v = on; break; } } o[y * W + x] = v; }
    return o; };
  const M = {
    dilate: (m, it) => grow(m, it, 1),
    erode: (m, it) => grow(m, it, 0),
    close: (m, r) => sq(sq(m, r, 1), r, 0),
    or: (a, b) => { const o = new Uint8Array(N); for (let k = 0; k < N; k++) o[k] = a[k] || b[k] ? 1 : 0; return o; },
    not: (a) => { const o = new Uint8Array(N); for (let k = 0; k < N; k++) o[k] = a[k] ? 0 : 1; return o; },
    count: (a) => { let n = 0; for (let k = 0; k < N; k++) n += a[k]; return n; },
    float: (a) => Float32Array.from(a),
    // everything the outside cannot reach is inside
    fillHoles: (m) => { const out = new Uint8Array(N).fill(1), st = [];
      const push = (k) => { if (!m[k] && out[k]) { out[k] = 0; st.push(k); } };
      for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
      while (st.length) { const k = st.pop(), x = k % W, y = (k / W) | 0; if (x > 0) push(k - 1); if (x < W - 1) push(k + 1); if (y > 0) push(k - W); if (y < H - 1) push(k + W); }
      return out; },
    // pieces smaller than min pixels go
    clean: (m, min) => { const lab = new Int32Array(N).fill(-1), out = new Uint8Array(N), st = [];
      for (let k0 = 0; k0 < N; k0++) { if (!m[k0] || lab[k0] >= 0) continue; const cells = []; lab[k0] = k0; st.push(k0);
        while (st.length) { const k = st.pop(); cells.push(k); const x = k % W, y = (k / W) | 0;
          for (const n of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < H - 1 ? k + W : -1]) if (n >= 0 && m[n] && lab[n] < 0) { lab[n] = k0; st.push(n); } }
        if (cells.length >= min) for (const c of cells) out[c] = 1; }
      return out; },
    // convex hull of the mask (each row's two ends are enough), filled
    hull: (m) => { const pts = [];
      for (let y = 0; y < H; y++) { let a = -1, b = -1; for (let x = 0; x < W; x++) if (m[y * W + x]) { if (a < 0) a = x; b = x; } if (a >= 0) { pts.push([a, y]); if (b !== a) pts.push([b, y]); } }
      const out = new Uint8Array(N); if (pts.length < 3) return out;
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
      for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      const poly = lo.slice(0, -1).concat(up.slice(0, -1));
      const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = "#fff"; g.beginPath(); poly.forEach((p, i) => (i ? g.lineTo(p[0] + 0.5, p[1] + 0.5) : g.moveTo(p[0] + 0.5, p[1] + 0.5))); g.closePath(); g.fill();
      const d = g.getImageData(0, 0, W, H).data; for (let k = 0; k < N; k++) out[k] = d[k * 4 + 3] > 127 ? 1 : 0;
      return out; },
    // separable gaussian
    blur: (a, sig) => { if (sig <= 0) return Float32Array.from(a); const r = Math.max(1, Math.ceil(sig * 3)), w = [];
      let sw = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sig * sig)); w.push(v); sw += v; } for (let i = 0; i < w.length; i++) w[i] /= sw;
      const t = new Float32Array(N), o = new Float32Array(N);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const xx = Math.min(W - 1, Math.max(0, x + i)); s += a[y * W + xx] * w[i + r]; } t[y * W + x] = s; }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const yy = Math.min(H - 1, Math.max(0, y + i)); s += t[yy * W + x] * w[i + r]; } o[y * W + x] = s; }
      return o; },
  };
  return M;
}
