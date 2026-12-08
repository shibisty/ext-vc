// Copies ffmpeg-core (@ffmpeg/core-st 0.11.1, single-threaded build) from
// node_modules to public/lib/ffmpeg/. Replaces the old download-libs.sh/.ps1:
// the version is now pinned in package-lock.json rather than in the script.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(root, "node_modules/@ffmpeg/core-st/dist");
const to = resolve(root, "public/lib/ffmpeg");

if (!existsSync(from)) {
  console.warn("[copy-ffmpeg] @ffmpeg/core-st is not installed — skipping");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const f of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) copyFileSync(resolve(from, f), resolve(to, f));
console.log("[copy-ffmpeg] ffmpeg-core.js + ffmpeg-core.wasm → public/lib/ffmpeg/");
