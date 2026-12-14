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
    if (req.method === "POST" && url.pathname === "/suggest") return suggest(req, env, cors, fail, okOrigin, await checkPass(req.headers.get("x-napfold-token"), env));
    if (req.method === "POST" && url.pathname === "/site") return site(req, env, cors, fail, okOrigin, await checkPass(req.headers.get("x-napfold-token"), env));
    if (req.method === "POST" && url.pathname === "/groundmap") return groundMap(req, env, cors, fail, okOrigin, await checkPass(req.headers.get("x-napfold-token"), env));
    if (req.method === "POST" && url.pathname === "/look") return look(req, env, cors, fail, okOrigin, await checkPass(req.headers.get("x-napfold-token"), env));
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
  const { z, source, resolution } = await heightsAt(at, us, UA);
  if (z.some((v) => v === null)) return fail(502, "The height services did not answer. Try again in a minute.");
  const rel = z.map((v) => Math.round((v - z[0]) * 100) / 100);
  return new Response(JSON.stringify({ heights: rel, source, resolution, attribution: "Address lookup: OpenStreetMap contributors (Nominatim). Heights: " + source + "." }), { headers: { ...cors, "content-type": "application/json" } });
}

// heights at [lat, lon] points: USGS 3DEP (1 m lidar) in the US, else (or on any gap) Open-Meteo (about 90 m) for all
// a line cut to the part inside a circle round the origin (a street is mapped end to end, often a kilometre long):
// the pieces inside, each ending where it crosses the circle
function clipLine(pts, R) {
  const out = []; let cur = [];
  const inside = (p) => Math.hypot(p[0], p[1]) <= R;
  const cross = (a, b) => { // where a->b meets the circle (t in 0..1), the root nearest the inside point
    const dx = b[0] - a[0], dy = b[1] - a[1], A = dx * dx + dy * dy, B = 2 * (a[0] * dx + a[1] * dy), C = a[0] * a[0] + a[1] * a[1] - R * R, D = B * B - 4 * A * C;
    if (D < 0 || A === 0) return null; const r = Math.sqrt(D); return [(-B - r) / (2 * A), (-B + r) / (2 * A)];
  };
  const at = (a, b, t) => [Math.round((a[0] + (b[0] - a[0]) * t) * 100) / 100, Math.round((a[1] + (b[1] - a[1]) * t) * 100) / 100];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], ia = inside(a), ib = inside(b);
    if (ia && ib) { if (!cur.length) cur.push(a); cur.push(b); continue; }
    const t = cross(a, b); if (!t) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    if (ia) { if (!cur.length) cur.push(a); cur.push(at(a, b, t[1])); out.push(cur); cur = []; }
    else if (ib) { cur = [at(a, b, t[0]), b]; }
    else if (t[0] > 0 && t[1] < 1) { out.push([at(a, b, t[0]), at(a, b, t[1])]); }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

async function heightsAt(at, us, UA) {
  // USGS's 1 m lidar point service when it answers quickly (one try, 6 s: it is often slow or down); meanwhile the
  // AWS terrain tiles (Mapzen terrarium, from the same USGS 3DEP in the US at about 10 m, SRTM elsewhere), which
  // answer in well under a second; Open-Meteo's 90 m only if both fail
  const one = async ([la, lo]) => {
    try {
      const d = await fetch(`https://epqs.nationalmap.gov/v1/json?x=${lo}&y=${la}&wkid=4326&units=Meters&includeDate=false`, { headers: UA, signal: AbortSignal.timeout(6000) }).then((r) => r.json());
      const v = Number(d.value); return Number.isFinite(v) && v > -1000 ? v : null;
    } catch { return null; }
  };
  const [lidar, tiles] = await Promise.all([us ? Promise.all(at.map(one)) : null, terrainTiles(at).catch(() => null)]);
  if (lidar && lidar.every((v) => v !== null)) return { z: lidar, source: "USGS 3DEP (1 m lidar)", resolution: 1 };
  if (tiles && tiles.every((v) => v !== null)) return { z: tiles, source: us ? "USGS 3DEP via AWS Terrain Tiles (about 10 m)" : "AWS Terrain Tiles (SRTM, about 30 m)", resolution: us ? 10 : 30 };
  const z = new Array(at.length).fill(null);
  const om = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${at.map((p) => p[0].toFixed(6)).join(",")}&longitude=${at.map((p) => p[1].toFixed(6)).join(",")}`).then((r) => r.json()).catch(() => null);
  const ev = om?.elevation || [];
  // mixing sources would make false slopes, so the whole set comes from one source
  if (ev.length === at.length) for (let i = 0; i < at.length; i++) z[i] = ev[i];
  return { z, source: "Open-Meteo (Copernicus 90 m)", resolution: 90 };
}

// Ground heights from the terrarium tiles at zoom 15 (about 3 to 5 m a pixel), read between pixels.
async function terrainTiles(at, Z = 15) {
  const n = 2 ** Z, tiles = new Map();
  const pos = at.map(([la, lo]) => [((lo + 180) / 360) * n * 256, ((1 - Math.asinh(Math.tan((la * Math.PI) / 180)) / Math.PI) / 2) * n * 256]);
  const need = new Set(pos.flatMap(([px, py]) => [0, 1].flatMap((i) => [0, 1].map((j) => `${Math.floor((px + i) / 256)}/${Math.floor((py + j) / 256)}`))));
  await Promise.all([...need].map(async (k) => {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${k}.png`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (r && r.ok) tiles.set(k, await pngPixels(await r.arrayBuffer()).catch(() => null));
  }));
  const h = (x, y) => { const t = tiles.get(`${Math.floor(x / 256)}/${Math.floor(y / 256)}`); if (!t) return null; const i = ((y % 256) * t.w + (x % 256)) * t.bpp; return t.px[i] * 256 + t.px[i + 1] + t.px[i + 2] / 256 - 32768; };
  return pos.map(([px, py]) => {
    const x = Math.floor(px - 0.5), y = Math.floor(py - 0.5), fx = px - 0.5 - x, fy = py - 0.5 - y;
    const v = [h(x, y), h(x + 1, y), h(x, y + 1), h(x + 1, y + 1)];
    return v.some((q) => q === null) ? null : (v[0] * (1 - fx) + v[1] * fx) * (1 - fy) + (v[2] * (1 - fx) + v[3] * fx) * fy;
  });
}

// A plain 8-bit RGB or RGBA PNG to pixels (no canvas in a Worker): inflate the image data, undo the row filters.
async function pngPixels(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf), idat = [];
  let p = 8, w = 0, h = 0, bpp = 0;
  while (p < u.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(...u.subarray(p + 4, p + 8));
    if (type === "IHDR") { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); if (u[p + 16] !== 8 || u[p + 20]) return null; bpp = { 2: 3, 6: 4 }[u[p + 17]] || 0; }
    else if (type === "IDAT") idat.push(u.subarray(p + 8, p + 8 + len));
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (!bpp) return null;
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const stride = w * bpp, px = new Uint8Array(h * stride);
  for (let r = 0; r < h; r++) {
    const f = raw[r * (stride + 1)], s = r * (stride + 1) + 1, o = r * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[o + i - bpp] : 0, b = r ? px[o - stride + i] : 0, c = i >= bpp && r ? px[o - stride + i - bpp] : 0;
      let x = raw[s + i];
      if (f === 1) x += a; else if (f === 2) x += b; else if (f === 3) x += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); x += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[o + i] = x & 255;
    }
  }
  return { w, h, bpp, px };
}

