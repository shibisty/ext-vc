// A short guided tour of the panel: a "hole" with a dark shadow around one part of the screen and a
// card next to it. → / Enter — next, ← — back, Esc — leave; Tab stays inside the card.
// Steps whose element is missing or invisible (e.g. the side-panel button inside the side panel)
// are skipped. When the queue is empty, a sample file card is shown for the queue steps.

import { t, type I18nKey, type Lang } from "../shared/i18n";

export interface TourStep {
  id: string;
  /** CSS selector of the element to highlight. */
  target: string;
  title: I18nKey;
  text: I18nKey;
  /** Runs before the step is shown (e.g. open the file settings). */
  before?: () => void;
}

export interface TourDeps {
  getLang(): Lang;
  /** Prepares the screen (sample card, hidden buttons); returns the cleanup. */
  prepare(): () => void;
  steps(): TourStep[];
}

const PAD = 6;
const GAP = 10;

function visible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

export class Tour {
  private hole: HTMLDivElement | null = null;
  private card: HTMLDivElement | null = null;
  private steps: TourStep[] = [];
  private index = 0;
  private cleanup: (() => void) | null = null;
  private returnFocus: HTMLElement | null = null;
  private readonly onKey = (e: KeyboardEvent) => this.handleKey(e);
  private readonly onResize = () => this.position();

  constructor(private readonly deps: TourDeps) {}

  get active(): boolean {
    return !!this.card;
  }

  start(): void {
    if (this.active) return;
    this.returnFocus = document.activeElement as HTMLElement | null;
    document.body.classList.add("touring");
    this.cleanup = this.deps.prepare();
    // Only steps that can actually be shown, so the counter is honest.
    this.steps = this.deps.steps().filter((s) => {
      s.before?.();
      return visible(document.querySelector(s.target));
    });
    if (!this.steps.length) return this.stop();

    this.hole = document.createElement("div");
    this.hole.className = "tour-hole";
    this.card = document.createElement("div");
    this.card.className = "tour-card";
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-modal", "true");
    this.card.setAttribute("aria-labelledby", "tourTitle");
    this.card.setAttribute("aria-describedby", "tourText");
    document.body.append(this.hole, this.card);
    // Capture phase: the panel's own shortcuts must not react while the tour is open.
    document.addEventListener("keydown", this.onKey, true);
    window.addEventListener("resize", this.onResize);
    this.show(0);
  }

  stop(): void {
    document.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("resize", this.onResize);
    this.hole?.remove();
    this.card?.remove();
    this.hole = this.card = null;
    document.body.classList.remove("touring");
    this.cleanup?.();
    this.cleanup = null;
    this.returnFocus?.focus?.();
  }

  private show(i: number): void {
    if (!this.card) return;
    this.index = Math.max(0, Math.min(this.steps.length - 1, i));
    const step = this.steps[this.index]!;
    step.before?.();
    const lang = this.deps.getLang();
    const last = this.index === this.steps.length - 1;

    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}) =>
      Object.assign(document.createElement(tag), props);
    const close = el("button", { className: "icon-btn tour-close", type: "button", textContent: "×" });
    close.setAttribute("aria-label", t(lang, "tourClose"));
    close.title = t(lang, "tourClose");
    close.addEventListener("click", () => this.stop());
    const back = el("button", { className: "ghost-btn tour-back", type: "button", textContent: t(lang, "tourBack") });
    back.disabled = this.index === 0;
    back.addEventListener("click", () => this.show(this.index - 1));
    const next = el("button", {
      className: "convert-btn tour-next",
      type: "button",
      textContent: t(lang, last ? "tourFinish" : "tourNext"),
    });
    next.addEventListener("click", () => (last ? this.stop() : this.show(this.index + 1)));
    const foot = el("div", { className: "tour-foot" });
    foot.append(
      el("span", { className: "tour-count", textContent: t(lang, "tourStep", { n: this.index + 1, total: this.steps.length }) }),
      back,
      next,
    );
    this.card.replaceChildren(
      close,
      el("h2", { id: "tourTitle", textContent: t(lang, step.title) }),
      el("p", { id: "tourText", textContent: t(lang, step.text) }),
      foot,
    );
    this.card.dataset.step = step.id;
    document.querySelector(step.target)?.scrollIntoView({ block: "nearest" });
    this.position();
    next.focus();
  }

  private position(): void {
    if (!this.card || !this.hole) return;
    const target = document.querySelector(this.steps[this.index]!.target);
    if (!visible(target)) return;
    const r = target.getBoundingClientRect();
    Object.assign(this.hole.style, {
      left: `${r.left - PAD}px`,
      top: `${r.top - PAD}px`,
      width: `${r.width + PAD * 2}px`,
      height: `${r.height + PAD * 2}px`,
    });
    const vw = document.documentElement.clientWidth;
    const vh = Math.max(window.innerHeight, document.documentElement.clientHeight);
    const card = this.card.getBoundingClientRect();
    // Below the element if it fits, otherwise above, otherwise pinned to the bottom of the view.
    let top = r.bottom + PAD + GAP;
    if (top + card.height > vh - 8) top = r.top - PAD - GAP - card.height;
    if (top < 8) top = Math.max(8, vh - card.height - 8);
    const left = Math.min(Math.max(8, r.left + r.width / 2 - card.width / 2), vw - card.width - 8);
    Object.assign(this.card.style, { top: `${top}px`, left: `${left}px` });
  }

  private handleKey(e: KeyboardEvent): void {
    if (!this.card) return;
    const rtl = document.documentElement.dir === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const backward = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === "Escape") {
      e.preventDefault();
      this.stop();
    } else if (e.key === forward || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))) {
      e.preventDefault();
      if (this.index === this.steps.length - 1) this.stop();
      else this.show(this.index + 1);
    } else if (e.key === backward) {
      e.preventDefault();
      this.show(this.index - 1);
    } else if (e.key === "Tab") {
      // Keep the focus inside the card.
      const items = [...this.card.querySelectorAll<HTMLElement>("button:not([disabled])")];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]!.focus();
    } else {
      // Nothing else reaches the page while the tour is open.
      e.stopPropagation();
    }
  }
}
