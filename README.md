# Napfold

Napkin sketch in, house out. A photo of a hand-drawn floor plan is read by a vision model (Claude Opus 5.5 by
default, or a model running on your own computer), a short walkthrough settles what the drawing does not say, and from
one plan file you get a 1:50 blueprint, a live 3D house with a roof (take it off or cut it like a plan), furniture, a
garden, a material list from a UK or US parts library, a BREPcode model with sliders, and a GLB that opens in Blender
with its objects and materials named.

Live at [napfold.com](https://napfold.com). Made by [RandoTechNerd](https://www.youtube.com/@RandoTechNerd).

## Run it

Plain HTML and JavaScript modules, no build step for the app.

```
npm install
python tools/serve.py
```

Then open http://127.0.0.1:5561. The samples work with no key at all: edit them, turn them in 3D, print the drawings,
price the materials.

To read your own sketches, open **API key** (top right) and either paste an Anthropic API key or set up a local model
(below). Keys stay in your browser's local storage and go only to the service they belong to.

## Use a local model

The sketch reader talks to any server with the OpenAI chat API: [Ollama](https://ollama.com),
[LM Studio](https://lmstudio.ai), llama.cpp's `llama-server`, vLLM, LocalAI. Use a vision model, and the
strongest one you can run: the reply is a whole plan JSON, which Napfold checks and sends back for fixes if it does
not build.

**In the app:** API key > Local model. Put in the server's address and the model name, then Save. With both boxes
filled, sketches are read locally; empty them to go back to Claude.

| Server | Address |
| --- | --- |
| Ollama | `http://127.0.0.1:11434/v1` |
| LM Studio | `http://127.0.0.1:1234/v1` |
| llama.cpp server | `http://127.0.0.1:8080/v1` |

The page calls the server straight from your browser, so the server has to allow the page's address (CORS):

- Ollama allows `http://127.0.0.1` and `http://localhost` pages by default. To use it from napfold.com, start it with
  `OLLAMA_ORIGINS=https://napfold.com` set.
- LM Studio: turn on CORS in the Developer tab's server settings.
- llama.cpp `llama-server` allows any origin by default.

**On the command line:**

```
node read.mjs sketches/sketch-01.png --local http://127.0.0.1:11434/v1 --model qwen3-vl --build
```

or put `NAPFOLD_LOCAL_URL` and `NAPFOLD_LOCAL_MODEL` in `.env` (see `.env.example`).

**In your own code:** `src/local.js` exports `localClient({ baseURL, model, apiKey })`, which `readSketch()` in
`src/read.js` takes in place of an Anthropic client.

Local models take pictures only, so save a PDF plan as a PNG or JPEG first. Pictures and videos in the Photo studio
still use Gemini (your own key, or the site's access code).

## What is in here

| Path | What |
| --- | --- |
| `index.html` | the app: sketch, walkthrough, editor, 3D, blueprint, material list, Photo studio |
| `src/` | the engine: `floorplan.js` (plan resolver), `read.js` (sketch reader), `local.js` (local models), `scene.js` and `viewer3d.js` (3D), `drawings.js`, `ifc.js`, `materials.js`, `render.js` (Gemini pictures and the parallax turn view), `layers.js` (Make it 3D) |
| `prompts/read-sketch.md` | the reading guide the model gets |
| `plans/` | sample plans (`*.plan.json`) |
| `build.mjs`, `read.mjs` | command line: build drawings from a plan, read a sketch into a plan |
| `worker/` | the Cloudflare Worker behind api.napfold.com (reader and picture proxy, keys as Worker secrets, daily limits) |
| `napfold/` | the napfold.com landing page, blog and parallax page; `node tools/site.mjs` builds the site into `dist/` |
| `tools/` | demo makers, Blender scripts, the local server |
| `test/` | `node test/read.test.mjs` and friends |

Agents working in this repo: start with [AGENTS.md](AGENTS.md).

## Drawings and quotes

One plan sheet per floor, four elevations and a section (print the set to PDF from the export menu), DXF floor plans
for CAD and an IFC4 model for Revit / ArchiCAD / BIM viewers. The material list covers foundations, walls, roof,
floors, linings, joinery and counted service allowances. Type your own unit prices and labour day rates (or import a
CSV) and it prints a quote. Prices are never guessed. Share links carry the whole plan in the address.

## Starting from an address (optional)

New plan > Start from an address looks the address up once on OpenStreetMap (through the site's worker, `/site`):
the building's outline and storeys, the dozen houses nearest it, and the ground's slope (USGS 3DEP lidar in the US,
Open-Meteo elsewhere). Keep it and the building becomes the plan; or clear it and put any plan (or the next sketch you
read) where it stood, with the old outline marked to be demolished. Neighbours are context only: never in the floor
plans, faint on the elevations behind a switch, and left out of 3D prints unless you tick them. Only shapes in metres
are kept, never the address or coordinates. Outlines are (c) OpenStreetMap contributors, ODbL.

## Keys and secrets

Nothing secret lives in this repo. The site's own keys are Cloudflare Worker secrets (see `worker/wrangler.toml`),
and keys you type into the app stay in your browser. Never commit a `.env`.

## License

MIT, see [LICENSE](LICENSE).

## Open source and credits

Napfold is MIT licensed and built on open tools and open data. The full list, with licences, is on
[napfold.com/credits](https://napfold.com/credits/) (source: `napfold/credits/index.html`). In short:
[Next.BREP.io](https://next.brep.io) (the exact B-rep kernel behind BREPcode, by Autodrop3d LLC),
[three.js](https://threejs.org), [Blender](https://www.blender.org), [esbuild](https://esbuild.github.io),
[OpenStreetMap](https://www.openstreetmap.org/copyright) with Nominatim, Photon and Overpass, USGS 3DEP, USDA NAIP,
Open-Meteo, Mapillary and [Poly Haven](https://polyhaven.com).
