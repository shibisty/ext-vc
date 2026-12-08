// Runs a single ffmpeg command on an already created core instance. Environment-
// independent: used both in the worker and in integration tests under Node.
//
// IMPORTANT: one core instance = one command. A second _main() in the same
// instance inherits ffmpeg's global state from the previous run and
// silently truncates the next file (verified: 2nd mkv — 30 frames out of 50, mp3
// after a video — 1.15 s out of 2.06 s). That's why each job gets a
// fresh instance from the cached WebAssembly.Module.

import type { FFmpegCore } from "./core-types";
import type { ConvertTask, EngineResult, FramesTask } from "./protocol";

export class FFmpegExitError extends Error {
  constructor(readonly code: number) {
    super(`ffmpeg exited with code ${code}`);
  }
}

function allocString(core: FFmpegCore, str: string): number {
  const size = core.lengthBytesUTF8(str) + 1;
  const ptr = core.stackAlloc(size);
  core.stringToUTF8(str, ptr, size);
  return ptr;
}

/** Equivalent of `ffmpeg ...args`. Throws FFmpegExitError on a non-zero exit code. */
export function callMain(core: FFmpegCore, args: string[]): void {
  const argv = ["ffmpeg", ...args];
  const saved = core.stackSave();
  try {
    const ptrs = argv.map((a) => allocString(core, a));
    const argvBuf = core.stackAlloc((ptrs.length + 1) * 4);
    ptrs.forEach((p, i) => core.setValue(argvBuf + i * 4, p, "i32"));
    core.setValue(argvBuf + ptrs.length * 4, 0, "i32");
    let code: number;
    try {
      code = core._main(ptrs.length, argvBuf);
    } catch (e) {
      // Emscripten exits main by throwing ExitStatus { status }.
      const status = (e as { status?: unknown })?.status;
      if (typeof status === "number") code = status;
      else if ((e as { name?: string })?.name === "ExitStatus" || /exit\(/i.test(String((e as Error)?.message ?? e))) code = 0;
      else throw e;
    }
    if (code) throw new FFmpegExitError(code);
  } finally {
    core.stackRestore(saved);
  }
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function tryUnlink(core: FFmpegCore, path: string): void {
  try {
    core.FS.unlink(path);
  } catch {
    /* the file may not exist */
  }
}

export function runConvert(core: FFmpegCore, task: ConvertTask, input: ArrayBuffer): EngineResult {
  core.FS.writeFile(task.inputName, new Uint8Array(input));
  try {
    callMain(core, task.args);
    let data: Uint8Array;
    try {
      data = core.FS.readFile(task.outputName);
    } catch {
      throw new Error(`NO_OUTPUT: ${task.outputName}`);
    }
    if (!data.byteLength) throw new Error(`NO_OUTPUT: ${task.outputName}`);
    return { kind: "convert", output: toArrayBuffer(data) };
  } finally {
    tryUnlink(core, task.inputName);
    tryUnlink(core, task.outputName);
  }
}

export function runFrames(core: FFmpegCore, task: FramesTask, input: ArrayBuffer): EngineResult {
  core.FS.writeFile(task.inputName, new Uint8Array(input));
  try {
    callMain(core, task.args);
    const names = core.FS.readdir("/")
      .filter((f) => f.startsWith(task.framePrefix) && f.endsWith("." + task.ext))
      .sort();
    if (!names.length) throw new Error("NO_FRAMES");
    return {
      kind: "frames",
      frames: names.map((f) => {
        const data = toArrayBuffer(core.FS.readFile(f));
        tryUnlink(core, f);
        return { name: "frame_" + f.slice(task.framePrefix.length), data };
      }),
    };
  } finally {
    tryUnlink(core, task.inputName);
  }
}
