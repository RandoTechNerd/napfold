// Sketch-reader proxy for the public demo (napfold.com, served at api.napfold.com). The page calls this instead of
// api.anthropic.com when the visitor has no key of their own. The Anthropic key lives only here, as a Worker
// secret (wrangler secret put ANTHROPIC_API_KEY), never in the page.
//
// What it allows: POST /v1/messages for the reader model only, with a capped size and output, from the site's own
// origin. Limits: READS_PER_IP_DAY per visitor and READS_PER_DAY for everyone, counted in the RATE KV namespace.
// The fix-up rounds of one read (up to 3 calls) count as one read: the page sends the same x-fpl-read id.
// Hard backstop: set a monthly spend limit on the key in the Anthropic console as well.
//
// Demo lock: reads and renders need an unlock pass. POST /unlock with the access code (Worker secret UNLOCK_CODE)
// returns a pass signed with TOKEN_KEY (HMAC-SHA256, 30 days); the page sends it as x-napfold-token. Wrong codes
// are limited to UNLOCK_TRIES_PER_HOUR per visitor. Without a pass the site is the demo: samples, editing, 3D.

const ALLOWED_MODELS = ["claude-opus-5-5"];
const MAX_BODY = 12 * 1024 * 1024;      // a 1600 px sketch or a small PDF, base64, plus the guide
const MAX_OUTPUT = 64000;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get("origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = {
      "access-control-allow-origin": okOrigin ? origin : allowed[0] || "null",
      "access-control-allow-headers": "content-type, authorization, x-napfold-token, anthropic-version, anthropic-beta, x-api-key, x-fpl-read, anthropic-dangerous-direct-browser-access, x-stainless-arch, x-stainless-helper-method, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-max-age": "86400",
      vary: "origin",
    };
    const fail = (status, message) => new Response(JSON.stringify({ type: "error", error: { type: "proxy_error", message } }), { status, headers: { ...cors, "content-type": "application/json" } });

    // preflight: for our own pages, allow whatever headers the browser asks about (SDK updates add new x-stainless-* ones)
    if (req.method === "OPTIONS") {
      const asked = req.headers.get("access-control-request-headers");
      const h = okOrigin && asked ? { ...cors, "access-control-allow-headers": asked } : cors;
      return new Response(null, { status: okOrigin ? 204 : 403, headers: h });
    }
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/unlock") return unlock(req, env, cors, fail, okOrigin);
    if (req.method === "POST" && url.pathname === "/subscribe") return subscribe(req, env, cors, fail, okOrigin);
    if (req.method === "POST" && url.pathname === "/terrain") return terrain(req, env, cors, fail, okOrigin, await checkPass(req.headers.get("x-napfold-token"), env));
    const pass = await checkPass(req.headers.get("x-napfold-token"), env);
    if (req.method === "POST" && url.pathname === "/gemini/render") return render(req, env, cors, fail, okOrigin, pass);
    if (req.method === "POST" && url.pathname === "/gemini/video") return video(req, env, cors, fail, okOrigin, pass);
    if (req.method === "POST" && url.pathname === "/meshy") return meshy(req, env, cors, fail, okOrigin, pass, null);
    if (req.method === "GET" && url.pathname.startsWith("/meshy/")) return meshy(req, env, cors, fail, okOrigin, pass, decodeURIComponent(url.pathname.slice(7)));
    if (req.method !== "POST" || url.pathname !== "/v1/messages") return fail(404, "Only the sketch reader is served here.");
    if (!okOrigin) return fail(403, "This reader only works from the Napfold page.");
    if (!pass) return fail(401, "This is the demo. Enter the access code to read your own sketches, or add your own API key.");
    if (!env.ANTHROPIC_API_KEY) return fail(503, "The free reader is not switched on yet. Add your own API key for now.");
    if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return fail(413, "That file is too large. Try a smaller photo.");

    let body;
    try { body = await req.json(); } catch { return fail(400, "Bad request."); }
    if (!ALLOWED_MODELS.includes(body.model)) return fail(400, "Model not allowed.");
    if (body.tools || body.mcp_servers) return fail(400, "Tools are not allowed.");
    body.max_tokens = Math.min(Number(body.max_tokens) || 4096, MAX_OUTPUT);

    // daily limits, per visitor and overall; a retry round of the same read is free
    const day = new Date().toISOString().slice(0, 10);
    const ip = req.headers.get("cf-connecting-ip") || "unknown";
    const readId = (req.headers.get("x-fpl-read") || "").slice(0, 40);
    const seenKey = `seen:${day}:${ip}:${readId}`;
    const fresh = !readId || !(await env.RATE.get(seenKey));
    if (fresh) {
      const ipKey = `ip:${day}:${ip}`, allKey = `all:${day}`;
      const [ipN, allN] = await Promise.all([env.RATE.get(ipKey), env.RATE.get(allKey)]).then((v) => v.map((x) => Number(x || 0)));
      if (ipN >= Number(env.READS_PER_IP_DAY || 25)) return fail(429, `You have used today's ${env.READS_PER_IP_DAY || 25} reads. Come back tomorrow, or add your own API key.`);
      if (allN >= Number(env.READS_PER_DAY || 200)) return fail(429, "The free reader is busy for today. Add your own API key, or try tomorrow.");
      // KV is eventually consistent, so the counts are approximate; the console spend limit is the hard stop
      await Promise.all([
        env.RATE.put(ipKey, String(ipN + 1), { expirationTtl: 172800 }),
        env.RATE.put(allKey, String(allN + 1), { expirationTtl: 172800 }),
        readId ? env.RATE.put(seenKey, "1", { expirationTtl: 3600 }) : null,
      ]);
    }

    const headers = { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": req.headers.get("anthropic-version") || "2023-06-01" };
    const beta = req.headers.get("anthropic-beta");
    if (beta) headers["anthropic-beta"] = beta;
    const up = await fetch("https://api.anthropic.com/v1/messages" + url.search, { method: "POST", headers, body: JSON.stringify(body) });
    // stream the answer straight through
    const out = new Headers(cors);
    out.set("content-type", up.headers.get("content-type") || "application/json");
    return new Response(up.body, { status: up.status, headers: out });
  },
};

