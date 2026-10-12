// Загрузка настоящего @ffmpeg/core-st под Node: модуль компилируется один раз,
// экземпляры создаются по одному на команду — ровно как в расширении.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import type { CreateFFmpegCore, FFmpegCore } from "../../src/engine/core-types";
import { callMain, FFmpegExitError } from "../../src/engine/run-ffmpeg";

const require = createRequire(import.meta.url);
const createFFmpegCore = require("@ffmpeg/core-st/dist/ffmpeg-core.js") as CreateFFmpegCore;
const wasmPath = require.resolve("@ffmpeg/core-st/dist/ffmpeg-core.wasm");

let modulePromise: Promise<WebAssembly.Module> | null = null;

export interface TestCore extends FFmpegCore {
  lines: string[];
}

export async function freshCore(): Promise<TestCore> {
  modulePromise ??= WebAssembly.compile(readFileSync(wasmPath));
  const module = await modulePromise;
  const lines: string[] = [];
  const core = (await createFFmpegCore({
    print: (l) => lines.push(l),
    printErr: (l) => lines.push(l),
    instantiateWasm(imports, ok) {
      void WebAssembly.instantiate(module, imports).then((inst) => ok(inst, module));
      return {};
    },
  })) as TestCore;
  core.lines = lines;
  return core;
}

/** Генерирует тестовое видео средствами самого ffmpeg.wasm (lavfi). */
export async function makeInput(opts: { w: number; h: number; seconds: number; audio?: boolean; pixFmt?: string; fps?: number }) {
  const core = await freshCore();
  const fps = opts.fps ?? 25;
  const args = ["-y", "-f", "lavfi", "-i", `testsrc=size=${opts.w}x${opts.h}:rate=${fps}:duration=${opts.seconds}`];
  if (opts.audio !== false) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${opts.seconds}`);
  args.push("-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", opts.pixFmt ?? "yuv420p");
  if (opts.audio !== false) args.push("-c:a", "aac");
  args.push("src.mp4");
  callMain(core, args);
  const data = core.FS.readFile("src.mp4");
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

export interface ProbeInfo {
  duration: number;
  video?: { codec: string; pixFmt: string; width: number; height: number };
  audio?: { codec: string };
}

/** «ffprobe» на wasm: ffmpeg -i файл без выхода → разбор лога. */
export async function probe(data: ArrayBuffer, name: string): Promise<ProbeInfo> {
  const core = await freshCore();
  core.FS.writeFile(name, new Uint8Array(data));
  try {
    callMain(core, ["-hide_banner", "-i", name]);
  } catch (e) {
    if (!(e instanceof FFmpegExitError)) throw e;
  }
  const info: ProbeInfo = { duration: 0 };
  for (const line of core.lines) {
    const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line);
    if (d) info.duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + parseFloat(d[3]!);
    const v = /Stream #0:\d.*?: Video: (\w+).*?, (\w+)(?:\([^)]*\))?, (\d+)x(\d+)/.exec(line);
    if (v && !info.video) info.video = { codec: v[1]!, pixFmt: v[2]!, width: Number(v[3]), height: Number(v[4]) };
    const a = /Stream #0:\d.*?: Audio: (\w+)/.exec(line);
    if (a && !info.audio) info.audio = { codec: a[1]! };
  }
  return info;
}
