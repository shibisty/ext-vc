import { beforeAll, describe, expect, it } from "vitest";
import { buildFfmpegArgs, buildFramesArgs, extForFormat, AUDIO_FORMATS, VIDEO_FORMATS, type ArgsInput } from "../../src/shared/presets";
import { callMain } from "../../src/engine/run-ffmpeg";
import { runConvert, runFrames } from "../../src/engine/run-ffmpeg";
import type { OutputFormat, PresetId } from "../../src/shared/types";
import { freshCore, makeInput, probe } from "./core";

let landscape: ArrayBuffer; // 640x360, 3 с, со звуком
let portrait: ArrayBuffer; // 1080x1920, 1 с, без звука
let screen444: ArrayBuffer; // 321x241 yuv444p — как запись экрана

beforeAll(async () => {
  landscape = await makeInput({ w: 640, h: 360, seconds: 3 });
  portrait = await makeInput({ w: 1080, h: 1920, seconds: 1, audio: false, fps: 30 });
  screen444 = await makeInput({ w: 321, h: 241, seconds: 1, pixFmt: "yuv444p" });
});

async function convert(input: ArrayBuffer, job: Partial<ArgsInput> & { format: OutputFormat; presetId?: PresetId }) {
  const outputName = `out.${extForFormat(job.format)}`;
  const args = buildFfmpegArgs({ presetId: "custom", inputName: "in.mp4", outputName, ...job });
  const core = await freshCore();
  const res = runConvert(core, { kind: "convert", jobId: "t", args, inputName: "in.mp4", outputName, expectedDuration: 0 }, input.slice(0));
  if (res.kind !== "convert") throw new Error("bad result");
  return { out: res.output, info: await probe(res.output, outputName), log: core.lines };
}

const VIDEO_CODEC: Record<string, string> = {
  mp4: "h264", mkv: "h264", mov: "h264", flv: "h264", ts: "h264", webm: "vp9", avi: "mpeg4", "3gp": "mpeg4", gif: "gif",
};

describe("каждый формат на настоящем ffmpeg.wasm", () => {
  for (const f of VIDEO_FORMATS) {
    it(`видео → ${f.id}`, async () => {
      const { info } = await convert(landscape, { format: f.id, duration: 3, videoWidth: 640, videoHeight: 360, trim: { start: 0, end: 3 } });
      expect(info.video?.codec).toBe(VIDEO_CODEC[f.id]);
      expect(info.duration).toBeGreaterThan(2.8);
      if (f.id !== "gif") {
        expect(info.video?.pixFmt).toBe("yuv420p");
        expect(info.audio).toBeTruthy();
      }
    });
  }
  for (const f of AUDIO_FORMATS) {
    it(`видео → аудио ${f.id}`, async () => {
      const { info } = await convert(landscape, { format: f.id, duration: 3 });
      expect(info.video).toBeUndefined();
      expect(info.audio).toBeTruthy();
      expect(info.duration).toBeGreaterThan(2.8);
    });
  }
});

describe("пресеты и геометрия", () => {
  it.each([
    ["web", "mp4", 1080, 1080],
    ["nokia", "3gp", 176, 144],
    ["sonyericsson", "3gp", 320, 240],
  ] as const)("%s на вертикальном видео — внутри рамки и с чётными сторонами", async (presetId, format, maxW, maxH) => {
    const { info } = await convert(portrait, { format, presetId, duration: 1, videoWidth: 1080, videoHeight: 1920 });
    const v = info.video!;
    expect(v.width % 2).toBe(0);
    expect(v.height % 2).toBe(0);
    expect(v.width).toBeLessThanOrEqual(maxW);
    expect(v.height).toBeLessThanOrEqual(Math.max(maxH, 1080));
  });

  it("запись экрана yuv444p нечётного размера → yuv420p с чётными сторонами (иначе не играет в браузерах)", async () => {
    const { info } = await convert(screen444, { format: "mp4", duration: 1, videoWidth: 321, videoHeight: 241 });
    expect(info.video).toMatchObject({ codec: "h264", pixFmt: "yuv420p", width: 320, height: 240 });
  });

  it("нечётный кроп", async () => {
    const { info } = await convert(landscape, { format: "mp4", videoWidth: 640, videoHeight: 360, crop: { x: 11, y: 7, w: 333, h: 151 } });
    expect(info.video).toMatchObject({ width: 332, height: 150 });
  });

  it("разрешение из тонкой настройки поверх пресета Web", async () => {
    const { info } = await convert(landscape, { format: "mp4", presetId: "web", custom: { resolution: "320x240" } });
    expect(info.video).toMatchObject({ width: 320, height: 180 });
  });
});

