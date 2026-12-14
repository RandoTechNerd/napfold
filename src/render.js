// Photoreal pictures of the model with Gemini (Nano Banana 3), and parallax pictures made from them.
// The 3D view goes to Gemini with a prompt; the picture that comes back is paired with Napfold's own depth map of
// the same view, so it can tilt in 3D on screen, or be saved as a single .html file for any website.
// Keys: a visitor's own Gemini key goes straight to Google from the browser; without one, the site's reader
// (api.napfold.com/gemini/render) makes it, within its daily limits.

export const RENDER_MODEL = "gemini-nano-banana-3";
export const ASPECTS = { "16:9": 16 / 9, "4:3": 4 / 3, "1:1": 1, "4:5": 4 / 5, "9:16": 9 / 16 };

export const PRESETS = [
  { label: "Photo, daylight", prompt: "A photoreal architectural photograph of this building on a clear day: real materials, soft natural shadows, a little landscaping and sky." },
  { label: "Golden hour", prompt: "A photoreal architectural photograph at golden hour: warm low sun, long shadows, lights just coming on inside, a glowing sky." },
  { label: "On a coastal bluff", prompt: "Put this building on a grassy coastal bluff above the sea: ocean and waves below, dramatic sky, wind-bent grass, photoreal." },
  { label: "Snowy winter", prompt: "A photoreal winter scene: fresh snow on the ground and roof edges, bare trees, warm lit windows, overcast sky." },
  { label: "City street, night", prompt: "Place this building on a busy city street at night: wet pavement reflections, street lights, people walking, shop lights glowing. Photoreal." },
  { label: "Watercolour", prompt: "An architect's watercolour illustration of this building: loose pen lines, soft washes, white paper showing through." },
];

// The building is the client's design: Gemini may change the light, the setting and the materials' realism, never the
// architecture. These rules go with every picture when "Keep the building exactly" is on.
const KEEP = `

STRICT RULES FOR THE BUILDING (it is an architect's design; treat it as a fixed object being photographed):
1. Keep the building's outline, proportions, position and size in the frame exactly as in the first image. Same camera angle, same lens, same framing of the building.
2. Keep every window, door, sliding door, balcony, awning and roof element exactly where it is, with the same count, size, shape and spacing. Do not add, remove, merge, split, move or resize any opening. No extra mullions, shutters, arches or decorative trim.
3. Keep the number of storeys, the floor lines and the roof shape. Do not add storeys, parapets, chimneys, dormers or rooftop structures that are not there.
4. Keep the wall finish and colours as the model shows them; only make them look real (texture, weathering). Glass shows the room behind it with only soft, natural reflections of the sky and surroundings: no large white shapes, wedges or flares across a window or door.
5. Change only what the request asks for: the surroundings, sky, light, weather, season, people, plants and the style of the picture.
6. No text, labels, watermarks or logos, except signs already on the building.
7. Keep what is built into the ground where the model has it: paving, paths, steps, retaining walls, and a ramp down to a garage (keep it a ramp sloping down to a dark open garage entrance at its low end, never a closed pit or a flat patch). Make them look real, but do not move, remove or reshape them: the picture is turned in 3D using the model's own shapes, so anything moved will tear.`;
const STYLE_NOTE = (nth) => `

The ${nth} image is a photograph of this same building and site, taken at the same moment from another side. Match it exactly: the same light, sun direction, time of day, weather and sky, the same wall, glass, railing and deck materials and colours, the same paving, lawn and planting, the same photographic style. This picture is the same place from a different angle.`;
const DEPTH_NOTE = "\n\nThe second image is a depth map of the exact same view (white is near, black is far). The building in the result must line up with it: same silhouette, same storey lines, same edges.";

/** A plain-words checklist of the model for the prompt: storeys, roof, finish, and each facade's openings per floor. */
export function buildingFacts(M) {
  if (!M) return "";
  const levels = M.levels || [M], S = M.S || {}, plan = M.plan || {};
  const sideName = { bottom: "front (the street side)", top: "back", left: "left side", right: "right side" };
  const kind = (o) => (o.type === "window" ? "window" : o.type === "slider" ? "sliding glass door" : o.type === "patio" ? "glazed patio door" : o.type === "entry" ? "entrance door" : "door");
  const lines = [];
  lines.push(`${levels.length} storey${levels.length > 1 ? "s" : ""}, ${S.roof?.type === "flat" ? "flat roof" : `${S.roof?.type || "pitched"} roof`}${plan.extras?.roof ? " with a rooftop terrace" : ""}.`);
  const ramp = plan.extras?.site?.ramp;
  if (ramp) lines.push(`Beside the building on its ${{ bottom: "front", top: "back", left: "left side", right: "right side" }[ramp.side] || ramp.side}, a ${ramp.width ? ramp.width + " m wide " : ""}concrete ramp slopes down between retaining walls with railings to an open garage entrance at its low end.`);
  if (S.looks?.wall) lines.push(`Walls: ${{ red: "red brick", buff: "buff brick", grey: "grey brick", render: "smooth white render", cladding: "timber cladding", siding: "grey siding", charcoal: "dark charcoal panels" }[S.looks.wall] || S.looks.wall}.`);
  for (const side of ["bottom", "left", "right", "top"]) {
    const per = levels.map((L, i) => {
      const ops = (L.openings || []).filter((o) => o.kind === "ext" && o.side === side);
      if (!ops.length) return null;
      const n = {}; for (const o of ops) n[kind(o)] = (n[kind(o)] || 0) + 1;
      return `${i === 0 ? "ground floor" : `floor ${i}`}: ${Object.entries(n).map(([k, v]) => `${v} ${k}${v > 1 ? "s" : ""}`).join(", ")}`;
    }).filter(Boolean);
    if (per.length) lines.push(`${sideName[side]}: ${per.join("; ")}.`);
  }
  const X = plan.extras || {};
  if (X.balconies?.length) {
    const by = {}; for (const b of X.balconies) by[b.side] = (by[b.side] || 0) + 1;
    lines.push(`Balconies with glass rails: ${Object.entries(by).map(([sd, v]) => `${v} on the ${sideName[sd] || sd}`).join(", ")}, each in front of a sliding door.`);
  }
  if (X.awnings?.length) lines.push(`Corrugated metal awnings over the ground floor${X.awnings.some((a) => a.sign) ? `, with signs reading ${X.awnings.filter((a) => a.sign).map((a) => `"${a.sign}"`).join(" and ")}` : ""}.`);
  if (X.site?.ramp) lines.push("A ramp down to an underground garage beside the building.");
  return "\n\nTHE BUILDING, CHECK EVERY ITEM IS STILL THERE AND NOTHING IS ADDED:\n- " + lines.join("\n- ");
}

