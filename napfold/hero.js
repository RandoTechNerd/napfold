// Napfold hero. A napkin sketch (plan in the middle, the four elevations drawn folded out round it, the way an
// architect lays out a sheet) draws itself in ballpoint, folds its corners in, lifts its elevations into walls
// while they draw themselves, grows its interior, and rises into a four-storey commercial building.
// "Take it further" then unfolds the site like a pop-up book: sidewalk, trees, awnings, balconies, a rooftop
// with a dog patch, grill, fire table and an elevator overrun, and a drive-down parking ramp cut out of the back
// panel. Paper can turn textured, dimensions can draw on, and the model can be turned by hand.
// three.js only; every surface is painted on a canvas.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

const INK = "#2346a8", LINE = "#1f4fd8", PAPER = "#fbfaf6";
const B = 3, H = 1, G = 1.3, FLOORS = 4, M = 4;   // footprint, storey height, ground storey (taller, for the shopfront), storeys, metres per unit
const PX = 256;
const TOP = G + H * (FLOORS - 1) + 0.08;              // roof surface

// ---------------------------------------------------------------- canvases
function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function canvasOf(w, h) { const c = document.createElement("canvas"); c.width = Math.round(w * PX); c.height = Math.round(h * PX); return c; }
function paperBase(w, h, seed = 1) {
  const c = canvasOf(w, h), g = c.getContext("2d"), r = rand(seed);
  g.fillStyle = PAPER; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < c.width * c.height / 90; i++) { g.fillStyle = `rgba(120,110,90,${r() * 0.035})`; g.fillRect(r() * c.width, r() * c.height, 1 + r() * 2, 1); }
  return c;
}
function texOf(c, mirror = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (mirror) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1; }
  return t;
}
function handLine(pts, seed) {
  const r = rand(seed), out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 8));
    for (let k = 0; k <= n; k++) { if (i && !k) continue; const t = k / n; out.push([x0 + (x1 - x0) * t + (r() - 0.5) * 0.012, y0 + (y1 - y0) * t + (r() - 0.5) * 0.012]); }
  }
  return out;
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const HAND = `"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`, SANS = `"Segoe UI", system-ui, sans-serif`;

/** Napkin sketch in ballpoint, revealed stroke by stroke. */
class SketchSheet {
  constructor(w, h, seed) {
    this.seed = seed; this.strokes = []; this.texts = []; this.base = paperBase(w, h, seed);
    this.canvas = canvasOf(w, h); this.g = this.canvas.getContext("2d"); this.tex = texOf(this.canvas); this.p = -1;
  }
  line(pts, w = 4.2) { this.strokes.push({ pts: handLine(pts, this.seed * 97 + this.strokes.length), w }); return this; }
  text(t, x, y, size = 0.13) { this.texts.push({ t, x, y, size }); return this; }
  draw(p) {
    p = Math.min(1, Math.max(0, p)); if (Math.abs(p - this.p) < 1e-4) return; this.p = p;
    const g = this.g; g.drawImage(this.base, 0, 0); g.strokeStyle = INK; g.lineCap = g.lineJoin = "round";
    const N = this.strokes.length + this.texts.length;
    this.strokes.forEach((s, i) => {
      const l = Math.min(1, Math.max(0, p * N - i)); if (!l) return;
      g.lineWidth = s.w; g.beginPath(); s.pts.slice(0, Math.max(2, Math.ceil(s.pts.length * l))).forEach(([x, y], k) => (k ? g.lineTo(x * PX, y * PX) : g.moveTo(x * PX, y * PX))); g.stroke();
    });
    this.texts.forEach((t, i) => {
      const l = Math.min(1, Math.max(0, p * N - this.strokes.length - i)); if (!l) return;
      g.globalAlpha = l; g.fillStyle = INK; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `${t.size * PX}px ${HAND}`; g.fillText(t.t, t.x * PX, t.y * PX); g.globalAlpha = 1;
    });
    this.tex.needsUpdate = true;
  }
}

/**
 * A crisp drawn surface (facade, roof, deck...). Paper mode draws its shapes in over time with precise blue
 * lines; textured mode paints the same shapes as materials (glass, frames, stone, signage).
 */
const LOOK = {
  shop: { bg: "#30363f", line: "#1d2229" }, stone: { bg: "#e7dfd1", line: "#b9ab94" }, render: { bg: "#efe9de", line: "#c8bca8" },
  roof: { bg: "#9a9ea4", line: "#7b8087" }, concrete: { bg: "#c9c6c0", line: "#a9a59d" }, grass: { bg: "#7fa35a", line: "#6b8d4a" },
  awning: { bg: "#c2563a", line: "#f4ece2" }, deck: { bg: "#b98a5c", line: "#8f6440" }, turf: { bg: "#6fae4f", line: "#5f9a42" },
};
class Surface {
  constructor(w, h, { seed = 3, look = "stone", mirror = false, edge = true } = {}) {
    this.w = w; this.h = h; this.look = look; this.edge = edge; this.ops = []; this.p = -1;
    this.base = paperBase(w, h, seed); this.canvas = canvasOf(w, h); this.g = this.canvas.getContext("2d");
    this.paper = texOf(this.canvas, mirror); this.mirror = mirror; this._color = null;
  }
  rect(x0, y0, x1, y1, role = "line") { this.ops.push({ k: "rect", a: [x0, y0, x1, y1], role }); return this; }
  line(pts, role = "line") { this.ops.push({ k: "line", pts, role }); return this; }
  text(t, x, y, size, role = "sign") { this.ops.push({ k: "text", t, x, y, size, role }); return this; }
  draw(p) {
    p = Math.min(1, Math.max(0, p)); if (Math.abs(p - this.p) < 1e-4) return; this.p = p;
    const g = this.g; g.drawImage(this.base, 0, 0); g.lineCap = g.lineJoin = "round";
    const N = this.ops.length + (this.edge ? 1 : 0);
    const part = (pts, l) => {
      const segs = []; let tot = 0;
      for (let i = 0; i < pts.length - 1; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push(d); tot += d; }
      let left = tot * l; g.beginPath(); g.moveTo(pts[0][0] * PX, pts[0][1] * PX);
      for (let i = 0; i < segs.length && left > 0; i++) {
        const f = Math.min(1, left / segs[i]); g.lineTo((pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f) * PX, (pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f) * PX); left -= segs[i];
      }
      g.stroke();
    };
    if (this.edge) { const l = Math.min(1, Math.max(0, p * N)); g.strokeStyle = LINE; g.lineWidth = 3; part(rect(0.006, 0.006, this.w - 0.006, this.h - 0.006), l); }
    this.ops.forEach((o, i) => {
      const l = Math.min(1, Math.max(0, p * N - i - (this.edge ? 1 : 0))); if (!l) return;
      g.strokeStyle = LINE; g.lineWidth = o.role === "fine" ? 1.2 : 2;
      if (o.k === "rect") {
        const [x0, y0, x1, y1] = o.a;
        if (o.role === "glass" && l > 0.6) { g.fillStyle = `rgba(31,79,216,${0.08 * (l - 0.6) / 0.4})`; g.fillRect(x0 * PX, y0 * PX, (x1 - x0) * PX, (y1 - y0) * PX); }
        part(rect(x0, y0, x1, y1), l);
      } else if (o.k === "line") part(o.pts, l);
      else { g.globalAlpha = l; g.fillStyle = LINE; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `600 ${o.size * PX}px ${SANS}`; g.fillText(o.t, o.x * PX, o.y * PX); g.globalAlpha = 1; }
    });
    this.paper.needsUpdate = true;
  }
  /** textured version, painted once */
  get color() {
    if (this._color) return this._color;
    const c = canvasOf(this.w, this.h), g = c.getContext("2d"), L = LOOK[this.look], r = rand(7);
    g.fillStyle = L.bg; g.fillRect(0, 0, c.width, c.height);
    if (this.look === "stone" || this.look === "render") for (let y = 0; y < this.h; y += 0.08) { g.fillStyle = "rgba(0,0,0,0.035)"; g.fillRect(0, y * PX, c.width, 1.5); }
    if (this.look === "roof" || this.look === "concrete") for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${r() * 0.08})`; g.fillRect(r() * c.width, r() * c.height, 2, 2); }
    if (this.look === "grass" || this.look === "turf") for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "30,70,20" : "190,220,140"},${r() * 0.25})`; g.fillRect(r() * c.width, r() * c.height, 1.5, 3); }
    if (this.look === "deck") for (let y = 0; y < this.h; y += 0.06) { g.fillStyle = "rgba(60,35,15,0.25)"; g.fillRect(0, y * PX, c.width, 2); }
    if (this.look === "awning") for (let x = 0; x < this.w; x += 0.12) { g.fillStyle = "#f4ece2"; g.fillRect(x * PX, 0, 0.06 * PX, c.height); }
    for (const o of this.ops) {
      if (o.k === "rect") {
        const [x0, y0, x1, y1] = o.a, X = x0 * PX, Y = y0 * PX, W = (x1 - x0) * PX, Hh = (y1 - y0) * PX;
        if (o.role === "glass") {
          const gr = g.createLinearGradient(X, Y, X + W, Y + Hh); gr.addColorStop(0, "#5f86ad"); gr.addColorStop(0.55, "#9dbcd8"); gr.addColorStop(1, "#6a8fb4");
          g.fillStyle = gr; g.fillRect(X, Y, W, Hh); g.fillStyle = "rgba(255,255,255,0.18)"; g.beginPath(); g.moveTo(X + W * 0.15, Y + Hh); g.lineTo(X + W * 0.45, Y); g.lineTo(X + W * 0.6, Y); g.lineTo(X + W * 0.3, Y + Hh); g.fill();
          g.strokeStyle = "#2b313b"; g.lineWidth = 5; g.strokeRect(X, Y, W, Hh);
        } else if (o.role === "band") { g.fillStyle = "#1d2229"; g.fillRect(X, Y, W, Hh); }
        else if (o.role === "paving") { g.fillStyle = "#cbc8c1"; g.fillRect(X, Y, W, Hh); g.fillStyle = "rgba(0,0,0,0.12)"; for (let x = X; x < X + W; x += 0.5 * PX) g.fillRect(x, Y, 2, Hh); g.fillRect(X, Y + Hh - 3, W, 3); }
        else if (o.role === "door") { g.fillStyle = "#5c6470"; g.fillRect(X, Y, W, Hh); g.strokeStyle = "#2b313b"; g.lineWidth = 4; g.strokeRect(X, Y, W, Hh); }
        else { g.strokeStyle = L.line; g.lineWidth = 3; g.strokeRect(X, Y, W, Hh); }
      } else if (o.k === "line") {
        g.strokeStyle = o.role === "mullion" ? "#2b313b" : L.line; g.lineWidth = o.role === "mullion" ? 5 : 3; g.beginPath(); o.pts.forEach(([x, y], k) => (k ? g.lineTo(x * PX, y * PX) : g.moveTo(x * PX, y * PX))); g.stroke();
      } else { g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `600 ${o.size * PX}px ${SANS}`; g.fillText(o.t, o.x * PX, o.y * PX); }
    }
    return (this._color = texOf(c, this.mirror));
  }
}

