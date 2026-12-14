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
  const z = new Array(at.length).fill(null);
  let source = "Open-Meteo (Copernicus 90 m)", resolution = 90;
  if (us) {
    const one = async ([la, lo]) => {
      for (let t = 0; t < 2; t++) {
        try {
          const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
          const d = await fetch(`https://epqs.nationalmap.gov/v1/json?x=${lo}&y=${la}&wkid=4326&units=Meters&includeDate=false`, { headers: UA, signal: ctl.signal }).then((r) => r.json());
          clearTimeout(timer);
          const v = Number(d.value); if (Number.isFinite(v) && v > -1000) return v;
        } catch {}
      }
      return null;
    };
    // all at once, each waited on for at most 12 s twice: a slow USGS costs half a minute at worst, then Open-Meteo
    (await Promise.all(at.map(one))).forEach((v, j) => (z[j] = v));
    if (z.filter((v) => v !== null).length >= Math.min(3, at.length) && z[0] !== null) { source = "USGS 3DEP (1 m lidar)"; resolution = 1; }
  }
  if (z.some((v) => v === null)) {
    const om = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${at.map((p) => p[0].toFixed(6)).join(",")}&longitude=${at.map((p) => p[1].toFixed(6)).join(",")}`).then((r) => r.json()).catch(() => null);
    const ev = om?.elevation || [];
    // mixing sources would make false slopes, so a gap means the whole set comes from Open-Meteo
    if (ev.length === at.length) { for (let i = 0; i < at.length; i++) z[i] = ev[i]; source = "Open-Meteo (Copernicus 90 m)"; resolution = 90; }
  }
  return { z, source, resolution };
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
      if (/^(residential|primary|secondary|tertiary|unclassified|living_street|service|trunk)$/.test(t.highway)) roads.push(pts);
      const lanes = Number(t.lanes), w = parseFloat(t.width) > 0 ? parseFloat(t.width) : lanes > 0 && !/^(footway|path|cycleway|steps)$/.test(t.highway) ? lanes * 3.3 + 1 : ROADW[t.highway];
      if (w && !/^(proposed|construction|corridor|elevator|platform|bus_stop)$/.test(t.highway) && t.tunnel !== "yes" && t.indoor !== "yes" && !(Number(t.layer) < 0))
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
  for (const r of roads) for (let i = 0; i + 1 < r.length; i++) { const p = segDist(c0, r[i], r[i + 1]), d = Math.hypot(p[0] - c0[0], p[1] - c0[1]); if (d < nd) { nd = d; near = p; } }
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
    ways: ways.flatMap((w) => clipLine(w.pts.map(toPlan), 90).map((pts) => ({ ...w, pts }))),
    trees: treePts.map(toPlan).filter(([x, y]) => Math.hypot(x, y) < 85),
    greens: greens.map((g) => g.map(toPlan)).filter((g) => g.some(([x, y]) => Math.hypot(x, y) < 95) && g.every(([x, y]) => Math.hypot(x, y) < 200)),
    ground: rises && { rises, source: hz.source, resolution: hz.resolution, length: 8 },
    region: us ? "us" : (geo[0].address?.country_code === "gb" ? "uk" : "us"),
    attribution: "Building outlines and address lookup: (c) OpenStreetMap contributors (ODbL)." + (rises ? " Heights: " + hz.source + "." : ""),
  }), { headers: { ...cors, "content-type": "application/json" } });
}
