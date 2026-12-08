// Validates src/locales/*.json against the English reference (en.json):
// same keys, same {placeholders}, plural objects with exactly the categories
// Intl.PluralRules reports for the language, store description ≤ 132 chars.
// Usage: node scripts/check-locales.mjs [code ...]   (no args = all files)
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../src/locales");
const en = JSON.parse(readFileSync(resolve(dir, "en.json"), "utf8"));
const params = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const enParams = (v) => params(typeof v === "string" ? v : v.other);

export function checkLocale(code, dict) {
  const errors = [];
  const locale = code.replace("_", "-");
  const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.sort();
  for (const key of Object.keys(en)) {
    if (!(key in dict)) { errors.push(`missing key ${key}`); continue; }
    const ref = en[key];
    const val = dict[key];
    if (typeof ref === "string") {
      if (typeof val !== "string" || !val.trim()) errors.push(`${key}: must be a non-empty string`);
      else if (params(val) !== params(ref)) errors.push(`${key}: placeholders {${params(val)}} ≠ {${params(ref)}}`);
    } else {
      if (!val || typeof val !== "object") { errors.push(`${key}: must be a plural object`); continue; }
      const got = Object.keys(val).sort();
      if (got.join() !== categories.join()) errors.push(`${key}: plural forms [${got}] ≠ [${categories}] for ${locale}`);
      for (const [cat, text] of Object.entries(val)) {
        if (typeof text !== "string" || !text.trim()) errors.push(`${key}.${cat}: empty`);
        else if (params(text) !== enParams(ref) && !(cat !== "other" && params(text) === enParams(ref).replace(/(^|,)n(,|$)/, "$1").replace(/^,|,$/g, "")))
          errors.push(`${key}.${cat}: placeholders {${params(text)}} ≠ {${enParams(ref)}}`);
      }
    }
  }
  for (const key of Object.keys(dict)) if (!(key in en)) errors.push(`unknown key ${key}`);
  if (typeof dict.storeDescription === "string" && dict.storeDescription.length > 132)
    errors.push(`storeDescription is ${dict.storeDescription.length} chars (max 132)`);
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const codes = process.argv.slice(2).length
    ? process.argv.slice(2)
    : readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "en.json").map((f) => f.slice(0, -5));
  let bad = 0;
  for (const code of codes) {
    let dict;
    try { dict = JSON.parse(readFileSync(resolve(dir, `${code}.json`), "utf8")); }
    catch (e) { console.log(`✗ ${code}: ${e.message}`); bad++; continue; }
    const errors = checkLocale(code, dict);
    if (errors.length) { bad++; console.log(`✗ ${code}\n  ${errors.join("\n  ")}`); }
    else console.log(`✓ ${code}`);
  }
  process.exit(bad ? 1 : 0);
}
