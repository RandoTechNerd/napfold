// Offline test of the reading loop: a fake client plays the model. Round 1 returns a plan with a door between
// two rooms that share no wall; the loop must send that error back; round 2 returns a good plan.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { readSketch } from "../src/read.js";

const good = JSON.parse(readFileSync("plans/sketch-01.plan.json", "utf8"));
const bad = JSON.parse(JSON.stringify(good));
bad.openings.push({ id: "oops", type: "door", from: "bed1", to: "cpd", at: 1, width: 0.8 });

const seen = [];
const replies = [bad, good].map((p, i) => ({
  stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 },
  content: [{ type: "text", text: `${i ? "Fixed the door." : "Unsure about the hall width."}\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`` }],
}));
const client = { beta: { messages: { stream: (req) => { seen.push(JSON.parse(JSON.stringify(req))); const m = replies[seen.length - 1]; return { finalMessage: async () => m }; } } } };

const out = await readSketch(client, { image: "AAAA", mediaType: "image/png", guide: "GUIDE", example: good, name: "Test" });
assert.equal(out.rounds, 2, "should take two rounds");
assert.equal(seen.length, 2);
assert.equal(seen[0].model, "claude-opus-5-5");
assert.equal(seen[0].messages[0].content[0].type, "image");
assert.ok(seen[0].system.startsWith("GUIDE"));
const fix = seen[1].messages.at(-1).content;
assert.match(fix, /bed1 and cpd share no wall/, "the build error goes back to the model");
assert.equal(seen[1].messages.at(-2).role, "assistant", "the model's own turn is kept");
assert.equal(out.plan.rooms.length, 6);
assert.equal(out.notes, "Fixed the door.");

// a refusal stops cleanly
const refuse = { beta: { messages: { stream: () => ({ finalMessage: async () => ({ stop_reason: "refusal", content: [] }) }) } } };
await assert.rejects(readSketch(refuse, { image: "A", guide: "", example: good }), /declined/);
console.log("read loop: 11 checks passed");
