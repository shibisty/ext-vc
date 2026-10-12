// Экран «Мои пресеты»: список, добавление, правка, удаление.

import type { CustomPreset, OutputFormat } from "../shared/types";
import { AUDIO_FORMATS, VIDEO_FORMATS } from "../shared/presets";
import { t, applyI18n, type Lang } from "../shared/i18n";
import { uuid } from "../shared/format";
import { fillSelect, formatLabel, resolutionOptions } from "./format-select";

export interface PresetsScreenDeps {
  getLang(): Lang;
  getPresets(): CustomPreset[];
  save(presets: CustomPreset[]): Promise<void>;
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Значения формы редактора → параметры пресета (пустое поле = не задано). */
export function paramsFromForm(f: { resolution: string; vbitrate: string; abitrate: string; fps: string; crf: string }) {
  return {
    resolution: f.resolution !== "source" ? f.resolution : undefined,
    videoBitrate: f.vbitrate.trim() || undefined,
    audioBitrate: f.abitrate.trim() || undefined,
    fps: f.fps.trim() ? Number(f.fps) : undefined,
    crf: f.crf.trim() ? Number(f.crf) : undefined,
  };
}

export class PresetsScreen {
  private editingId: string | null = null;
  private readonly list = byId<HTMLUListElement>("presetsList");
  private readonly empty = byId("presetsEmptyHint");
  private readonly editor = byId("presetEditor");
  private readonly name = byId<HTMLInputElement>("presetNameInput");
  private readonly format = byId<HTMLSelectElement>("presetFormatSelect");
  private readonly resolution = byId<HTMLSelectElement>("presetResolutionSelect");
  private readonly vbitrate = byId<HTMLInputElement>("presetVBitrateInput");
  private readonly abitrate = byId<HTMLInputElement>("presetABitrateInput");
  private readonly fps = byId<HTMLInputElement>("presetFpsInput");
  private readonly crf = byId<HTMLInputElement>("presetCrfInput");
  private readonly itemTemplate = byId<HTMLTemplateElement>("presetItemTemplate");

  constructor(private readonly deps: PresetsScreenDeps) {
    byId("presetsAddBtn").addEventListener("click", () => this.openEditor(null));
    byId("presetCancelBtn").addEventListener("click", () => this.editor.classList.add("hidden"));
    byId("presetSaveBtn").addEventListener("click", () => void this.saveEditor());
  }

  show(): void {
    this.editor.classList.add("hidden");
    this.render();
  }

  render(): void {
    const lang = this.deps.getLang();
    const presets = this.deps.getPresets();
    fillSelect(this.format, [
      { label: t(lang, "videoGroupLabel"), options: VIDEO_FORMATS.map((f) => ({ value: f.id, label: formatLabel(lang, f.id, f.label) })) },
      { label: t(lang, "audioGroupLabel"), options: AUDIO_FORMATS.map((f) => ({ value: f.id, label: f.label })) },
    ]);
    const res = this.resolution.value;
    fillSelect(this.resolution, resolutionOptions(lang));
    this.resolution.value = res || "source";

    this.list.replaceChildren();
    this.empty.classList.toggle("hidden", presets.length > 0);
    for (const p of presets) {
      const node = this.itemTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
      node.querySelector(".qi-name")!.textContent = p.name;
      node.querySelector(".qi-meta")!.textContent = p.format.toUpperCase();
      node.querySelector(".preset-edit-btn")!.addEventListener("click", () => this.openEditor(p.id));
      node.querySelector(".preset-delete-btn")!.addEventListener("click", async () => {
        await this.deps.save(this.deps.getPresets().filter((x) => x.id !== p.id));
        this.render();
      });
      applyI18n(lang, node);
      this.list.appendChild(node);
    }
  }

  private openEditor(id: string | null): void {
    this.editingId = id;
    const cp = id ? this.deps.getPresets().find((p) => p.id === id) : undefined;
    this.name.value = cp?.name ?? "";
    this.format.value = cp?.format ?? "mp4";
    this.resolution.value = cp?.params.resolution ?? "source";
    this.vbitrate.value = cp?.params.videoBitrate ?? "";
    this.abitrate.value = cp?.params.audioBitrate ?? "";
    this.fps.value = cp?.params.fps?.toString() ?? "";
    this.crf.value = cp?.params.crf?.toString() ?? "";
    this.editor.classList.remove("hidden");
    this.name.focus();
  }

  private async saveEditor(): Promise<void> {
    const name = this.name.value.trim();
    if (!name) return this.name.focus();
    const params = paramsFromForm({
      resolution: this.resolution.value,
      vbitrate: this.vbitrate.value,
      abitrate: this.abitrate.value,
      fps: this.fps.value,
      crf: this.crf.value,
    });
    const format = this.format.value as OutputFormat;
    const presets = [...this.deps.getPresets()];
    const idx = presets.findIndex((p) => p.id === this.editingId);
    if (idx >= 0) presets[idx] = { ...presets[idx]!, name, format, params };
    else presets.push({ id: uuid(), name, format, params });
    await this.deps.save(presets);
    this.editor.classList.add("hidden");
    this.render();
  }
}
