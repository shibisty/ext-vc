// The job's single "format / preset" select: values like preset:web,
// custom:<id>, format:mp4, frames:png. Pure functions, covered by tests.

import type { CustomPreset, Job, JobConfig } from "../shared/types";
import { AUDIO_FORMATS, PRESETS, PRESET_ORDER, VIDEO_FORMATS } from "../shared/presets";
import { t, type Lang } from "../shared/i18n";

type Selectable = Pick<Job, "kind" | "format" | "presetId" | "customPresetId" | "isAudio">;

export function selectionValue(item: Selectable): string {
  if (item.kind === "frames") return `frames:${item.format}`;
  if (item.presetId === "custom" && item.customPresetId) return `custom:${item.customPresetId}`;
  if (item.presetId && item.presetId !== "custom") return `preset:${item.presetId}`;
  return `format:${item.format}`;
}

/** What to change in the job settings when a select value is chosen. */
export function patchForSelection(value: string, item: Pick<JobConfig, "custom">, customPresets: CustomPreset[]): Partial<JobConfig> {
  const idx = value.indexOf(":");
  const kind = value.slice(0, idx);
  const id = value.slice(idx + 1);
  switch (kind) {
    case "preset": {
      const preset = PRESETS[id as keyof typeof PRESETS] ?? PRESETS.web;
      return { kind: "convert", presetId: preset.id, customPresetId: null, format: preset.format };
    }
    case "custom": {
      const cp = customPresets.find((p) => p.id === id);
      return cp
        ? { kind: "convert", presetId: "custom", customPresetId: id, format: cp.format, custom: { ...cp.params } }
        : { kind: "convert", presetId: "custom", customPresetId: null, custom: item.custom };
    }
    case "frames":
      return { kind: "frames", format: id === "jpg" ? "jpg" : "png", frameFormat: id === "jpg" ? "jpg" : "png" };
    default:
      return { kind: "convert", presetId: "custom", customPresetId: null, format: id as JobConfig["format"] };
  }
}

export function formatLabel(lang: Lang, id: string, label: string): string {
  return id === "gif" ? t(lang, "gifLabel") : label;
}

export interface OptionGroup {
  label: string;
  options: { value: string; label: string }[];
}

/** Option groups for the "format / preset" select (data; fillSelect puts them into the DOM). */
export function formatOptions(lang: Lang, item: Pick<Job, "isAudio">, customPresets: CustomPreset[]): OptionGroup[] {
  const groups: OptionGroup[] = [];
  if (!item.isAudio) {
    groups.push({
      label: t(lang, "presetGroupLabel"),
      options: PRESET_ORDER.filter((id) => id !== "custom").map((id) => ({ value: `preset:${id}`, label: t(lang, `preset_${id}` as const) })),
    });
  }
  const usable = item.isAudio ? customPresets.filter((p) => AUDIO_FORMATS.some((f) => f.id === p.format)) : customPresets;
  if (usable.length) {
    groups.push({ label: t(lang, "myPresetsGroupLabel"), options: usable.map((p) => ({ value: `custom:${p.id}`, label: p.name })) });
  }
  if (!item.isAudio) {
    groups.push({
      label: t(lang, "videoGroupLabel"),
      options: VIDEO_FORMATS.map((f) => ({ value: `format:${f.id}`, label: formatLabel(lang, f.id, f.label) })),
    });
    groups.push({
      label: t(lang, "framesGroupLabel"),
      options: [
        { value: "frames:png", label: t(lang, "framesPng") },
        { value: "frames:jpg", label: t(lang, "framesJpg") },
      ],
    });
  }
  groups.push({ label: t(lang, "audioGroupLabel"), options: AUDIO_FORMATS.map((f) => ({ value: `format:${f.id}`, label: f.label })) });
  return groups;
}

/** Fills a select without innerHTML (user text goes through textContent only). */
export function fillSelect(select: HTMLSelectElement, groups: OptionGroup[] | OptionGroup["options"]): void {
  const doc = select.ownerDocument;
  const option = (o: { value: string; label: string }) => {
    const el = doc.createElement("option");
    el.value = o.value;
    el.textContent = o.label;
    return el;
  };
  select.replaceChildren(
    ...groups.map((g) => {
      if (!("options" in g)) return option(g);
      const og = doc.createElement("optgroup");
      og.label = g.label;
      og.append(...g.options.map(option));
      return og;
    }),
  );
}

export function descriptionFor(lang: Lang, item: Selectable, customPresets: CustomPreset[]): string {
  if (item.kind === "frames") return "";
  if (item.presetId === "custom" && item.customPresetId) {
    const cp = customPresets.find((p) => p.id === item.customPresetId);
    return cp ? `${t(lang, "myPresetsGroupLabel")}: ${cp.name}` : "";
  }
  if (item.presetId && item.presetId !== "custom") return t(lang, `preset_${item.presetId}_desc` as const);
  return "";
}

export const RESOLUTIONS = ["1920x1080", "1280x720", "854x480", "640x360", "320x240", "176x144"];

export function resolutionOptions(lang: Lang): OptionGroup["options"] {
  return [{ value: "source", label: t(lang, "resolutionSource") }, ...RESOLUTIONS.map((r) => ({ value: r, label: r.replace("x", "×") }))];
}