// Photoreal renders through Gemini (Nano Banana 3) for visitors without their own Gemini key. The key is the Worker
// secret GEMINI_API_KEY. One 3D view in, one picture out; RENDERS_PER_IP_DAY per visitor and RENDERS_PER_DAY overall.
const RENDER_MODEL = "gemini-nano-banana-3";
async function render(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "Renders only work from the Napfold page.");
  // pictures are open to the demo for now, a few a day; the access code raises the allowance
  const perIp = pass ? Number(env.RENDERS_PER_IP_DAY || 25) : Number(env.DEMO_RENDERS_PER_IP_DAY ?? 0);
  if (!perIp) return fail(401, `The demo shows ready-made examples. For your own pictures, email ${env.CONTACT || "the site owner"} for an access code.`);
  if (!env.GEMINI_API_KEY) return fail(503, "Free renders are not switched on yet. Add your own Gemini key for now.");
  if (Number(req.headers.get("content-length") || 0) > 8 * 1024 * 1024) return fail(413, "That view is too large.");
  let body;
  try { body = await req.json(); } catch { return fail(400, "Bad request."); }
  const image = String(body.image || ""), mime = body.mime === "image/jpeg" ? "image/jpeg" : "image/png";
  const prompt = String(body.prompt || "").slice(0, 6000), aspect = /^\d{1,2}:\d{1,2}$/.test(body.aspect || "") ? body.aspect : "16:9";
  if (!image || !prompt) return fail(400, "Send a view and a prompt.");
  // up to two reference images (the depth map of the same view), PNG or JPEG only
  const refs = (Array.isArray(body.refs) ? body.refs : []).slice(0, 2).filter((r) => r && typeof r.data === "string" && /^image\/(png|jpeg)$/.test(r.mime));
  const day = new Date().toISOString().slice(0, 10), ip = req.headers.get("cf-connecting-ip") || "unknown";
  const ipKey = `rip:${day}:${ip}`, allKey = `rall:${day}`;
  const [ipN, allN] = await Promise.all([env.RATE.get(ipKey), env.RATE.get(allKey)]).then((v) => v.map((x) => Number(x || 0)));
  if (ipN >= perIp) return fail(429, pass ? `You have used today's ${perIp} pictures. Come back tomorrow, or add your own Gemini key.` : `The demo makes ${perIp} pictures a day. Enter the access code for more, or add your own Gemini key.`);
  if (allN >= Number(env.RENDERS_PER_DAY || 100)) return fail(429, "Free renders are busy for today. Add your own Gemini key, or try tomorrow.");
  await Promise.all([env.RATE.put(ipKey, String(ipN + 1), { expirationTtl: 172800 }), env.RATE.put(allKey, String(allN + 1), { expirationTtl: 172800 })]);
  const up = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({ model: RENDER_MODEL, input: [{ type: "image", mime_type: mime, data: image }, ...refs.map((r) => ({ type: "image", mime_type: r.mime, data: r.data })), { type: "text", text: prompt }],
      response_format: { type: "image", mime_type: "image/png", image_size: "2K", aspect_ratio: aspect } }),
  });
  // a render that failed upstream does not use up the visitor's allowance
  if (!up.ok) await Promise.all([env.RATE.put(ipKey, String(ipN), { expirationTtl: 172800 }), env.RATE.put(allKey, String(allN), { expirationTtl: 172800 })]);
  const out = new Headers(cors); out.set("content-type", up.headers.get("content-type") || "application/json");
  return new Response(up.body, { status: up.status, headers: out });
}

