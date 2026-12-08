// Messages between the queue host and the ffmpeg worker.

export interface ConvertTask {
  kind: "convert";
  jobId: string;
  args: string[];
  inputName: string;
  outputName: string;
  expectedDuration: number;
}

export interface FramesTask {
  kind: "frames";
  jobId: string;
  args: string[];
  inputName: string;
  framePrefix: string;
  ext: "png" | "jpg";
}

export type EngineTask = ConvertTask | FramesTask;

export interface FrameFile {
  name: string;
  data: ArrayBuffer;
}

export type EngineResult =
  | { kind: "convert"; output: ArrayBuffer }
  | { kind: "frames"; frames: FrameFile[] };

export type ToWorker = {
  type: "run";
  task: EngineTask;
  input: ArrayBuffer;
  /** Precompiled module: an instance is created from it in ~20 ms. */
  module?: WebAssembly.Module;
  coreUrl: string;
  wasmUrl: string;
};

export type FromWorker =
  | { type: "log"; line: string }
  | { type: "progress"; progress: number }
  | { type: "done"; result: EngineResult }
  | { type: "error"; message: string; code?: number };
