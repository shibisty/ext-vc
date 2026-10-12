// Копирует ffmpeg-core (@ffmpeg/core-st 0.11.1, однопоточная сборка) из
// node_modules в public/lib/ffmpeg/. Заменяет прежние download-libs.sh/.ps1:
// версия теперь зафиксирована в package-lock.json, а не в скрипте.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(root, "node_modules/@ffmpeg/core-st/dist");
const to = resolve(root, "public/lib/ffmpeg");

if (!existsSync(from)) {
  console.warn("[copy-ffmpeg] @ffmpeg/core-st не установлен — пропускаю");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const f of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) copyFileSync(resolve(from, f), resolve(to, f));
console.log("[copy-ffmpeg] ffmpeg-core.js + ffmpeg-core.wasm → public/lib/ffmpeg/");
