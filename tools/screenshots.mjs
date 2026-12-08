// Makes the README screenshots (docs/screenshots/*.png) from the built extension in Chromium.
// Usage: npm run build:chrome && node tools/screenshots.mjs [outDir]
//   CHROME_PATH=…   a Chromium that can load extensions (default: Playwright's)
//   ONLY=queue,tour  re-shoot only some of them
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpeg, launch } from "../tests/e2e/helpers.mjs";

const outDir = resolve(process.argv[2] ?? "docs/screenshots");
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (name) => !only || only.has(name);
mkdirSync(outDir, { recursive: true });

const work = mkdtempSync(join(tmpdir(), "vc-shots-"));
const ext = resolve("dist/chrome");

// Sample media made by ffmpeg.wasm. WebM so the open-source Chromium can draw preview frames.
async function clip(name, src, seconds) {
  const { core } = await ffmpeg([
    "-y", "-f", "lavfi", "-i", `${src}:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`,
    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "600k", "-c:a", "libopus", "out.webm",
  ]);
  writeFileSync(join(work, name), core.FS.readFile("out.webm"));
}
await clip("beach-trip.webm", "testsrc2=size=1280x720:rate=25", 12);
await clip("interview.webm", "smptehdbars=size=1280x720:rate=25", 8);
await clip("screen-recording.webm", "testsrc=size=960x540:rate=25", 6);
{
  const { core } = await ffmpeg(["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=20", "-c:a", "libmp3lame", "-b:a", "96k", "a.mp3"]);
  writeFileSync(join(work, "podcast-episode-12.mp3"), core.FS.readFile("a.mp3"));
}

const { context, extId } = await launch(ext, join(work, "profile"), {
  viewport: { width: 380, height: 640 },
  locale: "en-US",
  colorScheme: "dark",
  acceptDownloads: true,
  downloadsPath: join(work, "dl"),
});
const url = (q = "") => `chrome-extension://${extId}/panel.html${q}`;
/** Empties the queue through the host, like pressing × on every card. */
const clearQueue = (page) =>
  page.evaluate(async () => {
    const state = await chrome.runtime.sendMessage({ target: "host", type: "getState" });
    for (const job of state.queue) await chrome.runtime.sendMessage({ target: "host", type: "removeJob", id: job.id });
  });
const shot = async (page, name, opts = {}) => {
  if (!want(name)) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true, ...opts });
  console.log(`  ${name}.png`);
};

