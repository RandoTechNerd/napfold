// Small 3D pictures for the "What you get" cards. Each one turns slowly and can be dragged round.
// They only render while on screen.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const LINE = 0x1f4fd8, PAPER = 0xfbfaf6;

function mini(el, build, { dist = 9, height = 4.5, target = [0, 1, 0], ortho = 0, az = 0.85, rotate = 1.2, groundY = 0 } = {}) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(1.5, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.2; r.shadowMap.enabled = true;
  el.append(r.domElement);
  const labels = new CSS2DRenderer(); Object.assign(labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" }); el.append(labels.domElement);
  const tag = (text, obj, pos) => { const d = document.createElement("div"); d.className = "minitag"; d.textContent = text; const o = new CSS2DObject(d); o.position.set(...pos); obj.add(o); return o; };
  const scene = new THREE.Scene(), cam = ortho ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200) : new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe3ebfa, 2.3));
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-4, 8, 5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = groundY - 0.002; ground.receiveShadow = true; scene.add(ground);
  cam.position.set(Math.sin(az) * dist, height, Math.cos(az) * dist);
  const ctl = new OrbitControls(cam, r.domElement);
  Object.assign(ctl, { enableZoom: false, enablePan: false, enableDamping: true, autoRotate: true, autoRotateSpeed: rotate, minPolarAngle: 0.3, maxPolarAngle: 1.4 });
  ctl.target.set(...target);
  ctl.addEventListener("start", () => (ctl.autoRotate = false));
  ctl.addEventListener("end", () => setTimeout(() => (ctl.autoRotate = true), 2500));
  const update = build(scene, tag, r) || (() => {});
  const size = () => { const w = el.clientWidth, h = el.clientHeight; r.setSize(w, h, false); labels.setSize(w, h);
    if (ortho) { const a = w / h; cam.left = -ortho * a; cam.right = ortho * a; cam.top = ortho; cam.bottom = -ortho; } else cam.aspect = w / h;
    cam.updateProjectionMatrix(); };
  new ResizeObserver(size).observe(el); size();
  let on = false; new IntersectionObserver(([e]) => (on = e.isIntersecting)).observe(el);
  // shaders compiled in the background first, so a model scrolling into view never freezes the page
  const loop = (now) => { if (!on) return; ctl.update(); update(now / 1000); r.render(scene, cam); labels.render(scene, cam); };
  r.compileAsync(scene, cam).catch(() => {}).finally(() => r.setAnimationLoop(loop));
}

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
function box(w, h, d, c, x = 0, y = 0, z = 0, edges = false) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0);
  const m = new THREE.Mesh(g, mat(c)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: LINE })));
  return m;
}
function hipRoof(w, d, h, c) {
  const g = new THREE.BufferGeometry(), x = w / 2, z = d / 2, rx = Math.max(0, x - z);
  const v = [-x, 0, -z, x, 0, -z, x, 0, z, -x, 0, z, -rx, h, 0, rx, h, 0];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex([0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 4, 2, 4, 3, 3, 4, 0, 0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat(c, { side: THREE.DoubleSide, flatShading: true })); m.castShadow = true; return m;
}
function windowsOn(group, w, d, y, color = 0x7fa7cf) {
  for (const [face, n] of [["front", 3], ["side", 2]]) for (let i = 0; i < n; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.55), mat(color, { roughness: 0.2, metalness: 0.1 }));
    if (face === "front") p.position.set(-w / 2 + (i + 0.5) * (w / n), y, d / 2 + 0.01);
    else { p.position.set(w / 2 + 0.01, y, -d / 2 + (i + 0.5) * (d / n)); p.rotation.y = Math.PI / 2; }
    group.add(p);
  }
}

