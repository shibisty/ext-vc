// Shared data types: queue job, settings, custom presets.

import type { Lang } from "./i18n";

export type VideoFormat = "mp4" | "webm" | "mkv" | "avi" | "mov" | "3gp" | "flv" | "ts" | "gif";
export type AudioFormat = "mp3" | "wav" | "ogg" | "aac" | "flac" | "wma";
export type OutputFormat = VideoFormat | AudioFormat;
export type FrameFormat = "png" | "jpg";
export type PresetId = "web" | "nokia" | "sonyericsson" | "custom";
export type JobKind = "convert" | "frames";

/**
 * draft      — added, being configured, not yet submitted for conversion;
 * pending    — waiting its turn;
 * converting — currently in progress;
 * done/error — finished.
 */
export type JobStatus = "draft" | "pending" | "converting" | "done" | "error";

export interface Trim {
  start: number;
  end: number;
}

export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Manual parameters ("Fine-tuning" and custom presets). Empty field = take from the preset. */
export interface CustomParams {
  resolution?: string; // "1280x720" | "source"
  videoBitrate?: string; // "1000k"
  audioBitrate?: string; // "160k"
  fps?: number;
  crf?: number;
  speed?: string; // libx264 -preset
}

export interface CustomPreset {
  id: string;
  name: string;
  format: OutputFormat;
  params: CustomParams;
}

/** What the user configures for a job (can only be changed on a draft). */
export interface JobConfig {
  kind: JobKind;
  format: OutputFormat | FrameFormat;
  presetId: PresetId;
  customPresetId: string | null;
  custom: CustomParams;
  trim: Trim | null;
  crop: Crop | null;
  frameInterval: number;
  frameFormat: FrameFormat;
  thumbTime: number;
  thumbDataUrl: string | null;
}

/** Source file metadata (filled in by the panel when adding). */
export interface SourceMeta {
  id: string;
  name: string;
  sizeBytes: number;
  duration: number;
  videoWidth: number;
  videoHeight: number;
  isAudio: boolean;
}

/** The whole job. Source/result bytes are NOT stored here but in IndexedDB (see db.ts). */
export interface Job extends SourceMeta, JobConfig {
  status: JobStatus;
  progress: number;
  error: string | null;
  createdAt: number;
  resultFormat: string | null;
  resultSizeBytes: number | null;
  resultMime: string | null;
  resultFileName: string | null;
  savedPath: string | null;
  autoSaved: boolean | null;
  framesSaved: number | null;
}

export interface Settings {
  language: "auto" | Lang;
  theme: "auto" | "dark" | "light";
  downloadFolder: string;
  askEachTime: boolean;
  framesAsZip: boolean;
  openSidePanelOnClick: boolean;
  customPresets: CustomPreset[];
}

export const DEFAULT_SETTINGS: Settings = {
  language: "auto",
  theme: "auto",
  downloadFolder: "VideoConverter",
  askEachTime: false,
  framesAsZip: true,
  openSidePanelOnClick: false,
  customPresets: [],
};
