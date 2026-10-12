// Vite распознаёт именно такую запись и собирает воркер отдельным classic-скриптом
// (worker.format = "iife" в vite.config.ts) — нужен importScripts() для ffmpeg-core.
import { ext } from "../shared/api";
import { WorkerEngine } from "./engine";

export function createEngine(): WorkerEngine {
  return new WorkerEngine({
    createWorker: () => new Worker(new URL("../engine/worker.ts", import.meta.url)),
    resolveUrl: (path) => ext.runtime.getURL(path),
  });
}
