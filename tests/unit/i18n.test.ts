import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  LANGS, RTL_LANGS, detectDefaultLanguage, languageName, loadLang, matchBrowserLang, registerLang, resolveLang, t,
} from "../../src/shared/i18n";
// @ts-expect-error — plain .mjs helper without types
import { checkLocale } from "../../scripts/check-locales.mjs";

const dir = resolve(__dirname, "../../src/locales");
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();

describe("locale files", () => {
  it("exist for every interface language (52) and nothing else", () => {
    expect(files).toEqual([...LANGS].sort());
    expect(LANGS).toHaveLength(52);
  });

  it.each(files.filter((f) => f !== "en"))("%s: same keys, placeholders and plural forms as en", (code) => {
    const dict = JSON.parse(readFileSync(resolve(dir, `${code}.json`), "utf8"));
    expect(checkLocale(code, dict)).toEqual([]);
  });

  it("every key is used and nothing is left in English by mistake in ru/de/ja", () => {
    const en = JSON.parse(readFileSync(resolve(dir, "en.json"), "utf8"));
    for (const code of ["ru", "de", "ja"]) {
      const dict = JSON.parse(readFileSync(resolve(dir, `${code}.json`), "utf8"));
      const same = Object.keys(en).filter(
        (k) => typeof en[k] === "string" && en[k] === dict[k] && /[a-z]{4,}\s+[a-z]{4,}/i.test(en[k]),
      );
      // Brand/tech strings may legitimately stay identical; whole English sentences may not.
      expect(same.filter((k) => !["appTitle", "tagline"].includes(k)), code).toEqual([]);
    }
  });
});

describe("t()", () => {
  it("substitutes params and picks plural forms by language rules", async () => {
    expect(t("en", "framesCount", { n: 1 })).toBe("1 frame");
    expect(t("en", "framesCount", { n: 5 })).toBe("5 frames");
    expect(await loadLang("ru")).toBe("ru");
    expect(t("ru", "framesCount", { n: 22 })).toMatch(/^22 кадра$/);
    expect(t("ru", "framesCount", { n: 25 })).toMatch(/^25 кадров$/);
    expect(t("en", "exitCode", { code: 3 })).toBe("ffmpeg exited with code 3");
  });

  it("falls back to English for missing keys and unloaded languages", () => {
    registerLang("sw", { appTitle: "X" });
    expect(t("sw", "convertAll")).toBe("Convert all");
    expect(t("ko", "pause")).toBe(t("en", "pause")); // not loaded yet
  });

  it("loads any language lazily", async () => {
    for (const code of ["ja", "ar", "zh_TW", "pt_PT"] as const) {
      expect(await loadLang(code)).toBe(code);
      expect(t(code, "convertAll")).not.toBe("Convert all");
    }
  });
});

describe("language matching", () => {
  it.each([
    ["en-US", "en"], ["en-GB", "en"], ["de-AT", "de"], ["fr-CA", "fr"], ["pt-BR", "pt_BR"], ["pt-PT", "pt_PT"],
    ["pt", "pt_BR"], ["es-ES", "es"], ["es", "es"], ["es-MX", "es_419"], ["es-419", "es_419"], ["zh-CN", "zh_CN"],
    ["zh-Hans", "zh_CN"], ["zh-TW", "zh_TW"], ["zh-Hant-HK", "zh_TW"], ["zh-HK", "zh_TW"], ["iw", "he"], ["in-ID", "id"],
    ["tl", "fil"], ["nb-NO", "no"], ["nn", "no"], ["uk_UA", "uk"], ["SR-latn", "sr"],
  ])("%s → %s", (raw, lang) => expect(matchBrowserLang(raw)).toBe(lang));

  it("unknown languages fall through to the next preference, then English", () => {
    expect(matchBrowserLang("xx")).toBeNull();
    expect(detectDefaultLanguage(["eo", "uk-UA", "ru"])).toBe("uk");
    expect(detectDefaultLanguage(["eo"])).toBe("en");
    expect(resolveLang("ja")).toBe("ja");
  });

  it("every language has a native display name; RTL set", () => {
    expect(languageName("de")).toBe("Deutsch");
    expect(languageName("uk")).toBe("Українська");
    for (const l of LANGS) expect(languageName(l)).not.toBe("");
    expect([...RTL_LANGS].sort()).toEqual(["ar", "fa", "he"]);
  });
});
