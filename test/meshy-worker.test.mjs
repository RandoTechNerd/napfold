// Offline test of the reader Worker's /meshy route and the prop sizing maths. Meshy is played by a fake fetch:
// no key, no credits. Run: node test/meshy-worker.test.mjs
import assert from "node:assert/strict";
import worker from "../worker/src/index.js";
import { fitDims, fitScale, addProp, updateProp, moveProp, deleteProp } from "../src/propsplan.js";

// ---- sizing: uniform scale inside the stated size, only the sides given count
assert.equal(fitScale([2, 1, 1], { w: 4 }), 2);
assert.equal(fitScale([2, 1, 1], { w: 4, h: 1 }), 1);                 // height is the tighter one
assert.deepEqual(fitDims([2, 0.8, 0.9], { h: 1.6 }), [4, 1.8, 1.6]);    // [w, d, h]: glTF y is height
assert.equal(fitScale([1, 1, 1], {}), 1);
let r = addProp({ rooms: [] }, 0, [1.234, 2.345], { name: "Couch", native: [2, 0.8, 0.9], size: { w: 2.2 } });
assert.equal(r.plan.props[0].id, "prop1"); assert.deepEqual(r.plan.props[0].at, [1.23, 2.35]); assert.equal(r.plan.props[0].file, "props/prop1.glb");
assert.equal(r.plan.props[0].dims[0], 2.2);
r = updateProp(r.plan, "prop1", { rot: -90 }); assert.equal(r.plan.props[0].rot, 270);
r = moveProp(r.plan, "prop1", 1, 0); assert.equal(r.plan.props[0].at[0], 2.23);
assert.equal(deleteProp(r.plan, "prop1").plan.props, undefined);

// ---- the Worker
const kv = new Map();
const RATE = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) };
const env = { RATE, ALLOWED_ORIGINS: "https://napfold.com", TOKEN_KEY: "test-signing-key", UNLOCK_CODE: "letmein", MESHY_API_KEY: "msy_FAKE", MESHY_PER_IP_DAY: "2", MESHY_PER_DAY: "20", CONTACT: "x" };
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 1, 2, 3]);
let polls = 0, created = [], failCreate = false;
globalThis.setTimeout = (fn) => (fn(), 0);   // no 5 s waits in the test
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  assert.ok(!url.includes("msy_FAKE"), "key must never be in a URL");
  if (url.startsWith("https://api.meshy.ai/")) assert.equal(init.headers.authorization, "Bearer msy_FAKE");
  if (init.method === "POST" && /text-to-3d|image-to-3d/.test(url)) {
    if (failCreate) return Response.json({ message: "Bad prompt" }, { status: 400 });
    created.push({ url, body: JSON.parse(init.body) });
    return Response.json(url.includes("v2") ? { id: "task-t", status: "PENDING" } : { result: "task-i" }, { status: 202 });
  }
  if (/\/v2\/tasks\/task-t|\/v1\/image-to-3d\/task-i/.test(url)) {
    polls++;
    return Response.json(polls < 3 ? { status: "IN_PROGRESS", progress: polls * 40 } : { status: "SUCCEEDED", progress: 100, consumed_credits: 30, model_urls: { glb: "https://assets.meshy.ai/x.glb" } });
  }
  if (url === "https://assets.meshy.ai/x.glb") return new Response(GLB);
  throw new Error("unexpected fetch " + url);
};
const call = (path, { method = "POST", body, token, ip = "1.1.1.1" } = {}) => worker.fetch(new Request("https://api.napfold.com" + path, {
  method, headers: { origin: "https://napfold.com", "content-type": "application/json", "cf-connecting-ip": ip, ...(token ? { "x-napfold-token": token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}), env, {});
const lines = async (res) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

assert.equal((await call("/meshy", { body: { prompt: "a green velvet couch" } })).status, 401, "locked without a pass");
const { token } = await (await call("/unlock", { body: { code: "letmein" } })).json();
assert.ok(token);

let res = await call("/meshy", { body: { prompt: "a green velvet couch" }, token });
assert.equal(res.status, 200);
assert.match(res.headers.get("content-type"), /ndjson/);
let ev = await lines(res);
assert.equal(ev[0].task, "task-t");
assert.ok(ev.some((e) => e.status === "IN_PROGRESS" && e.progress === 40), "progress lines");
const last = ev.at(-1);
assert.equal(last.status, "SUCCEEDED"); assert.equal(last.credits, 30);
assert.deepEqual([...Buffer.from(last.glb, "base64")], [...GLB]);
assert.equal(created[0].body.target_polycount, 30000); assert.equal(created[0].body.should_texture, true); assert.deepEqual(created[0].body.target_formats, ["glb"]);

// a dropped line picks the same task up again, same visitor only, not counted
polls = 0;
assert.equal((await call("/meshy/task-t", { method: "GET", token, ip: "9.9.9.9" })).status, 404);
ev = await lines(await call("/meshy/task-t", { method: "GET", token }));
assert.equal(ev.at(-1).status, "SUCCEEDED");
assert.equal(created.length, 1);

// photo: data URI goes through as image_url on v1
polls = 0;
ev = await lines(await call("/meshy", { body: { mode: "image", image: "data:image/jpeg;base64,AAAA", texture: false }, token }));
assert.equal(ev.at(-1).status, "SUCCEEDED");
assert.equal(created[1].body.image_url, "data:image/jpeg;base64,AAAA"); assert.equal(created[1].body.should_texture, false);
assert.equal((await call("/meshy", { body: { mode: "image", image: "http://evil/x.jpg" }, token, ip: "2.2.2.2" })).status, 400);

// daily cap (2 per visitor here), and a refused task is not counted
assert.equal((await call("/meshy", { body: { prompt: "a statue" }, token })).status, 429);
failCreate = true;
assert.equal((await call("/meshy", { body: { prompt: "a statue" }, token, ip: "3.3.3.3" })).status, 502);
assert.equal(kv.get(`mip:${new Date().toISOString().slice(0, 10)}:3.3.3.3`), "0");
console.log("meshy worker + prop sizing: all good");
