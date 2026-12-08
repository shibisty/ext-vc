// Presets, formats and ffmpeg argument building. Pure functions with no browser
// APIs — shared by the panel (UI), the queue host and the worker; covered by unit tests and
// integration tests on real ffmpeg.wasm (tests/engine).

import type { AudioFormat, CustomParams, Crop, FrameFormat, OutputFormat, PresetId, Trim, VideoFormat } from "./types";

export interface Preset {
  id: PresetId;
  format: OutputFormat;
  videoCodec?: string;
  audioCodec?: string;
  maxWidth?: number;
  maxHeight?: number;
  crf?: number;
  fps?: number;
  videoBitrate?: string;
  audioBitrate?: string;
  speed?: string;
}

// Preset labels and descriptions live in i18n (keys preset_<id> and preset_<id>_desc).
export const PRESETS: Record<PresetId, Preset> = {
  web: { id: "web", format: "mp4", maxWidth: 1920, maxHeight: 1080, crf: 23, audioBitrate: "160k", speed: "veryfast" },
  nokia: {
    id: "nokia",
    format: "3gp",
    videoCodec: "mpeg4",
    maxWidth: 176,
    maxHeight: 144,
    videoBitrate: "128k",
    fps: 15,
    audioCodec: "aac",
    audioBitrate: "32k",
  },
  sonyericsson: {
    id: "sonyericsson",
    format: "3gp",
    videoCodec: "mpeg4",
    maxWidth: 320,
    maxHeight: 240,
    videoBitrate: "384k",
    fps: 20,
    audioCodec: "aac",
    audioBitrate: "64k",
  },
  custom: { id: "custom", format: "mp4", crf: 23, audioBitrate: "160k", speed: "veryfast" },
};

export const PRESET_ORDER: PresetId[] = ["web", "nokia", "sonyericsson", "custom"];

export interface FormatInfo<F extends string = string> {
  id: F;
  label: string;
  mime: string;
  /** Output file extension, if it differs from the id. */
  ext?: string;
}

export const VIDEO_FORMATS: FormatInfo<VideoFormat>[] = [
  { id: "mp4", label: "MP4 (H.264 + AAC)", mime: "video/mp4" },
  { id: "webm", label: "WebM (VP9 + Opus)", mime: "video/webm" },
  { id: "mkv", label: "MKV (H.264 + AAC)", mime: "video/x-matroska" },
  { id: "avi", label: "AVI (MPEG-4 + MP3)", mime: "video/x-msvideo" },
  { id: "mov", label: "MOV (H.264 + AAC)", mime: "video/quicktime" },
  { id: "3gp", label: "3GP (MPEG-4 + AAC)", mime: "video/3gpp" },
  { id: "flv", label: "FLV (H.264 + AAC)", mime: "video/x-flv" },
  { id: "ts", label: "MPEG-TS (H.264 + AAC)", mime: "video/mp2t" },
  { id: "gif", label: "GIF", mime: "image/gif" },
];

export const AUDIO_FORMATS: FormatInfo<AudioFormat>[] = [
  { id: "mp3", label: "MP3", mime: "audio/mpeg" },
  { id: "wav", label: "WAV", mime: "audio/wav" },
  { id: "ogg", label: "OGG (Opus)", mime: "audio/ogg" },
  // Previously this wrote a "bare" ADTS stream with a .aac extension under an "M4A" label —
  // now it's a real M4A container that every player understands.
  { id: "aac", label: "AAC (M4A)", mime: "audio/mp4", ext: "m4a" },
  { id: "flac", label: "FLAC", mime: "audio/flac" },
  { id: "wma", label: "WMA", mime: "audio/x-ms-wma" },
];

const ALL_FORMATS: FormatInfo[] = [...VIDEO_FORMATS, ...AUDIO_FORMATS];
export const AUDIO_ONLY_FORMATS = new Set<string>(AUDIO_FORMATS.map((f) => f.id));

