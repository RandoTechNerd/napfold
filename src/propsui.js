// The "Add a prop" dialog: name it, describe it or add a photo (or your own .glb), give its real size. Free Poly Haven
// models are offered first; only "Make it with Meshy" spends credits (docs/meshy-notes.md). Builds its own DOM and CSS.
import { addProp, updateProp } from "./propsplan.js";
import { itemList, searchItems, itemSVG, CATEGORIES } from "./items.js";
import { MATERIALS } from "./scene.js";
import { saveGLB, measureGLB, forget, searchPolyHaven, polyHavenGLB, meshyGLB } from "./props3d.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `
#prop-dlg { width:min(640px, 94vw); }
#prop-dlg.lib { width:min(860px, 96vw); }
#prop-dlg.lib .pr-custom { display:none !important; }
#prop-dlg .pr-libtop { display:flex; gap:8px; margin-top:10px; }
#prop-dlg .pr-libtop input { flex:1; }
#prop-dlg .pr-cats { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0 2px; }
#prop-dlg .pr-cats button { font:inherit; font-size:12px; padding:4px 10px; border-radius:999px; border:1px solid var(--line); background:var(--panel); color:inherit; cursor:pointer; }
#prop-dlg .pr-cats button.on { background:var(--acc); border-color:var(--acc); color:#fff; }
#prop-dlg .pr-lib { display:grid; grid-template-columns:repeat(auto-fill, minmax(112px, 1fr)); gap:8px; margin-top:10px; max-height:min(52vh, 460px); overflow-y:auto; padding:2px; }
#prop-dlg .pr-lib button { display:flex; flex-direction:column; align-items:center; gap:2px; padding:8px 6px; background:var(--panel); border:1px solid var(--line); border-radius:10px; cursor:pointer; font:inherit; font-size:12px; line-height:1.25; color:inherit; text-align:center; }
#prop-dlg .pr-lib button:hover, #prop-dlg .pr-lib button:focus-visible { border-color:var(--acc); box-shadow:0 0 0 2px rgba(31,79,216,.18); outline:none; }
#prop-dlg .pr-lib button small { color:var(--dim); font-size:10.5px; }
#prop-dlg .pr-lib svg { width:76px; height:76px; }
#prop-dlg .pr-libnote { font-size:12px; color:var(--dim); margin-top:8px; }
#prop-dlg h3 { margin:0 0 6px; }
#prop-dlg label { display:block; font-size:12px; color:var(--dim); margin:10px 0 4px; }
#prop-dlg input[type=text], #prop-dlg input[type=number], #prop-dlg textarea { width:100%; box-sizing:border-box; background:var(--bg); border:1px solid var(--line); border-radius:var(--r); padding:6px 8px; font:inherit; }
#prop-dlg textarea { min-height:64px; resize:vertical; }
#prop-dlg .pr-size { display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; }
#prop-dlg .pr-tabs { display:flex; gap:6px; margin-top:10px; }
#prop-dlg .pr-tabs button.on { background:var(--acc); color:#fff; border-color:var(--acc); }
#prop-dlg .pr-free { display:grid; grid-template-columns:repeat(auto-fill, minmax(96px, 1fr)); gap:8px; margin-top:6px; }
#prop-dlg .pr-free button { display:flex; flex-direction:column; align-items:center; gap:4px; padding:6px; background:var(--panel); border:1px solid var(--line); border-radius:var(--r); cursor:pointer; font-size:11px; }
#prop-dlg .pr-free button.on { border-color:var(--acc); box-shadow:0 0 0 2px rgba(31,79,216,.25); }
#prop-dlg .pr-free img { width:80px; height:80px; object-fit:contain; }
#prop-dlg .pr-photo { max-width:160px; max-height:120px; border-radius:var(--r); margin-top:6px; display:block; }
#prop-dlg .pr-credit { font-size:11px; color:var(--dim); margin-top:4px; }
#prop-dlg .pr-go { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:14px; }
#prop-dlg .pr-bar { height:6px; background:var(--line); border-radius:3px; overflow:hidden; margin-top:10px; }
#prop-dlg .pr-bar i { display:block; height:100%; width:0; background:var(--acc); transition:width .4s; }
.edpanel .row3 { display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; }
.ed-prop polygon { fill:rgba(26,127,55,.10); stroke:#1a7f37; stroke-width:0.03; stroke-dasharray:0.08 0.05; cursor:move; }
.ed-prop.sel polygon { stroke:var(--acc); stroke-width:0.05; stroke-dasharray:none; }
.ed-prop .ed-prop-front { stroke:#1a7f37; stroke-width:0.025; pointer-events:none; }
.ed-prop .ed-prop-name { fill:#14532d; text-anchor:middle; font-weight:600; pointer-events:none; }
`;

/**
 * opts: { getPlan, getPlanId, commit(plan, note), getPass(), proxyURL(), toast(msg, bad), afterAdd(id) }
 * Returns { open({ at, level } | { replace: id }), addFromBytes(bytes, fields) }.
 */
export function mountProps(opts) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const dlg = document.createElement("dialog"); dlg.id = "prop-dlg";
  dlg.innerHTML = `
    <h3 id="pr-title">Add a prop</h3>
    <p class="note">Pick from the library, or bring a particular thing of your own: your couch, the car in the drive, a statue out front. Everything is placed at real size and goes out with the 3D model.</p>
    <div class="pr-tabs" role="tablist"><button class="btn on" data-m="lib" type="button">Library</button><button class="btn" data-m="text" type="button">Describe it</button><button class="btn" data-m="image" type="button">Photo</button><button class="btn" data-m="file" type="button">My model file</button></div>
    <div data-pane="lib">
      <div class="pr-libtop"><input type="text" id="pr-q" placeholder="Search: sofa, fridge, tree, car, fence..." autocomplete="off"></div>
      <div class="pr-cats" id="pr-cats"></div>
      <div class="pr-lib" id="pr-lib"></div>
      <div class="pr-libnote" id="pr-libnote"></div>
    </div>
    <div class="pr-custom"><label for="pr-name">What is it?</label><input type="text" id="pr-name" maxlength="60" placeholder="e.g. green velvet three-seat couch"></div>
    <div data-pane="text"><label for="pr-prompt">Describe it for the 3D model (looks, material, colour)</label><textarea id="pr-prompt" maxlength="800" placeholder="mid-century three-seat couch, green velvet, tapered walnut legs"></textarea></div>
    <div data-pane="image" hidden><label for="pr-img">A clear photo of just the object</label><input type="file" id="pr-img" accept="image/jpeg,image/png,image/webp"><img class="pr-photo" id="pr-imgprev" alt="" hidden>
      <p class="note">The photo goes to Meshy (meshy.ai) to make the model.</p></div>
    <div data-pane="file" hidden><label for="pr-file">A .glb you already have (free, nothing is sent anywhere)</label><input type="file" id="pr-file" accept=".glb,model/gltf-binary"></div>
    <div id="pr-freebox" class="pr-custom"><label>Free models that might do (Poly Haven, CC0)</label><div class="pr-free" id="pr-free"><span class="note">Type a name to look.</span></div>
      <div class="pr-credit">Powered by <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a></div></div>
    <label class="pr-custom">Real size in metres: fill in what you know, it keeps its shape</label>
    <div class="pr-size pr-custom"><input type="number" id="pr-w" step="0.05" min="0" placeholder="Width"><input type="number" id="pr-d" step="0.05" min="0" placeholder="Depth"><input type="number" id="pr-h" step="0.05" min="0" placeholder="Height"></div>
    <label class="pr-tex pr-custom"><input type="checkbox" id="pr-tex" checked> Colours and textures (Meshy: about 30 credits a model, 20 without)</label>
    <div class="pr-bar" id="pr-bar" hidden><i></i></div>
    <div class="pr-go"><button class="btn primary pr-custom" id="pr-use" type="button" disabled>Use the free one</button><button class="btn pr-custom" id="pr-meshy" type="button">Make it with Meshy</button><button class="btn primary pr-custom" id="pr-add" type="button" hidden>Add the file</button><span class="sp" style="flex:1"></span><button class="btn" id="pr-cancel" type="button">Cancel</button></div>
    <p class="note" id="pr-status"></p>`;
  document.body.append(dlg);
  const q = (s) => dlg.querySelector(s);
  let mode = "lib", auto = false, cat = "", at = null, level = 0, replace = null, picked = null, photo = null, busy = false, searchT = 0;

  const status = (t, bad) => { q("#pr-status").textContent = t || ""; q("#pr-status").style.color = bad ? "#c62828" : ""; };
  const progress = (p) => { q("#pr-bar").hidden = p == null; q("#pr-bar i").style.width = `${p || 0}%`; };
  function setMode(m) {
    mode = m; dlg.classList.toggle("lib", m === "lib");
    dlg.querySelectorAll(".pr-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
    dlg.querySelectorAll("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== m));
    q("#pr-freebox").hidden = m === "file"; q("#pr-use").hidden = m === "file";
    q("#pr-meshy").hidden = m === "file"; q(".pr-tex").hidden = m === "file"; q("#pr-add").hidden = m !== "file";
  }
  dlg.querySelectorAll(".pr-tabs button").forEach((b) => (b.onclick = () => { setMode(b.dataset.m); if (b.dataset.m === "lib") drawLib(); }));
  const size = () => { const o = {}; for (const k of ["w", "d", "h"]) { const v = parseFloat(q(`#pr-${k}`).value); if (v > 0) o[k] = v; } return o; };

  async function lookFree() {
    const text = `${q("#pr-name").value} ${q("#pr-prompt").value}`.trim(), box = q("#pr-free");
    picked = null; q("#pr-use").disabled = true;
    if (text.length < 3) { box.innerHTML = `<span class="note">Type a name to look.</span>`; return; }
    try {
      const hits = await searchPolyHaven(text);
      box.innerHTML = hits.length ? hits.map((h) => `<button type="button" data-id="${esc(h.id)}" title="${esc(h.name)}"><img src="${esc(h.thumb)}" alt="" loading="lazy">${esc(h.name)}</button>`).join("") : `<span class="note">No free match. Meshy can make this one.</span>`;
      box.querySelectorAll("button").forEach((b) => (b.onclick = () => { picked = { id: b.dataset.id, name: b.title }; box.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); q("#pr-use").disabled = false; }));
    } catch { box.innerHTML = `<span class="note">Poly Haven did not answer. Meshy or your own file still work.</span>`; }
  }
  const later = () => { clearTimeout(searchT); searchT = setTimeout(lookFree, 450); };
  q("#pr-name").oninput = later; q("#pr-prompt").oninput = later;
  q("#pr-img").onchange = (e) => {
    const f = e.target.files[0]; photo = null; q("#pr-imgprev").hidden = true; if (!f) return;
    if (f.size > 10e6) { status("That photo is over 10 MB. Try a smaller one.", true); return; }
    const rd = new FileReader(); rd.onload = () => { photo = rd.result; q("#pr-imgprev").src = photo; q("#pr-imgprev").hidden = false; if (!q("#pr-name").value) q("#pr-name").value = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 60); }; rd.readAsDataURL(f);
  };

  /** Put a model in: measure it, store the GLB under this plan, add (or swap into) the prop, commit once. */
  async function place(bytes, src, name) {
    const { native } = await measureGLB(bytes), planId = opts.getPlanId(), plan = opts.getPlan();
    let r;
    if (replace) { r = updateProp(plan, replace, { native, src, ...(Object.keys(size()).length ? { size: size() } : {}) }); r.select = { kind: "prop", id: replace }; r.note = "Model swapped"; }
    else r = addProp(plan, level, at, { name, size: size(), native, src });
    if (r.error) throw new Error(r.error);
    const id = r.select.id;
    await saveGLB(planId, id, bytes); forget(planId, id);
    opts.commit(r.plan, r.note);
    opts.afterAdd?.(id);
    dlg.close();
  }
  async function run(label, fn) {
    if (busy) return; busy = true;
    dlg.querySelectorAll(".pr-go button").forEach((b) => (b.disabled = true));
    try { await fn(); } catch (e) { status(e.message || String(e), true); progress(null); }
    finally { busy = false; dlg.querySelectorAll(".pr-go button").forEach((b) => (b.disabled = b.id === "pr-use" && !picked)); }
  }
  const nameOr = (fallback) => q("#pr-name").value.trim() || fallback;

  q("#pr-use").onclick = () => run("free", async () => {
    status(`Fetching ${picked.name} from Poly Haven...`); progress(30);
    const bytes = await polyHavenGLB(picked.id); progress(100);
    await place(bytes, { kind: "polyhaven", ref: picked.id }, nameOr(picked.name));
  });
  q("#pr-add").onclick = () => run("file", async () => {
    const f = q("#pr-file").files[0]; if (!f) throw new Error("Choose a .glb file first.");
    await place(await f.arrayBuffer(), { kind: "file", ref: f.name }, nameOr(f.name.replace(/\.glb$/i, "")));
  });
  q("#pr-meshy").onclick = () => run("meshy", async () => {
    const prompt = q("#pr-prompt").value.trim() || q("#pr-name").value.trim();
    if (mode === "text" && prompt.length < 3) throw new Error("Describe it first.");
    if (mode === "image" && !photo) throw new Error("Choose a photo first.");
    const pass = opts.getPass();
    if (!pass) throw new Error("Making a new model needs an access code (Demo · Unlock in the header). Free Poly Haven models and your own .glb work without one.");
    const proxy = opts.proxyURL();
    if (!proxy) throw new Error("No proxy is set for this page.");
    status("Sending to Meshy. A model takes one to three minutes..."); progress(2);
    const out = await meshyGLB({ proxy, pass, mode, prompt, image: mode === "image" ? photo : undefined, texture: q("#pr-tex").checked,
      onProgress: (ev) => { progress(Math.max(2, ev.progress || 0)); status(`Meshy is working: ${ev.progress || 0}%`); } });
    progress(100);
    await place(out.glb, { kind: mode === "image" ? "meshy-image" : "meshy-text", ...(mode === "text" ? { prompt } : {}), task: out.task, credits: out.credits ?? undefined }, nameOr(prompt.split(/[,.]/)[0].slice(0, 60)));
    opts.toast(`Model made${out.credits ? ` (${out.credits} Meshy credits)` : ""}`);
  });
  q("#pr-cancel").onclick = () => { if (!busy) dlg.close(); };

  // ---- the library: search box, category chips, a card per item with its picture, name and size
  const pics = new Map(), pic = (it) => { if (!pics.has(it.id)) pics.set(it.id, itemSVG(it, MATERIALS, 76)); return pics.get(it.id); };
  function drawLib() {
    const text = q("#pr-q").value.trim(), hits = searchItems(text, text ? "" : cat);
    q("#pr-cats").innerHTML = [["", "All"], ...CATEGORIES].map(([k, n]) => `<button type="button" data-c="${k}" class="${!text && k === cat ? "on" : ""}">${esc(n)}</button>`).join("");
    q("#pr-lib").innerHTML = hits.length ? hits.map((it) => `<button type="button" data-item="${esc(it.id)}" title="${esc(it.name)}">${pic(it)}<span>${esc(it.name)}</span><small>${it.w.toFixed(2)} x ${it.d.toFixed(2)} m</small></button>`).join("")
      : `<span class="note">Nothing in the library matches. Try "Describe it": a free model or one made for you.</span>`;
    q("#pr-libnote").textContent = `${hits.length} of ${itemList().length} things. Click one to place it${auto ? "" : " where you clicked"}; then drag it, press R to turn it, or type a new size.`;
    q("#pr-lib").scrollTop = 0;
  }
  q("#pr-q").oninput = drawLib;
  q("#pr-cats").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; cat = b.dataset.c; q("#pr-q").value = ""; drawLib(); };
  q("#pr-lib").onclick = (e) => {
    const b = e.target.closest("button[data-item]"); if (!b || busy) return;
    const it = itemList().find((x) => x.id === b.dataset.item);
    dlg.close(); opts.addItem?.(it, { at: auto ? null : at, level, auto });
  };

  function open(o = {}) {
    auto = !!o.auto;
    replace = o.replace || null; at = o.at || [0, 0]; level = o.level || 0; picked = null; photo = null;
    const pr = replace ? (opts.getPlan().props || []).find((x) => x.id === replace) : null;
    q("#pr-title").textContent = pr ? `New model for ${pr.name}` : "Add a prop";
    q("#pr-name").value = pr?.name || ""; q("#pr-prompt").value = pr?.src?.prompt || "";
    for (const k of ["w", "d", "h"]) q(`#pr-${k}`).value = pr?.size?.[k] ?? "";
    q("#pr-img").value = ""; q("#pr-imgprev").hidden = true; q("#pr-file").value = "";
    status(opts.getPass() ? "" : "Free models and your own .glb work now. Meshy needs the access code.");
    progress(null);
    dlg.querySelector('.pr-tabs button[data-m="lib"]').hidden = !!replace;
    q("#pr-title").textContent = pr ? `New model for ${pr.name}` : "Add something";
    setMode(replace ? "text" : "lib"); if (replace) lookFree(); else { q("#pr-q").value = ""; drawLib(); }
    dlg.showModal(); (replace ? q("#pr-name") : q("#pr-q")).focus();
  }
  return { open, place };
}