// What stands at an address now, from OpenStreetMap: the building there (its outline and storeys, when mapped), the
// houses round it, and the ground's rise 8 m beyond each wall. Everything comes back in plan metres: x to the right,
// y up the page, the side facing the nearest street at the bottom (the plan's front), the building's centre at 0, 0.
// Address suggestions while typing, from Photon (komoot's OpenStreetMap geocoder, which allows type-ahead; Nominatim's
// rules do not). Body: { q }. Returns up to 5 { label, lat, lon, cc }. Nothing is kept; 400 a day per visitor.
async function suggest(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "Suggestions only work from the Napfold page.");
  if (!pass) return fail(401, "Looking up a site needs the access code.");
  let q = "";
  try { q = String((await req.json()).q || "").trim().slice(0, 200); } catch { return fail(400, "Bad request."); }
  if (q.length < 3) return new Response("[]", { headers: { ...cors, "content-type": "application/json" } });
  const ip = req.headers.get("cf-connecting-ip") || "unknown", k = `sugg:${new Date().toISOString().slice(0, 10)}:${ip}`, n = Number((await env.RATE.get(k)) || 0);
  if (n >= 400) return fail(429, "That is today's address suggestions. Type the full address and press Look up.");
  await env.RATE.put(k, String(n + 1), { expirationTtl: 172800 });
  const d = await fetch(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(q)}`, { headers: { "user-agent": "Napfold/1.0 (+https://napfold.com)" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const out = (d?.features || []).map((f) => {
    const p = f.properties || {}, [lon, lat] = f.geometry?.coordinates || [];
    const line1 = [p.housenumber, p.street || (p.housenumber ? null : p.name)].filter(Boolean).join(" ") || p.name || "";
    const label = [line1, p.city || p.town || p.village || p.district, p.state, p.postcode, p.countrycode?.toUpperCase()].filter(Boolean).join(", ");
    return { label, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, cc: (p.countrycode || "").toLowerCase(), exact: !!p.housenumber };
  }).filter((x) => x.label && Number.isFinite(x.lat) && Number.isFinite(x.lon));
  return new Response(JSON.stringify(out), { headers: { ...cors, "content-type": "application/json" } });
}

// No address and no coordinates are returned or kept. Body: { address } or { lat, lon, cc } from a picked suggestion
// (skips the address search). Shares the 10-a-day ground allowance.
async function site(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "Site lookups only work from the Napfold page.");
  if (!pass) return fail(401, "Looking up a site needs the access code.");
  let address = "", pick = null;
  try {
    const b = await req.json(); address = String(b.address || "").trim().slice(0, 200);
    const la = Number(b.lat), lo = Number(b.lon);
    if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) pick = { lat: la, lon: lo, cc: String(b.cc || "").toLowerCase().slice(0, 2) };
  } catch { return fail(400, "Bad request."); }
  if (!pick && address.length < 4) return fail(400, "Give an address.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", k = `terr:${new Date().toISOString().slice(0, 10)}:${ip}`, n = Number((await env.RATE.get(k)) || 0);
  if (n >= 10) return fail(429, "That is today's site lookups. Try again tomorrow.");
  await env.RATE.put(k, String(n + 1), { expirationTtl: 172800 });
  const UA = { "user-agent": "Napfold/1.0 (+https://napfold.com)", referer: "https://napfold.com/" };
  const geo = pick ? [{ lat: pick.lat, lon: pick.lon, address: { country_code: pick.cc } }]
    : await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(address)}`, { headers: UA }).then((r) => r.json()).catch(() => null);
  if (!geo || !geo[0]) return fail(404, "That address was not found. Try the street and town, or a postcode.");
  const lat0 = Number(geo[0].lat), lon0 = Number(geo[0].lon), us = (geo[0].address?.country_code || "") === "us";
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 111320;
  // buildings, every street and path, street trees and green areas round the point (the site as the map draws it)
  const q = `[out:json][timeout:25];(way["building"](around:90,${lat0},${lon0});way["highway"](around:110,${lat0},${lon0});node["natural"="tree"](around:90,${lat0},${lon0});way["natural"="tree_row"](around:90,${lat0},${lon0});way["landuse"~"^(grass|meadow|village_green|recreation_ground)$"](around:90,${lat0},${lon0});way["leisure"~"^(park|garden|playground|pitch)$"](around:90,${lat0},${lon0}););out geom tags;`;
  let osm = null;
  // public Overpass servers, one after another (each limits how much one caller may ask)
  for (const host of ["https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter"]) {
    osm = await fetch(host, { method: "POST", headers: { ...UA, "content-type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (osm && osm.remark && !(osm.elements || []).length) osm = null;   // a timeout or overload comes back as a remark
    if (osm) break;
  }
  // Overpass down or busy: the main OpenStreetMap API's map call for the same small square (light use only: this is
  // one call per lookup, and lookups are limited to 10 a day per visitor)
  if (!osm) {
    const dy = 90 / ky, dx = 90 / kx;
    const m = await fetch(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${(lon0 - dx).toFixed(6)},${(lat0 - dy).toFixed(6)},${(lon0 + dx).toFixed(6)},${(lat0 + dy).toFixed(6)}`, { headers: UA }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (m && m.elements) {
      const nodes = new Map(m.elements.filter((e) => e.type === "node").map((e) => [e.id, { lat: e.lat, lon: e.lon }]));
      osm = { elements: [...m.elements.filter((e) => e.type === "way" && (e.tags?.building || e.tags?.highway || e.tags?.landuse || e.tags?.leisure || e.tags?.natural === "tree_row")).map((e) => ({ tags: e.tags, geometry: (e.nodes || []).map((id) => nodes.get(id)).filter(Boolean) })), ...m.elements.filter((e) => e.type === "node" && e.tags?.natural === "tree").map((e) => ({ type: "node", tags: e.tags, lat: e.lat, lon: e.lon }))] };
    }
  }
  if (!osm) return fail(502, "OpenStreetMap did not answer. Try again in a minute.");
  const EN = (g) => [(g.lon - lon0) * kx, (g.lat - lat0) * ky];
  const blds = [], roads = [], ways = [], treePts = [], greens = [];
  const ROADW = { motorway: 14, trunk: 14, primary: 13, secondary: 12, tertiary: 10, unclassified: 7, residential: 8, living_street: 6, service: 4, pedestrian: 6, footway: 2, path: 1.6, cycleway: 2, steps: 2, track: 3 };
  for (const el of osm.elements || []) {
    if (el.type === "node" || (el.lat != null && !el.geometry)) { if (el.tags?.natural === "tree") treePts.push(EN(el)); continue; }
    if (!el.geometry || el.geometry.length < 2) continue;
    const pts = el.geometry.map(EN), t = el.tags || {};
    if (t.building) {
      if (pts.length > 3 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.01) pts.pop();
      if (pts.length >= 3) blds.push({ pts, tags: t });
    } else if (t.highway) {
      // the front faces a street; a service road (an alley, a car park lane, a driveway) only when there is no street
      if (/^(residential|primary|secondary|tertiary|unclassified|living_street|service|trunk)$/.test(t.highway)) { pts.alley = t.highway === "service"; roads.push(pts); }
      const lanes = Number(t.lanes), w = parseFloat(t.width) > 0 ? parseFloat(t.width) : lanes > 0 && !/^(footway|path|cycleway|steps)$/.test(t.highway) ? lanes * 3.3 + 1 : ROADW[t.highway];
      // crossings are paint on the road, not a raised path: left out
      if (w && !/^(proposed|construction|corridor|elevator|platform|bus_stop)$/.test(t.highway) && t.footway !== "crossing" && t.cycleway !== "crossing" && t.tunnel !== "yes" && t.indoor !== "yes" && !(Number(t.layer) < 0))
        ways.push({ pts, w: Math.min(30, w), kind: /^(footway|path|cycleway|steps|pedestrian|track)$/.test(t.highway) ? "path" : "road" });
    } else if (t.natural === "tree_row") {
      // a row of trees: one every 7 m along it
      for (let i = 0; i + 1 < pts.length; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); for (let d = 0; d < L; d += 7) treePts.push([pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * d) / L, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * d) / L]); }
    } else if (t.landuse || t.leisure) {
      if (pts.length > 3 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.01) pts.pop();
      if (pts.length >= 3) greens.push(pts);
    }
  }
  const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  const cen = (P) => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0]);
  const area = (P) => Math.abs(P.reduce((a, p, i) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0)) / 2;
  // the building at the address: the one the point falls in, else the nearest (address points often sit on the street)
  let main = blds.find((b) => inside(b.pts, 0, 0));
  if (!main) { let best = 35; for (const b of blds) { const c = cen(b.pts), d = Math.hypot(c[0], c[1]); if (d < best && area(b.pts) > 15) { best = d; main = b; } } }
  if (!main) return fail(404, "OpenStreetMap has no building outline at that address. Napfold can still start from your sketch.");
  const c0 = cen(main.pts);
  // the building's own axis: its longest wall
  let ang = 0, long = 0;
  main.pts.forEach((p, i) => { const q2 = main.pts[(i + 1) % main.pts.length], L = Math.hypot(q2[0] - p[0], q2[1] - p[1]); if (L > long) { long = L; ang = Math.atan2(q2[1] - p[1], q2[0] - p[0]); } });
  // turn so that wall runs across the page, then a quarter turn at a time until the nearest street is below (the front)
  const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return [a[0] + t * dx, a[1] + t * dy]; };
  let near = null, nd = Infinity;
  const streets = roads.some((r) => !r.alley) ? roads.filter((r) => !r.alley) : roads;
  for (const r of streets) for (let i = 0; i + 1 < r.length; i++) { const p = segDist(c0, r[i], r[i + 1]), d = Math.hypot(p[0] - c0[0], p[1] - c0[1]); if (d < nd) { nd = d; near = p; } }
  let th = -ang;
  if (near) { const v = [near[0] - c0[0], near[1] - c0[1]]; for (let t = 0; t < 4; t++) { const yv = v[0] * Math.sin(th) + v[1] * Math.cos(th), xv = v[0] * Math.cos(th) - v[1] * Math.sin(th); if (yv < -Math.abs(xv)) break; th += Math.PI / 2; } }
  const toPlan = ([e, nn]) => { const x = e - c0[0], y = nn - c0[1]; return [Math.round((x * Math.cos(th) - y * Math.sin(th)) * 100) / 100, Math.round((x * Math.sin(th) + y * Math.cos(th)) * 100) / 100]; };
  const storeys = (t) => { const l = Number(t["building:levels"]); if (l > 0) return Math.min(20, Math.round(l)); const h = parseFloat(t.height); if (h > 0) return Math.max(1, Math.round(h / 3)); return null; };
  const kindOf = (t) => t.building === "yes" ? null : t.building;
  const poly = main.pts.map(toPlan);
  const others = blds.filter((b) => b !== main).map((b) => ({ pts: b.pts.map(toPlan), storeys: storeys(b.tags), kind: kindOf(b.tags) }))
    .filter((b) => b.pts.some(([x, y]) => Math.hypot(x, y) < 70));
  // which way north points on the page (nearest quarter)
  const nx = -Math.sin(th), ny = Math.cos(th);   // where the compass north (0, 1) lands on the page
  const north = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? "right" : "left") : ny > 0 ? "up" : "down";
  // the ground 8 m beyond each wall of the building's bounding box, and at its centre
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const side = { top: [0, bb[3] + 8], right: [bb[2] + 8, 0], bottom: [0, bb[1] - 8], left: [bb[0] - 8, 0] };
  const fromPlan = ([x, y]) => { const e = x * Math.cos(-th) - y * Math.sin(-th) + c0[0], nn = x * Math.sin(-th) + y * Math.cos(-th) + c0[1]; return [lat0 + nn / ky, lon0 + e / kx]; };
  const names = Object.keys(side), at = [fromPlan([0, 0]), ...names.map((s2) => fromPlan(side[s2]))];
  const hz = await heightsAt(at, us, UA);
  // the 90 m fallback cannot see an 8 m slope: points that straddle two of its cells read as a cliff, so its rises are
  // capped at a steep street's grade (25%, 2 m over 8 m)
  const cap = hz.resolution > 10 ? 2 : Infinity;
  const rises = hz.z.every((v) => v !== null) ? Object.fromEntries(names.map((s2, i) => [s2, Math.round(Math.max(-cap, Math.min(cap, hz.z[i + 1] - hz.z[0])) * 100) / 100])) : null;
  return new Response(JSON.stringify({
    building: { poly, storeys: storeys(main.tags), kind: kindOf(main.tags) }, others, north, street: !!near,
    // the ground as the map draws it, in plan metres: streets and paths (centre lines and widths), trees, green areas
    ways: ways.flatMap((w) => clipLine(w.pts.map(toPlan), 90).map((pts) => ({ ...w, pts })))
      .filter((w) => w.pts.reduce((L, p, i) => (i ? L + Math.hypot(p[0] - w.pts[i - 1][0], p[1] - w.pts[i - 1][1]) : 0), 0) >= (w.kind === "path" ? 4 : 2)),
    trees: treePts.map(toPlan).filter(([x, y]) => Math.hypot(x, y) < 85),
    greens: greens.map((g) => g.map(toPlan)).filter((g) => g.some(([x, y]) => Math.hypot(x, y) < 95) && g.every(([x, y]) => Math.hypot(x, y) < 200)),
    ground: rises && { rises, source: hz.source, resolution: hz.resolution, length: 8 },
    region: us ? "us" : (geo[0].address?.country_code === "gb" ? "uk" : "us"),
    // a sealed ticket for /look (the photo check): the way back from plan metres to the ground, encrypted so the page
    // never sees the coordinates, and good for 6 hours
    look: await seal({ lat0, lon0, c0, th, us, exp: Date.now() + 6 * 3600e3 }, env),
    attribution: "Building outlines and address lookup: (c) OpenStreetMap contributors (ODbL)." + (rises ? " Heights: " + hz.source + "." : ""),
  }), { headers: { ...cors, "content-type": "application/json" } });
}

// ---------------------------------------------------------------- the building from photos
// What the map cannot say (storeys, roof, a roof terrace, balconies, awnings, the walls), read from pictures:
//   - from above: a USDA NAIP aerial photo (public domain, US only, about 60 cm a pixel), from the USGS image server;
//   - from the street: up to 3 Mapillary photos that face the building (CC BY-SA 4.0, credited and linked), when the
//     Worker secret MAPILLARY_TOKEN is set;
//   - the owner's own photos, uploaded for this one read.
// The reader model looks at them and suggests; the owner confirms in the page. Nothing is kept: no photo, no place.
// Body: { look (the ticket from /site), poly (the building in plan metres), photos: [{ mime, data }] }.
const keyOf = async (env) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("look|" + (env.TOKEN_KEY || ""))), "AES-GCM", false, ["encrypt", "decrypt"]);
const ub64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function seal(obj, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64u(iv) + "." + b64u(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyOf(env), enc.encode(JSON.stringify(obj))));
}
async function unseal(t, env) {
  try {
    const [a, b] = String(t || "").split(".");
    const o = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64u(a) }, await keyOf(env), ub64u(b))));
    return o.exp > Date.now() ? o : null;
  } catch { return null; }
}
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
// metres from a point to the nearest edge of a polygon (0 inside it)
function wallDist(poly, x, y) {
  let best = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i], vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L));
    best = Math.min(best, Math.hypot(ax + t * vx - x, ay + t * vy - y));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? 0 : best;
}

// The newest NAIP aerial photo (USDA, public domain) over a lon/lat box, through Microsoft's Planetary Computer, which
// has every flight (Washington: 2023 at 0.6 m) where the USGS service stops at an older one. Returns { img, year } or null.
async function naipNewest(w, s, e, n, W, H) {
  const pc = "https://planetarycomputer.microsoft.com/api";
  const hit = await fetch(`${pc}/stac/v1/search`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Napfold/1.0 (+https://napfold.com)" }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ collections: ["naip"], intersects: { type: "Point", coordinates: [(w + e) / 2, (s + n) / 2] }, sortby: [{ field: "datetime", direction: "desc" }], limit: 1 }) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const item = hit?.features?.[0];
  if (!item?.id || !/^[\w.-]+$/.test(item.id)) return null;
  const img = await getImage(`${pc}/data/v1/item/bbox/${w},${s},${e},${n}/${W}x${H}.jpg?collection=naip&item=${item.id}&assets=image&asset_bidx=image%7C1,2,3`);
  return img && { img, year: String(item.properties?.datetime || "").slice(0, 4) };
}

const getImage = async (url, headers = {}) => {
  const r = await fetch(url, { headers: { "user-agent": "Napfold/1.0 (+https://napfold.com)", ...headers }, signal: AbortSignal.timeout(20000) }).catch((e) => { console.log("image fetch failed", url.slice(0, 60), String(e)); return null; });
  if (!r || !r.ok || !/^image\/(jpe?g|png)/.test(r.headers.get("content-type") || "")) { if (r) console.log("image refused", url.slice(0, 60), r.status, r.headers.get("content-type")); return null; }
  const buf = await r.arrayBuffer();
  // some servers say image/jpg; the model takes only image/jpeg
  return buf.byteLength > 2000 ? { mime: r.headers.get("content-type").split(";")[0].trim().replace("image/jpg", "image/jpeg"), data: b64(buf) } : null;
};

const LOOK_PROMPT = `You are checking one existing building for a floor-plan app. The map already gives its outline. Look at the pictures above and say what the map cannot.

Accuracy is the whole point: the 3D model is built straight from your answer, so a wrong count, a guessed position or a feature from the building next door is worse than saying nothing. Answer only from what you can see clearly; use null (or an empty list) when the pictures do not show it. First decide, picture by picture, whether it really shows THIS building (the one in the middle of the aerial outline, or the one the street photo is aimed at), and use only those.

Walls are named as the plan names them: "front" (the main street side), "back", "left" and "right" (as seen standing in front of the front wall). Where a picture says which wall it shows, use that name. A position along a wall is "where": 0 at the left end of that wall and 1 at the right end, as seen standing outside facing that wall.

Return JSON only, no other text:
{"storeys": whole number of floors above ground, counting the ground floor, or null if no picture shows the whole height,
 "roof": "flat" | "gable" | "hip" | null,
 "terrace": true | false | null   (a usable roof terrace: railings, decking, furniture, planters or a roof garden),
 "terraceBox": [x0, y0, x1, y1] or null   (where the roof terrace is, as a box in pixels of the aerial picture (640 x 640, as its outline is given): just the decked, furnished part, not the whole roof; null when there is no aerial picture or no terrace on it),
 "balconies": true | false | null (balconies on the upper floors of THIS building),
 "balconyWalls": list of the walls that have balconies, e.g. ["front", "right"],
 "slidingDoors": true | false | null (glass sliding doors out onto the balconies),
 "awnings": true | false | null   (awnings or canopies over the ground-floor doors or shop fronts),
 "wall": "red" | "buff" | "grey" | "render" | "white" | "cladding" | "siding" | "charcoal" | null   (the main wall finish, the one covering most of the walls, not trim or piers: red brick, buff or yellow brick, grey brick, smooth pale render, stucco or concrete, timber cladding, light or mid grey siding or panels, dark charcoal or black panels),
 "piers": true | false | null   (tall brick or dark piers running up the wall between the bays of windows and balconies),
 "groundFloor": "commercial" | "residential" | null   (shop fronts, a cafe or offices at street level count as commercial),
 "entrance": {"wall": name, "where": 0 to 1} or null   (the main way in),
 "garage": {"wall": name, "where": 0 to 1} or null      (a parking or garage entrance for cars),
 "sign": {"text": the building's name as written, "vertical": true if it is a tall sign running up the wall, "wall": name, "where": 0 to 1} or null,
 "trees": [{"wall": name, "where": 0 to 1}]   (street trees in front of the building, one entry per tree),
 "corner": {"walls": [two wall names], "balcony": true | false} or null   (a corner cut off on the diagonal, a short slanted wall where two walls would meet, often with balconies on it),
 "slope": {"wall": name, "drop": metres the ground falls along that wall (0.5 to 6), "lowEnd": "left" | "right"} or null,
 "facade": [{"wall": name, "windowsPerFloor": number of windows on one typical upper floor of that wall, NOT counting balcony doors, "balconiesPerFloor": number of balconies on one typical upper floor of that wall, "balconyDoors": "sliding" | "hinged" | null, "windowShape": "tall" | "square" | "wide" | null, "windowSizes": the windows of that typical floor from left to right, each "wide" | "square" | "narrow" | "tall" (windows on a building are seldom all one size), "zones": [{"from": 0 to 1, "to": 0 to 1, "finish": "red" | "buff" | "grey" | "render" | "white" | "siding" | "charcoal" | "darkbrick" | "cladding"}]   (stretches of that wall, running its full height above the ground floor, whose finish differs from the main wall finish: a white or light section between darker bays, a dark brick bay; empty when the wall is one finish)}]   (one entry for every wall a picture shows clearly),
 "awningList": [{"wall": name, "where": 0 to 1 (its middle), "length": metres along the wall}]   (every awning or canopy over the ground floor),
 "planting": [{"wall": name, "from": 0 to 1, "to": 0 to 1, "kind": "shrubs" | "bed" | "planters"}]   (planted strips, shrub beds or planters along the foot of the building or the sidewalk edge),
 "pictures": [{"n": picture number, "shows": "building" | "part" | "other" | "nothing", "wall": name or null}]   (for EVERY picture: does it show this building, part of it, a different building, or nothing useful),
 "roofItems": list of what stands on the roof: "glass_lift" (a glass lift or stair house), "lift" (a plain lift overrun), "dog_patch", "fire_table", "lounge" (seating or tables), "umbrella", "planter", "hvac" (air-conditioning units), "solar" (solar panels),
 "seen": two or three short sentences: what you saw and in which picture,
 "sure": "low" | "medium" | "high"}

Windows and doors matter most: the model is drawn from these counts. For every wall you can see, count across ONE whole upper floor from one end to the other: each window, and each balcony with its door (an apartment usually has both: a door out to its balcony AND windows beside it; do not mistake balcony doors for windows or leave the windows out). Count each wall in every picture that shows it, and if two pictures disagree, look again and give the count the clearest picture supports.

Street photos can show other buildings too: the building is the one the camera faces, in the middle. If a picture plainly shows a different building from the others, leave it out and say so in "seen". Aerial photos can be years old: if one shows the site still being built, ignore it for the roof.`;

// the finer points of a photo read, checked: walls by name, positions 0..1, only the roof items Napfold can draw
// The top-level points two readings of the photos differ on (the free-text and per-picture notes aside). Lists are
// compared as sets, facades wall by wall on their counts.
function norm(k, v) {
  // positions along a wall within a fifth of it, and lengths within a metre, count as the same
  const round = (x) => (typeof x === "number" ? (x <= 1 && x >= 0 && !Number.isInteger(x) ? Math.round(x * 5) / 5 : Math.round(x)) : Array.isArray(x) ? x.map(round) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([q, y]) => [q, round(y)])) : x);
  if (k === "terraceBox") return JSON.stringify(Array.isArray(v) ? v.map((n) => Math.round(Number(n) / 64)) : null);
  v = round(v);
  if (k === "facade" && Array.isArray(v)) return JSON.stringify(v.map((f) => [f?.wall, f?.windowsPerFloor, f?.balconiesPerFloor]).sort());
  if (Array.isArray(v)) return JSON.stringify(v.map((x) => JSON.stringify(x)).sort());
  return JSON.stringify(v ?? null);
}
function disagreements(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !["seen", "sure", "pictures"].includes(k) && norm(k, a[k]) !== norm(k, b[k]));
}
// What two readings agree on: a point they differ on is dropped (null), a list keeps only the entries in both (roof
// items, the walls with balconies), a number they nearly agree on keeps the lower.
function agreement(a, b) {
  const out = { ...a };
  for (const k of disagreements(a, b)) {
    const x = a[k], y = b[k];
    if (Array.isArray(x) && Array.isArray(y) && x.every((v) => typeof v !== "object")) out[k] = x.filter((v) => y.includes(v));
    else if (k === "facade" && Array.isArray(x) && Array.isArray(y)) out[k] = x.filter((f) => y.some((g) => g?.wall === f?.wall)).map((f) => { const g = y.find((q) => q.wall === f.wall); return { ...f, windowsPerFloor: f.windowsPerFloor === g.windowsPerFloor ? f.windowsPerFloor : null, balconiesPerFloor: f.balconiesPerFloor === g.balconiesPerFloor ? f.balconiesPerFloor : null }; });
    else if (typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= 1) out[k] = Math.min(x, y);
    else out[k] = null;
  }
  out.sure = a.sure === b.sure ? a.sure : "low";
  return out;
}
const WALLS = ["front", "back", "left", "right"], FINISHES = ["red", "buff", "grey", "render", "white", "siding", "charcoal", "darkbrick", "cladding"];
function details(r) {
  const w = (v) => (WALLS.includes(v) ? v : null), u = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : 0.5);
  const spot = (o) => (o && w(o.wall) ? { wall: o.wall, where: u(o.where) } : null);
  const sign = r.sign && typeof r.sign === "object" && String(r.sign.text || "").trim() ? { text: String(r.sign.text).slice(0, 24), vertical: !!r.sign.vertical, ...(spot(r.sign) || { wall: "front", where: 0.5 }) } : null;
  const corner = r.corner && Array.isArray(r.corner.walls) && r.corner.walls.filter(w).length === 2 ? { walls: r.corner.walls.filter(w), balcony: r.corner.balcony !== false } : null;
  const slope = r.slope && w(r.slope.wall) && Number(r.slope.drop) > 0 ? { wall: r.slope.wall, drop: Math.min(6, Number(r.slope.drop)), lowEnd: r.slope.lowEnd === "left" ? "left" : "right" } : null;
  return {
    balconyWalls: (Array.isArray(r.balconyWalls) ? r.balconyWalls : []).filter(w), slidingDoors: typeof r.slidingDoors === "boolean" ? r.slidingDoors : null,
    piers: typeof r.piers === "boolean" ? r.piers : null,
    awningList: (Array.isArray(r.awningList) ? r.awningList : []).filter((a) => a && w(a.wall)).map((a) => ({ wall: a.wall, where: u(a.where), length: Math.min(20, Math.max(1, Number(a.length) || 4)) })).slice(0, 12),
    planting: (Array.isArray(r.planting) ? r.planting : []).filter((p) => p && w(p.wall)).map((p) => ({ wall: p.wall, from: u(p.from), to: u(p.to), kind: ["shrubs", "bed", "planters"].includes(p.kind) ? p.kind : "shrubs" })).filter((p) => p.to > p.from + 0.02).slice(0, 8),
    pictures: (Array.isArray(r.pictures) ? r.pictures : []).filter((p) => p && Number.isInteger(p.n)).map((p) => ({ n: p.n, shows: ["building", "part", "other", "nothing"].includes(p.shows) ? p.shows : "building", wall: w(p.wall) })).slice(0, 12),
    groundFloor: r.groundFloor === "commercial" || r.groundFloor === "residential" ? r.groundFloor : null,
    entrance: spot(r.entrance), garage: spot(r.garage), sign, corner, slope,
    trees: (Array.isArray(r.trees) ? r.trees : []).map(spot).filter(Boolean).slice(0, 12),
    facade: (Array.isArray(r.facade) ? r.facade : []).filter((f) => f && w(f.wall)).map((f) => ({ wall: f.wall, windowsPerFloor: Math.min(30, Math.max(0, Math.round(Number(f.windowsPerFloor) || 0))), balconiesPerFloor: Math.min(20, Math.max(0, Math.round(Number(f.balconiesPerFloor) || 0))), balconyDoors: f.balconyDoors === "hinged" ? "hinged" : f.balconyDoors === "sliding" ? "sliding" : null, windowShape: ["tall", "square", "wide"].includes(f.windowShape) ? f.windowShape : null, windowSizes: (Array.isArray(f.windowSizes) ? f.windowSizes : []).filter((x) => ["wide", "square", "narrow", "tall"].includes(x)).slice(0, 40), zones: (Array.isArray(f.zones) ? f.zones : []).filter((z) => z && FINISHES.includes(z.finish)).map((z) => ({ from: Math.min(u(z.from), u(z.to)), to: Math.max(u(z.from), u(z.to)), finish: z.finish })).filter((z) => z.to > z.from + 0.03).slice(0, 8) })).slice(0, 4),
    roofItems: (Array.isArray(r.roofItems) ? r.roofItems : []).filter((t) => ["glass_lift", "lift", "dog_patch", "fire_table", "lounge", "umbrella", "planter", "hvac", "solar"].includes(t)).slice(0, 12),
  };
}
async function look(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "The photo check only works from the Napfold page.");
  if (!pass) return fail(401, "Checking a building from photos needs the access code.");
  if (Number(req.headers.get("content-length") || 0) > 9 * 1024 * 1024) return fail(413, "Those photos are too large. Try fewer.");
  let b;
  try { b = await req.json(); } catch { return fail(400, "Bad request."); }
  const T = await unseal(b.look, env);
  const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 4).filter((p) => p && /^image\/(jpeg|png|webp)$/.test(p.mime) && typeof p.data === "string" && p.data.length < 3e6);
  if (!T && !photos.length) return fail(400, b.look ? "The site lookup is too old. Look the address up again." : "Add a photo of the building first.");
  // local testing only (LOOK_DRY=1 in the git-ignored .dev.vars): gather the pictures, skip the model
  const dry = env.LOOK_DRY === "1" && b.dry === true;
  // list: just the photos there are to choose from (the aerial and the street photos), no reading; cheap, so it has
  // its own, larger daily allowance
  const listOnly = b.list === true;
  if (listOnly && !T) return fail(400, "The site lookup is too old. Look the address up again.");
  let candidates = [];
  if (!env.ANTHROPIC_API_KEY && !dry && !listOnly) return fail(503, "The photo check is not switched on yet.");
  const poly = (Array.isArray(b.poly) ? b.poly : []).slice(0, 300).map((p) => [Number(p[0]), Number(p[1])]).filter((p) => p.every(Number.isFinite));

  const day = new Date().toISOString().slice(0, 10), ip = req.headers.get("cf-connecting-ip") || "unknown";
  const ipKey = `${listOnly ? "looklist" : "look"}:${day}:${ip}`, allKey = `${listOnly ? "looklistall" : "lookall"}:${day}`;
  const [ipN, allN] = await Promise.all([env.RATE.get(ipKey), env.RATE.get(allKey)]).then((v) => v.map((x) => Number(x || 0)));
  if (ipN >= (listOnly ? 40 : Number(env.LOOKS_PER_IP_DAY || 10))) return fail(429, "That is today's photo checks. Tick the boxes yourself, or try tomorrow.");
  if (allN >= (listOnly ? 600 : Number(env.LOOKS_PER_DAY || 150))) return fail(429, "The photo check is busy for today. Tick the boxes yourself, or try tomorrow.");
  const count = (a, c) => Promise.all([env.RATE.put(ipKey, String(a), { expirationTtl: 172800 }), env.RATE.put(allKey, String(c), { expirationTtl: 172800 })]);
  await count(ipN + 1, allN + 1);

  // camera views the page cut from chosen panoramas (id -> picture)
  const views = new Map((Array.isArray(b.views) ? b.views : []).slice(0, 8).filter((v) => v && /^\d{1,20}$/.test(String(v.id)) && v.mime === "image/jpeg" && typeof v.data === "string" && v.data.length < 1.5e6).map((v) => [String(v.id), { mime: v.mime, data: v.data }]));
  const content = [], credits = [];
  let aerial = null, aerialOutline = null, aerialYear = "", street = [], pxToPlan = null;
  if (T && poly.length >= 3) {
    const kx = 111320 * Math.cos((T.lat0 * Math.PI) / 180), ky = 111320, th = T.th;
    // plan metres back to metres east and north of the lookup point
    const toEN = ([x, y]) => [x * Math.cos(-th) - y * Math.sin(-th) + T.c0[0], x * Math.sin(-th) + y * Math.cos(-th) + T.c0[1]];
    const en = poly.map(toEN), es = en.map((p) => p[0]), ns = en.map((p) => p[1]);
    const ce = (Math.min(...es) + Math.max(...es)) / 2, cn = (Math.min(...ns) + Math.max(...ns)) / 2;
    const side = Math.min(240, Math.max(70, Math.max(Math.max(...es) - Math.min(...es), Math.max(...ns) - Math.min(...ns)) + 40));
    const lat = T.lat0 + cn / ky, lon = T.lon0 + ce / kx;
    // the front of the plan (its bottom side, the street) as a compass direction in a north-up picture
    const fe = -Math.sin(th), fn = -Math.cos(th), front = Math.abs(fe) > Math.abs(fn) ? (fe > 0 ? "right (east)" : "left (west)") : fn > 0 ? "top (north)" : "bottom (south)";
    const tasks = [];
    if (T.us) {
      // web-mercator metres are ground metres stretched by 1/cos(latitude): a square on the ground is a square here
      const R = 6378137, mx = (R * lon * Math.PI) / 180, my = R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), h = side / 2 / Math.cos((lat * Math.PI) / 180), N = 640;
      // the newest flight first (a building finished since the USGS picture was taken shows only as a building site there)
      const hl = side / 2 / kx, hn = side / 2 / ky;
      tasks.push(naipNewest(lon - hl, lat - hn, lon + hl, lat + hn, N, N).then(async (nw) => {
        if (nw) aerialYear = nw.year;
        return nw?.img || getImage(`https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${mx - h},${my - h},${mx + h},${my + h}&bboxSR=3857&imageSR=3857&size=${N},${N}&format=jpg&f=image&interpolation=RSP_BilinearInterpolation`);
      }).then((img) => {
        if (!img) return;
        aerial = img;
        aerialOutline = en.map(([e, n]) => [Math.round(((e - ce) / side + 0.5) * N), Math.round((0.5 - (n - cn) / side) * N)]);
        // a pixel of this picture back to the plan's metres (the lookup's frame: the client shifts it into the plan)
        pxToPlan = ([px, py]) => { const ex = ce + (px / N - 0.5) * side - T.c0[0], ey = cn + (0.5 - py / N) * side - T.c0[1]; return [ex * Math.cos(th) - ey * Math.sin(th), ex * Math.sin(th) + ey * Math.cos(th)]; };
        if (!listOnly && b.aerial !== false) content.unshift({ type: "text", text: `Picture 1: an aerial photo from straight above${aerialYear ? `, taken in ${aerialYear}` : ""} (north at the top, ${Math.round(side)} m across). The building is in the middle; its outline in pixels (640 x 640) is ${JSON.stringify(aerialOutline)}. Its street front faces the ${front} of this picture. Roof terraces show as decking, railings, furniture or planters on the roof.` }, { type: "image", source: { type: "base64", media_type: img.mime, data: img.data } });
        credits.push(`Aerial photo: USDA NAIP${aerialYear ? " " + aerialYear : ""} (public domain)${aerialYear ? ", via Microsoft Planetary Computer" : ""}.`);
      }));
    }
    if (env.MAPILLARY_TOKEN) {
      const FIELDS = "id,thumb_1024_url,thumb_2048_url,computed_compass_angle,compass_angle,computed_geometry,geometry,captured_at,is_pano,creator";
      const d = 60 / ky, dl = 60 / kx;
      // the area search: up to 1000 photos; when that is slow or fails (Mapillary times out on busy streets now and
      // then), again with fewer, so a check never goes ahead on the aerial photo alone
      const search = (limit, ms) => fetch(`https://graph.mapillary.com/images?access_token=${encodeURIComponent(env.MAPILLARY_TOKEN)}&fields=${FIELDS}&bbox=${lon - dl},${lat - d},${lon + dl},${lat + d}&limit=${limit}`, { signal: AbortSignal.timeout(ms) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      tasks.push(search(1000, 20000).then((m) => (m?.data?.length ? m : (console.log("mapillary search retry"), search(300, 15000)))).then(async (m) => {
          // photos taken 3 to 45 m from the nearest wall that see the building, best about 18 m (across the street), newest and nearest-to-straight-on first, a few metres
          // apart. A flat photo counts when its camera points within 55 degrees of the building; a 360 degree panorama
          // (most car-mounted photos) always sees it, and `focus` says how far across the panorama the building is
          const cand = [];
          // a Mapillary image as a candidate, or null when it cannot see the building (picked: the owner chose it,
          // so only the distance is checked)
          const toCand = (im, picked) => {
            const g = (im.computed_geometry || im.geometry)?.coordinates, hd = im.computed_compass_angle ?? im.compass_angle;
            if (!g || hd == null || !(im.is_pano ? im.thumb_2048_url || im.thumb_1024_url : im.thumb_1024_url)) return null;
            const pe = (g[0] - lon) * kx, pn = (g[1] - lat) * ky, dc = Math.hypot(pe, pn);
            // how far the camera stands from the nearest wall (not the middle: on a big building a photo taken right
            // against the wall is 20 m from the middle and sees only the shopfront above its head)
            const ex = ce + pe - T.c0[0], ey = cn + pn - T.c0[1], qx = ex * Math.cos(th) - ey * Math.sin(th), qy = ex * Math.sin(th) + ey * Math.cos(th);
            const dist = wallDist(poly, qx, qy);
            if (picked ? dc > 90 : dist < 3 || dist > 45 || dc > 60) return null;
            const bearing = ((Math.atan2(-pe, -pn) * 180) / Math.PI + 360) % 360, rel = ((((bearing - hd) % 360) + 540) % 360) - 180, off = Math.abs(rel);
            if (!picked && !im.is_pano && off > 55) return null;
            const focus = im.is_pano ? Math.round((0.5 + rel / 360) * 100) / 100 : null;
            const age = (Date.now() - Number(im.captured_at || 0)) / (365 * 864e5);
            // which wall it looks at: the camera's place turned into the plan's frame, against the building's half sizes
            const dx = pe * Math.cos(th) - pn * Math.sin(th), dy = pe * Math.sin(th) + pn * Math.cos(th);
            const px = poly.map((q) => q[0]), py = poly.map((q) => q[1]), hx = (Math.max(...px) - Math.min(...px)) / 2 || 1, hy = (Math.max(...py) - Math.min(...py)) / 2 || 1;
            const wall = Math.abs(dx) / hx > Math.abs(dy) / hy ? (dx > 0 ? "right" : "left") : dy > 0 ? "back" : "front";
            return { im, pe, pn, wall, dist, focus, score: (im.is_pano ? 0.4 : off / 55) + Math.min(age, 10) / 5 + Math.abs(dist - 18) / 25 + (dist < 8 ? 1.2 : 0) };
          };
          for (const im of m?.data || []) { const c = toCand(im, false); if (c) cand.push(c); }
          cand.sort((a, c) => a.score - c.score);
          // the default choice: up to 2 for each wall (6 in all), a few metres apart, so every street side is seen and
          // its windows can be counted twice
          const spread = (list, perWall, max, gap) => { const out = []; for (const c of list) { if (out.filter((p) => p.wall === c.wall).length >= perWall) continue; if (out.every((p) => Math.hypot(p.pe - c.pe, p.pn - c.pn) > gap)) out.push(c); if (out.length === max) break; } return out; };
          const meta = (c) => ({ id: String(c.im.id), wall: c.wall, pano: !!c.im.is_pano, focus: c.focus, dist: Math.round(c.dist), thumb: c.im.thumb_1024_url || c.im.thumb_2048_url, big: c.im.is_pano ? c.im.thumb_2048_url || c.im.thumb_1024_url : null, link: `https://www.mapillary.com/app/?pKey=${c.im.id}`, by: c.im.creator?.username || "a Mapillary contributor", at: c.im.captured_at ? new Date(c.im.captured_at).toISOString().slice(0, 7) : "" });
          if (listOnly) {
            // the photos to choose from: up to 12, 3 a wall, the default 6 marked
            const show = spread(cand, 3, 12, 5), def = new Set(spread(cand, 2, 6, 8).map((c) => String(c.im.id)));
            candidates = show.map((c) => ({ ...meta(c), picked: def.has(String(c.im.id)) }));
            return;
          }
          // the owner's choice when they made one (Mapillary image ids, from the list), else the default
          // The area search stops at 1000 images, so on a busy street a second search can miss a photo from the
          // list: fetch any chosen photo it missed by its id. None at all comes back: the default choice.
          const ids = Array.isArray(b.ids) ? b.ids.map(String).filter((id) => /^\d{1,20}$/.test(id)).slice(0, 8) : null;
          let pick = ids ? await Promise.all(ids.map((id) => cand.find((c) => String(c.im.id) === id) ||
            fetch(`https://graph.mapillary.com/${id}?access_token=${encodeURIComponent(env.MAPILLARY_TOKEN)}&fields=${FIELDS}`, { signal: AbortSignal.timeout(10000) })
              .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((im) => im && toCand(im, true)))).then((l) => l.filter(Boolean)) : null;
          if (!pick || !pick.length) pick = spread(cand, 2, 6, 8);
          console.log("street photos", ids ? ids.length : 0, "asked", pick.length, "picked", cand.length, "near");
          // a panorama the page has already turned into a camera view aimed at the building is read as that view
          const got = await Promise.all(pick.map((c) => {
            const v = views.get(String(c.im.id));
            if (v && c.im.is_pano) return { img: v, c, view: true };
            return getImage(c.im.is_pano ? c.im.thumb_2048_url || c.im.thumb_1024_url : c.im.thumb_1024_url).then((img) => img && { img, c });
          }));
          street = got.filter(Boolean).map(({ img, c, view }) => ({ img, ...meta(c), view: !!view }));
          console.log("street photos read", street.length, "of", pick.length);
          if (street.length) credits.push("Street photos: Mapillary contributors (CC BY-SA 4.0).");
        }));
    }
    await Promise.all(tasks);
  }
  if (listOnly) {
    return new Response(JSON.stringify({ list: true, aerial: aerial && `data:${aerial.mime};base64,${aerial.data}`, aerialOutline, candidates, credits: credits.join(" ") }), { headers: { ...cors, "content-type": "application/json" } });
  }
  let n = content.length ? 1 : 0;
  for (const s of street) content.push({ type: "text", text: s.view
    ? `Picture ${++n}: a street view taken ${s.at || "some years ago"} about ${s.dist} m from the building, cut from a 360 degree panorama: an ordinary wide-angle camera view (100 degrees across) aimed at the building's ${s.wall || "street"} wall and tilted up to take in its height, so tall walls lean inwards towards the top. The building is in the middle.`
    : s.pano
    ? `Picture ${++n}: a 360 degree street panorama taken ${s.at || "some years ago"} about ${s.dist} m from the building (the whole circle laid flat, left edge to right edge, so straight walls look curved). The building's ${s.wall || "street"} wall is centred about ${Math.round((s.focus ?? 0.5) * 100)}% of the way across from the left; look there, and ignore the rest of the panorama.`
    : `Picture ${++n}: a street photo taken ${s.at || "some years ago"}, looking at the building's ${s.wall || "street"} wall.` }, { type: "image", source: { type: "base64", media_type: s.img.mime, data: s.img.data } });
  for (const p of photos) content.push({ type: "text", text: `Picture ${++n}: the owner's own photo of the building${n === 1 ? "" : " (the most recent and most trustworthy)"}.` }, { type: "image", source: { type: "base64", media_type: p.mime, data: p.data } });
  if (!n) { await count(ipN, allN); return fail(404, "No photos of this spot came back. Add your own street photos, or tick the boxes yourself."); }
  content.push({ type: "text", text: LOOK_PROMPT });
  if (dry) { await count(ipN, allN); return new Response(JSON.stringify({ dry: true, aerial: aerial && `data:${aerial.mime};base64,${aerial.data}`, aerialOutline, prompt: content.filter((c) => c.type === "text").map((c) => c.text) }), { headers: { ...cors, "content-type": "application/json" } }); }

  // Two readings of the same pictures, at the same time (no longer to wait), then a checking pass that settles every
  // point where they disagree by looking again; what it cannot settle, and anything when it fails, keeps only what both
  // readings agreed on. A single reading varied from run to run (a lift house one time, seating the next).
  const ask = async (parts, max = 8000) => {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: ALLOWED_MODELS[0], max_tokens: max, messages: [{ role: "user", content: parts }] }),
    }).catch(() => null);
    const d = r && (await r.json().catch(() => null)), text = (d?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    let out = null;
    try { out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch {}
    if (!r?.ok || !out || typeof out !== "object") { console.log("look failed", r?.status, d?.stop_reason, d?.error?.message || "", text.length); return null; }
    return out;
  };
  const [r1, r2] = await Promise.all([ask(content), ask(content)]);
  let read = r1 || r2;
  if (!read) { await count(ipN, allN); return fail(502, "The photo check did not answer. Try again in a minute."); }
  let settled = [];
  if (r1 && r2) {
    const split = disagreements(r1, r2), agreed = agreement(r1, r2);
    settled = split;
    console.log("look readings differ on", split.join(", ") || "nothing");
    read = agreed;
    const check = await ask([...content.slice(0, -1), { type: "text", text: `${LOOK_PROMPT}

Two separate readings of these pictures are below, A and B.${split.length ? ` They disagree on: ${split.join(", ")}.` : " They agree."} For each point they disagree on, look again at the pictures that show it and decide which is right, or give null (or leave it out of a list) when no picture shows it clearly. Where they agree, keep it unless a picture clearly shows otherwise. Then recount the windows, balconies and balcony doors on every floor of every wall you can see. Return the settled JSON only, in the same format.

A: ${JSON.stringify(r1)}

B: ${JSON.stringify(r2)}` }]);
    if (check) read = { ...agreed, ...check, checked: true };
  }
  const one = (v, list) => (list.includes(v) ? v : null), yn = (v) => (typeof v === "boolean" ? v : null);
  // the terrace the aerial shows, in plan metres (lookup frame), when it is a sensible size
  const terraceRect = (bx) => {
    if (!pxToPlan || !Array.isArray(bx) || bx.length !== 4 || !bx.every((v) => Number.isFinite(Number(v)))) return null;
    const [x0, y0, x1, y1] = bx.map(Number), cs = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(pxToPlan), xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);
    const r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v * 100) / 100);
    return r[2] - r[0] >= 2 && r[3] - r[1] >= 2 && r[2] - r[0] < 120 && r[3] - r[1] < 120 ? r : null;
  };
  const out = {
    read: { storeys: Number.isInteger(read.storeys) && read.storeys > 0 && read.storeys <= 60 ? read.storeys : null, roof: one(read.roof, ["flat", "gable", "hip"]),
      terrace: yn(read.terrace), balconies: yn(read.balconies), balconySide: one(read.balconySide, ["front", "back", "side", "several"]), awnings: yn(read.awnings),
      wall: one(read.wall, ["red", "buff", "grey", "render", "white", "cladding", "siding", "charcoal"]), seen: String(read.seen || "").slice(0, 900), sure: one(read.sure, ["low", "medium", "high"]) || "low",
      ...details(read), checked: !!read.checked, twice: !!(r1 && r2), settled: settled.filter((k) => /^[a-zA-Z]{2,20}$/.test(k)).slice(0, 20), terraceRect: terraceRect(read.terraceBox) },
    aerial: aerial && `data:${aerial.mime};base64,${aerial.data}`, aerialOutline,
    street: street.map(({ id, thumb, link, by, at, wall, pano, focus }) => ({ id, thumb, link, by, at, wall, pano, focus })),
    used: { aerial: !!aerial && b.aerial !== false, street: street.length, photos: photos.length },
    credits: credits.join(" "),
  };
  return new Response(JSON.stringify(out), { headers: { ...cors, "content-type": "application/json" } });
}

