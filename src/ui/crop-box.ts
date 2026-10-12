// Перетаскиваемая рамка кропа поверх превью-кадра. Координаты — в пикселях
// исходного видео. Возвращает функцию очистки (ResizeObserver и слушатели),
// которую QueueView вызывает при удалении карточки — раньше слушатели
// resize копились на window при каждой перерисовке.

import type { Crop } from "../shared/types";

const MIN = 20;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export type DragMode = "move" | "nw" | "ne" | "sw" | "se";

/** Чистая геометрия перетаскивания (покрыта тестами). */
export function dragCrop(start: Crop, mode: DragMode, dx: number, dy: number, W: number, H: number): Crop {
  let { x, y, w, h } = start;
  if (mode === "move") {
    x = clamp(start.x + dx, 0, W - w);
    y = clamp(start.y + dy, 0, H - h);
  } else {
    if (mode.includes("e")) w = clamp(start.w + dx, MIN, W - start.x);
    if (mode.includes("s")) h = clamp(start.h + dy, MIN, H - start.y);
    if (mode.includes("w")) {
      const nx = clamp(start.x + dx, 0, start.x + start.w - MIN);
      w = start.w + (start.x - nx);
      x = nx;
    }
    if (mode.includes("n")) {
      const ny = clamp(start.y + dy, 0, start.y + start.h - MIN);
      h = start.h + (start.y - ny);
      y = ny;
    }
  }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export interface CropBoxOptions {
  img: HTMLImageElement;
  box: HTMLElement;
  width: number;
  height: number;
  getCrop: () => Crop | null;
  readOnly: boolean;
  onChange?: (crop: Crop) => void;
  onCommit?: (crop: Crop) => void;
}

export function wireCropBox(o: CropBoxOptions): () => void {
  const draw = () => {
    const crop = o.getCrop();
    const rect = o.img.getBoundingClientRect();
    if (!crop || !rect.width || !o.width || !o.height) return;
    const sx = rect.width / o.width;
    const sy = rect.height / o.height;
    Object.assign(o.box.style, {
      left: `${crop.x * sx}px`,
      top: `${crop.y * sy}px`,
      width: `${crop.w * sx}px`,
      height: `${crop.h * sy}px`,
    });
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => draw()) : null;
  ro?.observe(o.img);
  o.img.addEventListener("load", draw);
  draw();

  const cleanups: (() => void)[] = [() => ro?.disconnect(), () => o.img.removeEventListener("load", draw)];

  if (!o.readOnly) {
    const startDrag = (e: PointerEvent, mode: DragMode) => {
      const start = o.getCrop();
      if (!start) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = o.img.getBoundingClientRect();
      const kx = o.width / rect.width;
      const ky = o.height / rect.height;
      let last = start;
      const onMove = (ev: PointerEvent) => {
        last = dragCrop(start, mode, (ev.clientX - e.clientX) * kx, (ev.clientY - e.clientY) * ky, o.width, o.height);
        o.onChange?.(last);
        draw();
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        o.onCommit?.(last);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };
    const onBoxDown = (e: PointerEvent) => {
      const handle = (e.target as HTMLElement).closest<HTMLElement>(".handle");
      const mode = (handle?.dataset.mode as DragMode | undefined) ?? "move";
      startDrag(e, mode);
    };
    o.box.addEventListener("pointerdown", onBoxDown);
    cleanups.push(() => o.box.removeEventListener("pointerdown", onBoxDown));
  }

  return () => cleanups.forEach((c) => c());
}