// ---------------------------------------------------------------- unlock passes
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sign(text, env) {
  const key = await crypto.subtle.importKey("raw", enc.encode(env.TOKEN_KEY || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
async function checkPass(token, env) {
  if (!token || !env.TOKEN_KEY) return false;
  const [body, sig] = String(token).split(".");
  if (!body || !sig || sig !== (await sign(body, env))) return false;
  try { const { exp } = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))); return Date.now() < exp; } catch { return false; }
}
// same length, every character compared, so the time taken says nothing about how close a guess was
function sameText(a, b) { const x = enc.encode(a), y = enc.encode(b); let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0); return d === 0; }
async function unlock(req, env, cors, fail, okOrigin) {
  if (!okOrigin) return fail(403, "Unlock only works from the Napfold page.");
  if (!env.UNLOCK_CODE || !env.TOKEN_KEY) return fail(503, "Unlocking is not set up yet.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", hour = new Date().toISOString().slice(0, 13), triesKey = `try:${hour}:${ip}`;
  const tries = Number((await env.RATE.get(triesKey)) || 0);
  if (tries >= Number(env.UNLOCK_TRIES_PER_HOUR || 5)) return fail(429, "Too many tries. Wait an hour and try again.");
  let code = "";
  try { code = String((await req.json()).code || "").trim(); } catch { return fail(400, "Bad request."); }
  if (!sameText(code, env.UNLOCK_CODE)) { await env.RATE.put(triesKey, String(tries + 1), { expirationTtl: 7200 }); return fail(401, "That code is not right."); }
  const exp = Date.now() + 30 * 24 * 3600 * 1000, body = b64u(enc.encode(JSON.stringify({ exp })));
  return new Response(JSON.stringify({ token: `${body}.${await sign(body, env)}`, exp }), { headers: { ...cors, "content-type": "application/json" } });
}

// Videos with Gemini Omni Flash: one picture in, a short clip out (inline mp4). Unlocked visitors only.
const VIDEO_MODEL = "gemini-omni-1.2-flash";
async function video(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "Videos only work from the Napfold page.");
  if (!pass) return fail(401, `Videos need an access code. Email ${env.CONTACT || "the site owner"} to get one.`);
  if (!env.GEMINI_API_KEY) return fail(503, "Videos are not switched on yet.");
  let body;
  try { body = await req.json(); } catch { return fail(400, "Bad request."); }
  const image = String(body.image || ""), mime = body.mime === "image/png" ? "image/png" : "image/jpeg";
  const prompt = String(body.prompt || "").slice(0, 4000), aspect = body.aspect === "9:16" ? "9:16" : "16:9";
  const secs = Math.max(3, Math.min(10, Math.round(Number(body.seconds) || 8)));
  if (!image || !prompt) return fail(400, "Send a picture and a prompt.");
  const day = new Date().toISOString().slice(0, 10), ip = req.headers.get("cf-connecting-ip") || "unknown";
  const ipKey = `vip:${day}:${ip}`, allKey = `vall:${day}`;
  const [ipN, allN] = await Promise.all([env.RATE.get(ipKey), env.RATE.get(allKey)]).then((v) => v.map((x) => Number(x || 0)));
  if (ipN >= Number(env.VIDEOS_PER_IP_DAY || 5)) return fail(429, `You have made today's ${env.VIDEOS_PER_IP_DAY || 5} videos. Come back tomorrow.`);
  if (allN >= Number(env.VIDEOS_PER_DAY || 20)) return fail(429, "Videos are busy for today. Try tomorrow.");
  await Promise.all([env.RATE.put(ipKey, String(ipN + 1), { expirationTtl: 172800 }), env.RATE.put(allKey, String(allN + 1), { expirationTtl: 172800 })]);
  const up = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({ model: VIDEO_MODEL, input: [{ type: "image", mime_type: mime, data: image }, { type: "text", text: prompt }],
      response_format: { type: "video", aspect_ratio: aspect, resolution: "720p", duration: `${secs}s` } }),
  });
  if (!up.ok) await Promise.all([env.RATE.put(ipKey, String(ipN), { expirationTtl: 172800 }), env.RATE.put(allKey, String(allN), { expirationTtl: 172800 })]);
  const out = new Headers(cors); out.set("content-type", up.headers.get("content-type") || "application/json");
  return new Response(up.body, { status: up.status, headers: out });
}

