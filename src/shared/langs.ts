// Interface language codes. Kept free of Vite-specific APIs so vite.config.ts can import it too.

/** Interface languages; the same codes are used for the store's _locales folders. */
export const LANGS = [
  "en", "ar", "am", "bg", "bn", "ca", "cs", "da", "de", "el", "es", "es_419", "et", "fa", "fi", "fil",
  "fr", "gu", "he", "hi", "hr", "hu", "id", "it", "ja", "kn", "ko", "lt", "lv", "ml", "mr", "ms", "nl",
  "no", "pl", "pt_BR", "pt_PT", "ro", "ru", "sk", "sl", "sr", "sv", "sw", "ta", "te", "th", "tr", "uk",
  "vi", "zh_CN", "zh_TW",
] as const;

export type Lang = (typeof LANGS)[number];
