// Steer a picture in 3D (prototype): Gemini pictures painted back onto Napfold's own model of the building, each from
// the exact camera it was made from, so the view can orbit freely. With several pictures of the same scene from
// different sides (tools/steer-views.mjs), each surface takes its colour from the pictures that saw it, weighted by how
// squarely they faced it, so side walls are not stretched and a wall a balcony hid from one camera is filled by another.
// The pictures go on the building and the ground just round it (paving, ramp, a few metres of lawn); what no picture
// saw keeps the model's own look. Windows keep the model's tinted glass and curtains, with the model's rooms behind.
// Further out is the model's own lawn and trees, and far away a backdrop of the first picture's sky and treeline.
//   const s = await steerViews(viewer, { views: [{ photo, camera, align }, ...], back });
//   s.set(false) shows the plain model again; s.dispose() takes it all away.
// camera: { position, quaternion, fov, aspect, near, far, crop: [cx, cy] } (crop = the part of that camera's frame the
// 16:9 picture covers); align (photos.json, first picture only) maps picture uv -> depth uv. back: the first picture
// with the building taken out (the parallax back layer), for the ground the building hid from that camera.
import * as THREE from "three";

const KEEP_MODEL = /^(Glass|Curtain|Stain)$/;   // window glass and curtains stay the model's own
const MODEL_ONLY = /^(Ramp|Ramp_walls|Ramp_rails|Garage_door|Sign_\w+_P)$/;   // meshes the pictures stay off

/** One picture: kept for the ?steer page's first version. */
export function steerPhoto(viewer, { photo, back = null, camera, align = null, mapSize }) {
  return steerViews(viewer, { views: [{ photo, camera, align }], back, mapSize });
}

