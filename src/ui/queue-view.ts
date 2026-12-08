// Queue list with keyed rendering: a card is rebuilt only when that particular
// job's data has changed. Previously any broadcast update (a neighbouring file's
// progress, a new file being added) redrew the whole list — open disclosures
// collapsed, and focus and slider positions were lost.

import type { Crop, CustomParams, CustomPreset, Job, JobConfig } from "../shared/types";
import { applyI18n, t, type Lang } from "../shared/i18n";
import { humanSize, humanTime } from "../shared/format";
import { descriptionFor, fillSelect, formatOptions, patchForSelection, resolutionOptions, selectionValue } from "./format-select";
import { wireCropBox } from "./crop-box";

export interface ViewContext {
  lang: Lang;
  customPresets: CustomPreset[];
  update(id: string, patch: Partial<JobConfig>): void;
  remove(id: string): void;
  retry(id: string): void;
  reorder(orderedIds: string[]): void;
  downloadResult(job: Job): Promise<void>;
  regenerateThumb(job: Job, atSeconds: number): Promise<string | null>;
}

interface UiState {
  configOpen: boolean;
  trimCropOpen: boolean;
  finetuneOpen: boolean;
}

interface Entry {
  job: Job;
  sig: string;
  el: HTMLLIElement;
  cleanup: () => void;
}

const signature = (job: Job, ctxSig: string) => ctxSig + JSON.stringify({ ...job, progress: 0 });

export class QueueView {
  private entries = new Map<string, Entry>();
  private ui = new Map<string, UiState>();
  private ctxSig = "";
  private draggedId: string | null = null;
  /** Card whose ⋮⋮ handle gets the focus back after a keyboard reorder re-renders the list. */
  private refocusId: string | null = null;

  constructor(
    private readonly list: HTMLUListElement,
    private readonly template: HTMLTemplateElement,
    private ctx: ViewContext,
  ) {
    this.wireDragAndDrop();
  }

  setContext(ctx: ViewContext): void {
    this.ctx = ctx;
    this.ctxSig = ctx.lang + JSON.stringify(ctx.customPresets);
  }

  render(queue: Job[]): void {
    const alive = new Set(queue.map((j) => j.id));
    for (const [id, entry] of this.entries) {
      if (!alive.has(id)) {
        entry.cleanup();
        entry.el.remove();
        this.entries.delete(id);
        this.ui.delete(id);
      }
    }
    queue.forEach((job, index) => {
      const sig = signature(job, this.ctxSig);
      let entry = this.entries.get(job.id);
      if (!entry || entry.sig !== sig) {
        const fresh = this.build(structuredClone(job));
        if (entry) {
          entry.cleanup();
          entry.el.replaceWith(fresh.el);
        }
        entry = { ...fresh, sig };
        this.entries.set(job.id, entry);
      } else {
        entry.job.progress = job.progress;
      }
      this.setMeter(entry.el, job.progress);
      // Move the node only if it is out of place: moving it drops focus.
      const at = this.list.children[index];
      if (at !== entry.el) this.list.insertBefore(entry.el, at ?? null);
    });
    if (this.refocusId) {
      this.entries.get(this.refocusId)?.el.querySelector<HTMLElement>(".qi-drag")?.focus();
      this.refocusId = null;
    }
  }

  /** A detached sample card (used by the tour when the queue is empty). Its controls do nothing. */
  renderSample(job: Job): HTMLLIElement {
    const real = this.ctx;
    const noop = () => {};
    this.ctx = { ...real, update: noop, remove: noop, retry: noop, reorder: noop };
    try {
      const { el } = this.build(structuredClone(job));
      this.ui.delete(job.id);
      el.classList.add("sample");
      el.setAttribute("aria-hidden", "true");
      el.querySelectorAll<HTMLElement>("button, input, select, a, [tabindex]").forEach((c) => (c.tabIndex = -1));
      return el;
    } finally {
      this.ctx = real;
    }
  }

