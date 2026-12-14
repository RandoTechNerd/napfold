// Live 3D view of the scene parts: real sun + sky light, soft shadows, PBR materials. Also the two ways out:
// a high-res PNG snapshot and a GLB for Blender (named objects and materials, metres, Blender imports it Z-up).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
// ?look=classic shows the plain look of before (no ambient occlusion), to compare
// the inverse of three.js's ACES filmic curve (found by iteration): the linear colour that the curve turns into c
function preToneMapped(c, exposure = 1) {
  const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
  const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
  const mul = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const fit = (v) => v.map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081));
  const f = (L) => mul(OUT, fit(mul(IN, L.map((x) => (x * exposure) / 0.6)))).map((x) => Math.min(1, Math.max(0, x)));
  const T = [c.r, c.g, c.b]; let L = [...T];
  for (let i = 0; i < 400; i++) { const y = f(L); L = L.map((x, k) => Math.max(0, x + (T[k] - y[k]) * 0.8)); }
  return new THREE.Color(L[0], L[1], L[2]);
}
export const CLASSIC = typeof location !== "undefined" && new URLSearchParams(location.search).get("look") === "classic";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { fillHouse } from "./meshes.js";
import { dressHouse, grassMaterial, pavedMaterial, leafTexture } from "./textures.js";
import { buildGarden } from "./garden.js";
import { heightFn } from "./terrain.js";

