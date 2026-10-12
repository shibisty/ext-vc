// Запуск одной команды ffmpeg на уже созданном экземпляре core. Не зависит от
// окружения: используется и в воркере, и в интеграционных тестах под Node.
//
// ВАЖНО: один экземпляр core = одна команда. Повторный _main() в том же
// экземпляре наследует глобальное состояние ffmpeg от прошлого запуска и
// молча обрезает следующий файл (проверено: 2-й mkv — 30 кадров из 50, mp3
// после видео — 1.15 с из 2.06 с). Поэтому для каждой задачи создаётся
// свежий экземпляр из закэшированного WebAssembly.Module.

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

/** Эквивалент `ffmpeg ...args`. Бросает FFmpegExitError при ненулевом коде. */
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
      // Emscripten завершает main через исключение ExitStatus { status }.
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
    /* файла может не быть */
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