describe("обрезка", () => {
  it("отрезок 0.5–2 с", async () => {
    const { info } = await convert(landscape, { format: "mp4", duration: 3, trim: { start: 0.5, end: 2 } });
    expect(info.duration).toBeGreaterThan(1.3);
    expect(info.duration).toBeLessThan(1.7);
  });
  it("«до конца» при дробной длительности не теряет хвост", async () => {
    // Ползунок целочисленный: при длительности 3.0 и end=3 раньше получалось -t 3 — ок,
    // но для 3.9 с end=floor=3 резало 0.9 с. Эмулируем: duration 3.9, end 3.
    const args = buildFfmpegArgs({ format: "mp4", presetId: "custom", inputName: "i", outputName: "o.mp4", duration: 3.9, trim: { start: 0, end: 3 } });
    expect(args).not.toContain("-t");
  });
});

describe("раскадровка", () => {
  it.each(["png", "jpg"] as const)("кадры %s каждую секунду", async (ext) => {
    const core = await freshCore();
    const args = buildFramesArgs({ inputName: "in.mp4", pattern: `f_%04d.${ext}`, interval: 1, frameFormat: ext });
    const res = runFrames(core, { kind: "frames", jobId: "t", args, inputName: "in.mp4", framePrefix: "f_", ext }, landscape.slice(0));
    if (res.kind !== "frames") throw new Error("bad");
    expect(res.frames.length).toBeGreaterThanOrEqual(3);
    expect(res.frames[0]!.name).toBe(`frame_0001.${ext}`);
    const head = new Uint8Array(res.frames[0]!.data.slice(0, 4));
    if (ext === "png") expect([...head]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    else expect([...head.slice(0, 2)]).toEqual([0xff, 0xd8]);
  });
});

describe("почему воркер на задачу (регрессия очереди)", () => {
  const mkvArgs = ["-y", "-i", "in.mp4", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac"];

  it("повторный запуск в ТОМ ЖЕ экземпляре обрезает следующий файл — так работала старая версия", async () => {
    const core = await freshCore();
    core.FS.writeFile("in.mp4", new Uint8Array(landscape));
    callMain(core, [...mkvArgs, "a.mkv"]);
    callMain(core, [...mkvArgs, "b.mkv"]);
    const a = await probe(core.FS.readFile("a.mkv").slice().buffer as ArrayBuffer, "a.mkv");
    const b = await probe(core.FS.readFile("b.mkv").slice().buffer as ArrayBuffer, "b.mkv");
    expect(a.duration).toBeGreaterThan(2.8);
    // Если это когда-нибудь перестанет воспроизводиться (новая версия core) —
    // тест упадёт, и можно будет вернуться к одному экземпляру на очередь.
    expect(b.duration).toBeLessThan(a.duration - 0.3);
  });

  it("свежий экземпляр на каждую задачу — все файлы целиком", async () => {
    for (const name of ["a.mkv", "b.mkv", "c.mp3"]) {
      const { info } = await convert(landscape, { format: name.endsWith("mp3") ? "mp3" : "mkv", duration: 3 });
      expect(info.duration).toBeGreaterThan(2.8);
    }
  });
});
