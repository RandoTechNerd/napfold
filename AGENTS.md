# Working on a floor plan as an agent

Everything comes from ONE file: `plans/<name>.plan.json`. Change the plan, rebuild, and the blueprint, 3D model,
BREPcode file, GLB and material list all follow. Never hand-edit the generated files in `out/`.

## Commands

| Do this | Command |
|---|---|
| Read a sketch photo into a plan (Claude Opus 5.5) | `node read.mjs sketches/photo.jpg --name "Garden flat" --notes "ceilings 2.7 m" --build` |
| Rebuild everything | `node build.mjs plans/x.plan.json` |
| Change a field first | `node build.mjs plans/x.plan.json --set settings.roof.type=gable --set rooms.bed1.finish=laminate` |
| Answer a walkthrough question | `node build.mjs plans/x.plan.json --answer region=1 --answer ceiling=1` |
| Show it in the open BREPcode app | add `--push` (uses the app's bridge on 127.0.0.1:5757) |
| GLB for Blender | `node tools/export-glb.mjs plans/x.plan.json --view full` (`open` = roof off, `cut` = plan cut) |
| Blender scene + render | `blender -b --python tools/blender_scene.py -- out/x/house-full.glb --render out/x/render.png --hour 15` |
| Test the reading loop offline | `node test/read.test.mjs` |
| Score the reader against measured sketches | `node test/read-eval.mjs` (live, needs a key) or `--dry` (scores saved plans) |
| Serve the page (no caching) | `python tools/serve.py` then http://127.0.0.1:5561 |

`--set` paths walk arrays by `id`: `rooms.bed1.name`, `openings.w-bed1.width`, `fixtures.kitchen.hide`.

Outputs land in `out/<name>/`: `blueprint.svg` (+ `blueprint-floor<i>.svg`), `elevations.svg`, `section.svg`,
`plans.dxf`, `house.ifc`, `house.brep.js`, `materials.md`, `materials.csv`, `questions.md`, `report.json`.
Eval cases: `evals/<name>.expect.json` (sketch path, measured rooms and floor area, `groundOnly` if later floors
were added by hand).

## The plan, in one breath

- Metres. y runs up the page. Rooms are rectangles of floor (`rects`); an L-shaped room is several.
- Rooms that share a wall leave a 0.10 m gap: that gap IS the partition. The outside wall is added by code.
- Doors name two rooms (`from`, `to`, `at` along the wall). Windows, the entrance and patio doors name one room and a `side`.
  `leaves: 2` makes a double door; `type: "patio"` a glazed pair; a window can carry its own `sill` / `head`.
- `levels`: floors above the ground floor, each `{ id, name, rooms, openings, fixtures, voids }`. Keep their outside
  walls on the ground floor's lines so storeys stack; `voids` are holes in the floor over stairs (`fixtures` type
  `stair` with `dir` n/s/e/w on the floor below). Blueprints come out one sheet per floor.
- `decks` are rectangles outside the walls (`rect`, `top`); `hide: true` removes one everywhere.
- `labels` holds every size written on the sketch. The code compares them with the layout and turns big
  differences into walkthrough questions. Do not "fix" a disagreement silently: it is the user's call.
- `questions[].options[].set` is a map of plan paths to values. That is how answers change the house.
  Mark the industry-standard choice with `std: true` (or `std: "uk"` / `"us"`); doors and halls narrower than
  `STANDARDS` in `src/library.js` get their own questions automatically.
- `settings`: ceiling, extWall, extType (cavity | timber | solid), intType (stud | metal | block), sill, head,
  region (uk | us), furnish, roof { type: hip | gable | flat | none, pitch, overhang }.

## Where things live

