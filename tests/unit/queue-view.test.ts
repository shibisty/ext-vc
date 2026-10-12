// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueueView, type ViewContext } from "../../src/ui/queue-view";
import type { Job } from "../../src/shared/types";
import { job } from "./helpers";

function setupDom() {
  const html = readFileSync(resolve(__dirname, "../../src/panel.html"), "utf8");
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
}

function ctx(over: Partial<ViewContext> = {}): ViewContext {
  return {
    lang: "en",
    customPresets: [],
    update: vi.fn(),
    remove: vi.fn(),
    retry: vi.fn(),
    reorder: vi.fn(),
    downloadResult: vi.fn(async () => {}),
    regenerateThumb: vi.fn(async () => null),
    ...over,
  };
}

let view: QueueView;
let list: HTMLUListElement;
let c: ViewContext;

beforeEach(() => {
  setupDom();
  list = document.getElementById("queueList") as HTMLUListElement;
  c = ctx();
  view = new QueueView(list, document.getElementById("queueItemTemplate") as HTMLTemplateElement, c);
  view.setContext(c);
});

const node = (id: string) => list.querySelector<HTMLLIElement>(`[data-id="${id}"]`)!;

describe("QueueView (keyed render)", () => {
  it("повторный рендер с теми же данными не пересоздаёт карточки", () => {
    const q = [job("a"), job("b")];
    view.render(q);
    const a = node("a");
    view.render(structuredClone(q));
    expect(node("a")).toBe(a);
  });

  it("прогресс соседней задачи не трогает открытый конфигуратор черновика", () => {
    view.render([job("a", "converting"), job("b")]);
    node("b").querySelector<HTMLButtonElement>(".qi-toggle-config")!.click();
    const b = node("b");
    expect(b.querySelector(".qi-config")!.classList.contains("hidden")).toBe(false);

    view.render([job("a", "converting", { progress: 0.3 }), job("b")]);
    expect(node("b")).toBe(b);
    expect(node("a").querySelector<HTMLElement>(".qi-meter-fill")!.style.width).toBe("30%");
  });

  it("изменение самой задачи пересоздаёт карточку, но открытые спойлеры сохраняются", () => {
    view.render([job("a")]);
    node("a").querySelector<HTMLButtonElement>(".qi-toggle-config")!.click();
    const det = node("a").querySelector<HTMLDetailsElement>(".qi-finetune")!;
    det.open = true;
    det.dispatchEvent(new Event("toggle"));
    const before = node("a");
    view.render([job("a", "pending")]);
    expect(node("a")).not.toBe(before);
    expect(node("a").querySelector(".qi-config")!.classList.contains("hidden")).toBe(false);
    expect(node("a").querySelector<HTMLDetailsElement>(".qi-finetune")!.open).toBe(true);
  });

  it("правка в карточке уходит хосту, а эхо с той же правкой не пересоздаёт карточку", () => {
    view.render([job("a")]);
    const a = node("a");
    const crf = a.querySelector<HTMLInputElement>(".qi-crf")!;
    crf.value = "18";
    crf.dispatchEvent(new Event("change"));
    expect(c.update).toHaveBeenCalledWith("a", { custom: { crf: 18 } });
    view.render([job("a", "draft", { custom: { crf: 18 } })]);
    expect(node("a")).toBe(a);
  });

  it("порядок узлов следует очереди, удалённые исчезают", () => {
    view.render([job("a"), job("b"), job("c")]);
    view.render([job("c"), job("a")]);
    expect([...list.children].map((n) => (n as HTMLElement).dataset.id)).toEqual(["c", "a"]);
  });

  it("не-черновик — поля заблокированы; ошибка показывает «Retry»", () => {
    const failed: Job = job("a", "error", { error: "boom" });
    view.render([failed]);
    expect(node("a").querySelector<HTMLSelectElement>(".qi-format-preset")!.disabled).toBe(true);
    expect(node("a").querySelector(".qi-error")!.textContent).toBe("boom");
    node("a").querySelector<HTMLButtonElement>(".qi-retry")!.click();
    expect(c.retry).toHaveBeenCalledWith("a");
  });

  it("разрешение «Исходное» локализовано, аудио не показывает видеополя", () => {
    view.setContext({ ...c, lang: "ru" });
    view.render([job("a", "draft", { isAudio: true, videoWidth: 0, videoHeight: 0 })]);
    const a = node("a");
    expect(a.querySelector(".qi-resolution option")!.textContent).toBe("Исходное");
    expect(a.querySelector(".qi-crf")!.closest("label")!.classList.contains("hidden")).toBe(true);
    expect(a.querySelector(".qi-crop-section")!.classList.contains("hidden")).toBe(true);
  });
});

describe("fillSelect", () => {
  it("имя своего пресета попадает в option как текст, не как HTML", async () => {
    const { fillSelect } = await import("../../src/ui/format-select");
    const sel = document.createElement("select");
    fillSelect(sel, [{ label: "G", options: [{ value: "custom:x", label: "<img src=x onerror=alert(1)>" }] }]);
    expect(sel.querySelector("img")).toBeNull();
    expect(sel.options[0]!.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