  setProgress(id: string, progress: number): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.job.progress = progress;
    this.setMeter(entry.el, progress);
  }

  private setMeter(el: HTMLElement, progress: number): void {
    const pct = Math.round((progress || 0) * 100);
    el.querySelector<HTMLElement>(".qi-meter-fill")!.style.width = `${pct}%`;
    el.querySelector(".qi-meter")!.setAttribute("aria-valuenow", String(pct));
  }

  private uiState(id: string): UiState {
    let s = this.ui.get(id);
    if (!s) {
      s = { configOpen: false, trimCropOpen: false, finetuneOpen: false };
      this.ui.set(id, s);
    }
    return s;
  }

  /** Edit made in this panel: apply it locally and update the signature so the host's echo doesn't rebuild the card. */
  private commit(job: Job, patch: Partial<JobConfig>): void {
    Object.assign(job, patch);
    const entry = this.entries.get(job.id);
    if (entry) entry.sig = signature(job, this.ctxSig);
    this.ctx.update(job.id, patch);
  }

  private build(job: Job): Omit<Entry, "sig"> {
    const { lang } = this.ctx;
    const el = this.template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
    const cleanups: (() => void)[] = [];
    const ui = this.uiState(job.id);
    const editable = job.status === "draft";
    el.dataset.id = job.id;
    el.dataset.status = job.status;

    $(".qi-name").textContent = job.name;
    $(".qi-name").title = job.name;
    const metaParts = [humanSize(job.sizeBytes)];
    if (job.duration) metaParts.push(humanTime(job.duration));
    if (job.status === "done" && job.resultSizeBytes) metaParts.push(`→ ${humanSize(job.resultSizeBytes)}`);
    $(".qi-meta").textContent = metaParts.join(" · ");

    const statusEl = $(".qi-status");
    const statusKey = { pending: "statusPending", converting: "statusConverting", done: "statusDone", error: "statusError" } as const;
    statusEl.textContent = job.status === "draft" ? "—" : t(lang, statusKey[job.status]);
    statusEl.className = "qi-status" + (job.status !== "draft" ? ` status-${job.status}` : "");

    const canDrag = job.status === "draft" || job.status === "pending";
    const dragEl = $(".qi-drag");
    dragEl.classList.toggle("disabled", !canDrag);
    if (canDrag) {
      // Enable draggable only while the ⋮⋮ handle is grabbed — otherwise the browser
      // treats dragging the trim sliders as dragging the card.
      dragEl.addEventListener("pointerdown", () => (el.draggable = true));
      el.addEventListener("pointerup", () => (el.draggable = false));
      // Keyboard alternative to drag and drop: Alt + ↑ / Alt + ↓ anywhere on the card.
      el.addEventListener("keydown", (e) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        this.moveByKeyboard(job.id, e.key === "ArrowUp" ? -1 : 1);
      });
    } else {
      (dragEl as HTMLButtonElement).disabled = true;
    }
    el.querySelector(".qi-meter")!.setAttribute("aria-label", job.name);

    // ---------- result / error ----------
    if (job.status === "done") {
      $(".qi-result").classList.remove("hidden");
      const note =
        job.kind === "frames" && job.framesSaved
          ? `${t(lang, "framesCount", { n: job.framesSaved })}${job.savedPath ? " · " + t(lang, "autoSavedTo", { path: `Downloads/${job.savedPath}` }) : ""}`
          : job.savedPath
            ? t(lang, "autoSavedTo", { path: `Downloads/${job.savedPath}` })
            : "";
      $(".qi-saved-note").textContent = note;
      $(".qi-download").addEventListener("click", (e) => {
        e.preventDefault();
        void this.ctx.downloadResult(job);
      });
    }
    if (job.status === "error") {
      const err = $(".qi-error");
      err.classList.remove("hidden");
      err.textContent = job.error || "?";
      const retry = document.createElement("button");
      retry.className = "ghost-btn small qi-retry";
      retry.textContent = t(lang, "retry");
      retry.addEventListener("click", () => this.ctx.retry(job.id));
      err.after(retry);
    }
    $(".qi-remove").addEventListener("click", () => this.ctx.remove(job.id));

    // ---------- configurator ----------
    const config = $(".qi-config");
    config.classList.toggle("hidden", !ui.configOpen);
    $(".qi-toggle-config").addEventListener("click", () => {
      ui.configOpen = !ui.configOpen;
      config.classList.toggle("hidden", !ui.configOpen);
    });

    const select = $<HTMLSelectElement>(".qi-format-preset");
    fillSelect(select, formatOptions(lang, job, this.ctx.customPresets));
    select.value = selectionValue(job);
    $(".qi-preset-desc").textContent = descriptionFor(lang, job, this.ctx.customPresets);

    const isFrames = job.kind === "frames";
    const dur = Math.floor(job.duration || 0);
    $(".qi-frames-config").classList.toggle("hidden", !isFrames);
    const frameInterval = $<HTMLInputElement>(".qi-frame-interval");
    frameInterval.value = String(job.frameInterval || 2);

    const trimCrop = $<HTMLDetailsElement>(".qi-trim-crop");
    trimCrop.classList.toggle("hidden", isFrames || (!dur && job.isAudio));
    trimCrop.open = ui.trimCropOpen;
    trimCrop.addEventListener("toggle", () => (ui.trimCropOpen = trimCrop.open));
    const finetune = $<HTMLDetailsElement>(".qi-finetune");
    finetune.classList.toggle("hidden", isFrames);
    finetune.open = ui.finetuneOpen;
    finetune.addEventListener("toggle", () => (ui.finetuneOpen = finetune.open));

    // Advanced settings
    const resolution = $<HTMLSelectElement>(".qi-resolution");
    fillSelect(resolution, resolutionOptions(lang));
    resolution.value = job.custom?.resolution || "source";
    if (job.isAudio) resolution.closest("label")!.classList.add("hidden");
    const fields: [string, keyof CustomParams, "text" | "number"][] = [
      [".qi-vbitrate", "videoBitrate", "text"],
      [".qi-abitrate", "audioBitrate", "text"],
      [".qi-fps", "fps", "number"],
      [".qi-crf", "crf", "number"],
    ];
    for (const [sel, key, type] of fields) {
      const input = $<HTMLInputElement>(sel);
      const v = job.custom?.[key];
      input.value = v === undefined || v === null ? "" : String(v);
      if (job.isAudio && key !== "audioBitrate") input.closest("label")!.classList.add("hidden");
      if (editable) {
        input.addEventListener("change", () => {
          const raw = input.value.trim();
          const value = raw === "" ? undefined : type === "number" ? Number(raw) : raw;
          this.commit(job, { custom: { ...job.custom, [key]: value } });
        });
      }
    }
    if (editable) {
      resolution.addEventListener("change", () => this.commit(job, { custom: { ...job.custom, resolution: resolution.value } }));
      frameInterval.addEventListener("change", () =>
        this.commit(job, { frameInterval: Math.max(0.2, Number(frameInterval.value) || 2) }),
      );
      select.addEventListener("change", () => {
        // Changing the format changes which sections are visible — simpler to rebuild the card.
        const patch = patchForSelection(select.value, job, this.ctx.customPresets);
        Object.assign(job, patch);
        this.ctx.update(job.id, patch);
      });
    }

    // Trim
    const from = $<HTMLInputElement>(".qi-trim-from");
    const to = $<HTMLInputElement>(".qi-trim-to");
    const fromLabel = $(".qi-trim-from-label");
    const toLabel = $(".qi-trim-to-label");
    const fill = $(".dual-range-fill");
    $(".qi-trim-row").classList.toggle("hidden", !dur || isFrames);
    from.max = to.max = String(dur);
    from.value = String(job.trim?.start ?? 0);
    to.value = String(job.trim?.end || dur);
    const paintTrim = () => {
      fromLabel.textContent = humanTime(from.value);
      toLabel.textContent = humanTime(to.value);
      if (!dur) return;
      const a = (Number(from.value) / dur) * 100;
      const b = (Number(to.value) / dur) * 100;
      fill.style.left = `${a}%`;
      fill.style.width = `${Math.max(0, b - a)}%`;
    };
    paintTrim();
    if (editable) {
      from.addEventListener("input", () => {
        if (Number(from.value) >= Number(to.value)) from.value = String(Math.max(0, Number(to.value) - 1));
        paintTrim();
      });
      to.addEventListener("input", () => {
        if (Number(to.value) <= Number(from.value)) to.value = String(Math.min(dur, Number(from.value) + 1));
        paintTrim();
      });
      const commitTrim = () => this.commit(job, { trim: { start: Number(from.value), end: Number(to.value) } });
      from.addEventListener("change", commitTrim);
      to.addEventListener("change", commitTrim);
    }

    // Crop
    const cropSection = $(".qi-crop-section");
    const hasVideo = !job.isAudio && !!job.videoWidth && !!job.videoHeight;
    cropSection.classList.toggle("hidden", !hasVideo || isFrames);
    const thumb = $<HTMLImageElement>(".qi-crop-thumb");
    if (job.thumbDataUrl) thumb.src = job.thumbDataUrl;
    const cropTime = $<HTMLInputElement>(".qi-crop-time");
    const cropTimeLabel = $(".qi-crop-time-label");
    cropTime.max = String(dur);
    cropTime.value = String(job.thumbTime || 0);
    cropTimeLabel.textContent = humanTime(cropTime.value);
    let crop: Crop | null = job.crop ?? (hasVideo ? { x: 0, y: 0, w: job.videoWidth, h: job.videoHeight } : null);
    if (hasVideo && job.thumbDataUrl) {
      cleanups.push(
        wireCropBox({
          img: thumb,
          box: $(".qi-crop-box"),
          width: job.videoWidth,
          height: job.videoHeight,
          getCrop: () => crop,
          readOnly: !editable,
          onChange: (c) => (crop = c),
          onCommit: (c) => this.commit(job, { crop: c }),
        }),
      );
    }
    if (editable) {
      $(".qi-crop-reset").addEventListener("click", () => {
        crop = { x: 0, y: 0, w: job.videoWidth, h: job.videoHeight };
        this.commit(job, { crop });
        thumb.dispatchEvent(new Event("load"));
      });
      cropTime.addEventListener("input", () => (cropTimeLabel.textContent = humanTime(cropTime.value)));
      cropTime.addEventListener("change", async () => {
        const at = Number(cropTime.value);
        const dataUrl = await this.ctx.regenerateThumb(job, at);
        if (dataUrl) {
          thumb.src = dataUrl;
          this.commit(job, { thumbTime: at, thumbDataUrl: dataUrl });
        }
      });
    } else {
      el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(".qi-config input, .qi-config select, .qi-config button").forEach(
        (c) => (c.disabled = true),
      );
    }

    applyI18n(lang, el);
    return { job, el, cleanup: () => cleanups.forEach((c) => c()) };
  }

  private moveByKeyboard(id: string, delta: number): void {
    const ids = this.orderableIds();
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    this.refocusId = id;
    this.ctx.reorder(ids);
  }

  private orderableIds(): string[] {
    return [...this.list.children]
      .map((n) => (n as HTMLElement).dataset.id!)
      .filter((id) => {
        const s = this.entries.get(id)?.job.status;
        return s === "draft" || s === "pending";
      });
  }

  /** Drag-to-reorder — delegated on the whole list, set up once. */
  private wireDragAndDrop(): void {
    const itemOf = (e: Event) => (e.target as HTMLElement).closest<HTMLLIElement>(".queue-item");
    const orderable = (id: string | undefined) => {
      const s = id ? this.entries.get(id)?.job.status : undefined;
      return s === "draft" || s === "pending";
    };
    this.list.addEventListener("dragstart", (e) => {
      const li = itemOf(e);
      if (!li?.draggable) return e.preventDefault();
      this.draggedId = li.dataset.id ?? null;
      li.classList.add("dragging");
      e.dataTransfer!.effectAllowed = "move";
    });
    this.list.addEventListener("dragend", (e) => {
      const li = itemOf(e);
      li?.classList.remove("dragging");
      if (li) li.draggable = false;
      this.draggedId = null;
    });
    this.list.addEventListener("dragover", (e) => {
      const li = itemOf(e);
      if (!li || !this.draggedId || li.dataset.id === this.draggedId || !orderable(li.dataset.id)) return;
      e.preventDefault();
      li.classList.add("drag-over");
    });
    this.list.addEventListener("dragleave", (e) => itemOf(e)?.classList.remove("drag-over"));
    this.list.addEventListener("drop", (e) => {
      const li = itemOf(e);
      li?.classList.remove("drag-over");
      const target = li?.dataset.id;
      if (!li || !target || !this.draggedId || target === this.draggedId || !orderable(target)) return;
      e.preventDefault();
      const ids = [...this.list.children]
        .map((n) => (n as HTMLElement).dataset.id!)
        .filter((id) => orderable(id));
      const fromIdx = ids.indexOf(this.draggedId);
      const toIdx = ids.indexOf(target);
      if (fromIdx < 0 || toIdx < 0) return;
      ids.splice(toIdx, 0, ...ids.splice(fromIdx, 1));
      this.ctx.reorder(ids);
      this.draggedId = null;
    });
  }
}