// ---------------------------------------------------------------- the detailed house (cutaway)
const ink = new THREE.LineBasicMaterial({ color: 0x1b2230, transparent: true, opacity: 0.38 });
function piece(w, h, d, c, x = 0, y = 0, z = 0, { outline = true, m } = {}) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(g, m || mat(c)); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
  if (outline) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), ink));
  return mesh;
}
/** a furnished two-storey house: brick below, timber above, one front corner cut away so both floors show, roof lifted off */
export function buildHouse(g, { roofLift = 1.75, cut = true, ground = true } = {}) {
  const W = 4.4, D = 3.4, T = 0.12, HG = 1.0, S = 0.08, H2 = 0.95, CX = 0.3, CZ = 0;
  const cream = 0xf4efe6, cap = 0x5b4636, oak = 0xd2ab7c, white = 0xffffff, wood = 0x8a6a4a;
  const y1 = HG + S, top = y1 + H2;
  if (ground) {
    g.add(piece(6.6, 0.32, 5.6, 0x8b6a4c, 0, -0.33, 0.25));
    g.add(piece(6.6, 0.02, 5.6, 0x8dbb62, 0, -0.02, 0.25, { outline: false }));
    g.add(piece(0.7, 0.025, 1.3, 0xd8d2c6, -0.7, -0.005, D / 2 + 0.7, { outline: false }));
    for (const [x, z] of [[-2.8, 2.4], [2.7, -2.2]]) { g.add(piece(0.07, 0.35, 0.07, 0x6b4a2f, x, 0, z, { outline: false })); const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), mat(0x5f9447, { flatShading: true })); c.position.set(x, 0.6, z); c.castShadow = true; g.add(c); }
  }
  const tex = (paint) => { const c = document.createElement("canvas"); c.width = c.height = 128; paint(c.getContext("2d")); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const brickTex = tex((x2) => { x2.fillStyle = "#e9e3d8"; x2.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 8; r++) for (let k = -1; k < 5; k++) { x2.fillStyle = ["#b0573f", "#a44e38", "#b9654b", "#9c4a35"][(r * 3 + k * 7 + 16) % 4]; x2.fillRect(k * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14); } });
  const timberTex = tex((x2) => { for (let k = 0; k < 16; k++) { x2.fillStyle = ["#a57a52", "#9a6f48", "#b0855b"][k % 3]; x2.fillRect(k * 8, 0, 8, 128); x2.fillStyle = "rgba(60,40,25,.35)"; x2.fillRect(k * 8 + 7, 0, 1, 128); } });
  const skin = (t0, rx, ry) => { const t = t0.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return mat(0xffffff, { map: t, roughness: 0.9 }); };
  // a wall from y0 up h, its outside face (box face index: +x 0, -x 1, +z 4, -z 5) clad, a dark cap where it is cut
  const wall = (w, d, x, z, y0, h, out = null, t0 = brickTex) => {
    const m = piece(w, h, d, cream, x, y0, z);
    if (out !== null) { const ms = Array.from({ length: 6 }, () => mat(cream)); ms[out] = skin(t0, Math.max(w, d) * 1.6, h * 2.2); m.material = ms; }
    g.add(m); g.add(piece(w, 0.025, d, cap, x, y0 + h, z, { outline: false }));
  };
  const glass = mat(0xa9c8e6, { roughness: 0.08, metalness: 0.2 });
  const win = (w, h, x, y, z, ry) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass); p.position.set(x, y, z); p.rotation.y = ry; g.add(p);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.08, h + 0.08), mat(0xf5f5f2)); f.position.copy(p.position); f.rotation.y = ry; f.translateZ(-0.003); g.add(f); };
  const o = 0.066, low = 0.3;
  // ---- ground floor: brick
  g.add(piece(W, 0.04, D, oak, 0, 0, 0, { outline: false }));
  wall(W, T, 0, -D / 2, 0.04, HG - 0.04, 5); wall(T, D, -W / 2, 0, 0.04, HG - 0.04, 1);
  wall(T, D / 2, W / 2, -D / 4, 0.04, HG - 0.04, 0);
  wall(T, D / 2, W / 2, D / 4, 0.04, cut ? low : HG - 0.04, 0);
  wall(1.2, T, -1.6, D / 2, 0.04, HG - 0.04, 4); wall(0.7, T, -0.05, D / 2, 0.04, HG - 0.04, 4);
  g.add(piece(0.6, HG - 0.8, T, cream, -0.7, 0.8, D / 2)); const door = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.74), mat(0x3d4a5c, { roughness: 0.5 })); door.position.set(-0.7, 0.41, D / 2 - 0.01); g.add(door);
  wall(W / 2 - CX, T, (CX + W / 2) / 2, D / 2, 0.04, cut ? low : HG - 0.04, 4);
  win(0.7, 0.48, -1.6, 0.56, D / 2 + o, 0); win(0.7, 0.48, -W / 2 - o, 0.56, 0.7, -Math.PI / 2); win(0.7, 0.48, -W / 2 - o, 0.56, -0.9, -Math.PI / 2);
  win(0.9, 0.48, 1.2, 0.56, -D / 2 - o, Math.PI); win(0.6, 0.48, W / 2 + o, 0.56, -0.9, Math.PI / 2);
  if (!cut) { win(0.9, 0.48, 1.25, 0.56, D / 2 + o, 0); win(0.6, 0.48, W / 2 + o, 0.56, 0.9, Math.PI / 2); }
  // kitchen and dining in the cut corner, a stair rising to the floor above
  g.add(piece(0.32, 0.36, 1.3, white, W / 2 - 0.23, 0.04, 0.85)); g.add(piece(0.34, 0.03, 1.32, 0x8d9097, W / 2 - 0.23, 0.4, 0.85, { outline: false }));
  g.add(piece(0.34, 0.82, 0.34, 0xe6e8eb, W / 2 - 0.24, 0.04, 0.12));
  g.add(piece(0.6, 0.03, 0.42, 0xc49a6c, 1.3, 0.34, 1.0)); g.add(piece(0.06, 0.3, 0.06, 0x3b3f47, 1.3, 0.04, 1.0, { outline: false }));
  for (const [x, z] of [[1.15, 0.65], [1.45, 0.65], [1.15, 1.35], [1.45, 1.35]]) g.add(piece(0.16, 0.2, 0.16, 0xe8e2d6, x, 0.04, z));
  g.add(piece(0.5, 0.01, 0.8, 0xb9c4d6, 1.3, 0.045, 1.0, { outline: false }));
  for (let k = 0; k < 9; k++) g.add(piece(0.44, 0.107 * (k + 1), 0.17, oak, CX + 0.28, 0.04, 1.45 - k * 0.17));
  g.add(piece(0.14, 0.16, 0.14, white, 2.0, 0.04, 1.55)); { const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), mat(0x5f9447, { flatShading: true })); leaf.position.set(2.0, 0.33, 1.55); g.add(leaf); }
  g.add(piece(1.2, 0.26, 0.38, 0x5a6f8c, -1.4, 0.04, 1.2)); g.add(piece(0.9, 0.22, 0.25, 0x3b3f47, -1.4, 0.04, 0.2));
  // ---- first floor slab: L shaped when the corner is cut
  const slab = (w, d, x, z) => { g.add(piece(w, S, d, 0xe9e4da, x, HG, z)); g.add(piece(w - 0.02, 0.012, d - 0.02, oak, x, HG + S, z, { outline: false })); };
  if (cut) { slab(W, D / 2, 0, -D / 4); slab(W / 2 + CX, D / 2, (CX - W / 2) / 2, D / 4); } else slab(W, D, 0, 0);
  // ---- first floor: timber cladding
  wall(W, T, 0, -D / 2, y1, H2, 5, timberTex); wall(T, D, -W / 2, 0, y1, H2, 1, timberTex); wall(T, D / 2, W / 2, -D / 4, y1, H2, 0, timberTex);
  wall(W / 2 + CX, T, (CX - W / 2) / 2, D / 2, y1, H2, 4, timberTex);
  if (!cut) { wall(W / 2 - CX, T, (CX + W / 2) / 2, D / 2, y1, H2, 4, timberTex); wall(T, D / 2, W / 2, D / 4, y1, H2, 0, timberTex); }
  const yw = y1 + 0.5;
  win(0.7, 0.5, -1.2, yw, D / 2 + o, 0); win(0.6, 0.5, -W / 2 - o, yw, 0.8, -Math.PI / 2); win(0.6, 0.5, -W / 2 - o, yw, -1.0, -Math.PI / 2);
  win(0.8, 0.5, 0.1, yw, -D / 2 - o, Math.PI); win(0.6, 0.5, W / 2 + o, yw, -1.0, Math.PI / 2);
  if (!cut) { win(0.9, 0.5, 1.25, yw, D / 2 + o, 0); win(0.6, 0.5, W / 2 + o, yw, 0.8, Math.PI / 2); }
  // partitions: bathroom back left, bedroom back right, a small room at the front
  wall(T, 1.3, -0.8, -D / 2 + 0.65, y1, H2); wall(1.4, T, -1.5, -0.4, y1, H2);
  wall(T, 1.2, 1.0, -D / 2 + 0.6, y1, H2); wall(1.7, T, -1.35, 0.25, y1, H2);
  // bedroom
  g.add(piece(0.9, 0.18, 1.1, white, 1.6, y1, -1.1)); g.add(piece(0.9, 0.05, 0.75, 0x9fb5d9, 1.6, y1 + 0.18, -0.93, { outline: false }));
  g.add(piece(0.8, 0.07, 0.22, 0xf3f3f3, 1.6, y1 + 0.18, -1.5)); g.add(piece(0.18, 0.18, 0.18, wood, 1.05 + 0.12, y1, -1.5));
  g.add(piece(0.6, 0.01, 0.4, 0xd9c7b0, 1.6, y1 + 0.005, -0.3, { outline: false }));
  // bathroom
  g.add(piece(0.95, 0.26, 0.42, white, -1.65, y1, -D / 2 + 0.3)); g.add(piece(0.32, 0.32, 0.24, white, -1.0, y1, -D / 2 + 0.2)); g.add(piece(0.2, 0.2, 0.3, white, -2.0, y1, -0.7));
  // front room: desk, chair and a single bed
  g.add(piece(0.32, 0.3, 0.8, wood, -W / 2 + 0.24, y1, 0.85)); g.add(piece(0.18, 0.22, 0.18, 0x3b3f47, -1.75, y1, 0.85));
  g.add(piece(1.0, 0.16, 0.5, white, -0.7, y1, D / 2 - 0.35)); g.add(piece(0.75, 0.04, 0.46, 0xe8b26a, -0.6, y1 + 0.16, D / 2 - 0.35, { outline: false }));
  g.add(piece(0.14, 0.16, 0.14, white, 0.1, y1, -0.3)); { const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 0), mat(0x5f9447, { flatShading: true })); leaf.position.set(0.1, y1 + 0.32, -0.3); g.add(leaf); }
  // ---- the gable roof, lifted off, slate with a skylight and a chimney, dashed guides back down
  const roof = new THREE.Group(); roof.position.set(0, top + roofLift, 0); g.add(roof);
  // the lifted roof floats straight up, level, right over the walls it came off
  const x = W / 2 + 0.2, z = D / 2 + 0.2, rh = 1.0, th = 0.08, slate = mat(0x4b5263, { roughness: 0.7 });
  const slope = (side) => {
    const geo = new THREE.BoxGeometry(2 * x, th, Math.hypot(z, rh)); const m = new THREE.Mesh(geo, slate);
    const a = Math.atan2(rh, z); m.rotation.x = -side * a; m.position.set(0, rh / 2, -side * z / 2); m.castShadow = true;
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), ink)); return m;
  };
  roof.add(slope(1), slope(-1));
  const gableGeo = new THREE.BufferGeometry(); gableGeo.setAttribute("position", new THREE.Float32BufferAttribute([-D / 2, 0, 0, D / 2, 0, 0, 0, rh * (D / 2) / z, 0], 3)); gableGeo.computeVertexNormals();
  for (const s of [-1, 1]) { const gm = new THREE.Mesh(gableGeo, mat(0xe9e3d8, { side: THREE.DoubleSide })); gm.rotation.y = Math.PI / 2; gm.position.x = s * (W / 2); roof.add(gm); }
  // skylight on the front slope: a frame with glass, sitting on the slates
  const a = Math.atan2(rh, z), sk = new THREE.Group(); sk.position.set(0.9, rh * 0.5 + th * 0.6, z * 0.5); sk.rotation.x = a; roof.add(sk);
  sk.add(piece(0.7, 0.06, 0.55, 0x2b2f36, 0, 0, 0)); const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.45), mat(0x8fb6dc, { roughness: 0.05, metalness: 0.3 })); sg.rotation.x = -Math.PI / 2; sg.position.y = 0.065; sk.add(sg);
  roof.add(piece(0.3, 0.75, 0.3, 0x9a5a44, -1.3, 0.35, -0.5)); roof.add(piece(0.36, 0.05, 0.36, 0x6e4f3a, -1.3, 1.1, -0.5));
  if (roofLift) for (const [gx, gz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]]) {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(gx, top + 0.04, gz), new THREE.Vector3(gx, top + roofLift - 0.05, gz)]), new THREE.LineDashedMaterial({ color: 0x1f4fd8, dashSize: 0.08, gapSize: 0.06 }));
    l.computeLineDistances(); g.add(l);
  }
  return { roof, top, roofLift };
}