// Custom props with Meshy (docs/meshy-notes.md): a prompt or a photo in, one GLB out. Unlocked visitors only, key in
// the MESHY_API_KEY secret, MESHY_PER_IP_DAY per visitor and MESHY_PER_DAY overall. The reply is NDJSON: progress lines
// while Meshy works ({ task, status, progress }), then { status: "SUCCEEDED", glb: <base64>, credits } or FAILED.
// GET /meshy/<task> picks the same task up again (same visitor only) without counting a new prop. Meshy keeps API
// outputs at most 3 days, so the page stores the GLB itself; nothing here keeps it.
const MESHY = "https://api.meshy.ai/openapi";
const MESHY_POLY = 30000;
async function meshy(req, env, cors, fail, okOrigin, pass, resume) {
  if (!okOrigin) return fail(403, "Props only work from the Napfold page.");
  if (!pass) return fail(401, `Making props needs an access code. Email ${env.CONTACT || "the site owner"} to get one.`);
  if (!env.MESHY_API_KEY) return fail(503, "Props are not switched on yet.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", auth = { authorization: `Bearer ${env.MESHY_API_KEY}` };
  let task, kind;
  if (resume) {
    const rec = JSON.parse((await env.RATE.get(`mtask:${resume}`)) || "null");
    if (!rec || rec.ip !== ip) return fail(404, "That prop task is not yours or has gone.");
    task = resume; kind = rec.kind;
  } else {
    let body;
    try { body = await req.json(); } catch { return fail(400, "Bad request."); }
    kind = body.mode === "image" ? "image" : "text";
    const prompt = String(body.prompt || "").trim().slice(0, 800), image = String(body.image || "");
    if (kind === "text" && prompt.length < 3) return fail(400, "Say what the prop is.");
    if (kind === "image" && (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 14e6)) return fail(400, "Send a JPG, PNG or WebP photo under 10 MB.");
    const day = new Date().toISOString().slice(0, 10), ipKey = `mip:${day}:${ip}`, allKey = `mall:${day}`;
    const [ipN, allN] = await Promise.all([env.RATE.get(ipKey), env.RATE.get(allKey)]).then((v) => v.map((x) => Number(x || 0)));
    if (ipN >= Number(env.MESHY_PER_IP_DAY || 5)) return fail(429, `You have made today's ${env.MESHY_PER_IP_DAY || 5} props. Come back tomorrow.`);
    if (allN >= Number(env.MESHY_PER_DAY || 20)) return fail(429, "Props are busy for today. Try tomorrow.");
    const put = (a, b) => Promise.all([env.RATE.put(ipKey, String(a), { expirationTtl: 172800 }), env.RATE.put(allKey, String(b), { expirationTtl: 172800 })]);
    await put(ipN + 1, allN + 1);
    const common = { should_texture: body.texture !== false, should_remesh: true, target_polycount: MESHY_POLY, target_formats: ["glb"] };
    const up = await fetch(kind === "text" ? `${MESHY}/v2/text-to-3d` : `${MESHY}/v1/image-to-3d`, {
      method: "POST", headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify(kind === "text" ? { prompt, ...common } : { image_url: image, ...common }),
    });
    const made = await up.json().catch(() => ({}));
    task = made.id || made.result;
    if (!up.ok || !task) { await put(ipN, allN); return fail(up.status === 429 ? 429 : 502, made.message || "Meshy would not take that prop. Nothing was counted."); }
    await env.RATE.put(`mtask:${task}`, JSON.stringify({ ip, kind }), { expirationTtl: 3 * 86400 });
  }
  const taskURL = kind === "text" ? `${MESHY}/v2/tasks/${encodeURIComponent(task)}` : `${MESHY}/v1/image-to-3d/${encodeURIComponent(task)}`;
  const { readable, writable } = new TransformStream(), w = writable.getWriter(), te = new TextEncoder();
  const send = (o) => w.write(te.encode(JSON.stringify(o) + "\n"));
  const run = (async () => {
    try {
      await send({ task, status: "PENDING", progress: 0 });
      const until = Date.now() + 15 * 60 * 1000;
      while (Date.now() < until) {
        const t = await (await fetch(taskURL, { headers: auth })).json().catch(() => ({}));
        if (t.status === "SUCCEEDED") {
          const url = t.model_urls?.glb;
          if (!url) { await send({ task, status: "FAILED", message: "Meshy finished without a GLB." }); return; }
          const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
          let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          await send({ task, status: "SUCCEEDED", progress: 100, credits: t.consumed_credits ?? null, thumb: t.thumbnail_url || null, glb: btoa(bin) });
          return;
        }
        if (t.status === "FAILED" || t.status === "CANCELED") { await send({ task, status: "FAILED", message: t.task_error?.message || "Meshy could not make that model." }); return; }
        await send({ task, status: t.status || "PENDING", progress: t.progress ?? 0 });
        await new Promise((r) => setTimeout(r, 5000));
      }
      await send({ task, status: "TIMEOUT", message: "Still working. Ask again in a minute." });
    } catch (e) { await send({ task, status: "FAILED", message: String(e.message || e) }).catch(() => {}); }
    finally { await w.close().catch(() => {}); }
  })();
  return new Response(readable, { headers: { ...cors, "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

// The "follow the project" list: one KV key per email (signup:<email>), no IP kept. 5 signups per visitor a day.
// Read it with: npx wrangler@4 kv key list --binding RATE --prefix signup: --remote -c wrangler.toml
async function subscribe(req, env, cors, fail, okOrigin) {
  if (!okOrigin) return fail(403, "Sign up from the Napfold page.");
  let email = "", from = "";
  try { const b = await req.json(); email = String(b.email || "").trim().toLowerCase().slice(0, 200); from = String(b.from || "").slice(0, 20); } catch { return fail(400, "Bad request."); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(400, "That email does not look right.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", day = new Date().toISOString().slice(0, 10), k = `sub:${day}:${ip}`;
  const n = Number((await env.RATE.get(k)) || 0);
  if (n >= 5) return fail(429, "Too many sign-ups from here today.");
  await env.RATE.put(k, String(n + 1), { expirationTtl: 172800 });
  const key = `signup:${email}`;
  if (!(await env.RATE.get(key))) await env.RATE.put(key, JSON.stringify({ at: new Date().toISOString(), from }));
  return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, "content-type": "application/json" } });
}

// Real ground heights round a house, from its address, only when the visitor ticks the box. The address goes to
// OpenStreetMap's geocoder (Nominatim) once; heights come from USGS 3DEP (1 m lidar, US) with Open-Meteo (about 90 m,
// worldwide) filling any gaps. Only heights relative to the house come back: no address, no coordinates are kept.
// Body: { address, points: [[east_m, north_m], ...] } (the first point is the house). 10 lookups per visitor a day.
async function terrain(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "Ground lookups only work from the Napfold page.");
  if (!pass) return fail(401, "Looking up the ground needs the access code.");
  let address = "", points = [];
  try { const b = await req.json(); address = String(b.address || "").trim().slice(0, 200); points = (b.points || []).slice(0, 9).map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]); } catch { return fail(400, "Bad request."); }
  if (address.length < 4 || !points.length) return fail(400, "Give an address.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", k = `terr:${new Date().toISOString().slice(0, 10)}:${ip}`, n = Number((await env.RATE.get(k)) || 0);
  if (n >= 10) return fail(429, "That is today's ground lookups. Try again tomorrow.");
  await env.RATE.put(k, String(n + 1), { expirationTtl: 172800 });
  const UA = { "user-agent": "Napfold/1.0 (+https://napfold.com)", referer: "https://napfold.com/" };
  const geo = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(address)}`, { headers: UA }).then((r) => r.json()).catch(() => null);
  if (!geo || !geo[0]) return fail(404, "That address was not found. Try the street and town, or a postcode.");
  const lat = Number(geo[0].lat), lon = Number(geo[0].lon), us = (geo[0].address?.country_code || "") === "us";
  const at = points.map(([e, nn]) => [lat + nn / 111320, lon + e / (111320 * Math.cos((lat * Math.PI) / 180))]);
  const z = new Array(at.length).fill(null);
  let source = "Open-Meteo (Copernicus 90 m)", resolution = 90;
  if (us) {
    // USGS answers slowly and drops requests under load: two at a time, each tried twice
    const one = async ([la, lo]) => {
      for (let t = 0; t < 2; t++) {
        try {
          const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
          const d = await fetch(`https://epqs.nationalmap.gov/v1/json?x=${lo}&y=${la}&wkid=4326&units=Meters&includeDate=false`, { headers: UA, signal: ctl.signal }).then((r) => r.json());
          clearTimeout(timer);
          const v = Number(d.value); if (Number.isFinite(v) && v > -1000) return v;
        } catch {}
      }
      return null;
    };
    for (let i = 0; i < at.length; i += 2) { const got = await Promise.all(at.slice(i, i + 2).map(one)); got.forEach((v, j) => (z[i + j] = v)); }
    if (z.filter((v) => v !== null).length >= Math.min(3, at.length) && z[0] !== null) { source = "USGS 3DEP (1 m lidar)"; resolution = 1; }
  }
  if (z.some((v) => v === null)) {
    const om = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${at.map((p) => p[0].toFixed(6)).join(",")}&longitude=${at.map((p) => p[1].toFixed(6)).join(",")}`).then((r) => r.json()).catch(() => null);
    const ev = om?.elevation || [];
    // mixing sources would make false slopes, so a gap means the whole set comes from Open-Meteo
    if (ev.length === at.length) { for (let i = 0; i < at.length; i++) z[i] = ev[i]; source = "Open-Meteo (Copernicus 90 m)"; resolution = 90; }
  }
  if (z.some((v) => v === null)) return fail(502, "The height services did not answer. Try again in a minute.");
  const rel = z.map((v) => Math.round((v - z[0]) * 100) / 100);
  return new Response(JSON.stringify({ heights: rel, source, resolution, attribution: "Address lookup: OpenStreetMap contributors (Nominatim). Heights: " + source + "." }), { headers: { ...cors, "content-type": "application/json" } });
}
