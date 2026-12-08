// E2E for the first-run experience and accessibility, on the built extension (dist/chrome):
// the welcome tab after installation, language + accessibility settings, the screen tour,
// keyboard reordering and cropping, RTL, and screen-reader announcements.
//
// Run: npm run test:e2e  (runs chrome.e2e.mjs and this file)
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { launch, makeClip } from "./helpers.mjs";

const work = mkdtempSync(join(tmpdir(), "vc-a11y-"));
const extDir = resolve("dist/chrome");
assert.ok(existsSync(join(extDir, "manifest.json")), "run npm run build:chrome first");

const clip = await makeClip({ seconds: 3 });
writeFileSync(join(work, "alpha.webm"), clip);
writeFileSync(join(work, "beta.webm"), clip);

const { context, extId } = await launch(extDir, join(work, "profile"), { acceptDownloads: true, downloadsPath: join(work, "dl") });
const errors = [];
let failed = false;

try {
  // ---------------------------------------------------------------- welcome after install
  const welcome =
    context.pages().find((p) => p.url().includes("panel.html")) ??
    (await context.waitForEvent("page", { predicate: (p) => p.url().includes("panel.html"), timeout: 15_000 }));
  welcome.on("pageerror", (e) => errors.push(e.message));
  await welcome.waitForSelector("#dlgA11y[open].welcome");
  assert.equal(new URL(welcome.url()).search, "?mode=tab", "the welcome parameter is removed from the address");
  assert.ok(await welcome.evaluate(() => document.body.classList.contains("page-mode")));
  const focused = await welcome.evaluate(() => document.activeElement?.id);
  assert.equal(focused, "welcomeLanguage", "the language picker gets the focus first");
  const langCount = await welcome.locator("#welcomeLanguage option").count();
  assert.equal(langCount, 53, "Auto + 52 languages");
  console.log("✓ installation opens the welcome tab with 52 languages");

  // Language: German, everything relabels immediately.
  await welcome.selectOption("#welcomeLanguage", "de");
  await welcome.waitForFunction(() => document.documentElement.lang === "de");
  const title = await welcome.textContent("#dlgA11yTitle");
  assert.match(title, /Willkommen/);
  assert.notEqual(await welcome.textContent("#convertAllBtn"), "Convert all");

  // Accessibility settings apply at once.
  await welcome.locator("#a11yTextSize").fill("1.5");
  await welcome.check("#a11yContrast");
  await welcome.check("#a11yReadableFont");
  const look = await welcome.evaluate(() => ({
    fs: document.documentElement.style.getPropertyValue("--fs"),
    cls: document.documentElement.className,
    font: getComputedStyle(document.body).fontSize,
  }));
  assert.equal(look.fs, "1.5");
  assert.match(look.cls, /\bhc\b/);
  assert.match(look.cls, /\brf\b/);
  assert.equal(look.font, "19.5px", "13px × 1.5");
  console.log("✓ language and accessibility settings apply immediately");

  // ---------------------------------------------------------------- tour from the welcome dialog
  await welcome.click("#a11yTourBtn");
  await welcome.waitForSelector(".tour-card");
  assert.equal(await welcome.locator("#dlgA11y[open]").count(), 0, "the dialog closes for the tour");
  assert.equal(await welcome.locator("#tourSample .queue-item").count(), 1, "a sample card is shown for the empty queue");
  const seen = [];
  for (let i = 0; i < 20; i++) {
    const card = welcome.locator(".tour-card");
    if (!(await card.count())) break;
    seen.push(await card.getAttribute("data-step"));
    await welcome.keyboard.press("ArrowRight");
  }
  assert.deepEqual(seen, ["drop", "card", "format", "config", "convert", "presets", "sidepanel", "a11y", "settings", "help", "log"]);
  assert.equal(await welcome.locator("#tourSample").count(), 0, "the sample card is removed after the tour");
  assert.ok(await welcome.locator("#convertAllBtn").isHidden(), "Convert all is hidden again (empty queue)");
  console.log(`✓ keyboard tour: ${seen.length} steps, then everything is put back`);

  // Esc leaves the tour; Tab stays inside the card.
  await welcome.click("#tourBtn");
  await welcome.waitForSelector(".tour-card");
  for (let i = 0; i < 5; i++) await welcome.keyboard.press("Tab");
  assert.ok(await welcome.evaluate(() => !!document.activeElement?.closest(".tour-card")), "focus stays in the card");
  await welcome.keyboard.press("Escape");
  assert.equal(await welcome.locator(".tour-card").count(), 0);
  console.log("✓ Esc closes the tour, Tab is trapped inside it");

  // ---------------------------------------------------------------- settings are remembered
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${extId}/panel.html?mode=sidepanel`);
  await page.waitForFunction(() => document.documentElement.lang === "de");
  const kept = await page.evaluate(() => document.documentElement.className + "|" + document.documentElement.style.getPropertyValue("--fs"));
  assert.match(kept, /hc.*\|1\.5/);
  assert.equal(await page.locator("#dlgA11y[open]").count(), 0, "no welcome outside the welcome tab");
  await page.goto(`chrome-extension://${extId}/panel.html?welcome&mode=tab`);
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#dlgA11y[open]").count(), 0, "the welcome is shown only once");
  console.log("✓ settings are shared with the side panel, the welcome is shown once");

  // Back to normal size for the rest (and test the dialog's Reset).
  await page.click("#a11yBtn");
  await page.click("#a11yResetBtn");
  await page.click("#a11yDoneBtn");
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--fs")), "1");

  // ---------------------------------------------------------------- keyboard: reorder and crop
  await page.setInputFiles("#fileInput", [join(work, "alpha.webm"), join(work, "beta.webm")]);
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 2, null, { timeout: 30_000 });
  const names = () => page.$$eval("#queueList .qi-name", (n) => n.map((x) => x.textContent));
  assert.deepEqual(await names(), ["alpha.webm", "beta.webm"]);
  await page.locator("#queueList .queue-item").first().locator(".qi-drag").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.waitForFunction(() => document.querySelector("#queueList .qi-name")?.textContent === "beta.webm");
  const stillFocused = await page.evaluate(() => document.activeElement?.closest(".queue-item")?.querySelector(".qi-name")?.textContent);
  assert.equal(stillFocused, "alpha.webm", "the focus follows the moved card");
  console.log("✓ Alt+↓ moves a card and keeps the focus on it");

  const card = page.locator("#queueList .queue-item").first();
  await card.locator(".qi-toggle-config").click();
  await card.locator(".qi-trim-crop summary").click();
  const box = card.locator(".qi-crop-box");
  await box.waitFor();
  const label = await box.getAttribute("aria-label");
  assert.ok(label && label.length > 10, "the crop frame has an accessible name");
  await box.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  const left = await box.evaluate((el) => parseFloat(el.style.left));
  assert.ok(left > 0, "arrows moved the frame");
  console.log("✓ the crop frame moves and resizes from the keyboard");

  // ---------------------------------------------------------------- announcements
  await page.click("#convertAllBtn");
  await page.waitForFunction(() => [...document.querySelectorAll("#queueList .queue-item")].every((n) => n.dataset.status === "done"), null, {
    timeout: 120_000,
  });
  await page.waitForFunction(() => /alpha\.webm|beta\.webm/.test(document.getElementById("srLive")?.textContent ?? ""));
  const meter = await page.locator("#queueList .qi-meter").first().getAttribute("aria-valuenow");
  assert.equal(meter, "100");
  console.log("✓ finished files are announced to screen readers; progress bars expose their value");

  // ---------------------------------------------------------------- RTL
  await page.click("#settingsBtn");
  await page.selectOption("#languageSelect", "ar");
  await page.waitForFunction(() => document.documentElement.dir === "rtl" && document.documentElement.lang === "ar");
  console.log("✓ Arabic switches the page to right-to-left");

  assert.deepEqual(errors, [], "no JS errors");
  console.log("\nA11Y E2E OK");
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await context.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
