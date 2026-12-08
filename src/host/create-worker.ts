// Vite recognizes exactly this form and builds the worker as a separate classic script
// (worker.format = "iife" in vite.config.ts) — importScripts() is needed for ffmpeg-core.
import { ext } from "../shared/api";
import { WorkerEngine } from "./engine";

export function createEngine(): WorkerEngine {
  return new WorkerEngine({
    createWorker: () => new Worker(new URL("../engine/worker.ts", import.meta.url)),
    resolveUrl: (path) => ext.runtime.getURL(path),
  });
}