/** Ask Gemini for one picture from one picture and a prompt. Returns a data URL. */
export async function geminiImage({ image, mime = "image/png", prompt, aspect = "16:9", key = "", proxy = "", pass = "", keepBuilding = true, depth = "", facts = "", style = "", last = "" }) {
  const strip = (u) => (u.startsWith("data:") ? u.split(",")[1] : u);
  const mimeOf = (u, d) => (u.startsWith("data:") ? u.slice(5, u.indexOf(";")) : d);
  const refs = keepBuilding && depth ? [{ mime: mimeOf(depth, "image/png"), data: strip(depth) }] : [];
  // style: another picture of the same building and site (from another side), so a set of pictures matches
  if (style) refs.push({ mime: mimeOf(style, "image/jpeg"), data: strip(style) });
  const text = prompt.trim() + (keepBuilding ? KEEP + (facts || "") + (depth ? DEPTH_NOTE : "") : "") + (style ? STYLE_NOTE(depth ? "third" : "second") : "") + (last ? "\n\n" + last : "");   // last: a rule that overrides the rest
  const data = strip(image);
  let res;
  if (key) {
    res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ model: RENDER_MODEL, input: [{ type: "image", mime_type: mime, data }, ...refs.map((r) => ({ type: "image", mime_type: r.mime, data: r.data })), { type: "text", text }],
        response_format: { type: "image", mime_type: "image/png", image_size: "2K", aspect_ratio: aspect } }),
    });
  } else if (proxy) {
    res = await fetch(proxy.replace(/\/$/, "") + "/gemini/render", { method: "POST", headers: { "content-type": "application/json", ...(pass ? { "x-napfold-token": pass } : {}) }, body: JSON.stringify({ image: data, mime, refs, prompt: text, aspect }) });
  } else throw new Error("Add a Gemini API key first (API key button, top right).");
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || `Gemini said no (${res.status}).`;
    throw new Error(/prepayment|credit|billing/i.test(msg) ? "The Gemini account is out of credit. Top it up in Google AI Studio (Billing), then try again." : msg);
  }
  const found = findImage(body);
  if (!found) throw new Error("Gemini answered without a picture. Try rewording the prompt.");
  return `data:${found.mime || "image/png"};base64,${found.data}`;
}

// the picture can sit in steps[].content[], output_image, or candidates[].content.parts[].inlineData
function findImage(o) {
  if (!o || typeof o !== "object") return null;
  if (Array.isArray(o)) { for (const x of o) { const f = findImage(x); if (f) return f; } return null; }
  const inl = o.inlineData || o.inline_data;
  if (inl?.data) return { data: inl.data, mime: inl.mimeType || inl.mime_type };
  if ((o.type === "image" || o.mime_type || o.mimeType) && typeof o.data === "string" && o.data.length > 200) return { data: o.data, mime: o.mime_type || o.mimeType };
  for (const k of ["output_image", "steps", "content", "candidates", "parts", "output", "outputs"]) { const f = findImage(o[k]); if (f) return f; }
  for (const v of Object.values(o)) if (v && typeof v === "object") { const f = findImage(v); if (f) return f; }
  return null;
}

const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** Centre-crop a picture to an aspect ratio (and cap its long side). Same crop for the view and its depth map. */
export async function cropTo(url, aspect, maxSide = 1600, { blur = 0, type = "image/png" } = {}) {
  const img = await loadImg(url), a = ASPECTS[aspect] || aspect;
  let w = img.width, h = img.height;
  if (w / h > a) w = h * a; else h = w / a;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(w * s), height: Math.round(h * s) });
  const g = c.getContext("2d"); if (blur) g.filter = `blur(${blur}px)`;
  g.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, c.width, c.height);
  return c.toDataURL(type, 0.9);
}

/** Crop to an aspect from the middle in whole pixels, never resampled (for 16-bit packed depth). */
export async function cropExact(url, aspect) {
  const img = await loadImg(url), a = ASPECTS[aspect] || aspect;
  let w = img.width, h = img.height; if (w / h > a) w = Math.round(h * a); else h = Math.round(w / a);
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  c.getContext("2d").drawImage(img, Math.round((img.width - w) / 2), Math.round((img.height - h) / 2), w, h, 0, 0, w, h);
  return { url: c.toDataURL("image/png"), h: img.height, ch: h };
}
/** The turn view's depth pair for the viewer's current camera, cropped to an aspect: { depth, depthBg, info }. */
export async function turnDepth(viewer, aspect) {
  const a = await cropExact(viewer.depthSnapshot(1, { bare: true, precise: true }), aspect), L = viewer.depthSnapshot.last;
  const b = await cropExact(viewer.depthSnapshot(1, { bare: true, noHouse: true, precise: true }), aspect);
  return { depth: a.url, depthBg: b.url, info: { near: L.near, far: L.far, tanY: Math.tan(L.fov * Math.PI / 360) * (a.ch / a.h), precise: true } };
}

/** Re-encode a picture as JPEG (for a light .html file). */
export async function asJpeg(url, q = 0.88, maxSide = 2400) {
  const img = await loadImg(url), s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * s), height: Math.round(img.height * s) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}

// ------------------------------------------------------------------ video
export const VIDEO_MODEL = "gemini-omni-1.2-flash";
// Camera moves stay gentle on purpose: a wide orbit shows sides the picture never had, and the model invents them.
export const MOVES = [
  { label: "Gentle drone arc", prompt: "A slow, smooth cinematic drone shot that gently arcs a little way around this building while drifting slightly closer." },
  { label: "Slow push in", prompt: "A slow, steady camera push in toward the building's entrance, keeping the whole building in view at first." },
  { label: "Rising reveal", prompt: "The camera rises slowly and smoothly, revealing a little more of the rooftop and the surroundings." },
  { label: "Day to dusk", prompt: "The camera holds almost still while the light changes from afternoon to dusk, windows glowing as the sky darkens." },
];
const VIDEO_KEEP = " The building stays exactly as it is in the picture: same outline, storeys, windows, doors, balconies, awnings and rooftop. Nothing on it changes shape, appears or disappears. Keep the camera move small and smooth, no cuts. Soft natural motion in trees, water and people only. Calm ambient sound, no music, no text.";

