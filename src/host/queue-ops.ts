// Чистые операции над очередью (без побочных эффектов) — удобно тестировать.

import type { Job, JobConfig, SourceMeta } from "../shared/types";

export function createJob(meta: SourceMeta, config: JobConfig, now: number): Job {
  return {
    ...meta,
    ...config,
    status: "draft",
    progress: 0,
    error: null,
    createdAt: now,
    resultFormat: null,
    resultSizeBytes: null,
    resultMime: null,
    resultFileName: null,
    savedPath: null,
    autoSaved: null,
    framesSaved: null,
  };
}

const EDITABLE_KEYS: (keyof JobConfig)[] = [
  "kind",
  "format",
  "presetId",
  "customPresetId",
  "custom",
  "trim",
  "crop",
  "frameInterval",
  "frameFormat",
  "thumbTime",
  "thumbDataUrl",
];

/** Применяет правку настроек только к черновику и только по разрешённым полям. */
export function applyPatch(job: Job, patch: Partial<JobConfig>): boolean {
  if (job.status !== "draft") return false;
  let changed = false;
  for (const key of EDITABLE_KEYS) {
    if (key in patch) {
      (job as unknown as Record<string, unknown>)[key] = patch[key];
      changed = true;
    }
  }
  return changed;
}

export const isOrderable = (j: Job) => j.status === "draft" || j.status === "pending";

/**
 * Новый порядок для задач, которые ещё не начали конвертироваться. Остальные
 * (converting/done/error) остаются на своих местах; неизвестные id игнорируются,
 * а переставляемые задачи, которых нет в orderedIds, сохраняются в конце слотов.
 */
export function reorder(queue: Job[], orderedIds: string[]): Job[] {
  const orderable = queue.filter(isOrderable);
  const byId = new Map(orderable.map((j) => [j.id, j]));
  const seen = new Set<string>();
  const ordered: Job[] = [];
  for (const id of orderedIds) {
    const j = byId.get(id);
    if (j && !seen.has(id)) {
      ordered.push(j);
      seen.add(id);
    }
  }
  for (const j of orderable) if (!seen.has(j.id)) ordered.push(j);
  let i = 0;
  return queue.map((j) => (isOrderable(j) ? ordered[i++]! : j));
}

export function badgeFor(queue: Job[]): { text: string; color: string } {
  const current = queue.find((j) => j.status === "converting");
  if (current) return { text: String(Math.round((current.progress || 0) * 100)), color: "#f5a623" };
  const pending = queue.filter((j) => j.status === "pending").length;
  if (pending) return { text: String(pending), color: "#8a8f98" };
  return { text: "", color: "#000000" };
}

/**
 * Восстановление после перезапуска браузера: прерванная задача снова встаёт
 * в очередь, а сама очередь — на паузу (пользователь сам решает, продолжать ли).
 */
export function restoreQueue(jobs: Job[], order: string[] | undefined): { queue: Job[]; paused: boolean } {
  const pos = new Map((order ?? []).map((id, i) => [id, i]));
  const queue = [...jobs].sort(
    (a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity) || a.createdAt - b.createdAt,
  );
  for (const j of queue) {
    if (j.status === "converting") {
      j.status = "pending";
      j.progress = 0;
    }
  }
  return { queue, paused: queue.some((j) => j.status === "pending") };
}

export function overallProgress(queue: Job[]): number | null {
  const relevant = queue.filter((j) => j.status !== "draft");
  if (!relevant.length) return null;
  const sum = relevant.reduce((acc, j) => acc + (j.status === "done" || j.status === "error" ? 1 : j.progress || 0), 0);
  return sum / relevant.length;
}
