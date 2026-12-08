// Single access point for the extension APIs. In Firefox only `browser.*`
// returns promises (`chrome.*` uses callbacks there); in Chrome MV3 it's `chrome.*`.

declare const browser: typeof chrome | undefined;

export const ext: typeof chrome =
  typeof browser !== "undefined" && browser?.runtime ? browser : (globalThis as { chrome: typeof chrome }).chrome;

export const IS_FIREFOX: boolean = typeof browser !== "undefined" && !!browser?.runtime;

export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}
