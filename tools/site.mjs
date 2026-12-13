// Builds the public napfold.com folder in dist/ (nothing secret goes in):
//   /            the Napfold landing page (napfold/)
//   /app/        the Floorplan app (index.html, src, plans, prompts, sketches, sample drawing)
// Deploy: npx wrangler@4 pages deploy dist --project-name napfold --branch main
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { posix } from "node:path";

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
app = app.replaceAll('"napfold/favicon.svg"', '"../favicon.svg"').replaceAll('href="napfold/"', 'href="../"')
  .replace('<meta name="fpl-proxy" content="">', '<meta name="fpl-proxy" content="https://api.napfold.com">');
writeFileSync(`${D}/app/index.html`, app);

// three.js served from napfold.com itself (jsdelivr outages left the 3D blank): the build files plus every
// add-on the pages import, with the add-ons' own relative imports followed
const T = "node_modules/three", V = `${D}/vendor/three`;
mkdirSync(`${V}/build`, { recursive: true });
for (const f of ["three.module.js", "three.core.js"]) cpSync(`${T}/build/${f}`, `${V}/build/${f}`);
const pages = ["napfold/index.html", "napfold/minis.js", "napfold/hero.js", "napfold/og.html", "index.html"].filter(existsSync)
  .concat(readdirSync("src", { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => `src/${f}`));
const todo = [...new Set(pages.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/three\/addons\/([\w/.-]+\.js)/g)].map((m) => m[1])))];
const seen = new Set();
while (todo.length) {
  const rel = posix.normalize(todo.pop()); if (seen.has(rel)) continue; seen.add(rel);
  const src = `${T}/examples/jsm/${rel}`, dst = `${V}/examples/jsm/${rel}`;
  mkdirSync(posix.dirname(dst), { recursive: true }); cpSync(src, dst);
  for (const m of readFileSync(src, "utf8").matchAll(/from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) todo.push(posix.join(posix.dirname(rel), m[1]));
}
console.log(`three.js vendored: ${seen.size} add-ons`);
for (const f of [`${D}/index.html`, `${D}/app/index.html`, ...(existsSync(`${D}/og.html`) ? [`${D}/og.html`] : [])]) {
  const h = readFileSync(f, "utf8").replaceAll("/node_modules/three/", "/vendor/three/");
  writeFileSync(f, h);
}

console.log("dist/ ready");
