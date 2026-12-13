// Steer a picture in 3D (prototype): a Gemini picture painted back onto Napfold's own model of the building, from the
// exact camera it was made from, so the view can orbit freely. The picture goes on the building and the ground just
// round it (paving, ramp, a few metres of lawn), only where that camera saw them; what it never saw keeps the model's
// own look. Windows keep the model's tinted glass and curtains, with the model's rooms behind. Further out is the
// model's own lawn and trees, and far away a backdrop made from the picture's sky and treeline.
//   const s = await steerPhoto(viewer, { photo: "demo/photo-0.jpg", camera: cameraJson, align: photos[0].align });
//   s.set(false) shows the plain model again; s.dispose() takes it all away.
// camera.json comes from tools/demo-depth.mjs: { position, quaternion, fov, aspect, near, far, crop: [cx, cy] }, crop
// being the part of that camera's frame the 16:9 picture covers. align (photos.json) maps picture uv -> depth uv.
import * as THREE from "three";

const KEEP_MODEL = /^(Glass|Curtain)$/;   // window glass and curtains stay the model's own

export async function steerPhoto(viewer, { photo, back = null, camera: cj, align = null, mapSize = 2048 }) {
  const { scene, renderer } = viewer.three;
  // the camera the picture was taken from
  const P = new THREE.PerspectiveCamera(cj.fov, cj.aspect, cj.near, cj.far);
  P.position.fromArray(cj.position); P.quaternion.fromArray(cj.quaternion); P.updateMatrixWorld(true); P.updateProjectionMatrix();
  const PV = new THREE.Matrix4().multiplyMatrices(P.projectionMatrix, P.matrixWorldInverse);

  const load = async (u) => { const t = await new THREE.TextureLoader().loadAsync(u);
    t.colorSpace = THREE.NoColorSpace;   // straight into the finished (already sRGB) pixel
    t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };
  // the picture, and the same picture with the building taken out (the parallax's back layer): the ground the
  // building hid from that camera comes from the second
  const tex = await load(photo), backTex = back ? await load(back) : tex;

  // the building's footprint in the world (its site meshes left out): the picture covers it and a few metres round it
  const box = new THREE.Box3(); viewer.three.house.traverse((o) => { if (o.isMesh && o.userData.group !== "site") box.expandByObject(o); });
  const C = box.getCenter(new THREE.Vector3()), R = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  // the picture's own trees replace the model's near the building; further out the model's trees stay, and the
  // model's grass blades everywhere (they keep off paving and the ramp on their own)
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible) return;
    const near = () => { const w = o.getWorldPosition(new THREE.Vector3()); return Math.hypot(w.x - C.x, w.z - C.z) < R + 7; };
    if (/^Tree/.test(o.name || "") && near()) { o.visible = false; hidden.push(o); }
  });

  // what that camera saw: the distance to the nearest surface along each of its rays (a shadow map, in metres)
  const ft = renderer.capabilities.isWebGL2 ? THREE.FloatType : THREE.HalfFloatType;
  const rt = new THREE.WebGLRenderTarget(mapSize, Math.round(mapSize / cj.aspect), { type: ft, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const distMat = new THREE.ShaderMaterial({
    vertexShader: "varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }",
    fragmentShader: "varying float vD; void main(){ gl_FragColor = vec4(vD, 0.0, 0.0, 1.0); }",
    side: THREE.DoubleSide,
  });
  const rt2 = rt.clone();
  const sprites = []; scene.traverse((o) => { if ((o.isSprite || o.isPoints) && o.visible) { o.visible = false; sprites.push(o); } });
  const bg = scene.background, fog = scene.fog;
  scene.background = new THREE.Color(1e6, 0, 0); scene.fog = null; scene.overrideMaterial = distMat;
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
  const pass = (target) => { renderer.setRenderTarget(target); renderer.setClearColor(new THREE.Color(1e6, 0, 0), 1); renderer.clear(); renderer.render(scene, P); };
  pass(rt);
  // and again without the building (its site, the paving and ramp, stays): what lies behind it, for the back picture
  const house = []; viewer.three.house.traverse((o) => { if (o.isMesh && o.visible && o.userData.group !== "site") { o.visible = false; house.push(o); } });
  pass(rt2); house.forEach((o) => (o.visible = true));
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevA);
  scene.overrideMaterial = null; scene.background = bg; scene.fog = fog; sprites.forEach((o) => (o.visible = true)); distMat.dispose();
  const isHouse = new Set(house.map((o) => o.material).flat());

  // picture uv from depth uv: the inverse of photos.json's align (picture -> depth), identity without one
  const m = align && align.length === 6 ? align : [1, 0, 0, 0, 1, 0], det = m[0] * m[4] - m[1] * m[3];
  const inv = new THREE.Matrix3().set(m[4] / det, -m[1] / det, 0, -m[3] / det, m[0] / det, 0, 0, 0, 1);
  const U = {
    uSteerPV: { value: PV }, uSteerV: { value: P.matrixWorldInverse }, uSteerPos: { value: P.position.clone() },
    uSteerTex: { value: tex }, uSteerBack: { value: backTex }, uSteerDist: { value: rt.texture }, uSteerDist2: { value: rt2.texture }, uSteerCrop: { value: new THREE.Vector2(cj.crop[0], cj.crop[1]) },
    uSteerInv: { value: inv }, uSteerT: { value: new THREE.Vector2(m[2], m[5]) }, uSteerOn: { value: 1 },
    uSteerC: { value: new THREE.Vector2(C.x, C.z) }, uSteerR: { value: R },
  };
  const VERT_HEAD = "varying vec3 vSteerW; varying vec3 vSteerN;\n";
  const VERT_BODY = "vSteerW = (modelMatrix * vec4(transformed, 1.0)).xyz; vSteerN = normalize(mat3(modelMatrix) * objectNormal);\n";
  const FRAG_HEAD = `varying vec3 vSteerW; varying vec3 vSteerN;
uniform mat4 uSteerPV; uniform mat4 uSteerV; uniform vec3 uSteerPos; uniform sampler2D uSteerTex; uniform sampler2D uSteerDist;
uniform sampler2D uSteerBack; uniform sampler2D uSteerDist2; uniform float uSteerGround;
uniform vec2 uSteerCrop; uniform mat3 uSteerInv; uniform vec2 uSteerT; uniform float uSteerOn; uniform vec2 uSteerC; uniform float uSteerR;
`;
  // seen by the picture's camera (nothing nearer along that ray), facing it, inside the picture: the picture's colour
  const FRAG_BODY = `
  if (uSteerOn > 0.5) {
    vec4 pc = uSteerPV * vec4(vSteerW, 1.0);
    if (pc.w > 0.0) {
      vec2 ndc = pc.xy / pc.w, uvF = vec2(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
      vec2 uvD = (uvF - 0.5) / uSteerCrop + 0.5;
      vec2 uvP = (uSteerInv * vec3(uvD - uSteerT, 0.0)).xy;
      float inside = step(0.0, uvP.x) * step(uvP.x, 1.0) * step(0.0, uvP.y) * step(uvP.y, 1.0);
      float d = -(uSteerV * vec4(vSteerW, 1.0)).z, near = texture2D(uSteerDist, vec2(uvF.x, 1.0 - uvF.y)).r;
      float seen = 1.0 - smoothstep(0.05, 0.25, d - near - 0.02 * d / 30.0);
      float facing = smoothstep(0.02, 0.25, dot(normalize(vSteerN), normalize(uSteerPos - vSteerW)));
      vec2 e = min(uvP, 1.0 - uvP); float edge = smoothstep(0.0, 0.01, min(e.x, e.y));
      vec2 tuv = vec2(uvP.x, 1.0 - uvP.y);
      // ground the building hid from the camera: the picture with the building taken out
      float near2 = texture2D(uSteerDist2, vec2(uvF.x, 1.0 - uvF.y)).r;
      float seen2 = uSteerGround * (1.0 - smoothstep(0.05, 0.25, d - near2 - 0.02 * d / 30.0));
      // the ground only close to the building: 1 to 6 m out the picture fades into the model's own lawn
      float close = 1.0 - uSteerGround * smoothstep(uSteerR + 1.0, uSteerR + 6.0, length(vSteerW.xz - uSteerC));
      float w = inside * facing * edge * close;
      vec3 pic = mix(texture2D(uSteerBack, tuv).rgb, texture2D(uSteerTex, tuv).rgb, seen);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, pic, w * max(seen, seen2));
    }
  }
`;
  const patched = [];
  const patch = (mat) => {
    if (!mat || mat.userData.steer || !("onBeforeCompile" in mat) || mat.isShaderMaterial || KEEP_MODEL.test(mat.name || "")) return;
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      if (prev) prev(sh, r);
      Object.assign(sh.uniforms, U, { uSteerGround: { value: isHouse.has(mat) ? 0 : 1 } });
      const vb = sh.vertexShader.includes("#include <beginnormal_vertex>") ? VERT_BODY : VERT_BODY.replace("objectNormal", "normal");
      sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + vb);
      sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace("#include <dithering_fragment>", FRAG_BODY + "#include <dithering_fragment>");
    };
    mat.customProgramCacheKey = () => "steer" + (prevKey ? prevKey.call(mat) : "");
    mat.userData.steer = { prev, prevKey }; mat.needsUpdate = true; patched.push(mat);
  };
  scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(patch); });

  // far away: the picture's sky and treeline (from the picture without the building) round the whole scene, a band
  // tiled four times round, mirrored so the joins match, fading into the sky at its top
  const img = backTex.image, bw = 1024, bh = Math.round(bw * (img.height * 0.42) / img.width), cv = document.createElement("canvas");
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
    camera: P,
    set(on) { U.uSteerOn.value = on ? 1 : 0; hidden.forEach((o) => (o.visible = !on)); backdrop.visible = on; },
    dispose() {
      for (const mat of patched) { const s = mat.userData.steer; mat.onBeforeCompile = s.prev || (() => {}); mat.customProgramCacheKey = s.prevKey || THREE.Material.prototype.customProgramCacheKey; delete mat.userData.steer; mat.needsUpdate = true; }
      hidden.forEach((o) => (o.visible = true)); scene.remove(backdrop); backdrop.geometry.dispose(); backdrop.material.dispose(); btex.dispose(); rt.dispose(); rt2.dispose(); tex.dispose(); if (backTex !== tex) backTex.dispose();
    },
  };
}