export function createViewer(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  // shadows: the new look filters them wider (soft edges a few centimetres across, like real sunlight's penumbra)
  renderer.shadowMap.type = CLASSIC ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#cfdbe6");
  // with ambient occlusion the picture is tone-mapped at the end, sky colour included (a plain render leaves the sky
  // as it is): give the sky the colour that comes out of the ACES curve as the same pale blue
  if (!CLASSIC) {
    scene.background = preToneMapped(scene.background, renderer.toneMappingExposure);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  // what glass and shiny surfaces reflect, and the soft fill light from all round: an outdoor sky (blue overhead, a pale
  // horizon, green-grey ground) rather than the studio room of the classic look
  const skyEnv = () => {
    const sc = new THREE.Scene();
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.36, 0.53, 0.8), hor = vec3(0.9, 0.92, 0.94), gnd = vec3(0.34, 0.36, 0.3);"
        + " vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, gnd, pow(-h, 0.35)); gl_FragColor = vec4(c * 1.4, 1.0); }" })));
    return pmrem.fromScene(sc, 0.02).texture;
  };
  // the soft fill light stays the neutral studio room (the sky as fill light dimmed and cooled every colour); the sky
  // is only what glass reflects (dressHouse gives the window glass this map)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = CLASSIC ? 0.45 : 0.32;
  const SKY_ENV = CLASSIC ? null : skyEnv();

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  // ambient occlusion: the soft darkening where surfaces meet (under balconies and awnings, in window reveals, where
  // walls meet the ground), worked out from the scene's own depth every frame. Antialiased (4 samples) like the plain view.
  let composer = null, gtao = null;
  if (!CLASSIC && renderer.capabilities.isWebGL2) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(800, 600, { samples: 4, type: THREE.HalfFloatType }));
    composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, 800, 600);
    gtao.output = GTAOPass.OUTPUT.Default; gtao.blendIntensity = 1;
    gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1, scale: 1.4, samples: 16 });
    gtao.updatePdMaterial({ lumaPhi: 40, depthPhi: 3, normalPhi: 4, radius: 8, rings: 3, samples: 24 });
    // glass, glass railings and the grime streaks are see-through: left out of the occlusion's depth, or the panes
    // shaded as if solid and showed milky white
    gtao._overrideVisibility = function () {
      const cache = this._visibilityCache;
      this.scene.traverse((o) => { if (!o.visible) return;
        const m = o.material, clear = m && (Array.isArray(m) ? m.some((x) => x.transparent) : m.transparent);
        if (o.isPoints || o.isLine || o.isLine2 || o.isSprite || (o.isMesh && clear)) { o.visible = false; cache.push(o); } });
    };
    composer.addPass(gtao); composer.addPass(new OutputPass());
  }
  const draw = () => { if (composer) composer.render(); else renderer.render(scene, camera); };
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  // the near and far planes follow the view: a fixed 0.1 to 500 m leaves too little depth precision at 30 m on many
  // laptop and phone GPUs, and faces a few cm apart (a roof edge over a wall, a sill on a slab) flicker through each other
  let groundFar = 0;   // how far the wide map ground reaches, so the far plane takes it in
  const fitDepth = () => {
    const d = camera.position.distanceTo(controls.target);
    const near = Math.min(4, Math.max(0.1, d * 0.04)), far = d + Math.max(220, groundFar);
    if (Math.abs(camera.near - near) > 1e-3 || Math.abs(camera.far - far) > 0.5) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
  };

  // less fill in the new look, so the shaded sides read clearly darker and a touch cooler than the sunlit ones
  const hemi = new THREE.HemisphereLight(CLASSIC ? "#dfeeff" : "#cfe0f5", "#6b6a5a", CLASSIC ? 0.6 : 0.4);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff3e0", 3.0);
  sun.castShadow = true;
  // phones and small-memory devices: a quarter of the shadow map (the big one costs 64 MB of GPU memory)
  const LITE = (typeof matchMedia === "function" && matchMedia("(pointer:coarse)").matches) || (navigator.deviceMemory || 8) <= 4;
  sun.shadow.mapSize.set(LITE ? 2048 : 4096, LITE ? 2048 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  if (!CLASSIC) { sun.shadow.radius = 4; sun.shadow.blurSamples = 16; }
  scene.add(sun, sun.target);

  const lawnMat = grassMaterial(60, !CLASSIC);
  let PAVED = null, pavedSite = false;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), lawnMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.251;
  ground.receiveShadow = true;
  ground.name = "Ground";
  scene.add(ground);
  // zoomed right out, the site is a little world: the lawn sits on a rounded dome of earth and rock, so the edge of
  // the ground reads as made on purpose rather than a disc in empty sky. Built in the ground's own flat coordinates
  // (x, y across, z up) as its child; its top rim follows a sloping site's edge. Under the ground, so unseen from above.
  let lastM = null, globe = null;
  function makeGlobe(R, H) {
    if (globe) { ground.remove(globe); globe.geometry.dispose(); globe.material.dispose(); }
    const A = 96, K = 18, depth = R * 0.42, pos = [], col = [], idx = [], rnd = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
    for (let k = 0; k <= K; k++) {
      const t = (k / K) * (Math.PI / 2), rr = R * Math.cos(t);
      for (let a = 0; a <= A; a++) {
        const ang = (a / A) * Math.PI * 2, x = rr * Math.cos(ang), y = rr * Math.sin(ang);
        const top = H ? H(R * Math.cos(ang), R * Math.sin(ang)) : 0;
        // a lip of turf, then soil, then rock further down, with a little speckle
        pos.push(x, y, top * (1 - k / K) - 0.02 - depth * Math.sin(t) - (k ? 0.6 : 0));
        const f = k / K, n = (rnd(k * 131 + a) - 0.5) * 0.08;
        const c = k === 0 ? [0.2, 0.3, 0.12] : f < 0.3 ? [0.24 + n, 0.15 + n, 0.09 + n] : [0.3 + n - f * 0.1, 0.27 + n - f * 0.1, 0.24 + n - f * 0.08];
        col.push(...c);
      }
    }
    for (let k = 0; k < K; k++) for (let a = 0; a < A; a++) { const i = k * (A + 1) + a, j = i + A + 1; idx.push(i, j, i + 1, i + 1, j, j + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    globe = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, emissive: new THREE.Color("#1c1712"), emissiveIntensity: 0.4 }));
    globe.name = "Ground_globe"; ground.add(globe);
  }

  // the house lives in a z-up group turned to three's y-up world
  const house = new THREE.Group();
  house.name = "House";
  house.rotation.x = -Math.PI / 2;
  scene.add(house);

  let center = new THREE.Vector3(), radius = 10, siteRadius = 10, framed = false;
  // custom props (src/props3d.js buildProps): kept across rebuilds, inside the house so the GLB export carries them
  let props = null;
  function setProps(group) {
    if (props) { house.remove(props); props.traverse((o) => { if (o.name.endsWith("_missing")) { o.geometry?.dispose?.(); o.material?.dispose?.(); } }); }
    props = group; if (props) house.add(props);
  }

  function show(parts, look = {}) {
    if (!drag) showSel(null);
    house.clear();
    fillHouse(house, parts);
    if (props) house.add(props);
    if (look.textures !== false) dressHouse(house, { ...look, skyEnv: SKY_ENV });
    cutCorners(look.chamfer || []);
    const box = new THREE.Box3().setFromObject(house);
    // the camera frames the building itself, not the neighbours round it (a city block can be 150 m across)
    const own = new THREE.Box3();
    house.traverse((o) => { if (!o.isMesh) return; let p = o, nb = false; while (p && p !== house) { if (/^(Neighbour_|Map_)/.test(p.name)) nb = true; p = p.parent; } if (!nb) own.expandByObject(o); });
    const fb = own.isEmpty() ? box : own;
    // the camera turns round the building itself: its walls, floors and roof (not the paving, trees, garden or street
    // round it, which pulled the middle off to one side), and follows it to a new plan or a changed building
    const core = new THREE.Box3();
    for (const o of house.children) if (o.isMesh && /^(Walls|Roof$|Slab$|Floor)/.test(o.name)) core.expandByObject(o);
    const was = center.clone();
    center = (core.isEmpty() ? fb : core).getCenter(new THREE.Vector3());
    radius = fb.getSize(new THREE.Vector3()).length() / 2;
    if (framed && !walk && was.distanceTo(center) > 0.5) { const dv = center.clone().sub(controls.target); controls.target.add(dv); camera.position.add(dv); controls.update(); }
    // the sun's shadows still cover everything, neighbours included
    const all = siteRadius = box.getSize(new THREE.Vector3()).length() / 2;
    const sh = sun.shadow.camera;
    sh.left = sh.bottom = -all * 1.4; sh.right = sh.top = all * 1.4; sh.near = 0.5; sh.far = all * 8;
    sh.updateProjectionMatrix();
    if (!framed) { frame(); framed = true; }
    setSun(lastSun);
    // a real site's neighbours can stand further out than the picture background: move the background out past them
    const f = backdropFit();
    if (backdropURL && (Math.abs(f.R - backdropR) > 1 || f.c.distanceTo(backdropC) > 1)) setBackdrop(backdropURL);
    if (walk) walk.solids = solids();
    hideDrawn();
  }

  // floating room names (shown when the roof is off): a canvas label per room, always facing the camera
  const labels = new THREE.Group();
  labels.name = "Labels";
  house.parent.add(labels);
  function setLabels(list = []) {
    for (const s of labels.children) { s.material.map.dispose(); s.material.dispose(); }
    labels.clear();
    for (const l of list) {
      const c = document.createElement("canvas"), g = c.getContext("2d"), px = 2;
      g.font = `600 ${15 * px}px "Segoe UI", system-ui, sans-serif`;
      const w1 = g.measureText(l.text).width;
      g.font = `${12 * px}px "Segoe UI", system-ui, sans-serif`;
      const w2 = l.sub ? g.measureText(l.sub).width : 0;
      c.width = Math.ceil(Math.max(w1, w2) + 22 * px); c.height = (l.sub ? 44 : 28) * px;
      g.fillStyle = "rgba(13,17,23,0.82)";
      g.beginPath(); g.roundRect(0, 0, c.width, c.height, 7 * px); g.fill();
      g.fillStyle = "#e6edf3"; g.textAlign = "center"; g.textBaseline = "top";
      g.font = `600 ${15 * px}px "Segoe UI", system-ui, sans-serif`; g.fillText(l.text, c.width / 2, 6 * px);
      if (l.sub) { g.fillStyle = "#9aa4b2"; g.font = `${12 * px}px "Segoe UI", system-ui, sans-serif`; g.fillText(l.sub, c.width / 2, 25 * px); }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.renderOrder = 10;
      const h = 0.34 * (l.sub ? 1.5 : 1), wS = h * (c.width / c.height);
      sp.scale.set(wS, h, 1);
      sp.position.set(l.x, l.z, -l.y);   // plan (x, y, z up) -> three (x, z, -y)
      labels.add(sp);
    }
  }

  function frame(dir = [1, 0.9, 1.25]) {
    // fit the house in the narrower of the two directions: a tall phone screen needs the camera further back
    const narrow = Math.min(1, camera.aspect || 1);
    const d = new THREE.Vector3(...dir).normalize().multiplyScalar(radius * 2.6 / Math.max(0.45, narrow ** 0.8));
    camera.position.copy(center).add(d);
    controls.target.copy(center);
    controls.update();
  }

  // the new look opens mid-afternoon: sun from the front right, so the usual three-quarter view sees a lit front, a
  // shaded side and the building's long shadow across the lawn (the classic morning sun sat behind the camera)
  let lastSun = CLASSIC ? 0.35 : 0.63;
  // t in 0..1 runs the sun from morning (east) over the south to evening (west)
  function setSun(t = lastSun) {
    lastSun = t;
    // the new look keeps the sun lower (about 40 degrees at most, like a photographer's morning or afternoon light), so
    // shadows fall long and the building reads deep; the classic look climbs to 60
    const az = (-0.5 + t) * Math.PI * 1.2, el = Math.max(0.12, Math.sin(t * Math.PI) * (CLASSIC ? 1.05 : 0.7));
    const dist = Math.max(radius, siteRadius) * 4;
    sun.position.set(center.x + Math.sin(az) * Math.cos(el) * dist, center.y + Math.sin(el) * dist, center.z + Math.cos(az) * Math.cos(el) * dist);
    sun.target.position.copy(center);
    const warm = 1 - Math.sin(t * Math.PI);
    sun.color.setHSL(0.09, 0.55 * warm + 0.15, 0.62 + 0.2 * (1 - warm));
    sun.intensity = (CLASSIC ? 1.6 : 2.2) + (CLASSIC ? 1.8 : 2.0) * Math.sin(t * Math.PI);
  }

  function resize() {
    const w = el.clientWidth || 800, h = el.clientHeight || 600;
    renderer.setSize(w, h);
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el);
  resize();
  let garden = null;
  const clock = new THREE.Clock();
  function setGarden(M) {
    if (garden) { scene.remove(garden); garden.traverse((o) => { o.geometry?.dispose?.(); }); }
    garden = M ? buildGarden(M, { leafTexture }) : null;
    // a city site is paved to the edge; everywhere else, lawn
    // (a city site is also paved further out, 125 m, so the map's streets never run off the edge of the ground)
    lastM = M;
    // the lot: 60 m of lawn inside a picture background; with none, a wider 100 m (there is no picture to meet), so
    // the edge is further off; a city site is paved out to 125 m
    const paved = pavedSite = !!M?.plan.extras?.site?.paved, GR = paved ? 125 : backdropURL ? 60 : 100;
    const lr = lawnMat.map && (lawnMat.userData.rep ??= lawnMat.map.repeat.clone());
    if (lr) for (const t of [lawnMat.map, lawnMat.bumpMap]) t?.repeat.copy(lr).multiplyScalar(GR / 60);
    if (paved !== !!ground.userData.paved) { ground.material = paved ? (PAVED ??= pavedMaterial(125)) : lawnMat; ground.userData.paved = paved; }
    if (garden) scene.add(garden);
    // a ramp down to a garage needs a hole in the grass
    const holes = garden?.userData.holes || [];
    ground.geometry.dispose();
    // sloping ground (plan.extras.site.terrain): a finely ringed disc lifted to the height of the ground at each point
    const H = M ? heightFn(M) : null;
    if (H && !holes.length) {
      const g = new THREE.RingGeometry(0.01, GR, 128, 72), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, H(p.getX(i), p.getY(i)));
      g.computeVertexNormals(); ground.geometry = g;
    } else if (!holes.length) ground.geometry = new THREE.CircleGeometry(GR, 64);
    else {
      const sh = new THREE.Shape().absarc(0, 0, GR, 0, Math.PI * 2, false);
      for (const h of holes) sh.holes.push(new THREE.Path([new THREE.Vector2(h[0], h[1]), new THREE.Vector2(h[2], h[1]), new THREE.Vector2(h[2], h[3]), new THREE.Vector2(h[0], h[3])]));
      const g = new THREE.ShapeGeometry(sh, 64), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + GR) / (2 * GR), (uv.getY(i) + GR) / (2 * GR));
      ground.geometry = g;
    }
    makeGlobe(GR, H && !holes.length ? H : null);
      if (backdropURL) { const f = backdropFit(); if (Math.abs(f.R - backdropR) > 1 || f.c.distanceTo(backdropC) > 1) setBackdrop(backdropURL); }
  }
  renderer.setAnimationLoop(() => { garden?.userData.tick?.(clock.getElapsedTime()); if (walk) walkTick(); else { controls.update(); fitDepth(); } if (backdrop) backdrop.visible = Math.hypot(camera.position.x - backdropC.x, camera.position.z - backdropC.z) < backdropR * 0.95; draw(); });

  function snapshot(scale = 2) {
    const w = el.clientWidth, h = el.clientHeight;
    const pr = renderer.getPixelRatio();
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
    // a snapshot (what Gemini paints from) is the plain render: through the occlusion pass at a size other than the
    // screen's it lost the sun's shadows, and Gemini paints its own light anyway
    fitDepth(); renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    renderer.setPixelRatio(pr);
    resize();
    return url;
  }

  // a depth picture from the same camera as snapshot(): near is white, far is black, scaled to the house, for parallax.
  // opts.bare leaves out trees and grass blades (a painted picture puts its own planting elsewhere); opts.noHouse
  // leaves out the building (the ground and street behind it, for the turn view); opts.precise packs 16 bits into
  // red + green (red alone still reads as the 8-bit depth). depthSnapshot.last = { near, far, fov, w, h } of the last one.
  function depthSnapshot(scale = 1, opts = {}) {
    const box = new THREE.Box3().setFromObject(house), sphere = box.getBoundingSphere(new THREE.Sphere());
    const d = camera.position.distanceTo(sphere.center), near = Math.max(0.1, d - sphere.radius * 0.9), far = d + sphere.radius * 1.4;
    const depthMat = new THREE.ShaderMaterial({
      uniforms: { near: { value: near }, far: { value: far } },
      vertexShader: "varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: opts.precise
        ? "uniform float near; uniform float far; varying float vD; void main(){ float g = 1.0 - clamp((vD - near) / (far - near), 0.0, 1.0); float hi = floor(g * 255.0) / 255.0; gl_FragColor = vec4(hi, fract(g * 255.0), hi, 1.0); }"
        : "uniform float near; uniform float far; varying float vD; void main(){ float g = 1.0 - clamp((vD - near) / (far - near), 0.0, 1.0); gl_FragColor = vec4(vec3(g), 1.0); }",
    });
    const off = [];
    // bare: no trees or grass, and no thin rooftop clutter (umbrellas, grills, rails): a painted picture puts its own
    // somewhere slightly different, and a thin thing in the wrong place tears the picture round it
    if (opts.bare) scene.traverse((o) => { if (o.visible && /^(Tree|Grass|Roof_(umbrella|grill|firepit|planter|rail))/.test(o.name || "")) { o.visible = false; off.push(o); } });
    // the site (pavement, curb, garage ramp and its walls) is ground, not building: it stays, so the ground behind the
    // house has the ramp in it instead of a hole the picture of the ramp would be stretched over
    if (opts.noHouse && house.visible) house.traverse((o) => { if (o.isMesh && o.visible && o.userData.group !== "site") { o.visible = false; off.push(o); } });
    const bg = scene.background, env = scene.environment, fog = scene.fog, tm = renderer.toneMapping, cs = renderer.outputColorSpace;
    scene.background = new THREE.Color(0x000000); scene.environment = null; scene.fog = null; scene.overrideMaterial = depthMat;
    renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const hidden = []; scene.traverse((o) => { if ((o.isSprite || o.isPoints) && o.visible) { o.visible = false; hidden.push(o); } });
    const w = el.clientWidth, h = el.clientHeight, pr = renderer.getPixelRatio();
    renderer.setPixelRatio(scale); renderer.setSize(w, h, false); fitDepth(); renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    hidden.forEach((o) => (o.visible = true));
    scene.background = bg; scene.environment = env; scene.fog = fog; scene.overrideMaterial = null; renderer.toneMapping = tm; renderer.outputColorSpace = cs;
    renderer.setPixelRatio(pr); resize(); depthMat.dispose();
    off.forEach((o) => (o.visible = true));
    depthSnapshot.last = { near, far, fov: camera.fov, w, h };
    return url;
  }

  // withProps: false leaves the custom props out (the Blender pack sends them as their own GLBs)
  async function exportGLB({ withProps = true } = {}) {
    const exporter = new GLTFExporter(), held = !withProps && props;
    if (held) house.remove(props);
    try { return await exporter.parseAsync(house, { binary: true }); } finally { if (held) house.add(props); }
  }

  // for 3D printing: every triangle of the building (and the trees, if asked), in plan metres with z up from the
  // ground, grouped by colour. Glass, grass blades and labels never print; furniture only if asked.
  function printMesh({ trees = true, furniture = false, neighbours = false } = {}) {
    scene.updateMatrixWorld(true);
    const out = new Map(), v = new THREE.Vector3();
    const take = (m) => {
      if (!m.isMesh || m.isInstancedMesh || !m.visible) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material, name = mat?.name || "";
      if (/Glass/.test(name) || (!furniture && m.userData.group === "furniture")) return;
      // the building to be demolished never prints; the houses round it only when asked for
      if (name === "Demolish" || name === "Curtain" || /^Demolish_/.test(m.name) || (!neighbours && /^Neighbour_/.test(m.name))) return;
      const g = m.geometry, pos = g.attributes.position; if (!pos) return;
      const col = "#" + (mat?.color ? mat.color.getHexString() : "cccccc");
      if (!out.has(col)) out.set(col, []);
      const arr = out.get(col), idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count;
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, idx ? idx[i] : i).applyMatrix4(m.matrixWorld); arr.push(v.x, -v.z, v.y + 0.25); }
    };
    house.traverse(take);
    if (trees && garden) garden.traverse((o) => { if (/^Tree/.test(o.name || "")) o.traverse(take); });
    return [...out].map(([color, a]) => ({ color, tris: new Float32Array(a) }));
  }

  // ---- picking things up: a tree, or a thing on the roof (umbrella, grill, fire pit, planter, lawn, pavilion). Drag it
  // across its own level; a click selects it. The app gets onMove(info, dx, dy) in plan metres and onSelect(info|null).
  let picker = null, drag = null, sel = null, selBox = null, hoverT = 0;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ROOFITEM = /^Roof_(umbrella|grill|firepit|planter|turf|pavilion|hvac|lift|solar)_(\d+)$/;
  function infoOf(o) {
    for (let x = o; x && x !== scene; x = x.parent) {
      if (x.userData?.tree) return { kind: "tree", ...x.userData.tree, objs: [x] };
      const m = x.parent === house && ROOFITEM.exec(x.name || "");
      if (m) return { kind: "roof", type: m[1], k: +m[2], objs: house.children.filter((c) => c.name === x.name) };
    }
    return null;
  }
  function hitAt(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const targets = [...house.children.filter((c) => c.visible && c.isMesh && !c.isInstancedMesh), ...(garden ? garden.children.filter((c) => c.name === "Tree") : [])];
    const h = ray.intersectObjects(targets, true).find((x) => x.object.visible && !(x.object.material?.opacity < 0.5 && x.object.name === "Glass"));
    return h ? { hit: h, info: infoOf(h.object) } : null;
  }
  function showSel(info) {
    if (selBox) { scene.remove(selBox); selBox.geometry.dispose(); selBox = null; }
    sel = info;
    if (!info) return;
    const b = new THREE.Box3(); for (const o of info.objs) b.expandByObject(o);
    selBox = new THREE.Box3Helper(b.expandByScalar(0.08), 0x1f4fd8); selBox.material.depthTest = false; selBox.renderOrder = 20; scene.add(selBox);
  }
  const cv = renderer.domElement;
  let down = null;
  cv.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
    if (!picker || walk || e.button !== 0) return;
    const h = hitAt(e);
    if (!h?.info) return;
    e.stopImmediatePropagation(); controls.enabled = false; try { cv.setPointerCapture(e.pointerId); } catch {}
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -h.hit.point.y);
    drag = { info: h.info, plane, start: h.hit.point.clone(), moved: false, orig: h.info.objs.map((o) => o.position.clone()), dx: 0, dy: 0 };
    cv.style.cursor = "grabbing";
  }, true);
  cv.addEventListener("pointermove", (e) => {
    if (!picker) return;
    if (!drag) {
      const now = performance.now(); if (now - hoverT < 90) return; hoverT = now;
      cv.style.cursor = hitAt(e)?.info ? "grab" : ""; return;
    }
    const r = cv.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const p = ray.ray.intersectPlane(drag.plane, new THREE.Vector3()); if (!p) return;
    const dX = p.x - drag.start.x, dZ = p.z - drag.start.z;
    if (Math.hypot(dX, dZ) > 0.05) drag.moved = true;
    drag.dx = dX; drag.dy = -dZ;   // plan y runs the other way to world z
    drag.info.objs.forEach((o, i) => { if (drag.info.kind === "tree") { o.position.x = drag.orig[i].x + dX; o.position.z = drag.orig[i].z + dZ; } else { o.position.x = drag.orig[i].x + dX; o.position.y = drag.orig[i].y - dZ; } });
    if (selBox && sel === drag.info) showSel(drag.info);
  }, true);
  cv.addEventListener("pointerup", (e) => {
    const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5;
    if (drag) {
      const d = drag; drag = null; controls.enabled = true; cv.style.cursor = "grab";
      if (d.moved) { showSel(null); picker?.onMove?.(d.info, d.dx, d.dy); }
      else { showSel(d.info); picker?.onSelect?.(d.info); }
      e.stopImmediatePropagation(); return;
    }
    if (click && picker && sel) { showSel(null); picker.onSelect?.(null); }
  }, true);
  function setPicker(p) { picker = p; if (!p) { showSel(null); cv.style.cursor = ""; } }
  function select(info) { showSel(info); }

  // a picture background: the sky and treeline from one of Gemini's empty-site plates (demo/layers/back-N.jpg), a band
  // tiled four times round a cylinder on the lawn's far edge, mirrored so the joins match, fading into the sky at its
  // top. Unlit and unfogged, so it looks as it did in the photo. null takes it away.
  let backdrop = null, backdropURL = null, backdropR = 57, backdropTicket = 0;
  const backdropC = new THREE.Vector3();
  // centred on the building itself (neighbours left out), and wide enough to stand past the neighbours' far corners,
  // up to 110 m (a big block further out is cut by the picture, which reads as the far distance anyway)
  function backdropFit() {
    const own = new THREE.Box3(), all = new THREE.Box3();
    house.traverse((o) => { if (!o.isMesh) return; all.expandByObject(o); let p = o, nb = false; while (p && p !== house) { if (/^(Neighbour_|Map_)/.test(p.name)) nb = true; p = p.parent; } if (!nb) own.expandByObject(o); });
    const c = own.isEmpty() ? new THREE.Vector3() : own.getCenter(new THREE.Vector3()); c.y = 0;
    let reach = 0;
    if (!all.isEmpty()) for (const x of [all.min.x, all.max.x]) for (const z of [all.min.z, all.max.z]) reach = Math.max(reach, Math.hypot(x - c.x, z - c.z));
    // a paved city site: the picture stands beyond the paving (125 m), its own ground filling the last stretch
    if (pavedSite) return { c, R: 140 };
    return { c, R: Math.min(110, Math.max(57, Math.ceil(reach + 12))) };
  }
  async function setBackdrop(url) {
    const had = !!backdropURL;
    backdropURL = url || null;
    // the lot is wider with no picture: rebuild the ground when that changes
    if (had !== !!backdropURL && lastM !== null) setGarden(lastM);
    const f = backdropFit(); backdropR = f.R; backdropC.copy(f.c);
    if (backdrop) { scene.remove(backdrop); backdrop.geometry.dispose(); backdrop.material.map.dispose(); backdrop.material.dispose(); backdrop = null; }
    if (!url) { lawnMat.color.set("#ffffff"); return; }
    const ticket = ++backdropTicket;
    const img = new Image(); img.src = url; await img.decode();
    if (ticket !== backdropTicket) return;   // a newer background was asked for while this picture loaded
    // a bowl, not just a wall: the picture's own lawn (rows A..B, in front of its treeline) lies flat on the ground as a
    // ring from R0 out to RB and fades into our grass at its inner edge; the treeline and sky (rows 0..A) stand up at RB.
    // Rows are stretched so the canvas height follows the profile's length, which is how the lathe lays out v.
    const RB = backdropR, R0 = pavedSite ? RB - 40 : Math.min(RB - 23, 45), HB = Math.min(RB, 70) * 0.45, A = 0.42, B = 0.6, Y0 = -0.235;
    const bw = 1024, px = bw / 30, wallH = Math.round(HB * px), ringH = Math.round((RB - R0) * px), bh = wallH + ringH, cv = document.createElement("canvas");
    // four copies round the bowl, each overlapping the one before by a third of its width and faded in across that
    // overlap: the picture's right end melts into its left end. (Mirrored copies met without a seam but made every
    // tree and headland at the join into an obvious symmetric double.)
    const OV = 0.34, step = Math.round(bw * (1 - OV)), tile = document.createElement("canvas"), faded = document.createElement("canvas");
    tile.width = faded.width = bw; tile.height = faded.height = bh;
    { const t = tile.getContext("2d"); t.drawImage(img, 0, 0, img.width, img.height * A, 0, 0, bw, wallH); t.drawImage(img, 0, img.height * A, img.width, img.height * (B - A), 0, wallH, bw, ringH); }
    { const f = faded.getContext("2d"); f.drawImage(tile, 0, 0); f.globalCompositeOperation = "destination-in";
      const gr = f.createLinearGradient(0, 0, bw * OV, 0); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,1)"); f.fillStyle = gr; f.fillRect(0, 0, bw, bh); }
    cv.width = step * 4; cv.height = bh; const g = cv.getContext("2d");
    g.drawImage(tile, -step, 0);   // the last copy's end, wrapped round to under the first copy's fade
    for (let i = 0; i < 4; i++) g.drawImage(faded, step * i, 0);
    g.globalCompositeOperation = "destination-out";
    const fade = g.createLinearGradient(0, 0, 0, wallH * 0.45); fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fade; g.fillRect(0, 0, cv.width, wallH * 0.45);
    const inner = g.createLinearGradient(0, bh - ringH * 0.7, 0, bh); inner.addColorStop(0, "rgba(0,0,0,0)"); inner.addColorStop(1, "rgba(0,0,0,1)");
    g.fillStyle = inner; g.fillRect(0, bh - ringH * 0.7, cv.width, ringH * 0.7);
    g.globalCompositeOperation = "source-over";
    // the picture's grass colour (the average of the green pixels in its lawn rows): our lawn is tinted to it below,
    // and grey or pale ground on the ring is painted with it
    const grass = (() => {
      const sc = document.createElement("canvas"); sc.width = 160; sc.height = 40; const sg = sc.getContext("2d");
      sg.drawImage(img, 0, img.height * A, img.width, img.height * (B - A), 0, 0, 160, 40);
      const d = sg.getImageData(0, 0, 160, 40).data, sum = [0, 0, 0]; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] >= d[i] && d[i + 1] > d[i + 2] * 1.05) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; }
      return n > 200 ? sum.map((v) => v / n) : null;
    })();
    // the empty plate's own building slab, paths, roads, roofs and surf are grey or pale: on the ground ring they read as
    // stray concrete far out. They are painted over with the picture's grass (softly, by how little colour they have),
    // not cleared: past the edge of our lawn there is nothing under the ring, and a cleared pixel showed the sky's
    // colour as a white hole
    {
      const gr = grass || [96, 124, 70], d = g.getImageData(0, wallH, cv.width, ringH), a = d.data;
      for (let i = 0; i < a.length; i += 4) {
        const mx = Math.max(a[i], a[i + 1], a[i + 2]), mn = Math.min(a[i], a[i + 1], a[i + 2]), sat = mx ? (mx - mn) / mx : 0;
        const keep = Math.min(1, Math.max(0, (sat - 0.12) / 0.14)) * (a[i + 1] >= a[i + 2] ? 1 : 0.6);
        for (let c = 0; c < 3; c++) a[i + c] = Math.round(a[i + c] * keep + gr[c] * (1 - keep));
      }
      g.putImageData(d, 0, wallH);
    }
    // the new look tone-maps the whole frame at the end (OutputPass), so the picture is pre-compensated: each channel
    // through the inverse of that curve (a table made from greys), stored scaled down by K and scaled back up in the
    // material, as the brightest sky needs more than 1.0 going in to come out white
    let K = 1;
    if (composer) {
      const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)), srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
      const inv = Array.from({ length: 256 }, (_, i) => { const c = new THREE.Color(); c.setRGB(lin(i / 255), lin(i / 255), lin(i / 255)); return preToneMapped(c, renderer.toneMappingExposure).r; });
      K = Math.min(4, inv[250]); const lut = inv.map((x) => Math.round(255 * srgb(Math.min(1, x / K))));
      const d = g.getImageData(0, 0, cv.width, cv.height), a = d.data;
      for (let i = 0; i < a.length; i += 4) { a[i] = lut[a[i]]; a[i + 1] = lut[a[i + 1]]; a[i + 2] = lut[a[i + 2]]; }
      g.putImageData(d, 0, 0);
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // our own lawn takes the picture's grass colour, so the two meet without a seam: the average of the green pixels in
    // the picture's lawn rows against our grass texture's own average (both linear)
    {
      if (grass) {
        const pic = new THREE.Color().setRGB(grass[0] / 255, grass[1] / 255, grass[2] / 255, THREE.SRGBColorSpace), own = new THREE.Color("#6f8f4e");
        const k = (a, b) => Math.min(1.5, Math.max(0.45, a / b));
        lawnMat.color.setRGB(k(pic.r, own.r), k(pic.g, own.g), k(pic.b, own.b));
      } else lawnMat.color.set("#ffffff");
    }
    // the profile, inner ground edge first (v = 0, the canvas bottom) to the top of the wall (v = 1), evenly spaced
    // along its length; the wall stands a little below the ground so no sliver opens at the crease
    const prof = [], total = (RB - R0) + HB;
    for (let k = 0; k <= 40; k++) { const d = (k / 40) * total; prof.push(d <= RB - R0 ? new THREE.Vector2(R0 + d, Y0) : new THREE.Vector2(RB, Y0 + d - (RB - R0))); }
    backdrop = new THREE.Mesh(new THREE.LatheGeometry(prof, 128), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(K, K, K), side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    backdrop.name = "Backdrop"; backdrop.position.set(backdropC.x, 0, backdropC.z); backdrop.renderOrder = 1;
    scene.add(backdrop);
  }

  // ---- corners cut on the diagonal (plan.extras.chamfer): the square corner of the building is clipped away along
  // the cut line, on every building mesh (its own copy of the material, so the neighbours and the street that share
  // a material are untouched); the cut's own faces come from extras.js as Chamfer_* parts, left unclipped
  const NOCLIP = /^(Chamfer_|Neighbour_|Map_|Pavement|Curb|Plinth|Ramp|Lot_|Garage_door|Ground|Tree)/;
  function cutCorners(list) {
    renderer.localClippingEnabled = renderer.localClippingEnabled || list.length > 0;
    if (!list.length) return;
    house.updateMatrixWorld(true);
    const planes = list.map((ch) => {
      const o = ch.o, right = /right/.test(ch.corner), bottom = /bottom/.test(ch.corner), cx = right ? o[2] : o[0], cy = bottom ? o[1] : o[3];
      const ux = right ? -1 : 1, uy = bottom ? 1 : -1, a = ch.a || 4, b = ch.b || 4;
      // kept where ux (x - cx) / a + uy (y - cy) / b >= 1, in the house's own plan coordinates, then into the world
      const n = new THREE.Vector3(ux / a, uy / b, 0), c = -(cx * ux) / a - (cy * uy) / b - 1, l = n.length();
      return new THREE.Plane(n.divideScalar(l), c / l).applyMatrix4(house.matrixWorld);
    });
    house.traverse((m) => {
      if (!m.isMesh) return;
      for (let p = m; p && p !== house; p = p.parent) if (NOCLIP.test(p.name || "")) return;
      m.material = Array.isArray(m.material) ? m.material.map((x) => Object.assign(x.clone(), { clippingPlanes: planes })) : Object.assign(m.material.clone(), { clippingPlanes: planes });
    });
  }

  // ---- the ground as the map draws it: a picture (the street map or the aerial photo round an address, made by the
  // page) laid on the ground over rect [x0, y0, x1, y1] in plan metres, following the slope, fading out at its edge.
  // While it shows, the drawn street and path strips and the mapped lawns hide: the picture has them, better.
  let groundPic = null, groundKey = null;
  function groundLayer(url, rect, lift, order, solid) {
    const [x0, y0, x1, y1] = rect, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, N = 72, H = lastM ? heightFn(lastM) : null;
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0, N, N), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx, y = p.getY(i) + cy; p.setXYZ(i, x, y, (H ? H(x, y) : 0) + lift); }
    g.computeVertexNormals();
    const tex = new THREE.TextureLoader().load(url, () => draw()); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // the soft edge: solid out to `solid` of the way, then fading to nothing at the square's inscribed circle
    const a = document.createElement("canvas"); a.width = a.height = 256; const ag = a.getContext("2d"), rg = ag.createRadialGradient(128, 128, 128 * solid, 128, 128, 128);
    rg.addColorStop(0, "#fff"); rg.addColorStop(1, "#000"); ag.fillStyle = rg; ag.fillRect(0, 0, 256, 256);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, alphaMap: new THREE.CanvasTexture(a), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 - order, polygonOffsetUnits: -1 - order }));
    m.rotation.x = -Math.PI / 2; m.position.y = -0.251; m.receiveShadow = true; m.renderOrder = order; return m;
  }
  function hideDrawn() { house.traverse((o) => { if (/^Map_(streets|paths|green)/.test(o.name || "")) o.visible = !groundPic; }); }
  // m: { url, rect, key, far: { url, rect } }: the sharp picture close in, and a wide coarse one under it out to the
  // horizon (the water, the next hill), the close one fading into it
  function setGroundMap(m) {
    if (m && m.key === groundKey && groundPic) { hideDrawn(); return; }
    if (groundPic) { scene.remove(groundPic); groundPic.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); o.material.map?.dispose(); o.material.alphaMap?.dispose(); o.material.dispose(); }); groundPic = null; }
    groundKey = m?.key || null; groundFar = 0;
    if (!m) { hideDrawn(); return; }
    groundPic = new THREE.Group(); groundPic.name = "Ground_map";
    if (m.far) { groundPic.add(groundLayer(m.far.url, m.far.rect, 0.015, 0, 0.8)); groundFar = (m.far.rect[2] - m.far.rect[0]) / 2; }
    groundPic.add(groundLayer(m.url, m.rect, 0.025, 1, m.far ? 0.55 : 0.66));
    scene.add(groundPic); hideDrawn();
  }

  // ---- walking inside: the camera at eye height in a room. Drag to look round, W A S D or the arrow keys to walk
  // (Shift to hurry), the wheel steps forward and back, a double-click on a floor goes there (through a doorway, or
  // up the stairs to another floor). Walls, glass and furniture stop you; the floor under you is followed, so stairs
  // carry you up and down. Plan coordinates in and out: x right, y up the page, z up.
  const EYE = 1.6;
  let walk = null;
  const walkRay = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
  function solids() { const list = []; house.traverse((o) => { if (o.isMesh && o.visible && !/^(Neighbour_|Map_)/.test(o.name)) list.push(o); }); return list; }
  function floorBelow(p, up = 0.6, reach = 2.5) {
    walkRay.set(new THREE.Vector3(p.x, p.y + up, p.z), DOWN); walkRay.far = up + reach;
    const h = walkRay.intersectObjects([...walk.solids, ground], false).find((i) => i.face && i.face.normal.clone().transformDirection(i.object.matrixWorld).y > 0.6);
    return h ? h.point.y : null;
  }
  function blocked(from, dir, dist) {
    for (const lift of [0.45, 1.1, 1.55]) {
      walkRay.set(new THREE.Vector3(from.x, from.y - EYE + lift, from.z), dir); walkRay.far = dist + 0.3;
      const hit = walkRay.intersectObjects(walk.solids, false)[0];
      if (hit) { walk.hit = `${hit.object.name || hit.object.parent?.name} at ${lift}`; return true; }
    }
    return false;
  }
  function walkEnter({ x, y, z = 0, heading = 0 }, onExit) {
    if (walk) walkExit(true);
    walk = { saved: { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov }, yaw: heading, pitch: -0.05, keys: new Set(), last: performance.now(), onExit, solids: solids(), lamp: new THREE.PointLight("#fff2dc", 0.8, 10, 2) };
    controls.enabled = false; showSel(null); labels.visible = false;
    camera.fov = 68; camera.near = 0.05; camera.far = 600; camera.updateProjectionMatrix();
    const p = new THREE.Vector3(x, z, -y), f = floorBelow(p, 0.3, 1.5);
    camera.position.set(x, (f ?? z) + EYE, -y);
    walk.lamp.position.set(0, 0.2, 0); camera.add(walk.lamp); if (!camera.parent) scene.add(camera);
    const el = renderer.domElement, W = walk;
    W.down = (e) => { if (e.button !== 0) return; W.drag = [e.clientX, e.clientY]; el.setPointerCapture?.(e.pointerId); };
    W.move = (e) => { if (!W.drag) return; W.yaw -= (e.clientX - W.drag[0]) * 0.0042; W.pitch = Math.max(-1.2, Math.min(1.2, W.pitch - (e.clientY - W.drag[1]) * 0.0042)); W.drag = [e.clientX, e.clientY]; };
    W.up = () => { W.drag = null; };
    W.wheel = (e) => { e.preventDefault(); step(e.deltaY < 0 ? 0.6 : -0.6, 0); };
    W.dbl = (e) => {
      const r = el.getBoundingClientRect(); walkRay.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera); walkRay.far = 60;
      const h = walkRay.intersectObjects(W.solids, false)[0]; if (!h) return;
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      // a floor: stand on it; a wall: stop half a metre short of it, on the floor there
      const to = n.y > 0.6 ? h.point.clone() : h.point.clone().add(new THREE.Vector3(n.x, 0, n.z).normalize().multiplyScalar(0.5));
      const fy = n.y > 0.6 ? h.point.y : floorBelow(new THREE.Vector3(to.x, camera.position.y - EYE, to.z), 0.6, 2);
      W.glide = { from: camera.position.clone(), to: new THREE.Vector3(to.x, (fy ?? camera.position.y - EYE) + EYE, to.z), t: 0 };
    };
    W.key = (e) => { if (/input|select|textarea/i.test(document.activeElement?.tagName || "")) return; const k = e.key.toLowerCase(); if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) { e.type === "keydown" ? W.keys.add(k) : W.keys.delete(k); if (k.startsWith("arrow")) e.preventDefault(); } if (e.type === "keydown" && k === "escape") walkExit(); };
    el.addEventListener("pointerdown", W.down); el.addEventListener("pointermove", W.move); el.addEventListener("pointerup", W.up); el.addEventListener("wheel", W.wheel, { passive: false }); el.addEventListener("dblclick", W.dbl);
    addEventListener("keydown", W.key); addEventListener("keyup", W.key);
    walkLook();
  }
  function walkLook() { const W = walk, d = new THREE.Vector3(Math.sin(W.yaw) * Math.cos(W.pitch), Math.sin(W.pitch), -Math.cos(W.yaw) * Math.cos(W.pitch)); camera.lookAt(camera.position.clone().add(d)); }
  // move forward/back (f) and sideways (s) in metres, sliding along a wall rather than stopping dead
  function step(f, sd) {
    const W = walk, fw = new THREE.Vector3(Math.sin(W.yaw), 0, -Math.cos(W.yaw)), rt = new THREE.Vector3(Math.cos(W.yaw), 0, Math.sin(W.yaw));
    const mv = fw.multiplyScalar(f).add(rt.multiplyScalar(sd)); if (mv.lengthSq() < 1e-8) return;
    for (const m of [mv, new THREE.Vector3(mv.x, 0, 0), new THREE.Vector3(0, 0, mv.z)]) {
      const L = m.length(); if (L < 1e-5 || blocked(camera.position, m.clone().normalize(), L)) continue;
      const next = camera.position.clone().add(m), fy = floorBelow(new THREE.Vector3(next.x, camera.position.y - EYE, next.z), 0.5, 1.2);
      if (fy === null) { walk.hit = "no floor"; continue; }   // no floor there: the edge of a stair well or a balcony
      camera.position.set(next.x, fy + EYE, next.z); return;
    }
  }
  function walkTick() {
    const W = walk, now = performance.now(), dt = Math.min(0.05, (now - W.last) / 1000); W.last = now;
    if (W.glide) { W.glide.t = Math.min(1, W.glide.t + dt * 1.6); const t = W.glide.t, e = t * t * (3 - 2 * t); camera.position.lerpVectors(W.glide.from, W.glide.to, e); if (t >= 1) W.glide = null; }
    const k = W.keys, sp = (k.has("shift") ? 3 : 1.4) * dt;
    const f = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0), sd = (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0);
    W.yaw += ((k.has("arrowright") ? 1 : 0) - (k.has("arrowleft") ? 1 : 0)) * dt * 1.6;
    if ((f || sd) && !W.glide) step(f * sp, sd * sp);
    walkLook();
  }
  function walkExit(quiet = false) {
    if (!walk) return;
    const W = walk, el = renderer.domElement; walk = null;
    el.removeEventListener("pointerdown", W.down); el.removeEventListener("pointermove", W.move); el.removeEventListener("pointerup", W.up); el.removeEventListener("wheel", W.wheel); el.removeEventListener("dblclick", W.dbl);
    removeEventListener("keydown", W.key); removeEventListener("keyup", W.key);
    camera.remove(W.lamp); W.lamp.dispose();
    camera.fov = W.saved.fov; camera.position.copy(W.saved.pos); controls.target.copy(W.saved.target); camera.updateProjectionMatrix();
    controls.enabled = true; labels.visible = true; controls.update();
    if (!quiet) W.onExit?.();
  }
  // a rebuild while walking (an edit, the furniture switch) gives new meshes to bump into
  const walkRefresh = () => { if (walk) walk.solids = solids(); };

  return { draw, setGroundMap, walkEnter, walkExit, walkRefresh, walking: () => !!walk, walkInfo: () => walk && { hit: walk.hit, pos: camera.position.toArray().map((v) => +v.toFixed(2)), yaw: walk.yaw }, setPicker, setBackdrop, select, autoTrees: () => garden?.userData.autoTrees || [], autoShrubs: () => garden?.userData.autoShrubs || [], show, frame, setSun, snapshot, depthSnapshot, exportGLB, printMesh, setLabels, setGarden, setProps, three: { scene, camera, renderer, controls, house, composer, gtao } };
}
