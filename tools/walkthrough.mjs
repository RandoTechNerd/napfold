// One command on this PC: plan -> GLB -> Blender walkthrough frames -> mp4.
//   node tools/walkthrough.mjs plans/napkin-furnished.plan.json [--res 1280x720] [--samples 24] [--preview] [--encode-only]
// --preview renders every 96th frame (twelve stills) to check the camera path first; --encode-only skips Blender and
// just turns the frames already in out/<name>/walk/ into out/<name>/walkthrough.mp4.
// Needs Blender (BLENDER env var, or the usual install folder) and ffmpeg (FFMPEG env var, on PATH, or the copy that
// comes with VidHelm next to this project). The camera route in tools/blender_napkin.py is written for the napkin building.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const A = process.argv.slice(2), opt = (k, d) => (A.includes(k) ? A[A.indexOf(k) + 1] : d);
const planFile = A.find((a) => a.endsWith(".json")); if (!planFile) { console.error("give a plan file"); process.exit(1); }
const name = JSON.parse(readFileSync(planFile, "utf8")).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const dir = existsSync(`out/${name}`) ? `out/${name}` : `out/${planFile.split(/[\\/]/).pop().replace(/\.plan\.json$/, "")}`;
const frames = resolve(dir, A.includes("--preview") ? "walk-preview" : "walk"), mp4 = resolve(dir, "walkthrough.mp4");
const find = (env, list) => [process.env[env], ...list].find((p) => p && existsSync(p));
const blender = find("BLENDER", ["C:/Program Files/Blender Foundation/Blender 5.2/blender.exe", "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe", "/Applications/Blender.app/Contents/MacOS/Blender"]);
const ffmpeg = find("FFMPEG", ["../VidHelm/node_modules/ffmpeg-static/ffmpeg.exe", "../../Claude Play/VidHelm/node_modules/ffmpeg-static/ffmpeg.exe", "C:/Users/Rando/Claude Play/VidHelm/node_modules/ffmpeg-static/ffmpeg.exe"]) || "ffmpeg";

if (!A.includes("--encode-only")) {
  if (!blender) { console.error("Blender not found: set BLENDER to blender.exe"); process.exit(1); }
  execFileSync(process.execPath, ["tools/export-glb.mjs", planFile, "--view", "full"], { stdio: "inherit" });
  mkdirSync(frames, { recursive: true });
  // an absolute folder: Blender puts a relative one in the drive root
  const args = ["-b", "--factory-startup", "--python", "tools/blender_napkin.py", "--", resolve(dir, "house-full.glb"), "--walk", "--look", "golden", "--engine", "EEVEE",
    "--samples", opt("--samples", "24"), "--res", opt("--res", "1280x720"), "--anim", frames + "/", ...(A.includes("--preview") ? ["--step", "96"] : [])];
  const r = spawnSync(blender, args, { stdio: ["ignore", "ignore", "inherit"] });
  if (r.status) process.exit(r.status);
}
const n = existsSync(frames) ? readdirSync(frames).filter((f) => /^f_\d+\.png$/.test(f)).length : 0;
console.log(`${n} frames in ${frames}`);
if (A.includes("--preview") || !n) process.exit(0);
execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-framerate", "24", "-start_number", "1", "-i", resolve(frames, "f_%04d.png"), "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4], { stdio: "inherit" });
console.log("wrote", mp4);