// ---------------------------------------------------------------- what gets drawn
function napkinSheets() {
  const plan = new SketchSheet(B, B, 11);
  plan.line(rect(0.12, 0.12, B - 0.12, B - 0.12), 6)
    .line(rect(0.12, 0.12, 1.15, 0.95)).line([[1.15, 0.5], [0.12, 0.5]])
    .line([[0.3, 0.2], [0.3, 0.45], [0.55, 0.45], [0.55, 0.7], [0.8, 0.7], [0.8, 0.9]], 3.2)
    .line(rect(1.9, 1.5, 2.6, 1.75)).line([[1.9, 1.75], [1.9, 2.2]])
    .line([[1.25, B - 0.12], [1.25, B - 0.45]], 3.2).line([[1.75, B - 0.12], [1.75, B - 0.45]], 3.2)
    .line([[1.25, B - 0.45], [1.5, B - 0.32], [1.75, B - 0.45]], 3);
  for (const x of [1.0, 2.0]) for (const z of [1.25, 2.1]) plan.line(rect(x - 0.04, z - 0.04, x + 0.04, z + 0.04), 4);
  for (const [x, z] of [[0.6, 2.2], [0.6, 1.5], [1.45, 2.0]]) plan.line([[x - 0.1, z], [x, z - 0.1], [x + 0.1, z], [x, z + 0.1], [x - 0.1, z]], 3);
  plan.text("RETAIL", 1.0, 1.75, 0.2).text("core", 0.62, 0.3, 0.13).text("entry", 1.5, B - 0.6, 0.13).text("12.0 m", B / 2, 0.06, 0.1);
  const elev = (seed, kind) => {
    const s = new SketchSheet(B, G, seed);
    s.line([[0.05, G - 0.04], [B - 0.05, G - 0.04]], 5.5);
    if (kind === "front") { s.line([[0.15, 0.16], [B - 0.15, 0.16]]); s.line(rect(0.15, 0.32, B - 0.15, 0.48)); for (const [a, b] of [[0.15, 1.0], [1.15, 1.85], [2.0, B - 0.15]]) s.line(rect(a, 0.54, b, 1.24)); s.text("shopfront", B / 2, 0.4, 0.08); s.text("awning", 0.6, 0.09, 0.06); }
    else if (kind === "back") { s.line(rect(0.35, 0.68, 0.8, 1.24)); s.line(rect(1.3, 0.6, 2.7, 1.0)); s.text("service", 0.57, 0.52, 0.07); }
    else for (let i = 0; i < 3; i++) s.line(rect(0.25 + i * 0.95, 0.5, 0.85 + i * 0.95, 1.1));
    return s;
  };
  const corner = (seed, t) => { const s = new SketchSheet(G, G, seed); if (t) s.text(t, G / 2, G / 2, 0.09); return s; };
  const R = G;   // corner squares are G x G
  const stair = new SketchSheet(R, R, 41); for (let k = 0; k < 6; k++) stair.line([[0.25, 0.25 + k * 0.13], [0.75, 0.25 + k * 0.13]], 3); stair.line(rect(0.25, 0.25, 0.75, 0.9)); stair.line([[0.95, 0.95], [0.95, 0.3], [0.85, 0.42]], 3.5).text("UP", 1.08, 0.62, 0.12).text("x4 floors", 0.65, 1.12, 0.1);
  const win = new SketchSheet(R, R, 42); win.line(rect(0.22, 0.2, 1.08, 0.95)); win.line([[0.65, 0.2], [0.65, 0.95]], 3).line([[0.22, 0.57], [1.08, 0.57]], 3).line([[0.3, 0.3], [0.5, 0.48]], 2.5).line([[0.75, 0.3], [0.95, 0.48]], 2.5).text("glass!", 0.65, 1.12, 0.11);
  const tree = new SketchSheet(R, R, 43); tree.line([[0.65, 1.05], [0.65, 0.7]], 4).line([[0.65, 0.72], [0.38, 0.6], [0.3, 0.38], [0.48, 0.2], [0.78, 0.2], [0.98, 0.38], [0.92, 0.6], [0.65, 0.72]], 3.5).line([[0.2, 1.05], [1.1, 1.05]], 3).text("planter", 0.65, 1.18, 0.1);
  const awn = new SketchSheet(R, R, 44); { const pts = []; for (let i = 0; i <= 16; i++) pts.push([0.2 + i * 0.056, 0.45 + (i % 2 ? 0.05 : -0.05)]); awn.line(pts, 3.5); } awn.line([[0.2, 0.4], [0.2, 0.8]], 3).line([[1.1, 0.4], [1.1, 0.8]], 3).line([[0.2, 0.62], [1.1, 0.62]], 2.5).text("awning", 0.65, 0.95, 0.11).text("12.0 m", 0.65, 0.2, 0.09);
  return { plan, front: elev(21, "front"), back: elev(22, "back"), left: elev(23, "side"), right: elev(24, "side"),
    corners: [corner(31, "x4 up"), corner(32, ""), corner(33, "glass!"), corner(34, "")], backs: [stair, win, tree, awn] };
}
const shopfront = () => new Surface(B, G, { look: "shop" })
  .rect(0.12, 0.32, B - 0.12, 0.48, "band").text("C A F E   +   S T U D I O", B / 2, 0.4, 0.09)
  .rect(0.12, 0.54, 1.0, 1.24, "glass").rect(1.12, 0.54, 1.88, 1.24, "glass").rect(2.0, 0.54, B - 0.12, 1.24, "glass")
  .rect(1.27, 0.66, 1.73, 1.24, "door").line([[1.5, 0.66], [1.5, 1.24]], "mullion");