try {
  // The welcome tab opened by the installation.
  const welcome =
    context.pages().find((p) => p.url().includes("panel.html")) ??
    (await context.waitForEvent("page", { predicate: (p) => p.url().includes("panel.html") }));
  await welcome.setViewportSize({ width: 760, height: 820 });
  await welcome.waitForSelector("#dlgA11y[open]");
  await shot(welcome, "welcome", { fullPage: false });
  await welcome.click("#a11yDoneBtn"); // "Skip the tour"
  await welcome.close();

  // Popup with a queue: one file configured, trim & crop open.
  const page = await context.newPage();
  await page.goto(url());
  await page.setInputFiles("#fileInput", ["beach-trip.webm", "interview.webm", "podcast-episode-12.mp3"].map((f) => join(work, f)));
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 3, null, { timeout: 30_000 });
  const first = page.locator("#queueList .queue-item").first();
  await first.locator(".qi-toggle-config").click();
  await first.locator(".qi-trim-crop summary").click();
  await page.waitForFunction(() => !!document.querySelector("#queueList .qi-crop-thumb")?.getAttribute("src"));
  // Trim to 2–9 s and pull the crop frame in a bit, via the real keyboard controls.
  await first.locator(".qi-trim-from").fill("2");
  await first.locator(".qi-trim-from").dispatchEvent("change");
  await first.locator(".qi-trim-to").fill("9");
  await first.locator(".qi-trim-to").dispatchEvent("change");
  await first.locator(".qi-crop-box").focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowUp");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowDown");
  await page.locator("#mainScreen .head h1").click(); // move focus away from the frame
  const second = page.locator("#queueList .queue-item").nth(1);
  await second.locator(".qi-toggle-config").click();
  await second.locator(".qi-format-preset").selectOption("format:webm");
  await page.waitForTimeout(300); // the card is rebuilt after the host echoes the change
  await page.locator("#queueList .queue-item").nth(1).locator(".qi-toggle-config").click();
  await page.mouse.move(0, 0);
  await shot(page, "queue");

  // The tour on the "Format and preset" step.
  if (want("tour")) {
    await page.click("#tourBtn");
    for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
    await page.waitForSelector('.tour-card[data-step="format"]');
    await shot(page, "tour", { fullPage: false });
    await page.keyboard.press("Escape");
  }

  // Converting: progress, results, the overall meter.
  if (want("progress")) {
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 3);
    await page.click("#convertAllBtn");
    await page.waitForFunction(() => document.querySelector('#queueList .queue-item[data-status="done"]'), null, { timeout: 120_000 });
    await page.waitForFunction(() => {
      const fill = document.querySelector('#queueList .queue-item[data-status="converting"] .qi-meter-fill');
      return fill && parseInt(fill.style.width) >= 30;
    }, null, { timeout: 120_000 });
    await shot(page, "progress");
    await page.waitForFunction(() => [...document.querySelectorAll("#queueList .queue-item")].every((n) => n.dataset.status === "done"), null, { timeout: 180_000 });
  }

  // My presets with the editor open.
  if (want("presets")) {
    await page.evaluate(() =>
      chrome.storage.local.set({
        customPresets: [
          { id: "p1", name: "Telegram 720p", format: "mp4", params: { resolution: "1280x720", crf: 26 } },
          { id: "p2", name: "Podcast (mono-ish 96k)", format: "mp3", params: { audioBitrate: "96k" } },
        ],
      }),
    );
    await page.reload();
    await page.click("#headerPresetsBtn");
    await page.click("#presetsAddBtn");
    await page.fill("#presetNameInput", "Archive (lossless-ish)");
    await page.selectOption("#presetFormatSelect", "mkv");
    await page.fill("#presetCrfInput", "16");
    await shot(page, "presets");
    await page.click("#presetCancelBtn");
    await page.click("#presetsBackBtn");
  }

  // Settings.
  if (want("settings")) {
    await page.click("#settingsBtn");
    await shot(page, "settings");
    await page.click("#backBtn");
  }

  // Accessibility dialog, then the same queue with high contrast + 130 % text + light theme.
  if (want("a11y")) {
    await page.click("#a11yBtn");
    await shot(page, "a11y", { fullPage: false });
    await page.click("#a11yDoneBtn");
  }
  if (want("contrast")) {
    await page.evaluate(() =>
      localStorage.setItem("vc.a11y", JSON.stringify({ textSize: 1.3, highContrast: true, readableFont: true, reduceMotion: true, focusRing: true, announce: true })),
    );
    await page.evaluate(() => chrome.storage.local.set({ theme: "light" }));
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length > 0);
    await page.setViewportSize({ width: 500, height: 640 });
    await shot(page, "contrast");
    await page.evaluate(() => localStorage.removeItem("vc.a11y"));
    await page.evaluate(() => chrome.storage.local.set({ theme: "auto" }));
  }

  // Side panel, in Japanese and in Arabic (RTL).
  for (const [name, lang] of [["japanese", "ja"], ["arabic", "ar"]]) {
    if (!want(name)) continue;
    const side = await context.newPage();
    await side.setViewportSize({ width: 440, height: 760 });
    await side.goto(url("?mode=sidepanel"));
    await clearQueue(side);
    await side.evaluate((l) => chrome.storage.local.set({ language: l, theme: "dark" }), lang);
    await side.evaluate(() => chrome.storage.local.remove("customPresets"));
    await side.reload();
    await side.waitForFunction((l) => document.documentElement.lang === l, lang);
    await side.setInputFiles("#fileInput", [join(work, "screen-recording.webm"), join(work, "interview.webm")]);
    await side.waitForFunction(() => document.querySelectorAll('#queueList .queue-item[data-status="draft"]').length === 2, null, { timeout: 30_000 });
    const c = side.locator('#queueList .queue-item[data-status="draft"]').first();
    await c.locator(".qi-toggle-config").click();
    await c.locator(".qi-finetune summary").click();
    await shot(side, name);
    await side.evaluate(() => chrome.storage.local.set({ language: "auto" }));
    await side.close();
  }
} finally {
  await context.close();
  rmSync(work, { recursive: true, force: true });
}
