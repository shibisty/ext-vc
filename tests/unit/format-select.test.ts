import { beforeAll, describe, expect, it } from "vitest";
import { loadLang } from "../../src/shared/i18n";
import { descriptionFor, formatOptions, patchForSelection, selectionValue } from "../../src/ui/format-select";
import type { CustomPreset } from "../../src/shared/types";
import { job } from "./helpers";

// Russian strings are asserted below; non-English dictionaries load lazily.
beforeAll(() => loadLang("ru"));

const presets: CustomPreset[] = [
  { id: "p1", name: "Мой <b>", format: "webm", params: { crf: 30 } },
  { id: "p2", name: "Подкаст", format: "mp3", params: { audioBitrate: "96k" } },
];

describe("format-select", () => {
  it("select value and reverse application are consistent", () => {
    for (const value of ["preset:nokia", "custom:p1", "format:mkv", "frames:jpg"]) {
      const patched = { ...job("a"), ...patchForSelection(value, job("a"), presets) };
      expect(selectionValue(patched)).toBe(value);
    }
  });
  it("a custom preset copies format and params", () => {
    expect(patchForSelection("custom:p1", job("a"), presets)).toMatchObject({ format: "webm", custom: { crf: 30 }, presetId: "custom" });
  });
  it("an audio file gets no video formats, video presets or frame extraction", () => {
    const values = (isAudio: boolean) => formatOptions("ru", { isAudio }, presets).flatMap((g) => g.options.map((o) => `${o.value}=${o.label}`)).join("|");
    const html = values(true);
    expect(html).not.toContain("format:mp4");
    expect(html).not.toContain("frames:");
    expect(html).not.toContain("preset:web");
    expect(html).not.toContain("custom:p1");
    expect(html).toContain("custom:p2");
    const video = values(false);
    expect(video).toContain("custom:p1=Мой <b>");
    expect(video).toContain("GIF (анимация)");
  });
  it("preset description is localized", () => {
    expect(descriptionFor("en", { ...job("a"), presetId: "nokia" }, [])).toContain("176×144");
    expect(descriptionFor("ru", { ...job("a"), presetId: "custom", customPresetId: "p1" }, presets)).toBe("Мои пресеты: Мой <b>");
  });
});
