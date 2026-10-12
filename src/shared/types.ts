// Общие типы данных: задача в очереди, настройки, свои пресеты.

export type VideoFormat = "mp4" | "webm" | "mkv" | "avi" | "mov" | "3gp" | "flv" | "ts" | "gif";
export type AudioFormat = "mp3" | "wav" | "ogg" | "aac" | "flac" | "wma";
export type OutputFormat = VideoFormat | AudioFormat;
export type FrameFormat = "png" | "jpg";
export type PresetId = "web" | "nokia" | "sonyericsson" | "custom";
export type JobKind = "convert" | "frames";

/**
 * draft      — добавлен, настраивается, в конвертацию не отправлен;
 * pending    — ждёт своей очереди;
 * converting — сейчас в работе;
 * done/error — завершён.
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

/** Ручные параметры («Тонкая настройка» и свои пресеты). Пустое поле = взять из пресета. */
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

/** То, что пользователь настраивает у задачи (можно менять только у черновика). */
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

/** Метаданные исходного файла (заполняет панель при добавлении). */
export interface SourceMeta {
  id: string;
  name: string;
  sizeBytes: number;
  duration: number;
  videoWidth: number;
  videoHeight: number;
  isAudio: boolean;
}

/** Задача целиком. Байты исходника/результата лежат НЕ здесь, а в IndexedDB (см. db.ts). */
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
  language: "auto" | "ru" | "en" | "uk";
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
