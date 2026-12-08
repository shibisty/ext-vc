// The accessibility dialog. In welcome mode (first start after installation) it also offers the
// interface language and theme, and its buttons become "Skip the tour" / "Take a quick tour".
// Every change applies immediately.

import { applyA11y, defaultA11y, loadA11y, saveA11y, setOnboarded, type A11ySettings } from "./a11y";
import { t, type Lang } from "../shared/i18n";

export interface A11yDialogDeps {
  getLang(): Lang;
  /** Fills a language <select> (used for the welcome copy of the picker). */
  fillLanguages(select: HTMLSelectElement): void;
  getLanguageSetting(): string;
  setLanguage(value: string): Promise<void>;
  getTheme(): string;
  setTheme(value: string): Promise<void>;
  startTour(): void;
}

const CHECKS: [string, keyof A11ySettings][] = [
  ["a11yContrast", "highContrast"],
  ["a11yReadableFont", "readableFont"],
  ["a11yReduceMotion", "reduceMotion"],
  ["a11yFocusRing", "focusRing"],
  ["a11yAnnounce", "announce"],
];

export class A11yDialog {
  private readonly dlg = document.getElementById("dlgA11y") as HTMLDialogElement;
  private readonly size = document.getElementById("a11yTextSize") as HTMLInputElement;
  private readonly sizeOut = document.getElementById("a11yTextSizeOut") as HTMLOutputElement;
  private readonly lang = document.getElementById("welcomeLanguage") as HTMLSelectElement;
  private readonly theme = document.getElementById("welcomeTheme") as HTMLSelectElement;
  private readonly tourBtn = document.getElementById("a11yTourBtn") as HTMLButtonElement;
  private readonly doneBtn = document.getElementById("a11yDoneBtn") as HTMLButtonElement;
  private settings: A11ySettings = loadA11y();
  private welcome = false;
  private returnFocus: HTMLElement | null = null;

  constructor(private readonly deps: A11yDialogDeps) {
    this.size.addEventListener("input", () => this.update({ textSize: Number(this.size.value) }));
    for (const [id, key] of CHECKS) {
      const box = document.getElementById(id) as HTMLInputElement;
      box.addEventListener("change", () => this.update({ [key]: box.checked }));
    }
    document.getElementById("a11yResetBtn")!.addEventListener("click", () => {
      this.settings = defaultA11y();
      this.commit();
    });
    this.lang.addEventListener("change", async () => {
      await this.deps.setLanguage(this.lang.value);
      this.relabel();
    });
    this.theme.addEventListener("change", () => void this.deps.setTheme(this.theme.value));
    this.tourBtn.addEventListener("click", () => {
      this.close();
      this.deps.startTour();
    });
    this.doneBtn.addEventListener("click", () => this.close());
    this.dlg.addEventListener("close", () => {
      document.body.classList.remove("dialog-open");
      if (this.welcome) setOnboarded();
      this.returnFocus?.focus();
    });
  }

  get isOpen(): boolean {
    return this.dlg.open;
  }

  open(welcome = false): void {
    this.welcome = welcome;
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.settings = loadA11y();
    this.dlg.classList.toggle("welcome", welcome);
    if (welcome) {
      this.deps.fillLanguages(this.lang);
      this.lang.value = this.deps.getLanguageSetting();
      this.theme.value = this.deps.getTheme();
    }
    this.sync();
    this.relabel();
    document.body.classList.add("dialog-open");
    this.dlg.showModal();
    (welcome ? this.lang : this.size).focus();
  }

  close(): void {
    if (this.dlg.open) this.dlg.close();
  }

  /** Re-translates the texts that depend on the mode (after a language change, too). */
  relabel(): void {
    const lang = this.deps.getLang();
    const title = this.dlg.querySelector("#dlgA11yTitle")!;
    const intro = this.dlg.querySelector("#dlgA11yIntro")!;
    title.textContent = t(lang, this.welcome ? "welcomeTitle" : "a11yTitle");
    intro.textContent = t(lang, this.welcome ? "welcomeText" : "a11yIntro");
    this.tourBtn.textContent = t(lang, this.welcome ? "welcomeTour" : "tourButton");
    this.doneBtn.textContent = t(lang, this.welcome ? "welcomeSkip" : "a11yDone");
    // In welcome mode the tour is the suggested action.
    this.tourBtn.className = this.welcome ? "convert-btn" : "ghost-btn";
    this.doneBtn.className = this.welcome ? "ghost-btn" : "convert-btn";
    if (this.welcome) this.dlg.querySelector(".dialog-actions")!.prepend(this.doneBtn);
    else this.dlg.querySelector(".dialog-actions")!.append(this.doneBtn);
  }

  private update(patch: Partial<A11ySettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.commit();
  }

  private commit(): void {
    saveA11y(this.settings);
    applyA11y(this.settings);
    this.sync();
  }

  private sync(): void {
    this.size.value = String(this.settings.textSize);
    this.sizeOut.value = `${Math.round(this.settings.textSize * 100)}%`;
    for (const [id, key] of CHECKS) (document.getElementById(id) as HTMLInputElement).checked = !!this.settings[key];
  }
}