// lit: the pictures are shadow-free (tools/steer-views.mjs), so they are the surfaces' colour and the model's own live
// light and shadows go on top; without it the pictures' own light is shown as painted
// backdrop: a picture without the building for the far sky and treeline (defaults to back)
export async function steerViews(viewer, { views, back = null, backdrop: backdropURL = null, mapSize = 2048, lit = false }) {
  const { scene, renderer } = viewer.three;
  const load = async (u) => { const t = await new THREE.TextureLoader().loadAsync(u);
    t.colorSpace = THREE.NoColorSpace;   // straight into the finished (already sRGB) pixel
    t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };
  const V = await Promise.all(views.map(async (v) => {
    const cj = v.camera, P = new THREE.PerspectiveCamera(cj.fov, cj.aspect, cj.near, cj.far);
    P.position.fromArray(cj.position); P.quaternion.fromArray(cj.quaternion); P.updateMatrixWorld(true); P.updateProjectionMatrix();
    // picture uv from depth uv: the inverse of the align (picture -> depth), identity without one
    const m = v.align && v.align.length === 6 ? v.align : [1, 0, 0, 0, 1, 0], det = m[0] * m[4] - m[1] * m[3];
    // mask: a picture whose alpha marks what stands in front (the parallax fore layer): there this view is not used
    return { P, PV: new THREE.Matrix4().multiplyMatrices(P.projectionMatrix, P.matrixWorldInverse), tex: await load(v.photo), mask: v.mask ? await load(v.mask) : null, crop: cj.crop, aspect: cj.aspect,
      inv: new THREE.Matrix3().set(m[4] / det, -m[1] / det, 0, -m[3] / det, m[0] / det, 0, 0, 0, 1), t: new THREE.Vector2(m[2], m[5]) };
  }));
  const backTex = back ? await load(back) : V[0].tex, farTex = backdropURL ? await load(backdropURL) : backTex;

  // the building's footprint in the world (its site meshes left out): the pictures cover it and a few metres round it
  const box = new THREE.Box3(); viewer.three.house.traverse((o) => { if (o.isMesh && o.userData.group !== "site") box.expandByObject(o); });
  const C = box.getCenter(new THREE.Vector3()), R = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  // the pictures' own trees replace the model's near the building; further out the model's trees stay, and the
  // model's grass blades everywhere (they keep off paving and the ramp on their own)
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible || !/^Tree/.test(o.name || "")) return;
    const w = o.getWorldPosition(new THREE.Vector3()); if (Math.hypot(w.x - C.x, w.z - C.z) < R + 7) { o.visible = false; hidden.push(o); }
  });

  // what each camera saw: the distance to the nearest surface along each of its rays (a shadow map, in metres); for
  // the first camera also without the building, for the ground behind it
  const ft = renderer.capabilities.isWebGL2 ? THREE.FloatType : THREE.HalfFloatType;
  const distMat = new THREE.ShaderMaterial({
    vertexShader: "varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }",
    fragmentShader: "varying float vD; void main(){ gl_FragColor = vec4(vD, 0.0, 0.0, 1.0); }",
    side: THREE.DoubleSide,
  });
  const sprites = []; scene.traverse((o) => { if ((o.isSprite || o.isPoints) && o.visible) { o.visible = false; sprites.push(o); } });
  const bg = scene.background, fog = scene.fog;
  scene.background = new THREE.Color(1e6, 0, 0); scene.fog = null; scene.overrideMaterial = distMat;
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
  const pass = (v) => { const rt = new THREE.WebGLRenderTarget(mapSize, Math.round(mapSize / v.aspect), { type: ft, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    renderer.setRenderTarget(rt); renderer.setClearColor(new THREE.Color(1e6, 0, 0), 1); renderer.clear(); renderer.render(scene, v.P); return rt; };
  for (const v of V) v.rt = pass(v);
  const house = []; viewer.three.house.traverse((o) => { if (o.isMesh && o.visible && o.userData.group !== "site") { o.visible = false; house.push(o); } });
  const rtBack = pass(V[0]); house.forEach((o) => (o.visible = true));
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevA);
  scene.overrideMaterial = null; scene.background = bg; scene.fog = fog; sprites.forEach((o) => (o.visible = true)); distMat.dispose();
  const isHouse = new Set(house.map((o) => o.material).flat());

  const U = { uSteerOn: { value: 1 }, uSteerC: { value: new THREE.Vector2(C.x, C.z) }, uSteerR: { value: R }, uSteerBack: { value: backTex }, uSteerDistB: { value: rtBack.texture } };
  V.forEach((v, i) => Object.assign(U, {
    [`uPV${i}`]: { value: v.PV }, [`uV${i}`]: { value: v.P.matrixWorldInverse }, [`uPos${i}`]: { value: v.P.position.clone() },
    [`uTex${i}`]: { value: v.tex }, [`uDist${i}`]: { value: v.rt.texture }, [`uCrop${i}`]: { value: new THREE.Vector2(v.crop[0], v.crop[1]) },
    [`uInv${i}`]: { value: v.inv }, [`uT${i}`]: { value: v.t }, ...(v.mask ? { [`uMask${i}`]: { value: v.mask } } : {}) }));
  const VERT_HEAD = "varying vec3 vSteerW; varying vec3 vSteerN;\n";
  const VERT_BODY = "vSteerW = (modelMatrix * vec4(transformed, 1.0)).xyz; vSteerN = normalize(mat3(modelMatrix) * normal);\n";   // the plain attribute: every material declares it
  const FRAG_HEAD = `varying vec3 vSteerW; varying vec3 vSteerN;
uniform float uSteerOn; uniform vec2 uSteerC; uniform float uSteerR; uniform float uSteerGround; uniform sampler2D uSteerBack; uniform sampler2D uSteerDistB;
${V.map((v, i) => `uniform mat4 uPV${i}; uniform mat4 uV${i}; uniform vec3 uPos${i}; uniform sampler2D uTex${i}; uniform sampler2D uDist${i}; uniform vec2 uCrop${i}; uniform mat3 uInv${i}; uniform vec2 uT${i};${v.mask ? ` uniform sampler2D uMask${i};` : ""}`).join("\n")}
`;
  // per picture: seen by its camera (nothing nearer along that ray), inside its frame, and how squarely it faced the
  // surface; the colours are averaged by those weights, so the picture that looked straight at a wall wins it
  const one = (i) => `
    {
      vec4 pc = uPV${i} * vec4(vSteerW, 1.0);
      if (pc.w > 0.0) {
        vec2 ndc = pc.xy / pc.w, uvF = vec2(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
        vec2 uvP = (uInv${i} * vec3((uvF - 0.5) / uCrop${i} + 0.5 - uT${i}, 0.0)).xy;
        float inside = step(0.0, uvP.x) * step(uvP.x, 1.0) * step(0.0, uvP.y) * step(uvP.y, 1.0);
        vec2 e = min(uvP, 1.0 - uvP); float edge = smoothstep(0.0, 0.03, min(e.x, e.y));
        float d = -(uV${i} * vec4(vSteerW, 1.0)).z, near = texture2D(uDist${i}, vec2(uvF.x, 1.0 - uvF.y)).r;
        float seen = 1.0 - smoothstep(0.05, 0.25, d - near - 0.02 * d / 30.0);
        float f = clamp(dot(N, normalize(uPos${i} - vSteerW)), 0.0, 1.0);
        vec2 tuv = vec2(uvP.x, 1.0 - uvP.y);
        float w = inside * edge * seen * smoothstep(0.03, 0.3, f) * (0.05 + f * f)${V[i].mask ? ` * (1.0 - smoothstep(0.2, 0.6, texture2D(uMask${i}, tuv).a))` : ""};
        acc += w * texture2D(uTex${i}, tuv).rgb; ws += w;
        ${i === 0 ? `// the ground the building hid from the first camera: its picture with the building taken out
        float nearB = texture2D(uSteerDistB, vec2(uvF.x, 1.0 - uvF.y)).r;
        float seenB = uSteerGround * inside * edge * (1.0 - smoothstep(0.05, 0.25, d - nearB - 0.02 * d / 30.0)) * (1.0 - seen);
        accB = texture2D(uSteerBack, tuv).rgb; wB = seenB;` : ""}
      }
    }`;
  const FRAG_BODY = `
  if (uSteerOn > 0.5) {
    vec3 N = normalize(vSteerN), acc = vec3(0.0), accB = vec3(0.0); float ws = 0.0, wB = 0.0;
    ${V.map((_, i) => one(i)).join("")}
    // the ground only close to the building: 1 to 6 m out the pictures fade into the model's own lawn
    float close = 1.0 - uSteerGround * smoothstep(uSteerR + 1.0, uSteerR + 6.0, length(vSteerW.xz - uSteerC));
    vec3 pic = ws > 1e-4 ? acc / ws : accB;
    float a = clamp(max(ws * 12.0, wB), 0.0, 1.0) * close;
    ${lit ? `// how lit the model is here (its own sun, sky and shadows): its finished colour against its colour under plain light
    vec3 plain = diffuseColor.rgb * 1.6;
    #ifdef TONE_MAPPING
      plain = toneMapping(plain);
    #endif
    plain = sRGBTransferOETF(vec4(plain, 1.0)).rgb;
    float shade = clamp(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)) / max(dot(plain, vec3(0.299, 0.587, 0.114)), 0.02), 0.3, 1.25);
    pic *= shade;` : ""}
    gl_FragColor.rgb = mix(gl_FragColor.rgb, pic, a);
  }
`;
  const patched = [];
  const patch = (mat) => {
    if (!mat || mat.userData.steer || !("onBeforeCompile" in mat) || mat.isShaderMaterial || mat.isMeshBasicMaterial || KEEP_MODEL.test(mat.name || "")) return;   // unlit things (a backdrop) stay as they are
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      if (prev) prev(sh, r);
      Object.assign(sh.uniforms, U, { uSteerGround: { value: isHouse.has(mat) ? 0 : 1 } });
      sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
      sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace("#include <dithering_fragment>", FRAG_BODY + "#include <dithering_fragment>");
    };
    mat.customProgramCacheKey = () => "steer" + V.length + (lit ? "L" : "") + (prevKey ? prevKey.call(mat) : "");
    mat.userData.steer = { prev, prevKey }; mat.needsUpdate = true; patched.push(mat);
  };
  // the garage ramp keeps the model's own look: its railings are real 3D rails, and a picture's railings painted onto
  // the walls and floor behind them would show twice. Those meshes get their own copy of the material, left unpainted.
  const own = [];
  scene.traverse((o) => { if (o.isMesh && MODEL_ONLY.test(o.name || "")) { own.push([o, o.material]); o.material = o.material.clone(); o.material.userData.steerSkip = true; } });
  scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (!m?.userData?.steerSkip) patch(m); }); });

  // far away: the first picture's sky and treeline (from the picture without the building) round the whole scene, a
  // band tiled four times round, mirrored so the joins match, fading into the sky at its top
  const img = farTex.image, bw = 1024, bh = Math.round(bw * (img.height * 0.42) / img.width), cv = document.createElement("canvas");
  cv.width = bw * 4; cv.height = bh; const g = cv.getContext("2d");
  for (let i = 0; i < 4; i++) { g.save(); if (i % 2) { g.translate(bw * (i + 1), 0); g.scale(-1, 1); g.drawImage(img, 0, 0, img.width, img.height * 0.42, 0, 0, bw, bh); } else g.drawImage(img, 0, 0, img.width, img.height * 0.42, bw * i, 0, bw, bh); g.restore(); }
  const fade = g.createLinearGradient(0, 0, 0, bh * 0.45); fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(1, "rgba(0,0,0,0)");
  g.globalCompositeOperation = "destination-out"; g.fillStyle = fade; g.fillRect(0, 0, cv.width, bh * 0.45);
  const btex = new THREE.CanvasTexture(cv); btex.colorSpace = THREE.SRGBColorSpace; btex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  // standing on the lawn's far edge (the ground is a 60 m disc), so no gap opens between lawn and treeline
  const RB = 57, HB = RB * 0.45;
  const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(RB, RB, HB, 96, 1, true), new THREE.MeshBasicMaterial({ map: btex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false }));
  backdrop.name = "Steer_backdrop"; backdrop.position.set(C.x, box.min.y - 1 + HB / 2, C.z); backdrop.renderOrder = -1;
  scene.add(backdrop);

  return {
    cameras: V.map((v) => v.P),
    set(on) { U.uSteerOn.value = on ? 1 : 0; hidden.forEach((o) => (o.visible = !on)); backdrop.visible = on; },
    dispose() {
      for (const mat of patched) { const s = mat.userData.steer; mat.onBeforeCompile = s.prev || (() => {}); mat.customProgramCacheKey = s.prevKey || THREE.Material.prototype.customProgramCacheKey; delete mat.userData.steer; mat.needsUpdate = true; }
      for (const [o, m] of own) { o.material.dispose(); o.material = m; }
      hidden.forEach((o) => (o.visible = true)); scene.remove(backdrop); backdrop.geometry.dispose(); backdrop.material.dispose(); btex.dispose();
      for (const v of V) { v.rt.dispose(); v.tex.dispose(); v.mask?.dispose(); } rtBack.dispose(); if (backTex !== V[0].tex) backTex.dispose(); if (farTex !== backTex) farTex.dispose();
    },
  };
}
