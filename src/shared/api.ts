// Единая точка доступа к API расширений. В Firefox промисы возвращает
// только `browser.*` (у `chrome.*` там колбэки), в Chrome MV3 — `chrome.*`.

declare const browser: typeof chrome | undefined;

export const ext: typeof chrome =
  typeof browser !== "undefined" && browser?.runtime ? browser : (globalThis as { chrome: typeof chrome }).chrome;

export const IS_FIREFOX: boolean = typeof browser !== "undefined" && !!browser?.runtime;

export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}