const sideGround = (seed) => { const s = new Surface(B, G, { seed, look: "stone" }); for (let i = 0; i < 3; i++) s.rect(0.25 + i * 0.95, 0.5, 0.85 + i * 0.95, 1.1, "glass"); return s; };
const backGround = () => new Surface(B, G, { look: "stone" }).rect(0.3, 0.68, 0.78, 1.26, "door").rect(1.3, 0.6, 2.7, 1.0, "glass");
// upper floors: a row of plain windows. When the balconies fold out, a pair of sliding doors opens behind each one,
// centred on it and a little narrower, with windows filling the rest of the wall.
const DOOR_W = 0.8, BALC_W = 1.04;
const office = (seed, doorsAt = []) => {
  const s = new Surface(B, H, { seed, look: "stone" }), x0 = 0.08, x1 = B - 0.08, gap = 0.06;
  const doors = doorsAt.map((c) => [c - DOOR_W / 2, c + DOOR_W / 2]).sort((a, b) => a[0] - b[0]);
  // windows fill each stretch of wall between doors, evenly
  let at = x0;
  for (const span of [...doors, [x1, x1]]) {
    const end = span[0] - (span[0] < x1 ? gap : 0), L = end - at;
    if (L > 0.18) {
      const n = Math.max(1, Math.round(L / 0.47)), w = L / n;
      for (let i = 0; i < n; i++) s.rect(at + i * w + 0.02, 0.2, at + (i + 1) * w - 0.02, 0.8, "glass");
    }
    at = span[1] + gap;
  }
  for (const [a, b] of doors) {
    const m = (a + b) / 2;
    s.rect(a, 0.08, m, 0.93, "glass").rect(m, 0.08, b, 0.93, "glass");
    s.line([[m - 0.06, 0.46], [m - 0.06, 0.6]], "mullion").line([[m + 0.06, 0.46], [m + 0.06, 0.6]], "mullion");
  }
  return s;
};
// where the balconies sit along each face (canvas x): front at world x = -0.75 and 0.75, right side in the middle
const DOOR_AT = { front: [0.75, 2.25], right: [1.5], back: [], left: [] };
const roofSurf = () => { const s = new Surface(B, B, { look: "roof" }).rect(0.12, 0.12, B - 0.12, B - 0.12); for (let i = 1; i < 6; i++) s.line([[0.12, i * 0.5], [B - 0.12, i * 0.5]], "fine"); return s; };

