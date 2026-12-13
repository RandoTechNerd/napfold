// The AI reading step: a photo of a hand-drawn plan in, a checked plan JSON out.
// Works with any Anthropic SDK client (Node: new Anthropic(); browser: new Anthropic({ apiKey, dangerouslyAllowBrowser: true })).
//
// Claude Opus 5.5 reads the image and writes the plan. The plan is then run through the same resolver the
// blueprint uses; if any wall, door or window cannot be placed, the error goes back to the model and it fixes
// its own JSON (up to two rounds). Size conflicts are NOT errors: those become walkthrough questions.
import { resolve, DEFAULT_SETTINGS } from "./floorplan.js";

export const MODEL = "claude-opus-5-5";

/**
 * @param client   Anthropic SDK client
 * @param opts.image      base64 image data (no data: prefix)
 * @param opts.mediaType  "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "application/pdf" (a printed or exported plan)
 * @param opts.guide      text of prompts/read-sketch.md
 * @param opts.example    an example plan object (shows the exact shape to write)
 * @param opts.notes      optional words from the user ("it's a bungalow, ceilings 2.7 m")
 * @param opts.onStatus   optional (text) => void, progress for a UI
 */
export async function readSketch(client, { image, mediaType = "image/png", images = null, guide, example, notes = "", onStatus = () => {}, name = "New sketch" }) {
  // one picture (image + mediaType) or up to four (images: [{ data, mediaType }]): a plan sketch, photos of the house,
  // the garden, a map screenshot, in any order
  const list = (images && images.length ? images : [{ data: image, mediaType }]).slice(0, 4);
  const system = [
    guide,
    "",
    "## The exact shape to write",
    "This is a finished plan for a different sketch. Match its keys and conventions exactly; your numbers come from the new sketch.",
    "```json",
    JSON.stringify(stripForExample(example), null, 1),
    "```",
    "",
    "Reply with the plan as ONE ```json block and nothing after it. Before the block you may write up to five short lines on what you were unsure of.",
  ].join("\n");

  const messages = [{
    role: "user",
    content: [
      ...list.flatMap((im, k) => [
        ...(list.length > 1 ? [{ type: "text", text: `Picture ${k + 1} of ${list.length}:` }] : []),
        im.mediaType === "application/pdf"
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: im.data } }
          : { type: "image", source: { type: "base64", media_type: im.mediaType || "image/jpeg", data: im.data } },
      ]),
      { type: "text", text: (list.length > 1
        ? `These ${list.length} pictures are of one property: work out what each one is (a plan sketch, a printed plan, a photo of the house, the garden, a map or satellite screenshot) and use them together, as the guide says. Write one plan JSON. Name it "${name}".`
        : `Read this floor plan (a hand sketch, a photo of a printed plan, or a PDF) into a plan JSON. Name it "${name}". If it is a photo of a house or a map screenshot rather than a plan, follow the guide for those.`)
        + (notes ? `

The owner adds: ${notes}` : "") },
    ],
  }];

  for (let round = 0; round < 3; round++) {
    onStatus(round === 0 ? `Reading the sketch with ${client.label || "Claude Opus 5.5"}...` : `Fixing the plan (round ${round + 1})...`);
    // a local model (src/local.js) gets the plain request; Claude gets its own options
    const stream = client.beta.messages.stream(client.label ? { max_tokens: 64000, system, messages } : {
      model: MODEL,
      max_tokens: 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high" },
      system,
      messages,
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("The model declined to read this image.");
    if (msg.stop_reason === "max_tokens") throw new Error("The reply was cut off before the plan was finished.");
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    let plan, problem;
    try {
      plan = normalise(extractJSON(text), name);
      resolve(plan); // throws on anything that cannot be built
    } catch (e) {
      problem = e.message;
    }
    if (!problem) {
      onStatus("Plan read and checked.");
      return { plan, notes: text.split("```")[0].trim(), rounds: round + 1, usage: msg.usage };
    }
    // keep the model's own turn exactly as it came back, then say what failed
    messages.push({ role: "assistant", content: msg.content });
    messages.push({ role: "user", content: `That plan does not build: ${problem}\nReturn the whole corrected plan as one \`\`\`json block.` });
  }
  throw new Error("The plan still did not build after two fixes. Try a clearer photo, or add notes about the layout.");
}

export function extractJSON(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try { return JSON.parse(body); } catch (e) { throw new Error(`the reply is not valid JSON (${e.message})`); }
}

/** Fill gaps the model may leave so every downstream step can rely on the shape. */
export function normalise(p, name) {
  if (!p || !Array.isArray(p.rooms) || !p.rooms.length) throw new Error("the plan has no rooms");
  p.name = p.name || name;
  p.settings = { ...DEFAULT_SETTINGS, ...(p.settings || {}), roof: { ...DEFAULT_SETTINGS.roof, ...(p.settings?.roof || {}) } };
  p.openings = p.openings || [];
  p.fixtures = p.fixtures || [];
  p.labels = p.labels || [];
  p.questions = p.questions || [];
  p.reading = p.reading || [];
  p.rooms.forEach((r, i) => { r.id = r.id || `room${i + 1}`; r.finish = r.finish || "laminate"; });
  p.openings.forEach((o, i) => { o.id = o.id || `o${i + 1}`; });
  p.fixtures.forEach((f, i) => { f.id = f.id || `f${i + 1}`; });
  delete p.answers;
  return p;
}

function stripForExample(plan) {
  const p = JSON.parse(JSON.stringify(plan));
  delete p.answers; delete p.source;
  return p;
}
