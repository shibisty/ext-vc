// Classic Worker (не module): @ffmpeg/core-st 0.11 — UMD-скрипт, грузится
// через importScripts(). Один воркер = одна задача: хост создаёт его под
// задачу и убивает после, поэтому память WASM (которая не умеет сжиматься)
// освобождается целиком, а отмена — это просто terminate().

import type { CoreOptions, CreateFFmpegCore } from "./core-types";
import type { FromWorker, ToWorker } from "./protocol";
import { FFmpegExitError, runConvert, runFrames } from "./run-ffmpeg";
import { ProgressTracker } from "../shared/ffmpeg-log";

declare const self: DedicatedWorkerGlobalScope & { createFFmpegCore?: CreateFFmpegCore };

const post = (msg: FromWorker, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

// prompt/confirm/alert в воркере не существуют; если Emscripten их вызовет — не падаем.
Object.assign(self, { prompt: () => "y", confirm: () => true, alert: () => {} });

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  if (msg.type !== "run") return;
  const { task } = msg;

  const tracker = new ProgressTracker(task.kind === "convert" ? task.expectedDuration : 0);
  let lastStats = "";
  let lastProgressAt = 0;
  const onLine = (line: string) => {
    const p = tracker.feed(line);
    if (p !== null) {
      // Строки «frame=… time=…» идут десятками в секунду — в журнал отправляем
      // только последнюю, а прогресс не чаще 4 раз в секунду.
      lastStats = line;
      const now = Date.now();
      if (now - lastProgressAt > 250) {
        lastProgressAt = now;
        post({ type: "progress", progress: p });
      }
      return;
    }
    post({ type: "log", line });
  };

  try {
    if (!self.createFFmpegCore) importScripts(msg.coreUrl);
    const create = self.createFFmpegCore;
    if (typeof create !== "function") throw new Error("CORE_MISSING");

    const opts: CoreOptions = { print: onLine, printErr: onLine };
    if (msg.module) {
      const module = msg.module;
      opts.instantiateWasm = (imports, ok) => {
        WebAssembly.instantiate(module, imports).then((instance) => ok(instance, module));
        return {};
      };
    } else {
      opts.locateFile = (path) => (path.endsWith(".wasm") ? msg.wasmUrl : path);
    }
    const core = await create(opts);

    post({ type: "log", line: "ffmpeg " + task.args.join(" ") });
    const result = task.kind === "convert" ? runConvert(core, task, msg.input) : runFrames(core, task, msg.input);
    if (lastStats) post({ type: "log", line: lastStats });

    const transfer = result.kind === "convert" ? [result.output] : result.frames.map((f) => f.data);
    post({ type: "done", result }, transfer);
  } catch (err) {
    if (lastStats) post({ type: "log", line: lastStats });
    if (err instanceof FFmpegExitError) post({ type: "error", message: err.message, code: err.code });
    else post({ type: "error", message: String((err as Error)?.message ?? err) });
  }
};