| File | What it does |
|---|---|
| `src/floorplan.js` | resolve the plan (walls, openings, checks), blueprint SVG, BREPcode emitter, `buildAll` |
| `src/roof.js` | roof cover (maximal rectangles), hip / gable / flat pieces, roof take-off |
| `src/furnish.js` | furniture catalog (sizes, block models) and the auto-placer |
| `src/scene.js` | the house as named solids + the shared material palette (viewer, GLB, BREPcode) |
| `src/library.js` | **the parts library**: products, quantity rules and labour output rates per region |
| `src/materials.js` | measures the house once, then runs the library over it; `costed()` applies the user's prices and day rates |
| `src/drawings.js` | elevations, section (painter's algorithm over the scene parts) and DXF |
| `src/ifc.js` | IFC4 export: storeys, walls, slabs, roof, doors, windows, stair, furniture |
| `src/editops.js` | pure editing operations used by the Edit tab (add / split / merge rooms, openings, stairs) |
| `worker/` | Cloudflare Worker reader proxy for the public page (not deployed; see `wrangler.toml`) |
| `src/editor.js` | wall editor: `moveLine(plan, level, axis, c, delta)` moves a wall line (both faces + fixed things) |
| `src/garden.js` | grass blades, path, beds, shrubs, trees for the live view (browser only) |
| `src/textures.js` | painted brick, roof tiles / shingles, grass, floors for the live view (browser only) |
| `src/read.js` | the AI reading step (shared by the page and `read.mjs`) |
| `prompts/read-sketch.md` | what the reading model is told |
| `index.html` | the walkthrough page; `window.floorplan` lets a browser agent read and drive it |

## Page API (browser agents)

```js
floorplan.questions            // [{ id, ask, options, answer }]
floorplan.answer("roof", 1)    // pick an option, everything rebuilds
floorplan.set("settings.ceiling", 2.7)
floorplan.view("cut", 1.2)     // "full" | "open" | "cut", cut height in m
floorplan.camera([0.5, 1.4, 0.9])
floorplan.materials            // the take-off, grouped
await floorplan.exportGLB()    // ArrayBuffer
floorplan.snapshot()           // PNG data URL
```

## Adding to the parts library

1. Add a product to `PRODUCTS.<region>`: `{ name, unit, pack?, price: null }`. Leave `price` null until it comes
   from a real supplier; never guess one.
2. Add a line to `LINES.<region>`: `{ group, when: (s) => ..., p: "productId", q: (m) => amount }` where `m` is
   the measures object from `materials.js` (metric: m, m2, counts). Packs and waste are applied for you.
3. `node build.mjs` and read `out/<name>/materials.md`.

## Drawing gotcha

Do not use `patternTransform="rotate(...)"` hatches in the sheets: Chrome hangs drawing them over many shapes.
Draw the diagonal inside an unrotated tile instead (see the `cut` pattern in `src/drawings.js`).

## Fittings never block an edit

A wall move or room delete that would leave a fitting (bath, WC, kitchen run, stairs...) outside its room parks it
in that floor's `parked` list instead of refusing the edit. Parked fittings are ignored by the model, drawings and
take-off. In the page they show under "Removed" in the Edit panel and can be dragged back onto any room
(`placeParked(plan, level, id, [x, y])`); Delete on a fitting sets it aside (`parkFixture`), the x in the list
deletes it for good. Browser agents can run any editops function with
`window.floorplan.edit("moveWall", 0, "y", 3.26, 0.5)`; it goes on the undo stack.

## Publishing napfold.com

The live site is the Cloudflare Worker `napfold` (static assets only, no code, no secrets), account Randotechnerd@gmail.com.
Landing page at `/`, the app at `/app/`.

    node tools/site.mjs        # rebuilds dist/ from napfold/ + the app, fixing the paths
    npx wrangler@4 deploy      # wrangler.jsonc uploads ONLY ./dist, to napfold.com + www.napfold.com

Never point `assets.directory` at `.`: that uploads the whole project. The reader proxy in worker/ is separate and not deployed.
DNS: napfold.com is on Cloudflare (nameservers sandra/terin.ns.cloudflare.com, Porkbun email-forward MX kept);
napkinfold.com stays on Porkbun nameservers with a Porkbun 301 forward (path kept) to https://napfold.com.

## Stairs, extras and photos (2026-12-12)

- `src/stairs.js` is the one place stairs are worked out: risers from the storey height (ceiling + 0.3), tread
  depth from the rect, pitch, and pass/fail against `STAIR_RULES` (home, or `settings.use: "commercial"`).
  `shape: "u"` is a dog-leg (two flights + half landing). 3D, blueprint and editor all draw from `stairLayout()`.
  `addStair` sizes new stairs by the rules (straight, else dog-leg); `fitStair` resizes one (comfy, else tightest).
- Opening type `"slider"`: a two-panel sliding door, drawn closed in the wall, no swing.
- `plan.extras` (src/extras.js): balconies (per level, glass rail), awnings (corrugated, sign board; the text
  rides in the mesh name `Sign_<side>_<TEXT>` and textures.js letters it), a roof terrace (deck, rail, pavilion,
  turf, umbrellas, grill, fire pit, planters), and the site (pavement, curb, street trees, ramp to a garage; the
  viewer cuts the ramp out of the grass). Not in the material list yet.
- `plans/napkin-building.plan.json` is made by `node tools/make-napkin-plan.mjs` (the napfold.com hero building).
- Photo studio (src/render.js): the view + Napfold's own depth map (viewer.depthSnapshot) -> Gemini
  `gemini-nano-banana-3` via the Interactions API (browser-callable with the visitor's key, no Api-Revision
  header, or via api.napfold.com/gemini/render) -> picture, live parallax, or a one-file parallax .html.
- Sketch upload: drop zone, page-wide drag and drop, paste, phone camera button (`capture="environment"`).
- Demo lock: api.napfold.com refuses sketch reads without an unlock pass. The header "Demo · Unlock" button posts
  the access code to /unlock (Worker secret UNLOCK_CODE; 5 wrong tries per hour per visitor); the reply is a
  30-day pass signed with the TOKEN_KEY secret, kept in localStorage `fpl-pass` and sent as x-napfold-token.
  Pictures stay open to the demo at DEMO_RENDERS_PER_IP_DAY (3); with a pass, 25 reads and 25 pictures a day.
  Change the code: `npx wrangler@4 secret put UNLOCK_CODE -c wrangler.toml` in worker/. Rotating TOKEN_KEY ends every pass.
- Photo studio demo + video (2026-12-12): without a pass or own Gemini key, the studio shows ready-made examples
  (demo/: view.jpg + depth.png from one fixed camera, photo-0..5.jpg one per preset, video-0..5.mp4 one per photo, "Play its video") and the contact
  email; live renders need the code (DEMO_RENDERS_PER_IP_DAY 0). Remake them with
  `NAPFOLD_CODE=... node tools/demo-photos.mjs` and `NAPFOLD_CODE=... node tools/demo-videos.mjs [n ...]` (code in the
  environment only; it writes video-<n>.mp4 and the "video" field in demo/photos.json). Making all five at once
  needs VIDEOS_PER_IP_DAY raised for the run, then set back to 5. Videos: Gemini Omni Flash `gemini-omni-1.2-flash` (Interactions API, inline mp4, 8 s 720p,
  ~$0.07/s) via api.napfold.com/gemini/video, unlocked only (5 per visitor, 20 a day). Keep camera moves gentle:
  a wide orbit makes the model invent the unseen sides of the building.
- Landing "real project" card (2026-12-12): a Cycles render of the napkin building on a Miami waterfront (bay,
  seawall promenade, palms, low-rise blocks, hazy towers). `node tools/export-glb.mjs plans/napkin-building.plan.json
  --out out/napkin-building/house-full.glb`, then `blender -b --factory-startup --python tools/blender_napkin.py --
  out/napkin-building/house-full.glb --still <abs path>.jpg` (or `--anim <abs dir> --res 1280x720 --samples 24`;
  ~17 s a frame on the Arc 140V; give absolute output paths). Trees/palms are grown in the script; the GLB has none.
  `--look detail|golden|dusk|daycycle` adds surface detail (bevels, AO dirt, streaks, paver tones, bark, frond tints,
  window grids, roof units, Art Deco pastels); daycycle keyframes sunrise to after dark over the whole move (lights,
  lit windows and lamps fade on). `--cam close` and `--at <0..1>` for stills. Outputs in out/napkin-building/blender/.
- Roof access: a stair on the top floor cuts a hole in a flat roof and its deck (scene.js roofStairHoles), and a roof
  pavilion over it gets a door in the wall the top step walks out towards (extras.js); the lift shaft drops out.

## Invites, signups, blog, pro exports (2026-12-12)
- Invite link: `$env:NAPFOLD_CODE = "<code>"; node tools/invite-link.mjs` prints `https://napfold.com/#invite=<pass>`.
  The link carries the signed 30-day pass from /unlock, never the code. The landing stores it, shows a "You're in"
  banner and points Open Napfold at `app/?start=new` (the "Start your project" screen, examples in a picker at top).
  To kill every outstanding link early, rotate the reader's TOKEN_KEY secret.
- Email list: POST api.napfold.com/subscribe stores `signup:<email>` in the RATE KV (no IP kept, 5 a day per visitor).
  List it: `npx wrangler@4 kv key list --binding RATE --prefix signup: --remote -c wrangler.toml` (in worker/).
- Blog: napfold/blog/ (copied to /blog/ by tools/site.mjs); shared script napfold/blog/blog.js. No em dashes.
- Exports in src/bim.js: gbXML (energy), COBie .xlsx (own tiny zip writer), SketchUp COLLADA .dae; IFC4 now has
  Pset_WallCommon / SlabCommon / WindowCommon / DoorCommon, IfcWallType and IfcMaterial. U-values and fire ratings
  are ASSUMED typical figures per build-up and are labelled as such in every file. DWG = the DXF, saved as DWG in
  AutoCAD (no DWG writer yet); Revit = open or link the IFC4.

## Turn view, additions, site context (2026-12-12 late)
- Turn view (src/render.js turnView / turnHTML): the picture is projected onto a mesh from the model's own depth
  (16-bit, no trees or roof clutter, viewer depthSnapshot opts bare/noHouse/precise) and turns ~3 degrees; a back
  layer (depth without the building, picture with the building painted out) fills behind edges. Gemini drifts the
  building a few px, so each picture is lined up: demo pictures carry an OpenCV-measured affine in demo/photos.json
  `align`; app pictures use an in-browser edge search against the view picture (identity when unsure).
  Demo depth: `node tools/demo-depth.mjs` (dev server on :5561) writes demo/depth-turn.png, depth-bg.png, depth.json.
- Additions: rooms / openings / fixtures / levels / decks with `"phase": "new"`, and `"phase": "removed"` for what
  the addition covers. floorplan.js hasAddition / existingOnly / withAddition; the 3D bar shows As it is / With
  addition. Example: plans/addition-example.plan.json (sunroom, 1 m rising yard, neighbour 18 ft left, lot fence).
- The reader takes up to 4 pictures (sketch, house photos, garden, map screenshot) + notes + an optional address
  (prompt only, never stored). extras.site: lot, trees [x,y,h], terrain [{side, rise, length}], neighbours
  [{rect, storeys, roof}]; a pavement ring only when site.paving or a ramp is set.
- Blog article screenshots: `node tools/blog-shots.mjs`. Share image: `node tools/og.mjs` (centred for cropped
  thumbnails; og:image is versioned ?v=2 to bust LinkedIn's cache).
- Real ground slope (opt-in box in New plan, or window.floorplan.ground(address)): src/ground.js sends the address and
  five [east, north] offsets (house centre, 8 m beyond each wall, via plan.north) to the reader's POST /terrain
  (pass needed, 10 a day): Nominatim geocode, USGS 3DEP EPQS 1 m heights in the US (slow, ~40 s, two at a time with
  retries), Open-Meteo 90 m elsewhere or as a whole-set fallback. Only relative heights come back; nothing about the
  address is stored. They become extras.site.terrain; src/terrain.js heightFn turns that into the ground surface
  (lawn disc, grass, trees, fence posts, neighbours and the 3D print base all follow it).
- 3D print model (Download > 3D print model): viewer.printMesh (no glass, furniture optional, trees optional) +
  src/print3d.js printModel (base block following the ground, fit-to-bed or 1:N) -> toSTL / to3MF (one coloured
  part per material, mm). bim.js zipStored takes a file type.

## Blank grid, the item library and the site build (2026-12-14)

- **Blank grid**: New plan > Start on a blank grid (also on `?start=new`) makes a plan with no rooms and
  `canvas: [x0, y0, x1, y1]` (the sheet the Edit tab keeps in view). `resolve()` gives an empty plan a stand-in
  outline and sets `M.empty`; a drag on an empty floor draws the first room whatever tool is picked.
- **Item library** (`src/items.js`): about 260 real-size block models in 16 categories (furniture, kitchen, bath,
  office, plants, outdoor, vehicles, sheds, fences, shop fittings). An item is placed as a prop with
  `src: { kind: "item", ref: "<id>" }` and `native: [w, h, d]`, so the prop tools move, turn and resize it.
  `buildScene` adds its solids (`itemParts`), so it reaches the 3D view, GLB, IFC, drawings and 3D print with no
  model file. Items marked `garden: ["tree" | "shrub" | "bed", size]` join `extras.garden` instead (leafy crowns).
  Add one: a line in `LIST` using the `B` (box) and `C`/`col` (upright cylinder) helpers; sizes are measured from
  the parts at load. UI: the Library tab of the Add something dialog (`src/propsui.js`), opened by the Edit tab's
  Add item tool or the 3D view's Add things button. `tools/furnish-napkin.mjs` dresses the napkin building with it.
- **Roof shape** (hip, gable, flat) is in the Looks menu; it sets `settings.roof.type` and clears any walkthrough
  answer that would override it.
- **Site build** (`node tools/site.mjs`): the app's inline module and `src/` are bundled and minified with esbuild
  into `dist/app/assets/app-<hash>.js` (plus a chunk per on-demand part); three.js is the minified build under
  `/vendor/three-<version>/`; `dist/_headers` lets browsers keep both for a year. Local dev is unchanged
  (`python tools/serve.py`, unbundled modules).
- **Walkthrough film**: `blender -b --factory-startup --python tools/blender_napkin.py -- <abs path>/house-full.glb
  --walk --look golden --engine EEVEE --samples 24 --res 1280x720 --anim <ABSOLUTE folder>/` (a relative --anim
  lands in the drive root). `--step 96` renders twelve preview frames.
- Credits: `napfold/credits/index.html` (served at /credits/). Add any new library, data source or service there.
