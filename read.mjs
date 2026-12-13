// node read.mjs sketches/my-plan.jpg [--name "Garden flat"] [--notes "ceilings are 2.7 m"] [--build] [--push]
//                                    [--local http://127.0.0.1:11434/v1 --model qwen3-vl]
// Reads a hand-drawn floor plan with Claude Opus 5.5 (or a local model) and writes plans/<file>.plan.json.
// Credentials: run `ant auth login` once (or set ANTHROPIC_API_KEY). --build then runs build.mjs on the result.
// Local model: --local <OpenAI-compatible address> --model <name>, or NAPFOLD_LOCAL_URL and NAPFOLD_LOCAL_MODEL in
// the environment or .env (Ollama, LM Studio, llama.cpp server, vLLM; see src/local.js).
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { readSketch } from "./src/read.js";
import { localClient } from "./src/local.js";

const args = process.argv.slice(2);
const img = args.find((a) => !a.startsWith("--") && !["--name", "--notes", "--local", "--model"].includes(args[args.indexOf(a) - 1]));
if (!img) { console.error("usage: node read.mjs <sketch image> [--name ...] [--notes ...] [--build] [--push]"); process.exit(1); }
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const ext = extname(img).toLowerCase();
const mediaType = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf" }[ext];
if (!mediaType) { console.error(`unsupported image type ${ext}`); process.exit(1); }
const stem = basename(img, ext);

// a key kept in FloorPlanLab/.env (ANTHROPIC_API_KEY=...) is used for this tool only, so it never changes
// what the rest of the machine (Claude Code included) signs in with
try { process.loadEnvFile(".env"); } catch {}
const localURL = opt("--local") || process.env.NAPFOLD_LOCAL_URL, localModel = opt("--model") || process.env.NAPFOLD_LOCAL_MODEL;
const client = localURL ? localClient({ baseURL: localURL, model: localModel }) : new Anthropic();
try {
  const { plan, notes, rounds } = await readSketch(client, {
    image: readFileSync(img).toString("base64"), mediaType,
    guide: readFileSync("prompts/read-sketch.md", "utf8"),
    example: JSON.parse(readFileSync("plans/sketch-01.plan.json", "utf8")),
    notes: opt("--notes") || "", name: opt("--name") || stem,
    onStatus: (t) => console.log(t),
  });
  plan.source = img.replace(/\\/g, "/");
  mkdirSync("plans", { recursive: true });
  const out = join("plans", `${stem}.plan.json`);
  writeFileSync(out, JSON.stringify(plan, null, 2));
  console.log(`wrote ${out} (${plan.rooms.length} rooms, ${rounds} round${rounds > 1 ? "s" : ""})`);
  if (notes) console.log(`model notes:\n${notes}`);
  if (args.includes("--build") || args.includes("--push")) spawnSync(process.execPath, ["build.mjs", out, ...(args.includes("--push") ? ["--push"] : [])], { stdio: "inherit" });
} catch (e) {
  if (e instanceof Anthropic.AuthenticationError || /authentication method/i.test(e.message)) console.error("No Claude API key: put ANTHROPIC_API_KEY=sk-ant-... in FloorPlanLab/.env (or run `ant auth login`), then try again.");
  else if (e instanceof Anthropic.RateLimitError) console.error("Rate limited by the API: wait a minute and try again.");
  else if (e instanceof Anthropic.APIError) console.error(`API error ${e.status}: ${e.message}`);
  else console.error(e.message);
  process.exit(1);
}
