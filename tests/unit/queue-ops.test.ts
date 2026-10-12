import { describe, expect, it } from "vitest";
import { applyPatch, badgeFor, overallProgress, reorder, restoreQueue } from "../../src/host/queue-ops";
import { job } from "./helpers";

describe("queue-ops", () => {
  it("reorder переставляет только draft/pending, остальные на месте", () => {
    const q = [job("a", "done"), job("b", "draft"), job("c", "converting"), job("d", "pending"), job("e", "draft")];
    const r = reorder(q, ["e", "b", "d"]).map((j) => j.id);
    expect(r).toEqual(["a", "e", "c", "b", "d"]);
  });

  it("reorder устойчив к неизвестным id и пропускам", () => {
    const q = [job("a"), job("b"), job("c")];
    expect(reorder(q, ["zzz", "c"]).map((j) => j.id)).toEqual(["c", "a", "b"]);
    expect(reorder(q, ["c", "c", "a"]).map((j) => j.id)).toEqual(["c", "a", "b"]);
  });

  it("applyPatch меняет только черновик и только разрешённые поля", () => {
    const d = job("a");
    expect(applyPatch(d, { format: "webm", status: "done" } as never)).toBe(true);
    expect(d.format).toBe("webm");
    expect(d.status).toBe("draft");
    const p = job("b", "pending");
    expect(applyPatch(p, { format: "webm" })).toBe(false);
    expect(p.format).toBe("mp4");
  });

  it("бейдж: процент текущей, иначе число ожидающих", () => {
    expect(badgeFor([job("a", "converting", { progress: 0.42 }), job("b", "pending")]).text).toBe("42");
    expect(badgeFor([job("a", "pending"), job("b", "pending"), job("c", "draft")]).text).toBe("2");
    expect(badgeFor([job("a", "done")]).text).toBe("");
  });

  it("восстановление: прерванная задача снова в очереди, очередь на паузе, порядок сохранён", () => {
    const { queue, paused } = restoreQueue([job("b", "done"), job("a", "converting", { progress: 0.7 })], ["a", "b"]);
    expect(queue.map((j) => j.id)).toEqual(["a", "b"]);
    expect(queue[0]!.status).toBe("pending");
    expect(queue[0]!.progress).toBe(0);
    expect(paused).toBe(true);
    expect(restoreQueue([job("x", "done")], undefined).paused).toBe(false);
  });

  it("общий прогресс не учитывает черновики", () => {
    expect(overallProgress([job("a")])).toBeNull();
    expect(overallProgress([job("a", "done"), job("b", "converting", { progress: 0.5 }), job("c")])).toBe(0.75);
  });
});