/** the two-storey cutaway, drawn isometric like an architectural illustration */
export function houseMini(el) {
  mini(el, (scene) => {
    const g = new THREE.Group(); g.position.y = -0.9; scene.add(g);
    const { roof, top, roofLift } = buildHouse(g);
    return (t) => { roof.position.y = top + roofLift + 0.08 * Math.sin(t * 1.3); };
  }, { ortho: 4.1, dist: 20, height: 12, az: 0.72, target: [0, 1.55, 0], rotate: 0.8, groundY: -1.25 });
}

/** a titanium phone lying three-quarter on, the shared link open, and the house rising up out of the screen */
export function phoneMini(el) {
  mini(el, (scene, tag, renderer) => {
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.7;
    const phone = new THREE.Group(); scene.add(phone);
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 1, roughness: 0.32 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(2.0, 0.17, 4.1, 6, 0.3), metal); body.castShadow = true; phone.add(body);
    const bez = new THREE.Mesh(new RoundedBoxGeometry(1.93, 0.03, 4.03, 4, 0.27), new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.08, metalness: 0.3 }));
    bez.position.y = 0.075; phone.add(bez);
    for (const [zz, len] of [[-0.9, 0.5], [-0.25, 0.32], [0.2, 0.32]]) { const b = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.07, len, 2, 0.02), metal); b.position.set(-1.015, 0, zz); phone.add(b); }
    { const b = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.07, 0.7, 2, 0.02), metal); b.position.set(1.015, 0, -0.55); phone.add(b); }
    // the screen: the shared page, a soft glow where the model stands
    const ui = document.createElement("canvas"); ui.width = 512; ui.height = 1124; const u = ui.getContext("2d");
    const bg = u.createLinearGradient(0, 0, 0, 1124); bg.addColorStop(0, "#f4f7fc"); bg.addColorStop(1, "#e3ebf8"); u.fillStyle = bg; u.fillRect(0, 0, 512, 1124);
    u.strokeStyle = "rgba(31,79,216,.07)"; u.lineWidth = 2; for (let i = 0; i < 1124; i += 32) { u.beginPath(); u.moveTo(0, i); u.lineTo(512, i); u.stroke(); } for (let i = 0; i < 512; i += 32) { u.beginPath(); u.moveTo(i, 0); u.lineTo(i, 1124); u.stroke(); }
    const glow = u.createRadialGradient(256, 560, 20, 256, 560, 230); glow.addColorStop(0, "rgba(31,79,216,.30)"); glow.addColorStop(0.6, "rgba(31,79,216,.10)"); glow.addColorStop(1, "rgba(31,79,216,0)");
    u.fillStyle = glow; u.fillRect(0, 300, 512, 520);
    u.strokeStyle = "rgba(31,79,216,.45)"; u.lineWidth = 3; u.beginPath(); u.ellipse(256, 560, 190, 190, 0, 0, 7); u.stroke();
    u.fillStyle = "rgba(255,255,255,.95)"; u.beginPath(); u.roundRect(40, 74, 432, 58, 29); u.fill();
    u.fillStyle = "#1f4fd8"; u.beginPath(); u.arc(78, 103, 11, 0, 7); u.fill();
    u.fillStyle = "#5b6780"; u.font = "500 26px Segoe UI, system-ui, sans-serif"; u.fillText("napfold.com/#s=...", 102, 112);
    u.fillStyle = "#0c0e13"; u.beginPath(); u.roundRect(186, 20, 140, 36, 18); u.fill();
    u.fillStyle = "#1f4fd8"; u.beginPath(); u.roundRect(126, 950, 260, 76, 38); u.fill();
    u.fillStyle = "#ffffff"; u.font = "600 32px Segoe UI, system-ui, sans-serif"; u.textAlign = "center"; u.fillText("View on site", 256, 1000);
    const uiTex = new THREE.CanvasTexture(ui); uiTex.colorSpace = THREE.SRGBColorSpace; uiTex.anisotropy = 8;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 3.9), new THREE.MeshBasicMaterial({ map: uiTex, toneMapped: false }));
    screen.rotation.x = -Math.PI / 2; screen.position.y = 0.092; phone.add(screen);
    // the house stands on the screen and grows up out of it
    const rise = new THREE.Group(); rise.position.set(0, 0.095, -0.05); phone.add(rise);
    const hs = new THREE.Group(); rise.add(hs); buildHouse(hs, { roofLift: 0, cut: false, ground: false });
    const s = 0.27; rise.scale.setScalar(s); const TILT = 0.6; rise.rotation.x = -0.12; // phone leans back; the house stands near square to the screen so none of it pokes out the back
    phone.rotation.order = "YXZ"; phone.rotation.set(TILT, -0.55, 0); phone.position.set(0, 1.5, 0);
    let t0 = null;
    return (t) => {
      if (t0 === null) t0 = t;
      const p = Math.min(1, (t - t0) / 1.8), e = 1 - Math.pow(1 - p, 3);
      rise.scale.set(s, s * Math.max(0.02, e), s); rise.position.y = 0.12 + (0.06 + 0.03 * Math.sin(t * 1.4)) * e;
      hs.rotation.y = 0.5 + t * 0.3;
      if (!el.matches(":active")) phone.rotation.y = -0.55 + 0.12 * Math.sin(t * 0.45);
    };
  }, { dist: 10.2, height: 4.2, az: 0.1, target: [0.1, 1.5, 0], rotate: 0 });
}