/** A short clip from a picture (Gemini Omni Flash). Returns a blob: URL for an mp4. */
export async function geminiVideo({ image, mime = "image/jpeg", prompt, seconds = 8, aspect = "16:9", key = "", proxy = "", pass = "" }) {
  const data = image.startsWith("data:") ? image.split(",")[1] : image, text = prompt.trim() + VIDEO_KEEP;
  let res;
  if (key) {
    res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ model: VIDEO_MODEL, input: [{ type: "image", mime_type: mime, data }, { type: "text", text }],
        response_format: { type: "video", aspect_ratio: aspect === "9:16" ? "9:16" : "16:9", resolution: "720p", duration: `${seconds}s` } }),
    });
  } else if (proxy) {
    res = await fetch(proxy.replace(/\/$/, "") + "/gemini/video", { method: "POST", headers: { "content-type": "application/json", ...(pass ? { "x-napfold-token": pass } : {}) }, body: JSON.stringify({ image: data, mime, prompt: text, seconds, aspect }) });
  } else throw new Error("Videos need an access code or your own Gemini key.");
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `Gemini said no (${res.status}).`);
  const find = (o) => { if (!o || typeof o !== "object") return null; if (Array.isArray(o)) { for (const x of o) { const f = find(x); if (f) return f; } return null; }
    if ((o.type === "video" || /^video\//.test(o.mime_type || o.mimeType || "")) && typeof o.data === "string") return o.data; for (const v of Object.values(o)) { const f = find(v); if (f) return f; } return null; };
  const b64 = find(body);
  if (!b64) throw new Error("Gemini answered without a video. Try again.");
  const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
}

// ------------------------------------------------------------------ parallax
// One small WebGL program, shared by the live view and the exported page: each pixel is shifted by how near it is.
const VERT = "attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(p, 0.0, 1.0); }";
const FRAG = `precision mediump float; varying vec2 uv; uniform sampler2D col; uniform sampler2D dep; uniform vec2 tilt; uniform vec2 fit; uniform float amt;
void main(){ vec2 u = (uv - 0.5) * fit + 0.5; float d = texture2D(dep, u).r; vec2 off = tilt * (d - 0.45) * amt;
  vec2 q = u - off; for (int i = 0; i < 3; i++) { float dd = texture2D(dep, q).r; q = u - tilt * (dd - 0.45) * amt; }
  gl_FragColor = texture2D(col, clamp(q, 0.001, 0.999)); }`;

// the same code, as text, so the exported page needs nothing else
const RUNTIME = `function napfoldParallax(cv, colSrc, depSrc, o) {
  o = o || {}; var amt = o.amount || 0.035, gl = cv.getContext("webgl", { premultipliedAlpha: false });
  if (!gl) return null;
  function sh(t, s) { var x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }
  var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, ${JSON.stringify(VERT)})); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, ${JSON.stringify(FRAG)})); gl.linkProgram(pr); gl.useProgram(pr);
  var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  var lp = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
  var U = function (n) { return gl.getUniformLocation(pr, n); }, iw = 1, ih = 1, ready = 0, tx = 0, ty = 0, cx = 0, cy = 0, user = 0, t0 = performance.now(), raf = 0;
  function tex(unit, src, done) { var i = new Image(); i.onload = function () { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, unit === 1 ? soften(i) : i); done && done(i); ready++; }; i.src = src; }
  // the depth map is softened before use: a picture made from the 3D view never lines up with it exactly, and a sharp
  // depth edge that misses the building's real edge tears it and repeats windows; a soft one bends the picture smoothly
  function soften(i) {
    var r = Math.round(i.width * (o.soften == null ? 0.012 : o.soften)); if (!r) return i;
    var c = document.createElement("canvas"); c.width = i.width; c.height = i.height; var x = c.getContext("2d");
    x.drawImage(i, 0, 0); x.filter = "blur(" + r + "px)"; x.drawImage(i, 0, 0); x.filter = "none";
    return c;
  }
  tex(0, colSrc, function (i) { iw = i.width; ih = i.height; }); tex(1, depSrc);
  gl.uniform1i(U("col"), 0); gl.uniform1i(U("dep"), 1);
  function move(x, y) { tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y)); user = performance.now(); }
  var el = o.listen || cv;
  el.addEventListener("pointermove", function (e) { var r = cv.getBoundingClientRect(); move((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); });
  // iPhone asks before a page may read the tilt: the first tap asks
  if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) el.addEventListener("click", function ask() { DeviceOrientationEvent.requestPermission().catch(function () {}); el.removeEventListener("click", ask); });
  window.addEventListener("deviceorientation", function (e) { if (e.gamma == null) return; move(Math.max(-1, Math.min(1, e.gamma / 25)), Math.max(-1, Math.min(1, (e.beta - 45) / 25))); });
  function frame(now) {
    raf = requestAnimationFrame(frame);
    var w = cv.clientWidth * Math.min(2, devicePixelRatio), h = cv.clientHeight * Math.min(2, devicePixelRatio);
    if (cv.width !== Math.round(w) || cv.height !== Math.round(h)) { cv.width = Math.round(w); cv.height = Math.round(h); }
    if (ready < 2) return;
    if (now - user > 2500) { var k = (now - t0) / 1000; tx = Math.sin(k * 0.5) * 0.8; ty = Math.sin(k * 0.37) * 0.35; }
    cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
    var ca = cv.width / cv.height, ia = iw / ih, fx = 1, fy = 1; if (ca > ia) fy = ia / ca; else fx = ca / ia;
    var z = 1 - amt * 1.2; gl.viewport(0, 0, cv.width, cv.height);
    gl.uniform2f(U("fit"), fx * z, fy * z); gl.uniform2f(U("tilt"), cx, cy); gl.uniform1f(U("amt"), amt);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  raf = requestAnimationFrame(frame);
  return { stop: function () { cancelAnimationFrame(raf); var lc = gl.getExtension("WEBGL_lose_context"); if (lc) lc.loseContext(); }, setAmount: function (a) { amt = a; } };
}`;

let runtime = null;
/** A live parallax picture on a canvas. Returns { stop, setAmount }. */
export function parallaxView(canvas, colorURL, depthURL, opts = {}) {
  runtime ??= new Function(RUNTIME + "\nreturn napfoldParallax;")();
  return runtime(canvas, colorURL, depthURL, opts);
}

/** A whole web page (one file) showing the picture as a parallax hero: drop it on any website or open it as is. */
export function parallaxHTML({ colorURL, depthURL, title = "Napfold", caption = "" }) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<!-- A parallax picture made with Napfold (napfold.com). One file: the picture and its depth map are inside.
     To use it on a site, copy the <canvas> and the two <script> blocks, or put this file in an <iframe>. -->
<style>html,body{margin:0;height:100%;background:#0b1d3f}canvas{display:block;width:100vw;height:100vh}
.cap{position:fixed;left:24px;bottom:22px;color:#fff;font:600 15px/1.3 "Segoe UI",system-ui,sans-serif;text-shadow:0 1px 8px rgba(0,0,0,.45)}
.cap small{display:block;font-weight:400;opacity:.8}</style></head>
<body><canvas id="view" aria-label="${esc(title)}"></canvas>${caption ? `<div class="cap">${esc(caption)}<small>Move the mouse, or tilt your phone</small></div>` : ""}
<script>${RUNTIME}</script>
<script>napfoldParallax(document.getElementById("view"), ${JSON.stringify(colorURL)}, ${JSON.stringify(depthURL)}, { amount: 0.035, listen: document });</script>
</body></html>
`;
}

// ------------------------------------------------------------------ the turn view
// Better than parallax when the model's exact depth is known: the picture is projected onto a mesh built from that
// depth (walls stay flat, edges straight) and the camera turns a few degrees round the building. A second layer built
// from the depth without the building, carrying the picture with the building painted out, fills what opens up
// behind the edges. Gemini nudges the building a little when it paints, so the depth is first lined up with the
// picture by matching edges (scale and shift).
const TURN_RUNTIME = `function napfoldTurn(cv, colSrc, depSrc, bgSrc, info, o) {
  // o.view: the plain 3D view the picture was painted from (same framing as the depth); the picture is lined up to it
  o = o || {}; var gl = cv.getContext("webgl", { antialias: true }); if (!gl) return null;
  var U32 = !!gl.getExtension("OES_element_index_uint");   // finer mesh (sharper outline) where the browser allows it
  var YAW = (o.yaw || 3) * Math.PI / 180, PITCH = (o.pitch || 1.2) * Math.PI / 180, SKY = 1.8, raf = 0, stopped = false;
  var imgs = {}, waiting = 0;
  function load(k, src) { if (!src) return; waiting++; var i = new Image(); i.crossOrigin = "anonymous"; i.onload = function () { imgs[k] = i; if (--waiting === 0) start(); }; i.src = src; }
  load("col", colSrc); load("dep", depSrc); load("bg", bgSrc); load("view", o.view);
  // layers made by Gemini from the picture (o.layers = { back, bld, fore }): the background with the building gone,
  // the building cut out, and what stands in front of it
  if (o.layers) { load("back", o.layers.back); load("bld", o.layers.bld); load("fore", o.layers.fore); }
  function pixels(img, w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; var x = c.getContext("2d"); x.drawImage(img, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; }
  function depthReader(img) {
    var w = img.naturalWidth, h = img.naturalHeight, d = pixels(img, w, h);
    return function (u, v) { var x = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1)))), y = Math.min(h - 1, Math.max(0, Math.round(v * (h - 1)))), k = (y * w + x) * 4;
      return info.precise ? (d[k] + d[k + 1] / 255) / 255 : d[k] / 255; };
  }
  // line the depth up with the picture: best scale + shift of the depth's edges onto the picture's edges
  function grad(vals, w, h) { var g = new Float32Array(w * h); for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) { var i = y * w + x; var gx = vals[i + 1] - vals[i - 1], gy = vals[i + w] - vals[i - w]; g[i] = Math.sqrt(gx * gx + gy * gy); }
    var b = new Float32Array(w * h); for (var y2 = 2; y2 < h - 2; y2++) for (var x2 = 2; x2 < w - 2; x2++) { var s = 0; for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) s += g[(y2 + dy) * w + x2 + dx]; b[y2 * w + x2] = s; } return b; }
  function align(rd) {
    if (o.align === false) return { s: 1, dx: 0, dy: 0 };
    if (o.align && o.align.length === 6) return { m: o.align };
    function at(w, h) {
      var p = pixels(imgs.col, w, h), lum = new Float32Array(w * h), dep = new Float32Array(w * h);
      for (var i = 0; i < w * h; i++) lum[i] = (p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11) / 255;
      if (imgs.view) { var q = pixels(imgs.view, w, h); for (var j = 0; j < w * h; j++) dep[j] = (q[j * 4] * 0.3 + q[j * 4 + 1] * 0.59 + q[j * 4 + 2] * 0.11) / 255; }
      else for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) dep[y * w + x] = rd(x / (w - 1), y / (h - 1)) * 4;
      return { P: grad(lum, w, h), D: grad(dep, w, h), w: w, h: h };
    }
    function score(G, s, dx, dy) {
      // normalised cross-correlation of the two edge maps, so no scale or shift wins just by covering more edges
      var w = G.w, h = G.h, sum = 0, dd = 0, pp = 0, m = Math.round(w * 0.08);
      for (var y = m; y < h - m; y += 1) { var sy = Math.round((y / (h - 1) - 0.5) * s * (h - 1) + (h - 1) / 2 + dy); if (sy < 0 || sy >= h) continue;
        for (var x = m; x < w - m; x += 1) { var sx = Math.round((x / (w - 1) - 0.5) * s * (w - 1) + (w - 1) / 2 + dx); if (sx < 0 || sx >= w) continue;
          var pv = G.P[y * w + x], dv = G.D[sy * w + sx]; sum += pv * dv; dd += dv * dv; pp += pv * pv; } }
      return sum / Math.sqrt(dd * pp + 1e-9);
    }
    var best = { v: -1, s: 1, dx: 0, dy: 0 }, G = at(160, 90);
    for (var s = 0.97; s <= 1.0301; s += 0.005) for (var dy = -6; dy <= 6; dy++) for (var dx = -6; dx <= 6; dx++) { var v = score(G, s, dx, dy); if (v > best.v) best = { v: v, s: s, dx: dx, dy: dy }; }
    var G2 = at(320, 180), b2 = { v: -1 };
    for (var s2 = best.s - 0.005; s2 <= best.s + 0.0051; s2 += 0.0025) for (var dy2 = best.dy * 2 - 2; dy2 <= best.dy * 2 + 2; dy2++) for (var dx2 = best.dx * 2 - 2; dx2 <= best.dx * 2 + 2; dx2++) { var v2 = score(G2, s2, dx2, dy2); if (v2 > b2.v) b2 = { v: v2, s: s2, dx: dx2, dy: dy2 }; }
    // not confident (the best fit sits on the edge of the search): leave the picture where it is
    if (Math.abs(b2.dx) >= 13 || Math.abs(b2.dy) >= 13 || b2.s <= 0.9705 || b2.s >= 1.0295) return { s: 1, dx: 0, dy: 0 };
    return { s: b2.s, dx: b2.dx / 319, dy: b2.dy / 179 };
  }
  // fill a picture's masked pixels from round about (push-pull), for the layer behind the building
  function inpaint(img, maskAt, w, h) {
    var p = pixels(img, w, h), lv = [{ w: w, h: h, c: new Float32Array(w * h * 3), a: new Float32Array(w * h) }], hid = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var i = y * w + x, keep = maskAt(x / (w - 1), y / (h - 1)) ? 0 : 1; lv[0].a[i] = keep; hid[i] = 1 - keep; for (var c = 0; c < 3; c++) lv[0].c[i * 3 + c] = p[i * 4 + c] * keep; }
    while (lv[lv.length - 1].w > 2 && lv[lv.length - 1].h > 2) { var L = lv[lv.length - 1], nw = Math.ceil(L.w / 2), nh = Math.ceil(L.h / 2), N = { w: nw, h: nh, c: new Float32Array(nw * nh * 3), a: new Float32Array(nw * nh) };
      for (var yy = 0; yy < L.h; yy++) for (var xx = 0; xx < L.w; xx++) { var j = (yy >> 1) * nw + (xx >> 1), k = yy * L.w + xx; N.a[j] += L.a[k] / 4; for (var c2 = 0; c2 < 3; c2++) N.c[j * 3 + c2] += L.c[k * 3 + c2] / 4; }
      lv.push(N); }
    for (var l = lv.length - 2; l >= 0; l--) { var F = lv[l], C = lv[l + 1];
      for (var y3 = 0; y3 < F.h; y3++) for (var x3 = 0; x3 < F.w; x3++) { var q = y3 * F.w + x3, r = (y3 >> 1) * C.w + (x3 >> 1), t = Math.min(1, F.a[q]), ca = Math.max(1e-6, C.a[r]);
        for (var c3 = 0; c3 < 3; c3++) F.c[q * 3 + c3] = F.c[q * 3 + c3] + (1 - t) * (C.c[r * 3 + c3] / ca) * Math.max(0, 1 - F.a[q]) / Math.max(1e-6, 1 - F.a[q] || 1);
        F.a[q] = Math.max(F.a[q], 1); } }
    var cv2 = document.createElement("canvas"); cv2.width = w; cv2.height = h; var x2c = cv2.getContext("2d"), id = x2c.createImageData(w, h);
    for (var n = 0; n < w * h; n++) { for (var c4 = 0; c4 < 3; c4++) id.data[n * 4 + c4] = Math.min(255, lv[0].c[n * 3 + c4]); id.data[n * 4 + 3] = 255; }
    // the smooth fill above is only the fallback: along each row the hidden run takes the real background beside it,
    // mirrored (left half from the left, right half from the right), so a sliver opening at the building's edge shows
    // trees, sky and street with their own texture rather than a smudge
    for (var my = 0; my < h; my++) for (var mx = 0; mx < w; mx++) {
      if (!hid[my * w + mx] || (mx > 0 && hid[my * w + mx - 1])) continue;
      var ra = mx, rb2 = mx; while (rb2 + 1 < w && hid[my * w + rb2 + 1]) rb2++;
      for (var xx2 = ra; xx2 <= rb2; xx2++) {
        var leftSide = xx2 - ra < rb2 - xx2, src = leftSide ? ra - 1 - (xx2 - ra) : rb2 + 1 + (rb2 - xx2);
        if (src < 0 || src >= w || hid[my * w + src]) { src = leftSide ? rb2 + 1 + (rb2 - xx2) : ra - 1 - (xx2 - ra); if (src < 0 || src >= w || hid[my * w + src]) continue; }
        for (var c5 = 0; c5 < 3; c5++) id.data[(my * w + xx2) * 4 + c5] = p[(my * w + src) * 4 + c5];
      }
      mx = rb2;
    }
    x2c.putImageData(id, 0, 0); return cv2;
  }
  function sh(t, s) { var x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }
  var pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec3 p; attribute vec2 t; uniform mat4 mvp; varying vec2 vt; void main(){ vt = t; gl_Position = mvp * vec4(p, 1.0); }"));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, "precision mediump float; varying vec2 vt; uniform sampler2D tex; void main(){ gl_FragColor = texture2D(tex, vt); if (gl_FragColor.a < 0.02) discard; }"));
  gl.linkProgram(pr); gl.useProgram(pr);
  var aP = gl.getAttribLocation(pr, "p"), aT = gl.getAttribLocation(pr, "t"), uM = gl.getUniformLocation(pr, "mvp");
  function texture(src, rgba) { var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fmt = rgba ? gl.RGBA : gl.RGB; gl.texImage2D(gl.TEXTURE_2D, 0, fmt, fmt, gl.UNSIGNED_BYTE, src); return t; }
  var layers = [], skyRGB = [0.9, 0.92, 0.95], tanY = info.tanY, ia = 1, pivot = 30, tx = 0, ty = 0, cx = 0, cy = 0, user = 0, t0 = 0;
  function zOf(g) { return g <= 0.004 ? info.far * SKY : info.near + (1 - g) * (info.far - info.near); }
  function mesh(rd, A, tex, cut, front, push) {
    var HH = null, R = U32 ? 480 : 240, GX = ia >= 1 ? R + 1 : Math.round(R * ia) + 1, GY = ia >= 1 ? Math.round(R / ia) + 1 : R + 1, pos = new Float32Array(GX * GY * 3), uv = new Float32Array(GX * GY * 2), Z = new Float32Array(GX * GY), tanX = tanY * ia;
    for (var j = 0; j < GY; j++) for (var i = 0; i < GX; i++) { var u = i / (GX - 1), v = j / (GY - 1), k = j * GX + i;
      if (cut && !HH) HH = new Uint8Array((R + 2) * (R + 2) * 4);
      var z = zOf(rd(A.u(u, v), A.v(u, v))); if (cut && A.cap) { var cz = A.cap(u, v); if (cz) z = cz; if (A.cap(u, v, true)) HH[k] = 1; } Z[k] = z;
      uv[k * 2] = u; uv[k * 2 + 1] = v; }
    // the building, grown round its outline (7 cells sideways, 3 up and down): a painted wall a few pixels past the model's edge turns with the
    // house instead of tearing off with the background (jagged edges)
    if (cut && A.near1) {
      var HS = new Uint8Array(GX * GY);
      for (var hj = 0; hj < GY; hj++) for (var hi2 = 0; hi2 < GX; hi2++) { HS[hj * GX + hi2] = A.near1(hi2 / (GX - 1), hj / (GY - 1)) ? 1 : 0; if (HS[hj * GX + hi2]) HH[hj * GX + hi2] = 1; }
      var Z0 = Z.slice(), GR = 3, GRX = 7;
      for (var gj = 0; gj < GY; gj++) for (var gi = 0; gi < GX; gi++) { var gk = gj * GX + gi; if (HS[gk]) continue; var best = Infinity;
        for (var dj2 = -GR; dj2 <= GR; dj2++) for (var di2 = -GRX; di2 <= GRX; di2++) { var nj = gj + dj2, ni = gi + di2; if (nj < 0 || nj >= GY || ni < 0 || ni >= GX) continue; var nk = nj * GX + ni; if (HS[nk] && Z0[nk] < best) best = Z0[nk]; }
        if (best < Z[gk]) { Z[gk] = best; HH[gk] = 1; } }
    }
    // the layer behind: where the building stood the ground has a hole (sky depth); carry the ground up from below it
    if (front) for (var ci = 0; ci < GX; ci++) { var last = null; for (var rj = GY - 1; rj >= 0; rj--) { var kk = rj * GX + ci, uu = ci / (GX - 1), vv = rj / (GY - 1);
      if (Z[kk] < info.far * 1.2) last = Z[kk]; else if (last !== null && zOf(front(A.u(uu, vv), A.v(uu, vv))) < info.far * 1.2) Z[kk] = last; } }
    // the far edge of the model's ground (where its depth runs out) to the sky: a ramp, not a cliff, so whatever the
    // picture has on the horizon (rocks, sea, far trees) stays in one piece instead of tearing along that line.
    // Only from far-away ground: a roof against the sky still cuts cleanly.
    for (var rc = 0; rc < GX; rc++) { var prev = null; for (var rr = GY - 1; rr >= 0; rr--) { var kr = rr * GX + rc;
      if (Z[kr] > info.far * 1.2 && prev !== null && prev >= info.far * 0.85) Z[kr] = Math.min(Z[kr], prev * 1.025); prev = Z[kr]; } }
    for (var k2 = 0; k2 < GX * GY; k2++) { var u2 = uv[k2 * 2], v2 = uv[k2 * 2 + 1], z2 = Z[k2] * (push || 1);
      pos[k2 * 3] = (2 * u2 - 1) * tanX * z2; pos[k2 * 3 + 1] = (1 - 2 * v2) * tanY * z2; pos[k2 * 3 + 2] = -z2; }
    var idx = [];
    for (var j2 = 0; j2 < GY - 1; j2++) for (var i2 = 0; i2 < GX - 1; i2++) { var a = j2 * GX + i2, b = a + 1, c = a + GX, d = c + 1;
      for (var tri of [[a, c, b], [b, c, d]]) { var lo = Math.min(Z[tri[0]], Z[tri[1]], Z[tri[2]]), hi = Math.max(Z[tri[0]], Z[tri[1]], Z[tri[2]]); // the picture splits only where the building (with its grown edge and the band over its roof) meets what is
        // behind it; anywhere else a steep step just stretches a little, so no stray line opens in the sky or the ground
        var split = cut && hi / lo >= 1.05 && (!HH || (HH[tri[0]] + HH[tri[1]] + HH[tri[2]]) % 3 !== 0);
        if (!split) idx.push(tri[0], tri[1], tri[2]); } }
    var bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    var bt = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bt); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    var bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, U32 ? new Uint32Array(idx) : new Uint16Array(idx), gl.STATIC_DRAW);
    return { bp: bp, bt: bt, bi: bi, n: idx.length, tex: tex, Z: Z, GX: GX, GY: GY };
  }
  // ---- the layered turn: three meshes, nothing cut and nothing guessed ----
  function buffers(Z, GX, GY, tex) {
    var tanX = tanY * ia, pos = new Float32Array(GX * GY * 3), uv = new Float32Array(GX * GY * 2), idx = [];
    for (var j = 0; j < GY; j++) for (var i = 0; i < GX; i++) { var k = j * GX + i, u = i / (GX - 1), v = j / (GY - 1), z = Z[k];
      uv[k * 2] = u; uv[k * 2 + 1] = v; pos[k * 3] = (2 * u - 1) * tanX * z; pos[k * 3 + 1] = (1 - 2 * v) * tanY * z; pos[k * 3 + 2] = -z; }
    for (var j2 = 0; j2 < GY - 1; j2++) for (var i2 = 0; i2 < GX - 1; i2++) { var a = j2 * GX + i2; idx.push(a, a + GX, a + 1, a + 1, a + GX, a + GX + 1); }
    var bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    var bt = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bt); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    var bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, U32 ? new Uint32Array(idx) : new Uint16Array(idx), gl.STATIC_DRAW);
    return { bp: bp, bt: bt, bi: bi, n: idx.length, tex: tex, Z: Z, GX: GX, GY: GY };
  }
  // every unset cell takes the depth of the nearest set one (breadth first), up to max steps away
  function nearest(Z, set, GX, GY, max) {
    var q = new Int32Array(GX * GY), d = new Int16Array(GX * GY).fill(-1), h = 0, t = 0;
    for (var k = 0; k < GX * GY; k++) if (set[k]) { q[t++] = k; d[k] = 0; }
    while (h < t) { var c = q[h++]; if (d[c] >= max) continue; var x = c % GX, y = (c / GX) | 0;
      for (var s2 = 0; s2 < 4; s2++) { var nx = x + (s2 === 0 ? 1 : s2 === 1 ? -1 : 0), ny = y + (s2 === 2 ? 1 : s2 === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= GX || ny >= GY) continue; var nk = ny * GX + nx; if (d[nk] >= 0) continue; d[nk] = d[c] + 1; Z[nk] = Z[c]; q[t++] = nk; } }
    return d;
  }
  // unset cells settle to the average of their neighbours (Jacobi steps), set cells hold their value
  function smooth(Z, set, GX, GY, steps) {
    var T = new Float32Array(Z);
    for (var s = 0; s < steps; s++) {
      for (var y = 0; y < GY; y++) for (var x = 0; x < GX; x++) { var k = y * GX + x; if (set[k]) continue;
        var a = 0, n = 0; if (x > 0) { a += Z[k - 1]; n++; } if (x < GX - 1) { a += Z[k + 1]; n++; } if (y > 0) { a += Z[k - GX]; n++; } if (y < GY - 1) { a += Z[k + GX]; n++; }
        T[k] = a / n; }
      for (var k2 = 0; k2 < Z.length; k2++) if (!set[k2]) Z[k2] = T[k2];
    }
  }
  function startLayers(rd, rb, A) {
    var R = U32 ? 480 : 240, GX = ia >= 1 ? R + 1 : Math.round(R * ia) + 1, GY = ia >= 1 ? Math.round(R / ia) + 1 : R + 1, N = GX * GY;
    var at = function (i, j) { var u = i / (GX - 1), v = j / (GY - 1); return [A.u(u, v), A.v(u, v)]; };
    // the background: the ground without the building, its far edge eased into the sky
    var Zb = new Float32Array(N);
    for (var j = 0; j < GY; j++) for (var i = 0; i < GX; i++) { var d = at(i, j); Zb[j * GX + i] = zOf(rb(d[0], d[1])); }
    // a hole in the ground (a garage ramp, a light well) is narrower than the picture's own idea of it: the painted
    // railing, walls and dark opening would sit at different depths and warp as the view turns. Cover every narrow
    // hole at ground level (an opening of the depth: nearest over a window, then farthest), so it moves as one piece.
    // Ground sloping away is a smooth ramp in depth and comes through unchanged.
    var RW = Math.round(GX / 16), tmp = new Float32Array(N), op = new Float32Array(N);
    var pass1 = function (src, dst, horiz, mn) { for (var y = 0; y < GY; y++) for (var x = 0; x < GX; x++) { var v = mn ? Infinity : -Infinity;
      for (var t = -RW; t <= RW; t++) { var xx = horiz ? x + t : x, yy = horiz ? y : y + t; if (xx < 0 || yy < 0 || xx >= GX || yy >= GY) continue; var w = src[yy * GX + xx]; v = mn ? Math.min(v, w) : Math.max(v, w); }
      dst[y * GX + x] = v; } };
    pass1(Zb, tmp, true, true); pass1(tmp, op, false, true); pass1(op, tmp, true, false); pass1(tmp, op, false, false);
    for (var ko = 0; ko < N; ko++) if (Zb[ko] < info.far * 1.2 && op[ko] < Zb[ko]) Zb[ko] = op[ko];
    for (var rc = 0; rc < GX; rc++) { var prev = null; for (var rr = GY - 1; rr >= 0; rr--) { var kr = rr * GX + rc;
      if (Zb[kr] > info.far * 1.2 && prev !== null && prev >= info.far * 0.85) Zb[kr] = Math.min(Zb[kr], prev * 1.025); prev = Zb[kr]; } }
    // the building: the model's depth where the model is, and the nearest of it wherever Gemini painted a little more
    var Zh = new Float32Array(N), seed = new Uint8Array(N);
    for (var j3 = 0; j3 < GY; j3++) for (var i3 = 0; i3 < GX; i3++) { var k3 = j3 * GX + i3, d3 = at(i3, j3), zf = zOf(rd(d3[0], d3[1])); if (zf < Zb[k3] - 0.2) { Zh[k3] = zf; seed[k3] = 1; } }
    // doors and windows: the model's depth looks into them (a door opening shows the room behind it), so their pixels
    // would sit metres behind the wall and slide off it as the picture turns (the door handle floating, the jambs
    // smeared). A cell with nearer wall on both sides of it, within about 1.4 m either way, is a recess: it drops out
    // and takes the wall's own depth from the smoothing below. Sloping side walls are nearer on one side only, so stay.
    var tanX0 = tanY * ia, rec = new Uint8Array(N);
    for (var y6 = 0; y6 < GY; y6++) for (var x6 = 1; x6 < GX - 1; x6++) { var k9 = y6 * GX + x6; if (!seed[k9]) continue;
      var z9 = Zh[k9], R6 = Math.min(60, Math.ceil(1.4 / (2 * tanX0 * z9 / (GX - 1)))), nl = false, nr = false;
      for (var r6 = 1; r6 <= R6 && !(nl && nr); r6++) {
        if (!nl && x6 - r6 >= 0 && seed[k9 - r6] && Zh[k9 - r6] < z9 - 0.12) nl = true;
        if (!nr && x6 + r6 < GX && seed[k9 + r6] && Zh[k9 + r6] < z9 - 0.12) nr = true;
      }
      if (nl && nr) rec[k9] = 1; }
    for (var k10 = 0; k10 < N; k10++) if (rec[k10]) seed[k10] = 0;
    // the depth map is soft at the model's outline, so the last cells sit partway to the ground and would slide with
    // it (a wavy wall edge): drop a band of 2 cells there and let the wall's own depth carry out to the edge
    for (var pass = 0; pass < 2; pass++) { var er = new Uint8Array(seed);
      for (var y5 = 0; y5 < GY; y5++) for (var x5 = 0; x5 < GX; x5++) { var k8 = y5 * GX + x5; if (!seed[k8]) continue;
        if (x5 === 0 || y5 === 0 || x5 === GX - 1 || y5 === GY - 1 || !seed[k8 - 1] || !seed[k8 + 1] || !seed[k8 - GX] || !seed[k8 + GX]) er[k8] = 0; }
      seed = er; }
    var dh = nearest(Zh, seed, GX, GY, 200);
    for (var k4 = 0; k4 < N; k4++) if (dh[k4] < 0) Zh[k4] = Zb[k4];
    // the nearest fill comes in steps (each row or column copies a different edge cell), which jag as it turns:
    // relax the filled cells into a smooth surface between the model's edges (the model's own cells stay put)
    smooth(Zh, seed, GX, GY, 160);
    var mk = [buffers(Zb, GX, GY, texture(imgs.back)), buffers(Zh, GX, GY, texture(imgs.bld, true))];
    // what stands in front: each piece stands upright where it meets the ground; a tree's crown takes its trunk's depth
    if (imgs.fore) {
      var fa = pixels(imgs.fore, GX, GY), on = new Uint8Array(N), comp = new Int32Array(N).fill(-1), Zf = new Float32Array(N), fset = new Uint8Array(N);
      for (var k5 = 0; k5 < N; k5++) on[k5] = fa[k5 * 4 + 3] > 100 ? 1 : 0;
      var nc = 0, stack = [];
      for (var k6 = 0; k6 < N; k6++) { if (!on[k6] || comp[k6] >= 0) continue;
        var cells = []; stack.push(k6); comp[k6] = nc;
        while (stack.length) { var c = stack.pop(); cells.push(c); var x = c % GX, y = (c / GX) | 0;
          for (var s3 = 0; s3 < 4; s3++) { var nx = x + (s3 === 0 ? 1 : s3 === 1 ? -1 : 0), ny = y + (s3 === 2 ? 1 : s3 === 3 ? -1 : 0);
            if (nx < 0 || ny < 0 || nx >= GX || ny >= GY) continue; var nk = ny * GX + nx; if (on[nk] && comp[nk] < 0) { comp[nk] = nc; stack.push(nk); } } }
        // per column, the lowest cell; columns that reach down near the piece's foot stand on the ground there
        var low = {}, top = GY, bot = 0;
        for (var ci = 0; ci < cells.length; ci++) { var cx = cells[ci] % GX, cy = (cells[ci] / GX) | 0; if (!(cx in low) || cy > low[cx]) low[cx] = cy; if (cy < top) top = cy; if (cy > bot) bot = cy; }
        var reach = bot - (bot - top) * 0.3, foot = {};
        for (var col in low) if (low[col] >= reach) { var g = at(+col, Math.min(GY - 1, low[col] + 1)); foot[col] = zOf(rb(g[0], g[1])); }
        var cols = Object.keys(foot).map(Number);
        for (var ce = 0; ce < cells.length; ce++) { var ex = cells[ce] % GX, zz = foot[ex];
          if (zz === undefined) { var bestC = cols[0]; for (var q2 = 0; q2 < cols.length; q2++) if (Math.abs(cols[q2] - ex) < Math.abs(bestC - ex)) bestC = cols[q2]; zz = foot[bestC]; }
          Zf[cells[ce]] = Math.min(zz, Zb[cells[ce]]); fset[cells[ce]] = 1; }
        nc++;
      }
      var df = nearest(Zf, fset, GX, GY, 12);
      for (var k7 = 0; k7 < N; k7++) if (df[k7] < 0) Zf[k7] = Zb[k7];
      mk.push(buffers(Zf, GX, GY, texture(imgs.fore, true)));
    }
    for (var m = 0; m < mk.length; m++) layers.push(mk[m]);
    var cK = Math.floor(GY / 2) * GX + Math.floor(GX / 2); pivot = dh[cK] >= 0 ? Zh[cK] : (info.near + info.far) / 2;
    var top2 = pixels(imgs.col, 32, 18), sr = 0, sg = 0, sb = 0; for (var qq = 0; qq < 64; qq++) { sr += top2[qq * 4]; sg += top2[qq * 4 + 1]; sb += top2[qq * 4 + 2]; }
    skyRGB = [sr / 64 / 255, sg / 64 / 255, sb / 64 / 255];
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    // colour blends by the cut-out's alpha, while the canvas itself stays opaque (else the page shows through the soft edges)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    t0 = performance.now(); raf = requestAnimationFrame(frame);
    if (o.onAlign) o.onAlign(A);
  }
  function start() {
    if (stopped) return;
    ia = imgs.col.naturalWidth / imgs.col.naturalHeight;
    var rd = depthReader(imgs.dep), rb = imgs.bg ? depthReader(imgs.bg) : null, A = align(rd);
    // picture (u, v) -> depth (u, v): a measured affine, or the search's scale and shift
    var m = A.m || [A.s, 0, 0.5 - 0.5 * A.s + A.dx, 0, A.s, 0.5 - 0.5 * A.s + A.dy];
    A.u = function (u, v) { return m[0] * u + m[1] * v + m[2]; }; A.v = function (u, v) { return m[3] * u + m[4] * v + m[5]; }; A.m = m;
    if (o.layers && rb && imgs.back && imgs.bld) return startLayers(rd, rb, A);
    // the building, grown a little: a painted building is never exactly the model's size, and any of its wall left in
    // the back layer would show as a copy beside it when the view turns
    var near1 = function (u, v) { var du = A.u(u, v), dv = A.v(u, v), zf = zOf(rd(du, dv)), zb = rb ? zOf(rb(du, dv)) : info.far * SKY; return zf < zb * 0.97; };
    // the roof's own things (a pavilion, umbrellas, rails, plants) are left out of the depth, so a painted picture can
    // put its own: whatever stands in a band about 3 m tall over the roofline goes with the building, not the sky behind
    var CN = 360, capTop = new Float32Array(CN).fill(2), capBot = new Float32Array(CN), capZ = new Float32Array(CN), CAPM = o.cap == null ? 3 : o.cap;
    for (var ci = 0; ci < CN; ci++) { var cu = ci / (CN - 1); for (var cvv = 0; cvv <= 1; cvv += 1 / 450) if (near1(cu, cvv)) { var zt = zOf(rd(A.u(cu, cvv), A.v(cu, cvv))); capZ[ci] = zt; capBot[ci] = cvv; capTop[ci] = cvv - CAPM / (2 * tanY * zt); break; } }
    // only the roofline: from its highest point follow the top edge left and right while it runs on smoothly; past a
    // jump the first thing met is something low (a ramp wall, a railing), and a band over that would lift the garden
    var cm = 0; for (var c0 = 0; c0 < CN; c0++) if (capTop[c0] <= 1 && (capTop[cm] > 1 || capBot[c0] < capBot[cm])) cm = c0;
    var keepC = new Uint8Array(CN); if (capTop[cm] <= 1) { keepC[cm] = 1;
      // a step smaller than the band itself (a stair overrun on the roof) is still the roofline; a ramp wall far below is not
      var near_ = function (a, b2) { return Math.abs(capBot[a] - capBot[b2]) < Math.max(0.015, 1.2 * (capBot[b2] - capTop[b2])); };
      for (var cr = cm + 1; cr < CN && capTop[cr] <= 1 && near_(cr, cr - 1); cr++) keepC[cr] = 1;
      for (var cl = cm - 1; cl >= 0 && capTop[cl] <= 1 && near_(cl, cl + 1); cl--) keepC[cl] = 1; }
    for (var ck = 0; ck < CN; ck++) if (!keepC[ck]) { capTop[ck] = 2; capBot[ck] = 0; }
    // a smooth band: its top and depth averaged over neighbouring columns (a stair overrun on the roof would otherwise
    // leave a step, and a step is a thin cut that shows as a line in the sky), and at each end it runs on a little past
    // the corner, getting lower until it is gone
    var cT = capTop.slice(), cB = capBot.slice(), cZ = capZ.slice(), SR = 8, E = 14, first = -1, last = -1;
    for (var cj = 0; cj < CN; cj++) if (capTop[cj] <= 1) { if (first < 0) first = cj; last = cj; }
    if (first >= 0) {
      for (var cj2 = first; cj2 <= last; cj2++) { var sT = 0, sZ = 0, nS = 0;
        for (var dj = -SR; dj <= SR; dj++) { var cn = cj2 + dj; if (cn < first || cn > last || capTop[cn] > 1) continue; sT += capTop[cn]; sZ += capZ[cn]; nS++; }
        if (nS) { cT[cj2] = Math.min(capTop[cj2] > 1 ? 2 : capTop[cj2], sT / nS); cZ[cj2] = sZ / nS; if (capTop[cj2] > 1) cB[cj2] = capBot[cj2 - 1] || capBot[cj2 + 1]; } }
      for (var side = -1; side <= 1; side += 2) { var end = side < 0 ? first : last, hgt = cB[end] - cT[end];
        for (var d = 1; d <= E; d++) { var ce = end + side * d; if (ce < 0 || ce >= CN) break; var f = 1 - d / (E + 1);
          if (capTop[ce] <= 1) continue; cB[ce] = cB[end]; cZ[ce] = cZ[end]; cT[ce] = cB[end] - hgt * f; } }
    }
    // over the band the depth eases from the roof's out to the background's (in equal steps of ratio, so nothing is
    // cut there): open sky in it stretches a little instead of breaking off in a slab that turns with the house
    A.cap = !CAPM ? function () { return 0; } : function (u, v, hard) {
      var c = Math.round(Math.min(1, Math.max(0, u)) * (CN - 1)); if (cT[c] > 1 || v >= (cB[c] || cT[c]) + 0.002 || near1(u, v)) return 0;
      if (v >= cT[c]) return cZ[c];
      if (hard) return 0;
      var rv = CAPM / (2 * tanY * cZ[c]), t = (cT[c] - v) / rv; if (t >= 1) return 0;
      var zb = zOf(rd(A.u(u, v), A.v(u, v))); if (zb <= cZ[c]) return 0;
      return Math.exp(Math.log(cZ[c]) + (Math.log(zb) - Math.log(cZ[c])) * t);
    };
    A.near1 = near1;
    var mask = function (u, v) { if (A.cap(u, v, true)) return true; for (var oy = -1; oy <= 1; oy++) for (var ox = -2; ox <= 2; ox++) if (near1(u + ox * 0.016, v + oy * 0.028)) return true; return false; };
    var front = mesh(rd, A, texture(imgs.col), true);
    // the sharp picture first; the filled-in layer behind only shows through the gaps that open at the edges
    layers.push(front);
    if (rb) layers.push(mesh(rb, A, texture(inpaint(imgs.col, mask, 640, Math.round(640 / ia))), false, rd, 1.01));
    pivot = front.Z[Math.floor(front.GY / 2) * front.GX + Math.floor(front.GX / 2)]; if (pivot > info.far * 1.2) pivot = (info.near + info.far) / 2;
    var top = pixels(imgs.col, 32, 18), sr = 0, sg = 0, sb = 0; for (var q = 0; q < 32 * 2; q++) { sr += top[q * 4]; sg += top[q * 4 + 1]; sb += top[q * 4 + 2]; }
    skyRGB = [sr / 64 / 255, sg / 64 / 255, sb / 64 / 255];
    gl.enable(gl.DEPTH_TEST); t0 = performance.now(); raf = requestAnimationFrame(frame);
    if (o.onAlign) o.onAlign(A);
  }
  function move(x, y) { tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y)); user = performance.now(); }
  var el = o.listen || cv;
  el.addEventListener("pointermove", function (e) { var r = cv.getBoundingClientRect(); move((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); });
  if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) el.addEventListener("click", function ask() { DeviceOrientationEvent.requestPermission().catch(function () {}); el.removeEventListener("click", ask); });
  window.addEventListener("deviceorientation", function (e) { if (e.gamma == null) return; move(Math.max(-1, Math.min(1, e.gamma / 25)), Math.max(-1, Math.min(1, (e.beta - 45) / 25))); });
  function mul(a, b) { var r = new Float32Array(16); for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    var w = Math.round(cv.clientWidth * Math.min(2, devicePixelRatio)), h = Math.round(cv.clientHeight * Math.min(2, devicePixelRatio));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (now - user > 2500) { var k = (now - t0) / 1000; tx = Math.sin(k * 0.5) * 0.85; ty = Math.sin(k * 0.37) * 0.3; }
    cx += (tx - cx) * 0.07; cy += (ty - cy) * 0.07;
    // projection: the picture's own field of view, zoomed a little so the edges never show while turning
    var ca = w / h, zoom = 1.1, tY = ca > ia ? (tanY * ia / ca) / zoom : tanY / zoom, tX = tY * ca, n = info.near * 0.2, f = info.far * SKY * 2;
    var P = new Float32Array([1 / tX, 0, 0, 0, 0, 1 / tY, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0]);
    // the scene turns round a point in the middle of the building: yaw with the mouse left/right, a little pitch up/down
    var ay = -cx * YAW, ax = -cy * PITCH, cY = Math.cos(ay), sY = Math.sin(ay), cX = Math.cos(ax), sX = Math.sin(ax);
    var Ry = new Float32Array([cY, 0, -sY, 0, 0, 1, 0, 0, sY, 0, cY, 0, 0, 0, 0, 1]), Rx = new Float32Array([1, 0, 0, 0, 0, cX, sX, 0, 0, -sX, cX, 0, 0, 0, 0, 1]);
    var T1 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -pivot, 1]), T0 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, pivot, 1]);
    var M = mul(P, mul(T1, mul(Rx, mul(Ry, T0))));
    gl.viewport(0, 0, w, h); gl.clearColor(skyRGB[0], skyRGB[1], skyRGB[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uM, false, M);
    for (var L of layers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, L.bp); gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, L.bt); gl.enableVertexAttribArray(aT); gl.vertexAttribPointer(aT, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, L.bi); gl.bindTexture(gl.TEXTURE_2D, L.tex); gl.drawElements(gl.TRIANGLES, L.n, U32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    }
  }
  return { stop: function () { stopped = true; cancelAnimationFrame(raf); var lc = gl.getExtension("WEBGL_lose_context"); if (lc) lc.loseContext(); } };
}`;

let turnRuntime = null;
/** The turn view: the picture projected onto the model's depth, turning a few degrees with the mouse or phone.
 *  info = { near, far, tanY, precise } from the depth pass. Returns { stop }, or null without WebGL. */
export function turnView(canvas, { color, depth, depthBg, info }, opts = {}) {
  turnRuntime ??= new Function(TURN_RUNTIME + "\nreturn napfoldTurn;")();
  return turnRuntime(canvas, color, depth, depthBg, info, opts);
}
export function turnHTML({ colorURL, depthURL, depthBgURL, info, align = null, title = "Napfold", caption = "", layers = null }) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<!-- A 3D photo made with Napfold (napfold.com): the picture on the building's real shape, turning with the mouse.
     One file: the picture and its depth are inside. To use it on a site, put this file in an <iframe>. -->
<style>html,body{margin:0;height:100%;background:#0b1d3f}canvas{display:block;width:100vw;height:100vh}
.cap{position:fixed;left:24px;bottom:22px;color:#fff;font:600 15px/1.3 "Segoe UI",system-ui,sans-serif;text-shadow:0 1px 8px rgba(0,0,0,.45)}
.cap small{display:block;font-weight:400;opacity:.8}</style></head>
<body><canvas id="view" aria-label="${esc(title)}"></canvas>${caption ? `<div class="cap">${esc(caption)}<small>Move the mouse, or tilt your phone</small></div>` : ""}
<script>${TURN_RUNTIME}</script>
<script>napfoldTurn(document.getElementById("view"), ${JSON.stringify(colorURL)}, ${JSON.stringify(depthURL)}, ${JSON.stringify(depthBgURL || "")}, ${JSON.stringify(info)}, { listen: document${align ? `, align: ${JSON.stringify(align)}` : ", align: false"}${layers ? `, layers: ${JSON.stringify(layers)}` : ""} });</script>
</body></html>
`;
}
