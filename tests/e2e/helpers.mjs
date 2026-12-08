// Shared helpers for the e2e scripts: ffmpeg.wasm under Node (to make test clips and check
// results) and launching Chromium with the built extension.
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const createFFmpegCore = require("@ffmpeg/core-st/dist/ffmpeg-core.js");
const wasm = await WebAssembly.compile(readFileSync(require.resolve("@ffmpeg/core-st/dist/ffmpeg-core.wasm")));

/** Runs one ffmpeg command in a fresh instance; `files` are written into its file system first. */
export async function ffmpeg(args, files = {}) {
  const lines = [];
  const core = await createFFmpegCore({
    print: (l) => lines.push(l),
    printErr: (l) => lines.push(l),
    instantiateWasm(imports, ok) {
      WebAssembly.instantiate(wasm, imports).then((i) => ok(i, wasm));
      return {};
    },
  });
  for (const [name, data] of Object.entries(files)) core.FS.writeFile(name, data);
  const argv = ["ffmpeg", ...args];
  const sp = core.stackSave();
  const ptrs = argv.map((s) => {
    const n = core.lengthBytesUTF8(s) + 1;
    const p = core.stackAlloc(n);
    core.stringToUTF8(s, p, n);
    return p;
  });
  const buf = core.stackAlloc((ptrs.length + 1) * 4);
  ptrs.forEach((p, i) => core.setValue(buf + i * 4, p, "i32"));
  core.setValue(buf + ptrs.length * 4, 0, "i32");
  try {
    core._main(ptrs.length, buf);
  } catch {}
  core.stackRestore(sp);
  return { core, lines };
}

export async function durationOf(path) {
  const { lines } = await ffmpeg(["-hide_banner", "-i", "x"], { x: readFileSync(path) });
  const m = lines.join("\n").match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0;
}

/**
 * A test clip made by ffmpeg.wasm. WebM/VP9 by default: unlike H.264 it decodes in the open-source
 * Chromium that Playwright uses, so the panel can read its duration and draw a preview frame.
 */
export async function makeClip({ seconds = 4, size = "480x270", webm = true } = {}) {
  const out = webm ? "clip.webm" : "clip.mp4";
  const video = webm
    ? ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "300k", "-c:a", "libopus"]
    : ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
  const { core } = await ffmpeg([
    "-y", "-f", "lavfi", "-i", `testsrc=size=${size}:rate=25:duration=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, ...video, out,
  ]);
  return core.FS.readFile(out);
}

/** Chromium with the unpacked extension; returns the context, its extension id and service worker. */
export async function launch(extDir, profileDir, extra = {}) {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    // Full Chromium (headless-shell doesn't support extensions); custom one via CHROME_PATH.
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }),
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    ...extra,
  });
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent("serviceworker");
  return { context, sw, extId: new URL(sw.url()).host };
}

export const tmpJoin = join;