/** two storeys pulled apart: walls, a stair, and the hole it cuts in the floor above */
export function storeysMini(el) {
  mini(el, (scene, tag) => {
    const lv = [];
    for (let i = 0; i < 2; i++) {
      const L = new THREE.Group(); scene.add(L); lv.push(L);
      L.add(piece(3.6, 0.1, 2.6, 0xffffff, 0, 0, 0, true));
      const h = 0.75;
      for (const [w, d, x, z] of [[3.6, 0.08, 0, -1.26], [0.08, 2.6, -1.76, 0], [0.08, 2.6, 1.76, 0], [1.4, 0.08, -1.06, 1.26], [1.4, 0.08, 1.06, 1.26], [0.08, 1.3, -0.3, -0.6], [1.6, 0.08, 0.95, 0], [0.08, 0.9, 0.6, 0.8]]) L.add(piece(w, h, d, 0xffffff, x, 0.1, z, true));
      if (i === 0) { const st = new THREE.Group(); st.position.set(-1.25, 0.1, 0.15); for (let k = 0; k < 6; k++) st.add(piece(0.7, 0.12 * (k + 1), 0.16, 0xf2f4f8, 0, 0, -k * 0.16, true)); L.add(st); }
      else { const hole = piece(0.75, 0.02, 1.0, 0x9aa3b2, -1.25, 0.1, -0.2); hole.material.transparent = true; hole.material.opacity = 0.25; L.add(hole); }
      tag(i ? "Level 1" : "Ground floor", L, [3.1, 0.45, 1.4]);
    }
    return (t) => { const gap = 1.95 + 0.2 * Math.sin(t * 1.2); lv[1].position.y = gap; };
  }, { dist: 11.5, height: 6.5, target: [0.6, 1.3, 0] });
}

