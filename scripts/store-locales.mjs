// Writes public/_locales/<code>/messages.json — the extension name and description that Chrome Web
// Store, Edge Add-ons and Firefox AMO show in each language — from the interface dictionaries in
// src/locales/*.json (key storeDescription). The folders are committed so they are visible in the
// repository and in every build; this script is the only thing that should change them.
//
//   node scripts/store-locales.mjs           write / update the folders
//   node scripts/store-locales.mjs --check   exit 1 if they are out of sync (used by the build and tests)
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dictDir = resolve(root, "src/locales");
const outDir = resolve(root, "public/_locales");

/** Product name: a brand, the same in every language. */
export const APP_NAME = "Video Converter (ffmpeg.wasm)";
/** Chrome Web Store limit for the short description. */
export const MAX_DESCRIPTION = 132;
/** Regional English variants the stores list separately; they use the English text. */
const ENGLISH_VARIANTS = ["en_GB", "en_US"];

export function interfaceLangs() {
  return readdirSync(dictDir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
}

/** Every _locales code: the 52 interface languages + en_GB, en_US. */
export function storeLocaleCodes() {
  return [...interfaceLangs(), ...ENGLISH_VARIANTS].sort();
}

/** The expected messages.json text for one store locale. */
export function messagesFor(code) {
  const source = ENGLISH_VARIANTS.includes(code) ? "en" : code;
  const dict = JSON.parse(readFileSync(resolve(dictDir, `${source}.json`), "utf8"));
  const desc = dict.storeDescription;
  if (typeof desc !== "string" || !desc.trim()) throw new Error(`${source}.json: storeDescription is missing`);
  if (desc.length > MAX_DESCRIPTION) throw new Error(`${source}.json: storeDescription is ${desc.length} chars (max ${MAX_DESCRIPTION})`);
  const messages = {
    appName: { message: APP_NAME, description: "Extension name. A brand — not translated." },
    appDesc: { message: desc, description: `Store short description, at most ${MAX_DESCRIPTION} characters.` },
  };
  return JSON.stringify(messages, null, 2) + "\n";
}

/** Lists the differences between public/_locales and the dictionaries (empty = in sync). */
export function checkStoreLocales() {
  const problems = [];
  const expected = storeLocaleCodes();
  const present = existsSync(outDir) ? readdirSync(outDir).sort() : [];
  for (const code of expected) {
    const file = resolve(outDir, code, "messages.json");
    if (!existsSync(file)) problems.push(`missing _locales/${code}/messages.json`);
    else if (readFileSync(file, "utf8") !== messagesFor(code)) problems.push(`_locales/${code}/messages.json is out of date`);
  }
  for (const code of present) if (!expected.includes(code)) problems.push(`unexpected _locales/${code}`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const problems = checkStoreLocales();
    if (problems.length) {
      console.error(problems.join("\n") + "\n→ run: npm run locales");
      process.exit(1);
    }
    console.log(`_locales: ${storeLocaleCodes().length} locales in sync`);
  } else {
    const codes = storeLocaleCodes();
    for (const code of existsSync(outDir) ? readdirSync(outDir) : []) {
      if (!codes.includes(code)) rmSync(resolve(outDir, code), { recursive: true, force: true });
    }
    for (const code of codes) {
      mkdirSync(resolve(outDir, code), { recursive: true });
      writeFileSync(resolve(outDir, code, "messages.json"), messagesFor(code));
    }
    console.log(`_locales: wrote ${codes.length} locales → public/_locales/`);
  }
}