export function isOutputFormat(v: string): v is OutputFormat {
  return ALL_FORMATS.some((f) => f.id === v);
}

export function mimeForFormat(format: string): string {
  if (format === "png") return "image/png";
  if (format === "jpg") return "image/jpeg";
  if (format === "zip") return "application/zip";
  return ALL_FORMATS.find((f) => f.id === format)?.mime ?? "application/octet-stream";
}

export function extForFormat(format: string): string {
  return ALL_FORMATS.find((f) => f.id === format)?.ext ?? format;
}

/** Codecs that need even frame dimensions and yuv420p for player compatibility. */
const YUV420_CODECS = new Set(["libx264", "libvpx-vp9", "mpeg4"]);

export interface ArgsInput {
  format: OutputFormat;
  presetId: PresetId;
  custom?: CustomParams;
  trim?: Trim | null;
  crop?: Crop | null;
  /** Source duration, seconds — so that "to the end" doesn't turn into -t floor(duration). */
  duration?: number;
  videoWidth?: number;
  videoHeight?: number;
  inputName: string;
  outputName: string;
}

function trimArgs(trim: Trim | null | undefined, duration: number | undefined): { before: string[]; after: string[] } {
  const before: string[] = [];
  const after: string[] = [];
  if (!trim) return { before, after };
  const start = Math.max(0, trim.start || 0);
  if (start > 0) before.push("-ss", String(start));
  // The "to" slider is integer and defaults to floor(duration):
  // that means "to the end", not "cut off a sub-second tail".
  const toEnd = !trim.end || (duration ? trim.end >= Math.floor(duration) : false);
  if (!toEnd && trim.end > start) after.push("-t", String(trim.end - start));
  return { before, after };
}

function isFullFrame(crop: Crop, w?: number, h?: number): boolean {
  if (!w || !h) return false;
  return crop.x <= 0 && crop.y <= 0 && crop.w >= w && crop.h >= h;
}

function cropFilter(crop: Crop | null | undefined, w?: number, h?: number): string | null {
  if (!crop || crop.w <= 0 || crop.h <= 0 || isFullFrame(crop, w, h)) return null;
  const even = (v: number) => Math.max(2, Math.floor(v / 2) * 2);
  return `crop=${even(crop.w)}:${even(crop.h)}:${Math.max(0, Math.round(crop.x))}:${Math.max(0, Math.round(crop.y))}`;
}

