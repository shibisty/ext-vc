import { describe, expect, it } from "vitest";
import { buildFfmpegArgs, buildFramesArgs, extForFormat, mimeForFormat, type ArgsInput } from "../../src/shared/presets";

const base: ArgsInput = { format: "mp4", presetId: "custom", inputName: "in.mp4", outputName: "out.mp4" };
const vf = (args: string[]) => args[args.indexOf("-vf") + 1] ?? "";
const val = (args: string[], flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

describe("buildFfmpegArgs", () => {
  it("trim «до конца» не добавляет -t (раньше отрезался хвост < 1 с)", () => {
    const args = buildFfmpegArgs({ ...base, duration: 10.9, trim: { start: 0, end: 10 } });
    expect(args).not.toContain("-t");
    expect(args).not.toContain("-ss");
  });

  it("настоящая обрезка даёт -ss до -i и -t после", () => {
    const args = buildFfmpegArgs({ ...base, duration: 30, trim: { start: 5, end: 12 } });
    expect(args.indexOf("-ss")).toBeLessThan(args.indexOf("-i"));
    expect(val(args, "-ss")).toBe("5");
    expect(val(args, "-t")).toBe("7");
  });

  it("CRF 0 (lossless) не теряется", () => {
    expect(val(buildFfmpegArgs({ ...base, custom: { crf: 0 } }), "-crf")).toBe("0");
  });

  it("битрейт видео из тонкой настройки применяется к H.264 вместо CRF", () => {
    const args = buildFfmpegArgs({ ...base, custom: { videoBitrate: "2500k" } });
    expect(val(args, "-b:v")).toBe("2500k");
    expect(args).not.toContain("-crf");
  });

  it("разрешение из тонкой настройки важнее пресета", () => {
    const args = buildFfmpegArgs({ ...base, presetId: "web", custom: { resolution: "640x360" } });
    expect(vf(args)).toContain("scale=640:360:force_original_aspect_ratio=decrease");
    expect(vf(args)).not.toContain("min(1920");
  });

  it("кроп во весь кадр не добавляет фильтр, нечётный кроп округляется до чётного", () => {
    const full = buildFfmpegArgs({ ...base, videoWidth: 1280, videoHeight: 720, crop: { x: 0, y: 0, w: 1280, h: 720 } });
    expect(vf(full)).not.toContain("crop=");
    const odd = buildFfmpegArgs({ ...base, videoWidth: 1280, videoHeight: 720, crop: { x: 3, y: 5, w: 321, h: 241 } });
    expect(vf(odd)).toContain("crop=320:240:3:5");
  });

  it("H.264/VP9/MPEG-4 всегда получают чётные размеры и yuv420p", () => {
    for (const format of ["mp4", "webm", "avi", "3gp", "mkv"] as const) {
      const args = buildFfmpegArgs({ ...base, format, outputName: "o." + format });
      expect(vf(args)).toContain("scale=trunc(iw/2)*2:trunc(ih/2)*2");
      expect(val(args, "-pix_fmt")).toBe("yuv420p");
    }
  });

  it("VP9 — быстрый режим и CRF по шкале VP9", () => {
    const args = buildFfmpegArgs({ ...base, format: "webm", outputName: "o.webm" });
    expect(val(args, "-deadline")).toBe("realtime");
    expect(val(args, "-cpu-used")).toBe("8");
    expect(val(args, "-crf")).toBe("32");
    expect(val(args, "-b:v")).toBe("0");
    expect(val(args, "-c:a")).toBe("libopus");
  });

  it("GIF: fps не дублируется, есть своя палитра", () => {
    const args = buildFfmpegArgs({ ...base, format: "gif", outputName: "o.gif", custom: { fps: 10 } });
    expect(vf(args).match(/fps=/g)).toHaveLength(1);
    expect(vf(args)).toContain("palettegen");
    expect(args).not.toContain("-c:v");
  });

  it("аудиоформаты: -vn, без битрейта для wav/flac, AAC в M4A", () => {
    const wav = buildFfmpegArgs({ ...base, format: "wav", outputName: "o.wav" });
    expect(wav).toContain("-vn");
    expect(wav).not.toContain("-b:a");
    const aac = buildFfmpegArgs({ ...base, format: "aac", outputName: "o.m4a" });
    expect(val(aac, "-f")).toBe("ipod");
    expect(extForFormat("aac")).toBe("m4a");
    expect(mimeForFormat("aac")).toBe("audio/mp4");
  });

  it("пресеты Nokia/Sony Ericsson: MPEG-4 с битрейтом, fps и ограничением кадра", () => {
    const args = buildFfmpegArgs({ ...base, format: "3gp", presetId: "nokia", outputName: "o.3gp" });
    expect(val(args, "-c:v")).toBe("mpeg4");
    expect(val(args, "-b:v")).toBe("128k");
    expect(vf(args)).toContain("min(176,iw)");
    expect(vf(args)).toContain("fps=15");
    expect(val(args, "-b:a")).toBe("32k");
  });

  it("MP4/MOV получают faststart (воспроизведение до полной загрузки)", () => {
    expect(val(buildFfmpegArgs(base), "-movflags")).toBe("+faststart");
    expect(buildFfmpegArgs({ ...base, format: "mkv", outputName: "o.mkv" })).not.toContain("-movflags");
  });

  it("выходной файл всегда последний аргумент", () => {
    for (const format of ["mp4", "gif", "mp3", "aac"] as const) {
      const args = buildFfmpegArgs({ ...base, format, outputName: "OUT" });
      expect(args.at(-1)).toBe("OUT");
    }
  });
});

describe("buildFramesArgs", () => {
  it("интервал → fps, ограничение числа кадров", () => {
    const args = buildFramesArgs({ inputName: "i", pattern: "f_%04d.png", interval: 2, frameFormat: "png" });
    expect(vf(args)).toBe("fps=0.5");
    expect(val(args, "-frames:v")).toBe("400");
    expect(args.at(-1)).toBe("f_%04d.png");
  });
});