/** the napkin building from the top of the page: shopfront, three office floors, balconies, awnings, rooftop */
export function buildTower(g) {
  const W = 2.2, D = 2.2, G = 0.95, H = 0.72, stone = 0xe9e3d8, dark = 0x2f3540;
  const glass = mat(0x8fb3d6, { roughness: 0.12, metalness: 0.15 });
  g.add(piece(4.4, 0.04, 4.4, 0xc9c6c0, 0, -0.04, 0, { outline: false }));                // paving
  g.add(piece(4.4, 0.05, 0.06, 0xdedad3, 0, 0, 2.17, { outline: false }));
  for (const [x, z] of [[-1.6, 1.6], [1.6, 1.6], [1.7, -1.2]]) { g.add(piece(0.06, 0.35, 0.06, 0x6b4a2f, x, 0, z, { outline: false })); const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), mat(0x5f9447, { flatShading: true })); c.position.set(x, 0.55, z); c.castShadow = true; g.add(c); }
  // ground floor: dark shopfront frame, big glass, a door, awnings with the name
  g.add(piece(W, G, D, dark));
  for (const [x, w] of [[-0.68, 0.7], [0.68, 0.7]]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.55), glass); p.position.set(x, 0.38, D / 2 + 0.005); g.add(p); }
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.6), mat(0x5c6470)); door.position.set(0, 0.32, D / 2 + 0.006); g.add(door);
  for (const s2 of [-1, 1]) for (let i = 0; i < 2; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.5), glass); p.position.set(W / 2 + 0.005, 0.4, -0.5 + i * 1.0); p.rotation.y = Math.PI / 2; g.add(p); }
  for (const x of [-0.68, 0, 0.68]) { const a = piece(x ? 0.68 : 0.42, 0.03, 0.3, 0xaeb4bc, x, 0.74, D / 2 + 0.14, { m: mat(0xaeb4bc, { metalness: 0.5, roughness: 0.35 }) }); a.rotation.x = 0.28; g.add(a); }
  // three office floors: stone bands, window ribbons, slab edges, balconies with glass rails
  for (let f = 0; f < 3; f++) {
    const y = G + f * H;
    g.add(piece(W + 0.08, 0.05, D + 0.08, 0xf2efe9, 0, y, 0));
    g.add(piece(W, H - 0.05, D, stone, 0, y + 0.05, 0));
    for (const [ry, px, pz] of [[0, 0, D / 2 + 0.005], [Math.PI / 2, W / 2 + 0.005, 0], [Math.PI, 0, -D / 2 - 0.005], [-Math.PI / 2, -W / 2 - 0.005, 0]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, H * 0.55), glass); p.position.set(px, y + 0.05 + H * 0.45, pz); p.rotation.y = ry; g.add(p);
      for (let k = 1; k < 5; k++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.025, H * 0.55), mat(dark)); m.position.copy(p.position); m.rotation.y = ry; const off = -((W - 0.2) / 2) + k * (W - 0.2) / 5; if (ry === 0) m.position.x += off; else if (ry === Math.PI) m.position.x -= off; else m.position.z += ry > 0 ? -off : off; m.position.addScaledVector(new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)), 0.002); g.add(m); }
    }
    for (const x of [-0.55, 0.55]) {
      g.add(piece(0.65, 0.035, 0.32, 0xb98a5c, x, y + 0.05, D / 2 + 0.16));
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.01), mat(0xcfe0f5, { transparent: true, opacity: 0.4 })); rail.position.set(x, y + 0.165, D / 2 + 0.32); g.add(rail);
    }
  }
  // roof: slab, glass pavilion, umbrellas, a patch of grass
  const top = G + 3 * H;
  g.add(piece(W + 0.1, 0.06, D + 0.1, 0xb4b8be, 0, top, 0));
  const pav = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.42, 0.62), mat(0xd6e6f7, { transparent: true, opacity: 0.45, roughness: 0.05 })); pav.position.set(-0.55, top + 0.27, -0.55); pav.add(new THREE.LineSegments(new THREE.EdgesGeometry(pav.geometry), ink)); g.add(pav);
  g.add(piece(0.9, 0.03, 0.66, 0xe9e5dd, -0.55, top + 0.48, -0.55));
  g.add(piece(0.7, 0.02, 0.7, 0x6fae4f, 0.55, top + 0.06, -0.5, { outline: false }));
  for (const [x, z] of [[0.5, 0.6], [-0.3, 0.6]]) { g.add(piece(0.02, 0.32, 0.02, 0x3a3f47, x, top + 0.06, z, { outline: false })); const u = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.1, 8), mat(0x1f4fd8)); u.position.set(x, top + 0.42, z); u.castShadow = true; g.add(u); g.add(piece(0.2, 0.12, 0.2, 0xe9e4da, x, top + 0.06, z)); }
  return top;
}