// ---------------------------------------------------------------- scene
export function mountHero(el, { onPhase } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  // at most 1.5 pixels per CSS pixel: on a high-density screen that is under half the work of 2, and with antialiasing
  // and a soft model the difference does not show
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  el.append(renderer.domElement);
  // dimension tags are real HTML over the canvas, so they can be frosted glass (backdrop blur)
  const tags = new CSS2DRenderer(); Object.assign(tags.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
  el.append(tags.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe8eefb, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-5, 11, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 }); sun.shadow.radius = 6; sun.shadow.bias = -0.0005;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.12 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.004; ground.receiveShadow = true; scene.add(ground);

  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableZoom: true, zoomSpeed: 0.9, minDistance: 7.5, maxDistance: 30, enablePan: false, enableDamping: true, dampingFactor: 0.08, minPolarAngle: 0.25, maxPolarAngle: 1.45, autoRotateSpeed: 0.22, enabled: false });
  controls.addEventListener("start", () => { controls.autoRotate = false; });
  // zoom the model, never the page: a trackpad pinch (a wheel event with ctrlKey) or two fingers on the model
  // zoom the camera; a plain mouse wheel or two-finger trackpad scroll still scrolls the page
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) { e.stopPropagation(); return; }           // ordinary scrolling: let the page have it
    e.preventDefault();                                         // pinch: stop the browser zooming the page
    if (!controls.enabled) e.stopPropagation();                 // still folding: just ignore it
  }, { capture: true, passive: false });
  // Safari on a Mac sends trackpad pinches as gesture events instead
  let g0 = 1, touching = 0;
  el.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") touching++; }, true);
  for (const t of ["pointerup", "pointercancel"]) el.addEventListener(t, (e) => { if (e.pointerType === "touch") touching = Math.max(0, touching - 1); }, true);
  el.addEventListener("gesturestart", (e) => { e.preventDefault(); g0 = 1; });
  el.addEventListener("gesturechange", (e) => {
    e.preventDefault(); if (!controls.enabled || touching) return;   // on a phone the touch handler already zooms
    const off = camera.position.clone().sub(controls.target), d = off.length();
    const nd = Math.min(controls.maxDistance, Math.max(controls.minDistance, d * (g0 / e.scale)));
    g0 = e.scale; camera.position.copy(controls.target).add(off.setLength(nd)); controls.autoRotate = false;
  });
  el.addEventListener("gestureend", (e) => e.preventDefault());

  // things with a paper look and a textured look: [mesh, paperMaterial, texturedMaterial, height]
  const dressed = [], edgeLines = [];
  const paperMat = (map, opts = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.92, ...opts });
  const plainPaper = () => new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.95 });
  const dress = (mesh, texMat, y = 0) => { dressed.push({ mesh, paper: mesh.material, tex: texMat, y }); return mesh; };
  const edged = (mesh, color = LINE) => { const l = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), new THREE.LineBasicMaterial({ color, transparent: true })); mesh.add(l); edgeLines.push(l); return mesh; };
  const block = (w, h, d, texColor, { y = 0, edges = true } = {}) => {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0);
    const m = new THREE.Mesh(g, plainPaper()); m.castShadow = m.receiveShadow = true;
    if (edges) edged(m);
    return dress(m, new THREE.MeshStandardMaterial({ color: texColor, roughness: 0.8 }), y);
  };
  const sheet = (w, d, top, bottom) => {
    const grp = new THREE.Group();
    const a = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paperMat(top)); a.rotation.x = -Math.PI / 2; a.castShadow = a.receiveShadow = true;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, d), bottom ? paperMat(bottom) : plainPaper()); b.rotation.x = Math.PI / 2; b.castShadow = true;
    grp.add(a, b); return { grp, top: a, bottom: b };
  };

  const S = napkinSheets();
  const root = new THREE.Group(); scene.add(root);
  root.add(sheet(B, B, S.plan.tex).grp);

  // ground floor: four flaps, each carrying one corner
  const sides = [
    { key: "front", ry: 0, pos: [0, 0, B / 2], surf: shopfront() },
    { key: "right", ry: Math.PI / 2, pos: [B / 2, 0, 0], surf: sideGround(5) },
    { key: "back", ry: Math.PI, pos: [0, 0, -B / 2], surf: backGround() },
    { key: "left", ry: -Math.PI / 2, pos: [-B / 2, 0, 0], surf: sideGround(6) },
  ];
  const flaps = sides.map((sd, i) => {
    const outer = new THREE.Group(); outer.position.set(...sd.pos); outer.rotation.y = sd.ry;
    const pivot = new THREE.Group(); outer.add(pivot);
    const sh = sheet(B, G, S[sd.key].tex, sd.surf.paper); sh.grp.position.z = G / 2;
    dress(sh.bottom, paperMat(sd.surf.color), 0.5);
    pivot.add(sh.grp); root.add(outer);
    const cg = new THREE.Group(); cg.position.set(B / 2, 0, 0); pivot.add(cg);
    const cs = sheet(G, G, S.corners[i].tex, S.backs[i].tex); cs.grp.position.set(G / 2, 0, G / 2); cg.add(cs.grp);
    return { pivot, corner: cg, surf: sd.surf };
  });

  // interior: counter, columns, core, cafe tables, grown out of the plan
  const interior = [];
  const inside = (obj, x, z) => { obj.position.set(x, 0, z); obj.scale.y = 0.001; obj.visible = false; root.add(obj); interior.push(obj); return obj; };
  inside(block(0.7, 0.28, 0.25, "#9b7653"), 0.75, 0.125);
  inside(block(0.12, 0.28, 0.45, "#9b7653"), 0.46, 0.45);
  inside(block(1.03, G - 0.02, 0.83, "#b7b3ac"), -0.865, -0.965);
  for (const x of [-0.5, 0.5]) for (const z of [-0.25, 0.6]) inside(block(0.08, G - 0.02, 0.08, "#d9d5cd", { edges: false }), x, z);
  for (const [x, z] of [[-0.9, 0.7], [-0.9, 0.0], [-0.05, 0.5]]) {
    const t = new THREE.Group(); const top = block(0.32, 0.03, 0.32, "#e9e4da"); top.position.y = 0.2; t.add(top, block(0.05, 0.2, 0.05, "#3a3f47", { edges: false }));
    for (const [dx, dz] of [[0.26, 0], [-0.26, 0]]) { const st = block(0.12, 0.13, 0.12, "#c96d48"); st.position.set(dx, 0, dz); t.add(st); }
    inside(t, x, z);
  }

  // upper storeys and roof
  const storeys = [], doorSwaps = [];
  // swap the bays behind the balconies between windows and sliding doors
  const setDoors = (on) => doorSwaps.forEach(({ entry, win, door }) => {
    const v = on ? door : win; entry.paper = v.paper; entry.tex = v.tex;
    entry.mesh.material = texTo === "textured" ? v.tex : v.paper;
  });
  for (let f = 1; f < FLOORS; f++) {
    const box = new THREE.Group(), surf = office(40 + f);
    for (const sd of sides) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(B, H), paperMat(surf.paper, { side: THREE.DoubleSide }));
      const o = new THREE.Group(); o.position.set(...sd.pos); o.rotation.y = sd.ry; m.position.set(0, H / 2, 0); o.add(m); box.add(o);
      m.castShadow = m.receiveShadow = true;
      const entry = dress(m, paperMat(surf.color, { side: THREE.DoubleSide }), f + 0.5) && dressed.at(-1);
      if (DOOR_AT[sd.key].length) {
        const ds = office(40 + f, DOOR_AT[sd.key]); ds.draw(1);
        doorSwaps.push({ entry, win: { paper: entry.paper, tex: entry.tex }, door: { paper: paperMat(ds.paper, { side: THREE.DoubleSide }), tex: paperMat(ds.color, { side: THREE.DoubleSide }) } });
      }
    }
    const slab = block(B + 0.08, 0.05, B + 0.08, "#f2efe9"); box.add(slab);
    box.visible = false; root.add(box); storeys.push({ box, surf });
  }
  const roofS = roofSurf();
  const roof = new THREE.Group();
  const side = plainPaper();
  const roofTop = paperMat(roofS.paper);
  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(B + 0.12, 0.08, B + 0.12), [side, side, roofTop, side, side, side]);
  roofSlab.castShadow = roofSlab.receiveShadow = true; roof.add(roofSlab);
  const roofTex = [side, side, paperMat(roofS.color), side, side, side];
  dressed.push({ mesh: roofSlab, paper: roofSlab.material, tex: roofTex, y: FLOORS });
  roof.visible = false; root.add(roof);

  // ---------------------------------------------------------------- "take it further"
  // built once the first fold has finished (or on demand), so the napkin starts folding sooner
  let curbs, rampW, rampX, depthB, P, awnings, balconies, dimLabels, dimLines, dims, drawers, extra, flame, flat, garage, pop, ramp, rampHinge, rampWalls, siteCorners, sitePanels, trees, turfG;
  let extraBuilt = false;
  function buildExtra() {
    if (extraBuilt) return; extraBuilt = true;
    extra = new THREE.Group(); root.add(extra); extra.visible = false;
    P = 1.8;                                       // site panel depth
    flat = (w, d, surf, tex) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paperMat(surf ? surf.paper : null, surf ? {} : { color: PAPER }));
      m.rotation.x = -Math.PI / 2; m.receiveShadow = true; m.castShadow = true;
      if (tex || surf) dress(m, tex || paperMat(surf.color), 0);
      return m;
    };
    // site panels: stand against the walls, fold down flat; the back one has the ramp cut out of it
    sitePanels = []; siteCorners = []; drawers = [];
    const walk = new Surface(B, P, { look: "concrete" }); for (let i = 1; i < 6; i++) walk.line([[i * 0.5, 0], [i * 0.5, P * 0.75]], "fine"); walk.line([[0, P * 0.75], [B, P * 0.75]]); drawers.push(walk);
    const grassS = (seed) => { const s = new Surface(B, P, { seed, look: "grass" }); s.rect(0, 0, B, 0.5, "paving"); for (let i = 1; i < 6; i++) s.line([[i * 0.5, 0], [i * 0.5, 0.5]], "fine"); drawers.push(s); return s; };
    sides.forEach((sd, i) => {
      const outer = new THREE.Group(); outer.position.set(...sd.pos); outer.rotation.y = sd.ry;
      const pivot = new THREE.Group(); outer.add(pivot);
      let panel;
      if (sd.key === "back") {
        // a panel with a hole for the ramp: three strips round it
        panel = new THREE.Group();
        const s1 = grassS(81);
        const left = flat(1.75, P, s1); left.position.set(-0.625, 0.002, P / 2); panel.add(left);
        const rightStrip = flat(0.25, P, null, new THREE.MeshStandardMaterial({ color: "#7fa35a", roughness: 1 })); rightStrip.position.set(1.375, 0.002, P / 2); panel.add(rightStrip);
      } else {
        panel = flat(B, P, sd.key === "front" ? walk : grassS(80 + i)); panel.position.set(0, 0.002, P / 2);
      }
      pivot.add(panel); extra.add(outer); sitePanels.push(pivot);
      const cg = new THREE.Group(); cg.position.set(B / 2, 0, 0); pivot.add(cg);
      const c = flat(P, P, null, new THREE.MeshStandardMaterial({ color: sd.key === "front" || sd.key === "right" ? "#c9c6c0" : "#7fa35a", roughness: 1 })); c.position.set(P / 2, 0.002, P / 2); cg.add(c); siteCorners.push(cg);
      const pv = flat(0.5, 0.5, null, new THREE.MeshStandardMaterial({ color: "#c9c6c0", roughness: 1 })); pv.position.set(0.25, 0.004, 0.25); cg.add(pv);
    });
    // curb round the whole plot, rising once the corners are down
    const S2 = B / 2 + P; curbs = new THREE.Group(); extra.add(curbs);
    for (const [w, d, x, z] of [[2 * S2, 0.07, 0, S2 - 0.035], [2 * S2, 0.07, 0, -S2 + 0.035], [0.07, 2 * S2, S2 - 0.035, 0], [0.07, 2 * S2, -S2 + 0.035, 0]]) { const c = block(w, 0.05, d, "#dedad3"); c.position.set(x, 0, z); curbs.add(c); }
    // ramp: a flap cut from the back panel, hinged at its outer edge, folds down into a basement entrance
    rampW = 1.0; rampX = -0.75; depthB = 0.62;   // world x; the back panel is turned round, so its hole sits at local +0.75
    rampHinge = new THREE.Group(); rampHinge.position.set(rampX, 0, -B / 2 - P); extra.add(rampHinge);
    const rampS = new Surface(rampW, P, { look: "concrete" }); for (let i = 1; i < 9; i++) rampS.line([[0.05, i * 0.2], [rampW - 0.05, i * 0.2]], "fine"); drawers.push(rampS);
    ramp = flat(rampW, P, rampS); ramp.position.set(0, 0, P / 2); rampHinge.add(ramp);
    rampWalls = [-1, 1].map((s) => {
      const g = new THREE.Group(); g.position.set(rampX + s * rampW / 2, 0, -B / 2 - P / 2); extra.add(g);
      const shape = new THREE.Shape([new THREE.Vector2(-P / 2, 0), new THREE.Vector2(P / 2, 0), new THREE.Vector2(P / 2, -0.05), new THREE.Vector2(-P / 2, -depthB - 0.05)]);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.95, side: THREE.DoubleSide }));
      m.rotation.y = Math.PI / 2; m.castShadow = true; g.add(edged(m)); dress(m, new THREE.MeshStandardMaterial({ color: "#b8b4ad", roughness: 0.9, side: THREE.DoubleSide }), -0.3);
      return g;
    });
    const garageS = new Surface(rampW, depthB + 0.05, { look: "concrete" }).rect(0.08, 0.1, rampW - 0.08, depthB, "door");
    for (let i = 1; i < 5; i++) garageS.line([[0.08, 0.1 + i * (depthB - 0.1) / 5], [rampW - 0.08, 0.1 + i * (depthB - 0.1) / 5]], "fine");
    garageS.text("P", rampW / 2, 0.06, 0.06); drawers.push(garageS);
    garage = new THREE.Mesh(new THREE.PlaneGeometry(rampW, depthB + 0.05), paperMat(garageS.paper, { side: THREE.DoubleSide }));
    garage.position.set(rampX, -(depthB + 0.05) / 2, -B / 2 - 0.001); garage.rotation.y = Math.PI; dress(garage, paperMat(garageS.color, { side: THREE.DoubleSide }), -0.5);
    garage.scale.y = 0.001; extra.add(garage);
  
    // corrugated metal awnings over the shop windows, tucked just under the first-floor balconies
    const corrugated = (w, d) => {
      const geo = new THREE.PlaneGeometry(w, d, Math.round(w * 60), 1), pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.012 * Math.sin(pos.getX(i) * Math.PI * 2 / 0.07));
      geo.computeVertexNormals(); return geo;
    };
    const valance = (w, text, dark) => {
      const c = canvasOf(w, 0.1), g = c.getContext("2d");
      g.fillStyle = dark ? "#2b313b" : PAPER; g.fillRect(0, 0, c.width, c.height);
      if (!dark) { g.strokeStyle = LINE; g.lineWidth = 3; g.strokeRect(1.5, 1.5, c.width - 3, c.height - 3); }
      g.fillStyle = dark ? "#ffffff" : LINE; g.font = `600 ${0.07 * PX}px ${SANS}`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(text.split("").join(String.fromCharCode(8202)), c.width / 2, c.height / 2 + 1);
      return texOf(c);
    };
    awnings = [[-0.94, 0.9, "C A F E"], [0, 0.78, "+"], [0.94, 0.9, "S T U D I O"]].map(([x, w, word]) => {
      const g = new THREE.Group(); g.position.set(x, 1.14, B / 2 + 0.01); extra.add(g);
      const m = new THREE.Mesh(corrugated(w, 0.42), new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.position.set(0, 0, 0.21); m.castShadow = true; edged(m); g.add(m);
      dress(m, new THREE.MeshStandardMaterial({ color: "#aeb4bc", metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide }), 1);
      // the shop name runs along the awnings' front edges, where it reads from the street and from above
      const lip = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.1), new THREE.MeshStandardMaterial({ map: valance(w, word, false), roughness: 0.8 }));
      lip.position.set(0, -0.05, 0.425); lip.castShadow = true; g.add(lip);
      dress(lip, new THREE.MeshStandardMaterial({ map: valance(w, word, true), roughness: 0.6 }), 1);
      return g;
    });
    // balconies: fold down from the upper facades like drawbridges, glass rail rises
    balconies = [];
    for (let f = 1; f < FLOORS; f++) for (const [face, x] of [["front", -0.75], ["front", 0.75], ["right", 0]]) {
      const outer = new THREE.Group(); const sd = sides.find((s) => s.key === face); outer.position.set(...sd.pos); outer.rotation.y = sd.ry; extra.add(outer);
      const g = new THREE.Group(); g.position.set(x, G + (f - 1) * H + 0.055, 0); outer.add(g);
      const deckS = new Surface(BALC_W, 0.38, { look: "deck", seed: 70 + f }); drawers.push(deckS);
      const slab = flat(BALC_W, 0.38, deckS); slab.position.set(0, 0.006, 0.2); slab.castShadow = false; g.add(slab);
      const edge = block(BALC_W + 0.02, 0.045, 0.4, "#d8d4cc"); edge.position.set(0, -0.045, 0.2); g.add(edge);
      const railMat = () => new THREE.MeshStandardMaterial({ color: "#cfe0f5", transparent: true, opacity: 0.35, roughness: 0.1 });
      const rail = new THREE.Group(); g.add(rail);
      for (const [w, d, px, pz] of [[BALC_W, 0.012, 0, 0.375], [0.012, 0.38, -BALC_W / 2 + 0.006, 0.19], [0.012, 0.38, BALC_W / 2 - 0.006, 0.19]]) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), railMat()); r.position.set(px, 0.13, pz); edged(r); rail.add(r);
      }
      balconies.push({ g, rail });
    }
    // pop-up paper trees on the sidewalk and in the planting
    const treeTex = (() => {
      const mk = (color) => {
        const c = canvasOf(1, 1.4), g = c.getContext("2d");
        const draw = (fill) => {
          g.beginPath(); g.moveTo(0.47 * PX, 1.4 * PX); g.lineTo(0.47 * PX, 0.8 * PX); g.lineTo(0.53 * PX, 0.8 * PX); g.lineTo(0.53 * PX, 1.4 * PX);
          for (const [cx, cy, r] of [[0.5, 0.45, 0.32], [0.3, 0.62, 0.22], [0.7, 0.62, 0.22], [0.5, 0.75, 0.2]]) { g.moveTo((cx + r) * PX, cy * PX); g.arc(cx * PX, cy * PX, r * PX, 0, Math.PI * 2); }
          fill();
        };
        if (color) { g.fillStyle = "#6b4a2f"; g.fillRect(0.46 * PX, 0.8 * PX, 0.08 * PX, 0.6 * PX); g.fillStyle = "#5f9447"; draw(() => g.fill()); g.fillStyle = "rgba(255,255,255,0.12)"; g.beginPath(); g.arc(0.42 * PX, 0.38 * PX, 0.14 * PX, 0, 7); g.fill(); }
        else { g.fillStyle = PAPER; draw(() => g.fill()); g.strokeStyle = LINE; g.lineWidth = 3; draw(() => g.stroke()); }
        return texOf(c);
      };
      return { paper: mk(false), color: mk(true) };
    })();
    trees = [[-1.2, B / 2 + 1.0], [0.25, B / 2 + 1.0], [1.45, B / 2 + 1.05], [B / 2 + 1.0, -0.7], [B / 2 + 1.0, 0.9], [-B / 2 - 0.9, 0.2], [-B / 2 - 1.0, -1.1]].map(([x, z], i) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = i * 0.7; extra.add(g);
      const s = 0.75 + (i % 3) * 0.12;
      for (const ry of [0, Math.PI / 2]) {
        const geo = new THREE.PlaneGeometry(1 * s, 1.4 * s); geo.translate(0, 0.7 * s, 0);
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: treeTex.paper, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }));
        m.rotation.y = ry; m.castShadow = true; g.add(m);
        dress(m, new THREE.MeshStandardMaterial({ map: treeTex.color, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), 0.5);
      }
      return g;
    });
    // rooftop
    const rooftop = new THREE.Group(); rooftop.position.y = TOP; extra.add(rooftop);
    pop = [];   // [object, kind] things that scale up on the roof
    const pav = new THREE.Group(); pav.position.set(-0.78, 0, -0.78); rooftop.add(pav); pop.push(pav);
    const glassMat = () => new THREE.MeshStandardMaterial({ color: "#d6e6f7", transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide });
    for (const [w, d, x, z] of [[1.2, 0.02, 0, 0.45], [1.2, 0.02, 0, -0.45], [0.02, 0.9, 0.6, 0], [0.02, 0.9, -0.6, 0]]) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(w, 0.62, d), glassMat()); pane.position.set(x, 0.31, z); edged(pane); pav.add(pane);
    }
    const pavRoof = block(1.32, 0.05, 1.02, "#e9e5dd"); pavRoof.position.y = 0.62; pav.add(pavRoof);
    const shaft = block(0.4, 0.62, 0.4, "#b7b3ac"); shaft.position.set(-0.36, 0, -0.22); pav.add(shaft);
    const liftDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.45), new THREE.MeshStandardMaterial({ color: PAPER })); liftDoor.position.set(-0.36, 0.23, -0.019); edged(liftDoor); dress(liftDoor, new THREE.MeshStandardMaterial({ color: "#8d96a3", metalness: 0.5, roughness: 0.3 })); pav.add(liftDoor);
    for (const x of [0.1, 0.35]) { const seat = block(0.16, 0.12, 0.16, "#c96d48"); seat.position.set(x, 0, 0.15); pav.add(seat); }
    const pavTable = block(0.26, 0.2, 0.26, "#e9e4da"); pavTable.position.set(0.22, 0, -0.12); pav.add(pavTable);
    const turfS = new Surface(1.0, 1.0, { look: "turf" }); turfS.text("DOG PATCH", 0.5, 0.12, 0.07); drawers.push(turfS);
    turfG = new THREE.Group(); turfG.position.set(0.2, 0.002, -0.2); rooftop.add(turfG);
    const turf = flat(1.0, 1.0, turfS); turf.position.set(0.5, 0, -0.5); turfG.add(turf);
    const fence = new THREE.Group(); fence.position.set(0.7, 0, -0.7); rooftop.add(fence); pop.push(fence);
    for (const [w, d, x, z] of [[1.0, 0.02, 0, -0.5], [0.02, 1.0, 0.5, 0], [0.02, 1.0, -0.5, 0], [0.6, 0.02, 0.2, 0.5]]) { const f = block(w, 0.12, d, "#c9a27a"); f.position.set(x, 0, z); fence.add(f); }
    const grill = new THREE.Group(); grill.position.set(-1.05, 0, 0.55); rooftop.add(grill); pop.push(grill);
    grill.add(block(0.32, 0.22, 0.2, "#2f3540")); const lid = block(0.3, 0.06, 0.18, "#1f242c"); lid.position.y = 0.22; grill.add(lid);
    const fire = new THREE.Group(); fire.position.set(-0.15, 0, 0.35); rooftop.add(fire); pop.push(fire);
    fire.add(block(0.5, 0.14, 0.3, "#8a847b"));
    flame = new THREE.Group(); flame.position.y = 0.14; fire.add(flame);
    for (const [ry, s] of [[0, 1], [Math.PI / 2, 0.8], [0.8, 0.9]]) {
      const geo = new THREE.ConeGeometry(0.06 * s, 0.16 * s, 4, 1, true); geo.translate(0, 0.08 * s, 0);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#ff9a3c", transparent: true, opacity: 0.85 })); m.rotation.y = ry; m.position.x = (s - 0.9) * 0.4; flame.add(m);
    }
    for (const [x, z] of [[-0.45, 0.25], [0.15, 0.25]]) { const seat = block(0.14, 0.1, 0.14, "#d8d1c4"); seat.position.set(x, 0, z + 0.1); fire.add(seat); }
    const umbrellas = [[0.65, 0.85], [1.15, 0.3], [-0.6, 1.05]].map(([x, z]) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); rooftop.add(g); pop.push(g);
      const top = block(0.3, 0.03, 0.3, "#efe9de"); top.position.y = 0.2; g.add(top, block(0.03, 0.2, 0.03, "#3a3f47", { edges: false }));
      const pole = block(0.02, 0.5, 0.02, "#3a3f47", { edges: false }); g.add(pole);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.14, 8), plainPaper()); cone.position.y = 0.55; cone.castShadow = true; edged(cone); dress(cone, new THREE.MeshStandardMaterial({ color: "#1f4fd8", roughness: 0.8 }), 5); g.add(cone);
      for (const dx of [-0.22, 0.22]) { const c = block(0.1, 0.12, 0.1, "#c96d48"); c.position.x = dx; g.add(c); }
      return g;
    });
    const parapet = new THREE.Group(); rooftop.add(parapet); pop.push(parapet);
    for (const [w, d, x, z] of [[B + 0.12, 0.02, 0, B / 2 + 0.05], [B + 0.12, 0.02, 0, -B / 2 - 0.05], [0.02, B + 0.12, B / 2 + 0.05, 0], [0.02, B + 0.12, -B / 2 - 0.05, 0]]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), new THREE.MeshStandardMaterial({ color: "#cfe0f5", transparent: true, opacity: 0.35, roughness: 0.1 })); r.position.set(x, 0.1, z); edged(r); parapet.add(r);
    }
  
    // dimensions: lines and labels that draw on
    dims = new THREE.Group(); dims.visible = false; scene.add(dims);
    const dimMat = new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.55 });
    dimLines = [];
    const label = (t, pos, small = false) => {
      const d = document.createElement("div"); d.className = "dimtag" + (small ? " small" : ""); d.textContent = t; d.style.opacity = 0;
      const o = new CSS2DObject(d); o.position.copy(pos); dims.add(o); o.el = d; return o;
    };
    const dimLine = (a, b, tickDir) => {
      const pts = [a, b, a.clone().add(tickDir), a.clone().sub(tickDir), b.clone().add(tickDir), b.clone().sub(tickDir)];
      const g = new THREE.BufferGeometry().setFromPoints([pts[0], pts[1], pts[2], pts[3], pts[4], pts[5]]);
      const l = new THREE.LineSegments(g, dimMat); l.renderOrder = 9; dims.add(l); dimLines.push(l); return l;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    dimLine(V(-B / 2, 0.03, B / 2 + 0.6), V(B / 2, 0.03, B / 2 + 0.6), V(0, 0, 0.12)); const lw = label(`${(B * M).toFixed(1)} m`, V(0, 0.03, B / 2 + 0.6));
    dimLine(V(B / 2 + 0.6, 0.03, -B / 2), V(B / 2 + 0.6, 0.03, B / 2), V(0.12, 0, 0)); const ld = label(`${(B * M).toFixed(1)} m`, V(B / 2 + 0.6, 0.03, 0));
    dimLine(V(-B / 2 - 0.45, 0, B / 2 + 0.45), V(-B / 2 - 0.45, TOP, B / 2 + 0.45), V(0.1, 0, -0.1)); const lh = label(`${(TOP * M).toFixed(1)} m`, V(-B / 2 - 0.45, TOP * 0.63, B / 2 + 0.45));
    const levelLabels = [];
    for (let f = 1; f < FLOORS; f++) { const y = G + (f - 1) * H; dimLine(V(-B / 2 - 0.45, y, B / 2 + 0.45), V(-B / 2 - 0.1, y, B / 2 + 0.1), V(0, 0.001, 0)); levelLabels.push(label(`+${(y * M).toFixed(1)} m`, V(-B / 2 - 0.95, y, B / 2 + 0.95), true)); }
    dimLabels = [lw, ld, lh, ...levelLabels];
    occluders.length = 0; root.traverse((o) => { if (o.isMesh && o.parent !== extra) occluders.push(o); });
    // compile the new pieces' shaders in the background now (in parallel where the browser can), so the first frame
    // that shows them does not freeze the page while it compiles them all at once
    const ev = extra.visible, dv = dims.visible; extra.visible = true; dims.visible = true;
    renderer.compileAsync(root, camera, scene).catch(() => {});
    extra.visible = ev; dims.visible = dv;
  }

  // ---------------------------------------------------------------- timelines
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const back = (t) => { if (t <= 0) return 0; if (t >= 1) return 1; const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const lin = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  const seg = (t, a, b) => ease(lin(t, a, b));
  const T = { draw: [0.4, 3.4], corners: [3.6, 4.5], walls: [4.6, 5.8], rise: [5.9, 8.0], roof: [8.0, 8.7], end: 9.6 };
  const sketches = [S.plan, S.front, S.back, S.left, S.right, ...S.corners];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let doorsOn = false, frozen2 = null, t0 = performance.now(), frozen = null, phase = "fold", t1 = 0, texT = null, texTo = "paper", dimsT = null, dimsOn = false;
  const target = new THREE.Vector3(0, 2, 0);

  function foldPose(t) {
    const d = lin(t, T.draw[0], T.draw[1]);
    sketches.forEach((s, i) => s.draw(d * 1.15 - i * 0.015));
    flaps.forEach((f, i) => {
      const c = seg(t, T.corners[0] + i * 0.12, T.corners[1] + i * 0.12);
      f.corner.rotation.z = Math.PI * c; f.corner.position.y = 0.004 * c;
      f.pivot.rotation.x = -Math.PI / 2 * seg(t, T.walls[0] + i * 0.1, T.walls[1] + i * 0.1);
      S.backs[i].draw(lin(t, T.draw[1] - 0.4 + i * 0.1, T.corners[1] + 0.2 + i * 0.1));
      // the outside faces start drawing as soon as the corners fold, so they are nearly done when the walls stand
      f.surf.draw(lin(t, T.corners[0] + i * 0.1, T.walls[1] + 0.25 + i * 0.1));
    });
    interior.forEach((o, i) => { const r = back(lin(t, 4.9 + i * 0.07, 5.5 + i * 0.07)); o.visible = r > 0.001; o.scale.y = Math.max(0.001, r); });
    storeys.forEach(({ box, surf }, k) => {
      const r = seg(t, T.rise[0] + k * 0.3, T.rise[1] - (storeys.length - 1 - k) * 0.2);
      box.visible = r > 0.001; box.position.y = (G + k * H) * r; box.scale.y = 0.2 + 0.8 * r;
      surf.draw(lin(t, T.rise[0] + k * 0.3 + 0.2, T.rise[1] + 0.6 + k * 0.2));
    });
    const rf = seg(t, T.roof[0], T.roof[1]);
    roof.visible = rf > 0.001; roof.position.y = G + H * (FLOORS - 1) + 0.6 * (1 - rf) + 0.04;
    roofS.draw(lin(t, T.roof[0] + 0.3, T.end));
    if (phase === "fold" || phase === "idle") {
      const k = seg(t, 2.6, T.end), ang = -0.55 + 0.35 * k;
      const dist = 8.6 + 1.2 * k, h = 9.2 - 4.2 * k, ty = 0.1 + 1.9 * k;
      camera.position.set(Math.sin(ang) * dist, h, Math.cos(ang) * dist); camera.lookAt(0, ty, 0); target.set(0, ty, 0);
    }
  }

  // phase 2 keys (seconds after the button)
  const F = { panels: [0, 0.9], corners: [0.8, 1.5], ramp: [1.3, 2.2], awn: [1.6, 2.4], balc: [2.0, 3.4], trees: [2.4, 3.6], roof: [3.0, 4.6], swing: [2.6, 5.0], back: [5.3, 6.5], tex: 4.8, dims: 6.3, end: 7.2 };
  let camFrom = null;
  function furtherPose(t) {
    extra.visible = true;
    sitePanels.forEach((p, i) => { p.rotation.x = -Math.PI / 2 * (1 - seg(t, F.panels[0] + i * 0.08, F.panels[1] + i * 0.08)); });
    siteCorners.forEach((c, i) => { c.rotation.z = Math.PI * (1 - seg(t, F.corners[0] + i * 0.08, F.corners[1] + i * 0.08)); c.position.y = 0.004 * (1 - seg(t, F.corners[0], F.corners[1])); });
    const cr = back(lin(t, F.corners[1], F.corners[1] + 0.4)); curbs.scale.y = Math.max(0.001, cr); curbs.visible = cr > 0.001;
    const ang = Math.atan2(depthB, P);
    rampHinge.rotation.x = ang * seg(t, F.ramp[0], F.ramp[1]);
    // until the ramp drops, the flap lies flat in the panel's hole
    rampHinge.visible = seg(t, F.panels[0] + 0.24, F.panels[1] + 0.24) > 0.98;
    rampWalls.forEach((w, i) => { const r = seg(t, F.ramp[0] + 0.2 + i * 0.1, F.ramp[1] + 0.3 + i * 0.1); w.scale.y = Math.max(0.001, r); w.visible = r > 0.001; });
    garage.scale.y = Math.max(0.001, seg(t, F.ramp[0] + 0.4, F.ramp[1] + 0.4)); garage.position.y = -(depthB + 0.05) / 2 * garage.scale.y;
    drawers.forEach((s, i) => s.draw(lin(t, 0.3 + (i % 6) * 0.15, 2.6 + (i % 6) * 0.2)));
    awnings.forEach((g, i) => { g.rotation.x = Math.PI / 2 - (Math.PI / 2 - 0.28) * seg(t, F.awn[0] + i * 0.1, F.awn[1] + i * 0.1); g.visible = t > F.awn[0] - 0.05; });
    if (t >= F.balc[0] && !doorsOn) { doorsOn = true; setDoors(true); }
    balconies.forEach(({ g, rail }, i) => {
      const r = seg(t, F.balc[0] + i * 0.07, F.balc[0] + 0.7 + i * 0.07);
      g.rotation.x = -Math.PI / 2 * (1 - r); g.visible = t > F.balc[0] + i * 0.07 - 0.02;
      rail.scale.y = Math.max(0.001, back(lin(t, F.balc[0] + 0.6 + i * 0.07, F.balc[0] + 1.0 + i * 0.07)));
    });
    trees.forEach((g, i) => { const r = back(lin(t, F.trees[0] + i * 0.12, F.trees[0] + 0.6 + i * 0.12)); g.scale.set(1, Math.max(0.001, r), 1); g.visible = r > 0.001; });
    pop.forEach((o, i) => { const r = back(lin(t, F.roof[0] + i * 0.12, F.roof[0] + 0.5 + i * 0.12)); o.scale.y = Math.max(0.001, r); o.visible = r > 0.001; });
    const tr = seg(t, F.roof[0] + 0.3, F.roof[0] + 0.9); turfG.rotation.z = 0; turfG.scale.z = Math.max(0.001, tr); turfG.visible = tr > 0.001;
    flame.children.forEach((m, i) => { m.scale.y = 0.8 + 0.25 * Math.sin(performance.now() / 120 + i * 2); });
    if (t >= F.tex && texTo !== "textured" && phase === "further") setMode("textured");
    if (t >= F.dims && !dimsOn && phase === "further") setDims(true);
    // camera: pull back to show the site, then swing round the back to show the ramp
    if (phase === "further") {
      // then carry on round, quicker, to finish facing the front again
      const k1 = seg(t, 0, F.swing[0]), k2 = seg(t, F.swing[0], F.swing[1]), k3 = seg(t, F.back[0], F.back[1]);
      const az = camFrom.az + 0.25 * k1 + (Math.PI * 0.95) * k2 + (Math.PI * 1.05) * k3;
      const el = camFrom.el + (0.5 - camFrom.el) * k1 - 0.1 * k2 + 0.1 * k3;
      const dist = camFrom.dist + (16.5 - camFrom.dist) * k1 - 1.5 * k2 + 1.5 * k3;
      target.set(0, 1.5 + 0.2 * k1, 0);
      camera.position.set(target.x + Math.sin(az) * Math.cos(el) * dist, target.y + Math.sin(el) * dist, target.z + Math.cos(az) * Math.cos(el) * dist);
      camera.lookAt(target);
    }
  }
  function setMode(m, animate = true) {
    texTo = m; texT = animate ? performance.now() : performance.now() - 5000;
  }
  function applyMode(now) {
    if (texT === null) return;
    const k = (now - texT) / 1000;
    for (const d of dressed) {
      const due = (d.y + 1) * 0.12;   // sweep from the ground up
      const want = texTo === "textured" ? d.tex : d.paper;
      if (k >= due && d.mesh.material !== want) d.mesh.material = want;
    }
    edgeLines.forEach((l) => { l.material.opacity = texTo === "textured" ? 0.12 : 1; });
  }
  // a tag hides while the building stands between it and the camera
  const occluders = [];
  root.traverse((o) => { if (o.isMesh && o.parent !== extra) occluders.push(o); });
  const ray = new THREE.Raycaster(), wp = new THREE.Vector3();
  let occT = 0;
  function occlude(now) {
    if (!extraBuilt || !dims.visible || now - occT < 120) return; occT = now;
    for (const s of dimLabels) {
      s.getWorldPosition(wp); const d = wp.distanceTo(camera.position);
      ray.set(camera.position, wp.clone().sub(camera.position).normalize()); ray.far = d - 0.15;
      const hit = ray.intersectObjects(occluders.filter((o) => o.visible && o.parent?.visible !== false), false).length > 0;
      s.el.classList.toggle("hid", hit);
    }
  }
  function setDims(on) { buildExtra(); dimsOn = on; dimsT = performance.now(); dims.visible = true; }
  function applyDims(now) {
    if (dimsT === null) return;
    const k = Math.min(1, (now - dimsT) / 900), v = dimsOn ? k : 1 - k;
    dimLines.forEach((l, i) => { l.geometry.setDrawRange(0, Math.round(6 * Math.min(1, v * 1.4 - i * 0.05)) & ~1); });
    dimLabels.forEach((s, i) => { s.el.style.opacity = Math.min(1, Math.max(0, v * 2 - 0.6 - i * 0.05)); });
    dims.visible = v > 0;
  }

  function resetFurther() {
    if (!extraBuilt) return;
    if (doorsOn) { doorsOn = false; setDoors(false); }
    extra.visible = false; dims.visible = false; dimsOn = false; dimsT = null; texTo = "paper";
    for (const d of dressed) d.mesh.material = d.paper; edgeLines.forEach((l) => (l.material.opacity = 1)); texT = null;
  }

  function resize() {
    const w = el.clientWidth || 600, h = el.clientHeight || 500;
    renderer.setSize(w, h, false); tags.setSize(w, h); camera.aspect = w / h; camera.fov = w / h < 1 ? 40 : 30; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el); resize();
  let raf = 0, visible = true, shown = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
  const userMode = () => { controls.target.copy(target); controls.enabled = true; controls.autoRotate = !reduce; controls.update(); };

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    if (!shown && phase === "fold" && frozen === null) t0 = now;   // the fold starts on the first frame actually drawn
    if (phase === "fold") {
      const t = reduce ? T.end : frozen ?? (now - t0) / 1000;
      foldPose(Math.min(t, T.end));
      if (t >= T.end && frozen === null) { phase = "idle"; userMode(); onPhase?.("folded"); (window.requestIdleCallback || ((f) => setTimeout(f, 400)))(buildExtra, { timeout: 2500 }); }
    } else if (phase === "further") {
      const t = reduce ? F.end : frozen2 ?? (now - t1) / 1000;
      furtherPose(Math.min(t, F.end));
      if (t >= F.end && frozen2 === null) { phase = "done"; userMode(); onPhase?.("further-done"); }
    } else if (phase === "done") {
      flame.children.forEach((m, i) => { m.scale.y = 0.8 + 0.25 * Math.sin(now / 120 + i * 2); });
    }
    // the light drifts slowly across the sky, so the shadows move and the model reads deeper
    const sa = -0.62 + 0.55 * Math.sin(now / 9000);
    sun.position.set(Math.sin(sa) * 9, 11, Math.cos(sa) * 9);
    if (controls.enabled) controls.update();
    applyMode(now); applyDims(now); occlude(now);
    renderer.render(scene, camera); tags.render(scene, camera);
    if (!shown) { shown = true; onPhase?.("ready"); }
  }
  // the shaders compile in the background before the first frame (a page-long freeze otherwise, about 1.4 s on a
  // laptop): the fold starts once everything is ready to draw
  let halted = false;
  renderer.compileAsync(scene, camera).catch(() => {}).finally(() => { if (!halted) raf = requestAnimationFrame(frame); });

  return {
    replay() { controls.enabled = false; controls.autoRotate = false; resetFurther(); phase = "fold"; frozen = null; t0 = performance.now(); onPhase?.("folding"); },
    further() {
      if (phase === "fold") return;
      buildExtra();
      controls.enabled = false; controls.autoRotate = false;
      const off = camera.position.clone().sub(target), dist = off.length();
      camFrom = { az: Math.atan2(off.x, off.z), el: Math.asin(off.y / dist), dist };
      resetFurther(); foldPose(T.end); phase = "further"; frozen2 = null; t1 = performance.now(); onPhase?.("further");
    },
    setMode: (m) => setMode(m), setDims: (on) => setDims(on),
    get mode() { return texTo; }, get dims() { return dimsOn; },
    seek(t) { phase = "fold"; frozen = t; foldPose(t); },
    seekFurther(t) { if (phase !== "further") { this.further(); } frozen2 = t; },
    stop() { halted = true; cancelAnimationFrame(raf); },
  };
}
