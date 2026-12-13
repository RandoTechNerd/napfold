# Custom props: Meshy and Poly Haven notes (read 2026-12-12)

Props are one-off objects (a particular couch, the car in the drive, a statue out front) placed on the plan,
shown in 3D, carried into the GLB export and the Blender render. Common things come free from Poly Haven
first; Meshy makes the truly specific ones.

## Meshy API (docs.meshy.ai)

- **API v2 is current.** One call does the whole job: `POST https://api.meshy.ai/openapi/v2/text-to-3d`.
  The old preview then refine pair (`mode: "preview"` / `"refine"`) still works but is deprecated and stops
  on 2027-03-15. Source: https://docs.meshy.ai/en/api/text-to-3d
- Read a task: `GET /openapi/v2/tasks/{id}` (stream: `/openapi/v2/tasks/{id}/stream`, SSE).
  Status: PENDING, IN_PROGRESS, SUCCEEDED, FAILED, CANCELED. `progress` 0 to 100. Result: `model_urls.glb`,
  `thumbnail_url`, `texture_urls`, `consumed_credits`, `task_error`.
- Text-to-3D body we send: `prompt` (max 800 chars), `should_texture`, `target_formats: ["glb"]`,
  `should_remesh: true`, `target_polycount` (we use 30,000: enough for furniture, light in the browser).
- Image-to-3D: `POST /openapi/v1/image-to-3d` returns `{ result: id }`; read `GET /openapi/v1/image-to-3d/{id}`.
  `image_url` takes a public URL **or a base64 data URI** (JPG, PNG, WebP, up to 20 MB, 32 px min side), so the
  visitor's photo goes straight through the Worker. Same `should_texture`, `should_remesh`, `target_polycount`.
  Source: https://docs.meshy.ai/en/api/image-to-3d
- Remesh: `POST /openapi/v1/remesh`. `target_polycount` range 100 to 300,000 (default 30,000). Out of range = 400.
- Auth: `Authorization: Bearer msy_...`. API keys need a Pro plan or higher.
- Rate limits: 20 requests a second on every paid plan; concurrent tasks Pro 10, Premium 30, Ultra 100. 429 when over.
- Retention: API outputs are kept **at most 3 days**, download links are signed and expire. So the Worker
  downloads the GLB as soon as the task succeeds and the page keeps it in IndexedDB. Never store Meshy URLs.
- CORS is open on api.meshy.ai, but calling from the page would expose the key: always go through the Worker.
- **No free test mode any more.** The old dummy test key now answers 401. Testing is done with a mocked
  `/meshy` response in the browser and a mocked `fetch` in `test/meshy-worker.test.mjs`.

## Cost per prop

Credits per task (https://docs.meshy.ai/en/api/pricing), meshy-7.5 / 7.1 / 6:

| Task | Credits |
|---|---|
| Text or image to 3D, mesh only (no texture) | 20 |
| Text or image to 3D, with 2K/4K textures | 30 |
| Text or image to 3D, 8K textures | 35 |
| Remesh | 5 |

Plans (https://www.meshy.ai/pricing, regular prices, a holiday sale was showing when read):
Free $0 / 100 credits, no API. Pro $20 a month / 1,000 credits. Premium $40 / 3,000. Ultra $100 / 8,000.
Meshy publishes **no price per credit** for top-up packs, so the figure below is worked out from the plan price,
not a quoted rate: on Pro, $20 / 1,000 = 2 cents a credit, so

- a textured prop (30 credits) is about **$0.60**, an untextured one (20 credits) about **$0.40**;
- Pro's 1,000 credits a month = about **33 textured props**; Premium about 100.

Napfold sends `should_remesh: true` with the polycount inside the generate call; it is part of that task, not a
separate 5-credit remesh. Each prop costs one task: the Worker never retries a failed task on its own.

## Licensing

- Free Meshy plan: output under CC BY 4.0 (credit Meshy). Not usable here anyway: the free plan has no API.
- Paid plans: "Commercial-ready private license"; Terms 3.2 says paid customers own their output.
  https://www.meshy.ai/terms-of-use
- Terms 2.9: Meshy may train on non-Enterprise customers' content unless you opt out through support.
  Visitors' couch photos go to Meshy; say so where the upload is (the dialog does).

## Poly Haven (free first)

- `GET https://api.polyhaven.com/assets?t=models`: about 520 models today, each with name, tags, categories.
- `GET https://api.polyhaven.com/files/{id}`: glTF (1k/2k/4k), fbx, blend, usd. **No GLB**: the page loads the
  1k `.gltf` (bin and JPG textures alongside) with GLTFLoader and re-packs it as one GLB for the store.
- CORS: `Access-Control-Allow-Origin: *` on api.polyhaven.com and dl.polyhaven.org. Licence: CC0.
- API terms ask for a visible "Powered by Poly Haven" credit where live API content is shown (the dialog has it).
  https://github.com/Poly-Haven/Public-API/blob/master/ToS.md

## How Napfold uses it

1. The Props dialog searches Poly Haven for the words typed. A match is free, loaded straight from Poly Haven.
2. Only "Make it with Meshy" spends credits: POST api.napfold.com/meshy (unlocked visitors only, Worker secret
   MESHY_API_KEY, `MESHY_PER_IP_DAY` / `MESHY_PER_DAY` caps). The Worker polls Meshy every 5 s, streams progress
   lines, downloads the GLB and sends it back base64 on the last line. If the connection drops,
   `GET /meshy/<task>` picks the same task up again without counting a new one.
3. Or upload a .glb you already have (free).
4. The GLB is kept in IndexedDB (`napfold-props`, key `<planId>|<propId>`); the plan only keeps the prop's
   place, turn, size and `file: "props/<id>.glb"` for the Blender pack.

Set the key (the owner does this; never in code or chat):
`npx wrangler@4 secret put MESHY_API_KEY -c wrangler.toml` in `worker/`.
