import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { ProgressTracker, expectedOutputDuration, parseTimestamp } from "../../src/shared/ffmpeg-log";
import { humanSize, humanTime, safeFileName, sanitizeFolder, withFolder, baseName } from "../../src/shared/format";
import { buildZip, crc32 } from "../../src/shared/zip";
import { I18N, LANGS, detectDefaultLanguage, plural, t } from "../../src/shared/i18n";
import { buildManifest } from "../../src/manifest";
import { normalizeSettings } from "../../src/shared/settings";
import { dragCrop } from "../../src/ui/crop-box";

describe("ffmpeg-log", () => {
  it("парсит время и считает прогресс по Duration", () => {
    expect(parseTimestamp("01:02:03.50")).toBe(3723.5);
    const p = new ProgressTracker();
    expect(p.feed("  Duration: 00:00:10.00, start: 0")).toBeNull();
    expect(p.feed("frame=  50 fps=0 q=28.0 size=0kB time=00:00:05.00 bitrate=0")).toBe(0.5);
    expect(p.feed("time=00:00:20.00")).toBe(1);
  });
  it("ожидаемая длительность учитывает обрезку", () => {
    const p = new ProgressTracker(expectedOutputDuration(60, { start: 10, end: 20 }));
    p.feed("Duration: 00:01:00.00"); // игнорируется — длительность уже задана
    expect(p.feed("time=00:00:05.00")).toBe(0.5);
    expect(expectedOutputDuration(10.9, { start: 0, end: 10 })).toBe(10.9);
  });
});

describe("format", () => {
  it("размеры и время", () => {
    expect(humanSize(512)).toBe("512 B");
    expect(humanSize(1536)).toBe("1.5 KB");
    expect(humanSize(3 * 1024 ** 3)).toBe("3.00 GB");
    expect(humanTime(65)).toBe("1:05");
    expect(humanTime(3725)).toBe("1:02:05");
  });
  it("имена файлов безопасны для chrome.downloads", () => {
    expect(safeFileName('a:b*c?"d<e>|f.mp4')).toBe("a_b_c__d_e__f.mp4");
    expect(safeFileName("..hidden")).toBe("hidden");
    expect(sanitizeFolder("/../Video//Conv/./x/")).toBe("Video/Conv/x");
    expect(withFolder("", "a.mp4")).toBe("a.mp4");
    expect(withFolder("VC", "a.mp4")).toBe("VC/a.mp4");
    expect(baseName("clip.final.mov")).toBe("clip.final");
  });
});

describe("zip", () => {
  it("читается сторонней библиотекой и с UTF-8 именами", () => {
    const zip = buildZip([
      { name: "frame_0001.png", data: new Uint8Array([1, 2, 3]) },
      { name: "кадр.txt", data: new TextEncoder().encode("привет") },
    ]);
    const files = unzipSync(zip);
    expect([...files["frame_0001.png"]!]).toEqual([1, 2, 3]);
    expect(strFromU8(files["кадр.txt"]!)).toBe("привет");
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("i18n", () => {
  it("у всех языков одинаковый набор ключей и типы значений", () => {
    const enKeys = Object.keys(I18N.en).sort();
    for (const l of LANGS) {
      expect(Object.keys(I18N[l]).sort()).toEqual(enKeys);
      for (const k of enKeys) expect(typeof (I18N[l] as Record<string, unknown>)[k]).toBe(typeof (I18N.en as Record<string, unknown>)[k]);
    }
  });
  it("плюрализация и функции", () => {
    expect(plural(1, ["файл", "файла", "файлов"])).toBe("файл");
    expect(plural(3, ["файл", "файла", "файлов"])).toBe("файла");
    expect(plural(11, ["файл", "файла", "файлов"])).toBe("файлов");
    expect(t("ru", "framesCount", 22)).toBe("22 кадра");
    expect(t("uk", "exitCode", 1)).toContain("1");
  });
  it("язык браузера", () => {
    expect(detectDefaultLanguage(["uk-UA", "ru"])).toBe("uk");
    expect(detectDefaultLanguage(["de-DE"])).toBe("en");
  });
});

describe("manifest", () => {
  it("Chrome: MV3, offscreen, side panel, wasm-unsafe-eval", () => {
    const m = buildManifest("chrome", "1.2.3") as Record<string, any>;
    expect(m.manifest_version).toBe(3);
    expect(m.version).toBe("1.2.3");
    expect(m.permissions).toEqual(expect.arrayContaining(["offscreen", "downloads", "storage", "unlimitedStorage", "sidePanel"]));
    expect(m.background).toEqual({ service_worker: "background.js", type: "module" });
    expect(m.content_security_policy.extension_pages).toContain("'wasm-unsafe-eval'");
    expect(m.content_security_policy.extension_pages).not.toContain("blob:");
  });
  it("Firefox: MV2 с постоянной фоновой страницей и sidebar", () => {
    const m = buildManifest("firefox", "1.2.3") as Record<string, any>;
    expect(m.manifest_version).toBe(2);
    expect(m.background).toEqual({ page: "background.html", persistent: true });
    expect(m.sidebar_action.default_panel).toContain("mode=sidepanel");
    expect(m.permissions).not.toContain("offscreen");
    expect(m.browser_specific_settings.gecko.id).toBeTruthy();
    expect(m.content_security_policy).toContain("'wasm-unsafe-eval'");
  });
});

describe("settings", () => {
  it("умолчания и очистка", () => {
    const s = normalizeSettings({ downloadFolder: "../a/b/", language: "xx", framesAsZip: false });
    expect(s.downloadFolder).toBe("a/b");
    expect(s.language).toBe("auto");
    expect(s.framesAsZip).toBe(false);
    expect(normalizeSettings({}).downloadFolder).toBe("VideoConverter");
  });
});

describe("dragCrop", () => {
  const start = { x: 100, y: 100, w: 200, h: 100 };
  it("перемещение не выходит за кадр", () => {
    expect(dragCrop(start, "move", 5000, -5000, 640, 360)).toEqual({ x: 440, y: 0, w: 200, h: 100 });
  });
  it("угол nw меняет x/y и размер, минимум 20 px", () => {
    expect(dragCrop(start, "nw", 50, 20, 640, 360)).toEqual({ x: 150, y: 120, w: 150, h: 80 });
    expect(dragCrop(start, "nw", 1000, 1000, 640, 360)).toEqual({ x: 280, y: 180, w: 20, h: 20 });
  });
  it("угол se ограничен краем кадра", () => {
    expect(dragCrop(start, "se", 1000, 1000, 640, 360)).toEqual({ x: 100, y: 100, w: 540, h: 260 });
  });
});
