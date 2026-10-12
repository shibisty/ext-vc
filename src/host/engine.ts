// Клиент движка на стороне хоста очереди: держит скомпилированный
// WebAssembly.Module (компиляция 24 МБ wasm — один раз) и под каждую задачу
// поднимает свежий Worker с новым экземпляром ffmpeg.

import type { EngineResult, EngineTask, FromWorker, ToWorker } from "../engine/protocol";

export interface EngineCallbacks {
  onProgress(progress: number): void;
  onLog(line: string): void;
}

export interface Engine {
  /** Готовит движок (компиляция wasm). Ошибка = движок недоступен. */
  warmUp(): Promise<void>;
  run(task: EngineTask, input: ArrayBuffer, cb: EngineCallbacks): Promise<EngineResult>;
  /** Прерывает текущую задачу (run() отклоняется с ошибкой CANCELLED). */
  cancel(): void;
}

export class EngineError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

export const CORE_PATH = "lib/ffmpeg/ffmpeg-core.js";
export const WASM_PATH = "lib/ffmpeg/ffmpeg-core.wasm";

export interface WorkerEngineOptions {
  createWorker: () => Worker;
  resolveUrl: (path: string) => string;
}

export class WorkerEngine implements Engine {
  private module: Promise<WebAssembly.Module | undefined> | null = null;
  private current: { worker: Worker; reject: (e: Error) => void } | null = null;

  constructor(private readonly opts: WorkerEngineOptions) {}

  warmUp(): Promise<void> {
    return this.getModule().then(() => undefined);
  }

  private getModule(): Promise<WebAssembly.Module | undefined> {
    if (!this.module) {
      const url = this.opts.resolveUrl(WASM_PATH);
      this.module = (async () => {
        const res = await fetch(url);
        if (!res.ok) throw new EngineError("CORE_MISSING");
        try {
          return await WebAssembly.compileStreaming(res);
        } catch {
          // compileStreaming требует Content-Type application/wasm; если
          // браузер отдал другой — компилируем из буфера.
          const again = await fetch(url);
          return WebAssembly.compile(await again.arrayBuffer());
        }
      })().catch((err) => {
        this.module = null;
        throw err;
      });
    }
    return this.module;
  }

  async run(task: EngineTask, input: ArrayBuffer, cb: EngineCallbacks): Promise<EngineResult> {
    const module = await this.getModule();
    const worker = this.opts.createWorker();
    try {
      return await new Promise<EngineResult>((resolve, reject) => {
        this.current = { worker, reject };
        worker.onmessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          if (m.type === "log") cb.onLog(m.line);
          else if (m.type === "progress") cb.onProgress(m.progress);
          else if (m.type === "done") resolve(m.result);
          else if (m.type === "error") reject(new EngineError(m.message, m.code));
        };
        worker.onerror = (e) => {
          e.preventDefault?.();
          // Чаще всего это нехватка памяти WASM на очень большом файле.
          reject(new EngineError(e.message || "WORKER_CRASHED"));
        };
        const msg: ToWorker = {
          type: "run",
          task,
          input,
          module,
          coreUrl: this.opts.resolveUrl(CORE_PATH),
          wasmUrl: this.opts.resolveUrl(WASM_PATH),
        };
        worker.postMessage(msg, [input]);
      });
    } finally {
      this.current = null;
      worker.terminate();
    }
  }

  cancel(): void {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    cur.worker.terminate();
    cur.reject(new EngineError("CANCELLED"));
  }
}
