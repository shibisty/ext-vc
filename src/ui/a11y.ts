// Accessibility settings. Stored in localStorage (synchronous, so they are applied before the first
// paint and the popup never flashes the default look). The popup, the side panel and the welcome
// tab share the extension origin, so they share these settings.

export interface A11ySettings {
  /** Text scale, 1–1.75 → CSS variable --fs. */
  textSize: number;
  highContrast: boolean;
  readableFont: boolean;
  reduceMotion: boolean;
  focusRing: boolean;
  /** Speak "file X finished / failed" through an aria-live region. */
  announce: boolean;
}

export const A11Y_KEY = "vc.a11y";
export const ONBOARDED_KEY = "vc.onboarded";
export const TEXT_SIZE_MIN = 1;
export const TEXT_SIZE_MAX = 1.75;

const media = (q: string) => globalThis.matchMedia?.(q).matches ?? false;

/** Defaults follow the operating system: reduced motion and increased contrast / forced colors. */
export function defaultA11y(): A11ySettings {
  return {
    textSize: 1,
    highContrast: media("(prefers-contrast: more)") || media("(forced-colors: active)"),
    readableFont: false,
    reduceMotion: media("(prefers-reduced-motion: reduce)"),
    focusRing: false,
    announce: true,
  };
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // blocked storage — settings just aren't remembered
  }
}

export function normalizeA11y(raw: unknown): A11ySettings {
  const d = defaultA11y();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<Record<keyof A11ySettings, unknown>>;
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const size = Number(r.textSize);
  return {
    textSize: Number.isFinite(size) ? Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(size * 20) / 20)) : d.textSize,
    highContrast: bool(r.highContrast, d.highContrast),
    readableFont: bool(r.readableFont, d.readableFont),
    reduceMotion: bool(r.reduceMotion, d.reduceMotion),
    focusRing: bool(r.focusRing, d.focusRing),
    announce: bool(r.announce, d.announce),
  };
}

export function loadA11y(): A11ySettings {
  try {
    return normalizeA11y(JSON.parse(storage()?.getItem(A11Y_KEY) ?? "null"));
  } catch {
    return defaultA11y();
  }
}

export function saveA11y(s: A11ySettings): void {
  try {
    storage()?.setItem(A11Y_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Puts the settings on <html>: --fs and the classes hc / rf / rm / fr used by panel.css. */
export function applyA11y(s: A11ySettings, root: HTMLElement = document.documentElement): void {
  root.style.setProperty("--fs", String(s.textSize));
  root.classList.toggle("hc", s.highContrast);
  root.classList.toggle("rf", s.readableFont);
  root.classList.toggle("rm", s.reduceMotion);
  root.classList.toggle("fr", s.focusRing);
}

export function isOnboarded(): boolean {
  try {
    return storage()?.getItem(ONBOARDED_KEY) === "1";
  } catch {
    return true;
  }
}

export function setOnboarded(): void {
  try {
    storage()?.setItem(ONBOARDED_KEY, "1");
  } catch {
    /* ignore */
  }
}

let liveRegion: HTMLElement | null = null;

/** Says `text` to screen readers (polite) if announcements are on. */
export function announce(text: string, settings: A11ySettings = loadA11y()): void {
  if (!settings.announce) return;
  if (!liveRegion) {
    liveRegion = document.getElementById("srLive");
    if (!liveRegion) return;
  }
  // Clearing first makes repeated identical messages be read again.
  liveRegion.textContent = "";
  setTimeout(() => {
    if (liveRegion) liveRegion.textContent = text;
  }, 50);
}
