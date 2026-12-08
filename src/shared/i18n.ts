// Localization for 52 interface languages.
//
// en.json is the reference: it defines the key set and is bundled eagerly. Every other language is a
// JSON file in src/locales/ that Vite splits into its own chunk and loads on demand (loadLang).
// Messages are plain strings with {param} placeholders, or plural objects keyed by the categories
// Intl.PluralRules reports for the language (one / few / many / other …). Their shape is checked by
// scripts/check-locales.mjs and tests/unit/i18n.test.ts.

import en from "../locales/en.json";

import { LANGS, type Lang } from "./langs";

export { LANGS, type Lang };
export type I18nKey = keyof typeof en;
export type Params = Record<string, string | number>;
type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;
type Message = string | PluralForms;
export type Dict = Record<string, Message>;

export const RTL_LANGS: ReadonlySet<Lang> = new Set<Lang>(["ar", "fa", "he"]);

const dicts = new Map<Lang, Dict>([["en", en as Dict]]);
const loaders = import.meta.glob<{ default: Dict }>(["../locales/*.json", "!../locales/en.json"]);

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as readonly string[]).includes(v);
}

/** BCP 47 tag for Intl APIs and the `lang` attribute ("pt_BR" → "pt-BR"). */
export const bcp47 = (lang: Lang) => lang.replace("_", "-");

/** Loads a language's dictionary (cached). Falls back to English if the chunk fails to load. */
export async function loadLang(lang: Lang): Promise<Lang> {
  if (dicts.has(lang)) return lang;
  const load = loaders[`../locales/${lang}.json`];
  if (!load) return "en";
  try {
    dicts.set(lang, (await load()).default);
    return lang;
  } catch {
    return "en";
  }
}

/** Registers a dictionary directly (tests, or an already-imported JSON). */
export function registerLang(lang: Lang, dict: Dict): void {
  dicts.set(lang, dict);
}

function format(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

/**
 * Translates a key. Falls back to English for a language that is not loaded yet or lacks the key.
 * Plural messages pick the form for `params.n`.
 */
export function t(lang: Lang, key: I18nKey, params?: Params): string {
  const msg = dicts.get(lang)?.[key] ?? (en as Dict)[key] ?? key;
  if (typeof msg === "string") return format(msg, params);
  const n = Number(params?.n ?? 0);
  let category: Intl.LDMLPluralRule = "other";
  try {
    category = new Intl.PluralRules(bcp47(lang)).select(n);
  } catch {
    /* unknown locale in this browser — use "other" */
  }
  return format(msg[category] ?? msg.other ?? Object.values(msg)[0] ?? key, params);
}

/**
 * Maps a browser/OS locale ("pt-BR", "zh-Hant-HK", "nb", "iw") to a supported language,
 * or null if there is no reasonable match.
 */
export function matchBrowserLang(raw: string): Lang | null {
  const parts = raw.trim().replace(/_/g, "-").split("-").filter(Boolean);
  if (!parts.length) return null;
  let base = parts[0]!.toLowerCase();
  const rest = parts.slice(1).map((p) => p.toLowerCase());
  const region = rest.find((p) => /^([a-z]{2}|\d{3})$/.test(p));
  const script = rest.find((p) => p.length === 4);
  base = ({ iw: "he", in: "id", tl: "fil", nb: "no", nn: "no" } as Record<string, string>)[base] ?? base;

  if (base === "zh") return script === "hant" || ["tw", "hk", "mo"].includes(region ?? "") ? "zh_TW" : "zh_CN";
  if (base === "pt") return region === "pt" || (region && region !== "br") ? "pt_PT" : "pt_BR";
  if (base === "es") return !region || region === "es" ? "es" : "es_419";
  return isLang(base) ? base : null;
}

/** First supported language from the browser's preference list, English otherwise. */
export function detectDefaultLanguage(languages: readonly string[] = globalThis.navigator?.languages ?? []): Lang {
  for (const raw of languages) {
    const lang = matchBrowserLang(raw);
    if (lang) return lang;
  }
  return "en";
}

/** Settings value ("auto" or a code) → language to use. */
export function resolveLang(setting: string | undefined): Lang {
  return isLang(setting) ? setting : detectDefaultLanguage();
}

/** The language's own name ("Deutsch", "日本語"), for the language picker. */
export function languageName(lang: Lang): string {
  try {
    const name = new Intl.DisplayNames([bcp47(lang)], { type: "language" }).of(bcp47(lang));
    if (name) return name.charAt(0).toLocaleUpperCase(bcp47(lang)) + name.slice(1);
  } catch {
    /* fall through */
  }
  return lang;
}

/** Translates elements with data-i18n / data-i18n-title / data-i18n-aria / data-i18n-placeholder. */
export function applyI18n(lang: Lang, root: ParentNode = document): void {
  if (root === document) {
    document.documentElement.lang = bcp47(lang);
    document.documentElement.dir = RTL_LANGS.has(lang) ? "rtl" : "ltr";
  }
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(lang, el.dataset.i18n as I18nKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const text = t(lang, el.dataset.i18nTitle as I18nKey);
    el.title = text;
    el.setAttribute("aria-label", text);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => {
    el.setAttribute("aria-label", t(lang, el.dataset.i18nAria as I18nKey));
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => {
    el.setAttribute("placeholder", t(lang, el.dataset.i18nPlaceholder as I18nKey));
  });
}