/** a camera flying a keyframed path round the napkin building: what the Blender export is good for */
export function blenderMini(el) {
  mini(el, (scene) => {
    const b = new THREE.Group(); scene.add(b); buildTower(b);
    const R = 3.4, pts = [];
    for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * R, 1.9 + 0.7 * Math.sin(a * 2), Math.sin(a) * R)); }
    const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: LINE, dashSize: 0.15, gapSize: 0.1 }));
    path.computeLineDistances(); scene.add(path);
    for (let i = 0; i < 96; i += 24) { const k = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), mat(0xf2a33a, { emissive: 0x7a4a00 })); k.position.copy(pts[i]); scene.add(k); }
    const camG = new THREE.Group(); scene.add(camG);
    const body = piece(0.34, 0.24, 0.26, 0x0b1d3f); body.position.y = -0.12; camG.add(body);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 16), mat(0x1b2230)); lens.rotation.x = Math.PI / 2; lens.position.z = 0.18; camG.add(lens);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 4, 1, true), new THREE.MeshBasicMaterial({ color: LINE, wireframe: true, transparent: true, opacity: 0.6 }));
    cone.rotation.x = -Math.PI / 2; cone.position.z = 0.55; camG.add(cone);
    return (t) => {
      const a = (t * 0.3) % (Math.PI * 2);
      camG.position.set(Math.cos(a) * R, 1.9 + 0.7 * Math.sin(a * 2), Math.sin(a) * R);
      camG.lookAt(0, 1.5, 0);
    };
  }, { ortho: 3.3, dist: 20, height: 12, az: 0.8, target: [0, 1.6, 0], rotate: 0.6, groundY: -0.06 });
}
