import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
// @ts-expect-error — plain .mjs helper without types
import { APP_NAME, MAX_DESCRIPTION, checkStoreLocales, storeLocaleCodes } from "../../scripts/store-locales.mjs";
import { LANGS } from "../../src/shared/langs";
import { buildManifest } from "../../src/manifest";

const dir = resolve(__dirname, "../../public/_locales");
const read = (code: string) => JSON.parse(readFileSync(resolve(dir, code, "messages.json"), "utf8"));

describe("store _locales", () => {
  it("has exactly the 54 store locales: 52 interface languages + en_GB, en_US", () => {
    const expected = [...LANGS, "en_GB", "en_US"].sort();
    expect(readdirSync(dir).sort()).toEqual(expected);
    expect(storeLocaleCodes()).toEqual(expected);
    expect(expected).toHaveLength(54);
  });

  it("is in sync with src/locales (run `npm run locales` after editing a storeDescription)", () => {
    expect(checkStoreLocales()).toEqual([]);
  });

  it.each([...LANGS, "en_GB", "en_US"])("%s: name + translated description within the store limit", (code) => {
    const m = read(code);
    expect(m.appName.message).toBe(APP_NAME);
    expect(m.appDesc.message.length).toBeGreaterThan(20);
    expect(m.appDesc.message.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    if (code !== "en" && !code.startsWith("en_")) expect(m.appDesc.message).not.toBe(read("en").appDesc.message);
  });

  it("regional English variants use the English text", () => {
    expect(read("en_GB")).toEqual(read("en"));
    expect(read("en_US")).toEqual(read("en"));
  });

  it("every __MSG_x__ in both manifests exists in the default locale", () => {
    const en = read("en");
    for (const target of ["chrome", "firefox"] as const) {
      const manifest = buildManifest(target, "1.0.0");
      expect(manifest.default_locale).toBe("en");
      const keys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]!);
      expect(keys.length).toBeGreaterThanOrEqual(3);
      for (const k of keys) expect(en[k], `${target}: ${k}`).toBeTruthy();
    }
  });
});
