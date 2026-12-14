// Builds the public napfold.com folder in dist/ (nothing secret goes in):
//   /            the Napfold landing page (napfold/)
//   /app/        the Floorplan app (index.html, src, plans, prompts, sketches, sample drawing)
// Deploy: npx wrangler@4 pages deploy dist --project-name napfold --branch main
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import * as esbuild from "esbuild";

const D = "dist";
rmSync(D, { recursive: true, force: true });
mkdirSync(`${D}/app/out/sketch-01`, { recursive: true });

// landing
for (const f of ["hero.js", "minis.js", "favicon.svg", "og.png", "blender.jpg", "blender.mp4"]) if (existsSync(`napfold/${f}`)) cpSync(`napfold/${f}`, `${D}/${f}`); else console.log("missing", f);
let land = readFileSync("napfold/index.html", "utf8");
land = land.replaceAll('href="../"', 'href="app/"').replaceAll('href="../?plan=', 'href="app/?plan=').replace("../out/sketch-01/blueprint.svg", "app/out/sketch-01/blueprint.svg").replace('const DEMO = "../demo/", SRC = "../src/";', 'const DEMO = "app/demo/", SRC = "./app/src/";');
writeFileSync(`${D}/index.html`, land);
// the blog (napfold/blog/ -> /blog/)
cpSync("napfold/blog", `${D}/blog`, { recursive: true });
// open source and credits (napfold/credits/ -> /credits/)
cpSync("napfold/credits", `${D}/credits`, { recursive: true });
// the parallax showcase (napfold/parallax/ -> /parallax/); its pictures load from /app/demo/
cpSync("napfold/parallax", `${D}/parallax`, { recursive: true });

// app
for (const d of ["src", "plans", "prompts", "sketches"]) cpSync(d, `${D}/app/${d}`, { recursive: true });
cpSync("out/sketch-01/blueprint.svg", `${D}/app/out/sketch-01/blueprint.svg`);
// the Photo studio's demo: the fixed view, its depth map, the six example pictures and the demo video
mkdirSync(`${D}/app/demo`, { recursive: true });
for (const f of ["view.jpg", "depth.png", "depth-turn.png", "depth-bg.png", "depth.json", "camera.json", "photos.json", ...[0, 1, 2, 3, 4, 5].flatMap((n) => [`photo-${n}.jpg`, `video-${n}.mp4`])]) cpSync(`demo/${f}`, `${D}/app/demo/${f}`);
// the pictures made for steering from other sides (tools/steer-views.mjs): views.json and the pictures, not the model renders
if (existsSync("demo/steer")) for (const n of readdirSync("demo/steer")) {
  mkdirSync(`${D}/app/demo/steer/${n}`, { recursive: true });
  for (const f of readdirSync(`demo/steer/${n}`)) if (/^(views\.json|view-\d+\.jpg)$/.test(f)) cpSync(`demo/steer/${n}/${f}`, `${D}/app/demo/steer/${n}/${f}`);
}
// the turn view's layers (tools/demo-layers.py): backgrounds, cut-out buildings, what stands in front; not the raw edits
mkdirSync(`${D}/app/demo/layers`, { recursive: true });
if (existsSync("demo/layers")) for (const f of readdirSync("demo/layers")) if (/^(back|bld|fore)-\d+\.(jpg|webp)$/.test(f)) cpSync(`demo/layers/${f}`, `${D}/app/demo/layers/${f}`);
let app = readFileSync("index.html", "utf8");
app = app.replaceAll('"napfold/favicon.svg"', '"../favicon.svg"').replaceAll('href="napfold/"', 'href="../"').replaceAll('href="napfold/credits/"', 'href="../credits/"')
  .replace('<meta name="fpl-proxy" content="">', '<meta name="fpl-proxy" content="https://api.napfold.com">');
writeFileSync(`${D}/app/index.html`, app);