function parseResolution(res: string | undefined): [number, number] | null {
  if (!res || res === "source") return null;
  const m = /^(\d+)x(\d+)$/.exec(res);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const has = <T>(v: T | undefined | null | ""): v is T => v !== undefined && v !== null && v !== "";

/**
 * Builds ffmpeg arguments from format/preset/fine-tuning/trim/crop.
 * Parameter priority: fine-tuning → preset → defaults.
 */
export function buildFfmpegArgs(job: ArgsInput): string[] {
  const { format } = job;
  const preset = PRESETS[job.presetId] ?? PRESETS.custom;
  const custom = job.custom ?? {};
  const args: string[] = ["-y"];
  const trim = trimArgs(job.trim, job.duration);

  args.push(...trim.before, "-i", job.inputName, ...trim.after);

  if (AUDIO_ONLY_FORMATS.has(format)) {
    args.push("-vn");
    const audioCodec: Record<string, string> = {
      mp3: "libmp3lame",
      wav: "pcm_s16le",
      ogg: "libopus",
      aac: "aac",
      flac: "flac",
      wma: "wmav2",
    };
    args.push("-c:a", audioCodec[format] ?? "aac");
    if (format !== "wav" && format !== "flac") args.push("-b:a", custom.audioBitrate || preset.audioBitrate || "160k");
    if (format === "aac") args.push("-f", "ipod");
    args.push(job.outputName);
    return args;
  }

  // ---------- video ----------
  const vf: string[] = [];
  const crop = cropFilter(job.crop, job.videoWidth, job.videoHeight);
  if (crop) vf.push(crop);

  // Resolution from "fine-tuning" takes precedence over the preset (it used to be silently ignored for presets).
  const box = parseResolution(custom.resolution);
  if (box) {
    vf.push(`scale=${box[0]}:${box[1]}:force_original_aspect_ratio=decrease`);
  } else if (preset.maxWidth && preset.maxHeight && job.presetId !== "custom") {
    vf.push(`scale='min(${preset.maxWidth},iw)':'min(${preset.maxHeight},ih)':force_original_aspect_ratio=decrease`);
  }

  const fps = has(custom.fps) ? custom.fps : preset.fps;

  if (format === "gif") {
    if (!box) vf.push("scale='min(480,iw)':-2:flags=lanczos");
    vf.push(`fps=${fps || 12}`);
    // A per-clip palette instead of the standard 256-color one — a noticeably cleaner image.
    vf.push("split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4");
    args.push("-vf", vf.join(","), "-loop", "0", job.outputName);
    return args;
  }

  if (fps) vf.push(`fps=${fps}`);

  const videoCodec: Record<string, string> = {
    mp4: "libx264",
    mkv: "libx264",
    mov: "libx264",
    "3gp": preset.videoCodec || "mpeg4",
    avi: "mpeg4",
    webm: "libvpx-vp9",
    flv: "libx264",
    ts: "libx264",
  };
  const vcodec = videoCodec[format] ?? "libx264";

  if (YUV420_CODECS.has(vcodec)) {
    // Odd width/height (after crop or proportional scale) breaks
    // yuv420p — trim to even values. If the dimensions are already even, the filter is empty.
    vf.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
  }

  if (vf.length) args.push("-vf", vf.join(","));
  args.push("-c:v", vcodec);

  const videoBitrate = custom.videoBitrate || undefined;
  if (vcodec === "libx264") {
    args.push("-preset", custom.speed || preset.speed || "veryfast");
    if (videoBitrate) args.push("-b:v", videoBitrate);
    else args.push("-crf", String(custom.crf ?? preset.crf ?? 23));
  } else if (vcodec === "libvpx-vp9") {
    // Single-threaded wasm: without realtime/cpu-used, VP9 encodes ~15× slower.
    args.push("-deadline", "realtime", "-cpu-used", "8");
    if (videoBitrate) args.push("-b:v", videoBitrate);
    else args.push("-crf", String(custom.crf ?? 32), "-b:v", "0");
  } else {
    args.push("-b:v", videoBitrate || preset.videoBitrate || "1000k");
  }

  if (YUV420_CODECS.has(vcodec)) args.push("-pix_fmt", "yuv420p");
  if (format === "mp4" || format === "mov") args.push("-movflags", "+faststart");

  const audioCodec: Record<string, string> = {
    mp4: "aac",
    mkv: "aac",
    mov: "aac",
    "3gp": preset.audioCodec || "aac",
    avi: "libmp3lame",
    webm: "libopus",
    flv: "aac",
    ts: "aac",
  };
  args.push("-c:a", audioCodec[format] ?? "aac");
  args.push("-b:a", custom.audioBitrate || preset.audioBitrate || "160k");

  args.push(job.outputName);
  return args;
}

export const MAX_STORYBOARD_FRAMES = 400;

export function buildFramesArgs(opts: {
  inputName: string;
  pattern: string;
  interval: number;
  frameFormat: FrameFormat;
}): string[] {
  const fps = 1 / Math.max(0.1, opts.interval || 1);
  const args = ["-y", "-i", opts.inputName, "-vf", `fps=${fps}`, "-frames:v", String(MAX_STORYBOARD_FRAMES)];
  if (opts.frameFormat === "jpg") args.push("-q:v", "3");
  args.push(opts.pattern);
  return args;
}
