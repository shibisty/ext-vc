import type { Job, JobConfig, SourceMeta } from "../../src/shared/types";
import { createJob } from "../../src/host/queue-ops";

export function meta(id: string, extra: Partial<SourceMeta> = {}): SourceMeta {
  return { id, name: `${id}.mp4`, sizeBytes: 1000, duration: 10, videoWidth: 640, videoHeight: 360, isAudio: false, ...extra };
}

export function config(extra: Partial<JobConfig> = {}): JobConfig {
  return {
    kind: "convert",
    format: "mp4",
    presetId: "web",
    customPresetId: null,
    custom: {},
    trim: { start: 0, end: 10 },
    crop: null,
    frameInterval: 2,
    frameFormat: "png",
    thumbTime: 0,
    thumbDataUrl: null,
    ...extra,
  };
}

export function job(id: string, status: Job["status"] = "draft", extra: Partial<Job> = {}): Job {
  return { ...createJob(meta(id), config(), 1), status, ...extra };
}