// ---------------------------------------------------------------- the ground as the map draws it
// The street map (OpenStreetMap's standard tiles, zoom 18, about 0.4 m a pixel; (c) OpenStreetMap contributors) or, in
// the US, the aerial photo (USDA NAIP, public domain) for a square round the building, `half` metres each way. Each
// picture comes back with where three of its corners land in the site's plan metres (the frame /site answers in), so
// the page can lay it on the ground without ever learning the place. The page keeps it on the device only.
// Body: { look, kind: "map" | "aerial", half }.
async function groundMap(req, env, cors, fail, okOrigin, pass) {
  if (!okOrigin) return fail(403, "The map ground only works from the Napfold page.");
  if (!pass) return fail(401, "The map ground needs the access code.");
  let b; try { b = await req.json(); } catch { return fail(400, "Bad request."); }
  const T = await unseal(b.look, env);
  if (!T) return fail(400, "The site lookup is too old. Look the address up again.");
  const kind = b.kind === "aerial" ? "aerial" : "map", half = Math.min(1200, Math.max(40, Number(b.half) || 90));
  if (kind === "aerial" && !T.us) return fail(404, "Aerial photos are only available in the US.");
  const ip = req.headers.get("cf-connecting-ip") || "unknown", k = `gmap:${new Date().toISOString().slice(0, 10)}:${ip}`, n = Number((await env.RATE.get(k)) || 0);
  if (n >= 30) return fail(429, "That is today's map grounds. Try again tomorrow.");
  await env.RATE.put(k, String(n + 1), { expirationTtl: 172800 });
  const kx = 111320 * Math.cos((T.lat0 * Math.PI) / 180), ky = 111320, th = T.th;
  const toPlan = ([lat, lon]) => { const x = (lon - T.lon0) * kx - T.c0[0], y = (lat - T.lat0) * ky - T.c0[1]; return [Math.round((x * Math.cos(th) - y * Math.sin(th)) * 100) / 100, Math.round((x * Math.sin(th) + y * Math.cos(th)) * 100) / 100]; };
  const fromPlan = ([x, y]) => { const e = x * Math.cos(-th) - y * Math.sin(-th) + T.c0[0], nn = x * Math.sin(-th) + y * Math.cos(-th) + T.c0[1]; return [T.lat0 + nn / ky, T.lon0 + e / kx]; };
  // the square in plan metres, as a box of latitudes and longitudes that holds it whatever way it is turned
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(fromPlan);
  const la = corners.map((c) => c[0]), lo = corners.map((c) => c[1]);
  const box = [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)];
  const UA = { "user-agent": "Napfold/1.0 (+https://napfold.com)", referer: "https://napfold.com/" };
  const pieces = [];
  let naipYear = "";
  if (kind === "map") {
    // finer tiles close in, coarser ones for the wide view (zoom 15 is about 3 m a pixel)
    const Z = half <= 150 ? 18 : half <= 450 ? 17 : half <= 900 ? 16 : 15, N = 2 ** Z, tx = (lon) => ((lon + 180) / 360) * N, ty = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N;
    const lonOf = (x) => (x / N) * 360 - 180, latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
    const x0 = Math.floor(tx(box[1])), x1 = Math.floor(tx(box[3])), y0 = Math.floor(ty(box[2])), y1 = Math.floor(ty(box[0]));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 49) return fail(400, "That area is too big.");
    // a few at a time, each tried twice: OpenStreetMap's tile servers turn away a burst, and a missing tile showed as a
    // blank square in the ground
    const want = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) want.push([x, y]);
    const one = async ([x, y]) => { for (let t = 0; t < 2; t++) { const img = await getImage(`https://tile.openstreetmap.org/${Z}/${x}/${y}.png`, UA); if (img) return img; await new Promise((r) => setTimeout(r, 400)); } return null; };
    const jobs = [];
    for (let i = 0; i < 4; i++) jobs.push((async () => { while (want.length) { const [x, y] = want.shift(); const img = await one([x, y]); if (img) pieces.push({
      img: `data:${img.mime};base64,${img.data}`, w: 256, h: 256,
      // top-left, top-right and bottom-left corners of the tile in plan metres
      at: [toPlan([latOf(y), lonOf(x)]), toPlan([latOf(y), lonOf(x + 1)]), toPlan([latOf(y + 1), lonOf(x)])],
    }); } })());
    await Promise.all(jobs);
  } else {
    const R = 6378137, mx = (lon) => (R * lon * Math.PI) / 180, my = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const W = half > 300 ? 2048 : 1600;
    // one NAIP sheet covers a few km, so only the near picture comes from the newest flight; the far ring stays on USGS's
    const nw = half <= 300 ? await naipNewest(box[1], box[0], box[3], box[2], W, W) : null;
    if (nw) naipYear = nw.year;
    const img = nw?.img || await getImage(`https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${mx(box[1])},${my(box[0])},${mx(box[3])},${my(box[2])}&bboxSR=3857&imageSR=3857&size=${W},${W}&format=jpg&f=image&interpolation=RSP_BilinearInterpolation`);
    if (img) pieces.push({ img: `data:${img.mime};base64,${img.data}`, w: W, h: W, at: [toPlan([box[2], box[1]]), toPlan([box[2], box[3]]), toPlan([box[0], box[1]])] });
  }
  if (!pieces.length) return fail(502, kind === "map" ? "The map did not answer. Try again in a minute." : "The aerial photo did not answer. Try again in a minute.");
  return new Response(JSON.stringify({ kind, half, pieces, credit: kind === "map" ? "Map (c) OpenStreetMap contributors" : `Aerial photo: USDA NAIP${naipYear ? " " + naipYear + ", via Microsoft Planetary Computer" : ""}` }), { headers: { ...cors, "content-type": "application/json" } });
}