// three.js served from napfold.com itself (jsdelivr outages left the 3D blank): the minified build files plus every
// add-on the landing pages import, with the add-ons' own relative imports followed. The folder carries the version,
// so browsers may keep it for a year (_headers below) and an upgrade still reaches everyone at once.
const T = "node_modules/three", VER = JSON.parse(readFileSync(`${T}/package.json`, "utf8")).version, VP = `/vendor/three-${VER}`, V = `${D}${VP}`;
mkdirSync(`${V}/build`, { recursive: true });
for (const f of ["three.module.min.js", "three.core.min.js"]) cpSync(`${T}/build/${f}`, `${V}/build/${f}`);
const pages = ["napfold/index.html", "napfold/minis.js", "napfold/hero.js", "napfold/og.html", "index.html"].filter(existsSync)
  .concat(readdirSync("src", { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => `src/${f}`));
const todo = [...new Set(pages.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/three\/addons\/([\w/.-]+\.js)/g)].map((m) => m[1])))];
const seen = new Set();
while (todo.length) {
  const rel = posix.normalize(todo.pop()); if (seen.has(rel)) continue; seen.add(rel);
  const src = `${T}/examples/jsm/${rel}`, dst = `${V}/examples/jsm/${rel}`;
  mkdirSync(posix.dirname(dst), { recursive: true });
  writeFileSync(dst, (await esbuild.transform(readFileSync(src, "utf8"), { minify: true, format: "esm" })).code);
  for (const m of readFileSync(src, "utf8").matchAll(/from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) todo.push(posix.join(posix.dirname(rel), m[1]));
}
console.log(`three.js ${VER} vendored: ${seen.size} add-ons`);
const vendored = (h) => h.replaceAll("/node_modules/three/build/three.module.js", `${VP}/build/three.module.min.js`)
  .replaceAll("/node_modules/three/build/three.core.js", `${VP}/build/three.core.min.js`).replaceAll("/node_modules/three/", `${VP}/`);

// the app's own code: the page's inline module and everything under src/ it imports become one minified file
// (plus a small chunk for each part loaded on demand), named by content so it can be cached for good.
// three itself stays the shared vendored copy (the landing page uses the same one); its add-ons are bundled in.
const appFile = `${D}/app/index.html`, appHTML = readFileSync(appFile, "utf8");
const mod = appHTML.match(/<script type="module">\n([\s\S]*?)\n<\/script>/);
if (!mod) throw new Error("the app page has no inline module to bundle");
const ENTRY = ".site-entry.mjs";
writeFileSync(ENTRY, mod[1]);
let built;
try {
  built = await esbuild.build({
    entryPoints: { app: ENTRY }, bundle: true, splitting: true, format: "esm", minify: true, target: "es2022", legalComments: "none",
    outdir: `${D}/app/assets`, entryNames: "[name]-[hash]", chunkNames: "c-[hash]", metafile: true, logLevel: "warning",
    plugins: [{ name: "three", setup(b) {
      b.onResolve({ filter: /^(three|three\/webgpu|three\/tsl|@anthropic-ai\/sdk)$/ }, (a) => ({ path: a.path, external: true }));
      b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: resolve(`${T}/examples/jsm/${a.path.slice("three/addons/".length)}`) }));
    } }],
  });
} finally { rmSync(ENTRY, { force: true }); }
const outs = Object.entries(built.metafile.outputs), entry = outs.map(([f]) => f.split("/").pop()).find((f) => /^app-.*\.js$/.test(f));
writeFileSync(appFile, vendored(appHTML.replace(mod[0], () => `<script type="module" src="assets/${entry}"></script>`)
  .replace("</style>", () => `</style>\n<link rel="modulepreload" href="${VP}/build/three.module.min.js">\n<link rel="modulepreload" href="${VP}/build/three.core.min.js">\n<link rel="modulepreload" href="assets/${entry}">`)));
console.log(`app bundled: ${outs.length} files, ${Math.round(outs.reduce((s, [, o]) => s + o.bytes, 0) / 1024)} kB (entry ${entry})`);

// the landing page's own modules, and the copies of src/ it loads on demand: same code, minified
for (const f of [`${D}/hero.js`, `${D}/minis.js`, ...readdirSync(`${D}/app/src`).filter((f) => f.endsWith(".js")).map((f) => `${D}/app/src/${f}`)]) if (existsSync(f))
  writeFileSync(f, (await esbuild.transform(readFileSync(f, "utf8"), { minify: true, format: "esm", target: "es2022" })).code);
for (const f of [`${D}/index.html`, ...(existsSync(`${D}/og.html`) ? [`${D}/og.html`] : [])]) writeFileSync(f, vendored(readFileSync(f, "utf8")));

// how long browsers may keep things: files named by content or version for a year, pictures for a day, pages always fresh
writeFileSync(`${D}/_headers`, `/app/assets/*
  Cache-Control: public, max-age=31536000, immutable
${VP}/*
  Cache-Control: public, max-age=31536000, immutable
/app/demo/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800
/app/sketches/*
  Cache-Control: public, max-age=86400
/blender.mp4
  Cache-Control: public, max-age=86400
`);

console.log("dist/ ready");
