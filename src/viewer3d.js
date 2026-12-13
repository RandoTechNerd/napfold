// Live 3D view of the scene parts: real sun + sky light, soft shadows, PBR materials. Also the two ways out:
// a high-res PNG snapshot and a GLB for Blender (named objects and materials, metres, Blender imports it Z-up).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { fillHouse } from "./meshes.js";
import { dressHouse, grassMaterial, leafTexture } from "./textures.js";
import { buildGarden } from "./garden.js";
import { heightFn } from "./terrain.js";

export function createViewer(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#cfdbe6");
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  // the near and far planes follow the view: a fixed 0.1 to 500 m leaves too little depth precision at 30 m on many
  // laptop and phone GPUs, and faces a few cm apart (a roof edge over a wall, a sill on a slab) flicker through each other
  const fitDepth = () => {
    const d = camera.position.distanceTo(controls.target);
    const near = Math.min(4, Math.max(0.1, d * 0.04)), far = d + 220;
    if (Math.abs(camera.near - near) > 1e-3 || Math.abs(camera.far - far) > 0.5) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
  };

  const hemi = new THREE.HemisphereLight("#dfeeff", "#6b6a5a", 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff3e0", 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), grassMaterial(60));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.251;
  ground.receiveShadow = true;
  ground.name = "Ground";
  scene.add(ground);

  // the house lives in a z-up group turned to three's y-up world
  const house = new THREE.Group();
  house.name = "House";
  house.rotation.x = -Math.PI / 2;
  scene.add(house);

  let center = new THREE.Vector3(), radius = 10, framed = false;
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
    if (look.textures !== false) dressHouse(house, look);
    const box = new THREE.Box3().setFromObject(house);
    const c = box.getCenter(new THREE.Vector3());
    radius = box.getSize(new THREE.Vector3()).length() / 2;
    center = c;
    const sh = sun.shadow.camera;
    sh.left = sh.bottom = -radius * 1.4; sh.right = sh.top = radius * 1.4; sh.near = 0.5; sh.far = radius * 8;
    sh.updateProjectionMatrix();
    if (!framed) { frame(); framed = true; }
    setSun(lastSun);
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

  let lastSun = 0.35;
  // t in 0..1 runs the sun from morning (east) over the south to evening (west)
  function setSun(t = lastSun) {
    lastSun = t;
    const az = (-0.5 + t) * Math.PI * 1.2, el = Math.max(0.12, Math.sin(t * Math.PI) * 1.05);
    const dist = radius * 4;
    sun.position.set(center.x + Math.sin(az) * Math.cos(el) * dist, center.y + Math.sin(el) * dist, center.z + Math.cos(az) * Math.cos(el) * dist);
    sun.target.position.copy(center);
    const warm = 1 - Math.sin(t * Math.PI);
    sun.color.setHSL(0.09, 0.55 * warm + 0.15, 0.62 + 0.2 * (1 - warm));
    sun.intensity = 1.6 + 1.8 * Math.sin(t * Math.PI);
  }

  function resize() {
    const w = el.clientWidth || 800, h = el.clientHeight || 600;
    renderer.setSize(w, h);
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
    if (garden) scene.add(garden);
    // a ramp down to a garage needs a hole in the grass
    const holes = garden?.userData.holes || [];
    ground.geometry.dispose();
    // sloping ground (plan.extras.site.terrain): a finely ringed disc lifted to the height of the ground at each point
    const H = M ? heightFn(M) : null;
    if (H && !holes.length) {
      const g = new THREE.RingGeometry(0.01, 60, 128, 72), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, H(p.getX(i), p.getY(i)));
      g.computeVertexNormals(); ground.geometry = g;
    } else if (!holes.length) ground.geometry = new THREE.CircleGeometry(60, 64);
    else {
      const sh = new THREE.Shape().absarc(0, 0, 60, 0, Math.PI * 2, false);
      for (const h of holes) sh.holes.push(new THREE.Path([new THREE.Vector2(h[0], h[1]), new THREE.Vector2(h[2], h[1]), new THREE.Vector2(h[2], h[3]), new THREE.Vector2(h[0], h[3])]));
      const g = new THREE.ShapeGeometry(sh, 64), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 60) / 120, (uv.getY(i) + 60) / 120);
      ground.geometry = g;
    }
  }
  renderer.setAnimationLoop(() => { garden?.userData.tick?.(clock.getElapsedTime()); controls.update(); fitDepth(); renderer.render(scene, camera); });

  function snapshot(scale = 2) {
    const w = el.clientWidth, h = el.clientHeight;
    const pr = renderer.getPixelRatio();
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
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
  const ROOFITEM = /^Roof_(umbrella|grill|firepit|planter|turf|pavilion)_(\d+)$/;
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
    if (!picker || e.button !== 0) return;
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

  return { setPicker, select, autoTrees: () => garden?.userData.autoTrees || [], show, frame, setSun, snapshot, depthSnapshot, exportGLB, printMesh, setLabels, setGarden, setProps, three: { scene, camera, renderer, controls, house } };
}
