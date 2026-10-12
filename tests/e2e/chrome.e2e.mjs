// E2E: собранное расширение (dist/chrome) в Chromium. Добавляем два файла,
// второй переключаем в MP3, «Конвертировать всё», ждём автосохранения через
// chrome.downloads и проверяем результаты настоящим ffmpeg.wasm: оба файла
// полной длительности (регрессия «второй файл в очереди обрезан»).
//
// Запуск: npm run test:e2e  (CHROME_PATH=… — свой Chromium; по умолчанию тот,
// что ставит Playwright: npx playwright install chromium)
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const createFFmpegCore = require("@ffmpeg/core-st/dist/ffmpeg-core.js");
const wasm = await WebAssembly.compile(readFileSync(require.resolve("@ffmpeg/core-st/dist/ffmpeg-core.wasm")));

async function ffmpeg(args, files = {}) {
  const lines = [];
  const core = await createFFmpegCore({
    print: (l) => lines.push(l),
    printErr: (l) => lines.push(l),
    instantiateWasm(imports, ok) {
      WebAssembly.instantiate(wasm, imports).then((i) => ok(i, wasm));
      return {};
    },
  });
  for (const [name, data] of Object.entries(files)) core.FS.writeFile(name, data);
  const argv = ["ffmpeg", ...args];
  const sp = core.stackSave();
  const ptrs = argv.map((s) => {
    const n = core.lengthBytesUTF8(s) + 1;
    const p = core.stackAlloc(n);
    core.stringToUTF8(s, p, n);
    return p;
  });
  const buf = core.stackAlloc((ptrs.length + 1) * 4);
  ptrs.forEach((p, i) => core.setValue(buf + i * 4, p, "i32"));
  core.setValue(buf + ptrs.length * 4, 0, "i32");
  try {
    core._main(ptrs.length, buf);
  } catch {}
  core.stackRestore(sp);
  return { core, lines };
}

async function durationOf(path) {
  const { lines } = await ffmpeg(["-hide_banner", "-i", "x"], { x: readFileSync(path) });
  const m = lines.join("\n").match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0;
}

const work = mkdtempSync(join(tmpdir(), "vc-e2e-"));
const extDir = resolve("dist/chrome");
assert.ok(existsSync(join(extDir, "manifest.json")), "сначала npm run build:chrome");

// Тестовые ролики делает сам ffmpeg.wasm.
const { core: gen } = await ffmpeg([
  "-y", "-f", "lavfi", "-i", "testsrc=size=480x270:rate=25:duration=4",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "clip.mp4",
]);
const clip = gen.FS.readFile("clip.mp4");
writeFileSync(join(work, "first clip.mp4"), clip);
writeFileSync(join(work, "second.mp4"), clip);
const { core: genLong } = await ffmpeg([
  "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:duration=40",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "long.mp4",
]);
writeFileSync(join(work, "long.mp4"), genLong.FS.readFile("long.mp4"));

const downloadsDir = join(work, "downloads");
const context = await chromium.launchPersistentContext(join(work, "profile"), {
  headless: true,
  // Полный Chromium (headless-shell не умеет расширения); свой — через CHROME_PATH.
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }),
  acceptDownloads: true,
  downloadsPath: downloadsDir,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});

let failed = false;
try {
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${extId}/panel.html?mode=sidepanel`);

  await page.setInputFiles("#fileInput", [join(work, "first clip.mp4"), join(work, "second.mp4")]);
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 2, null, { timeout: 30_000 });
  console.log("✓ два файла в очереди как черновики");

  // Второй файл → MP3 через селект формата.
  const second = page.locator("#queueList .queue-item").nth(1);
  await second.locator(".qi-toggle-config").click();
  await second.locator(".qi-format-preset").selectOption("format:mp3");
  await page.waitForTimeout(300);

  // Панель закрыли и открыли заново — черновики и их настройки на месте.
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 2);
  const fmt = await page.locator("#queueList .queue-item").nth(1).locator(".qi-format-preset").inputValue();
  assert.equal(fmt, "format:mp3");
  console.log("✓ очередь пережила перезагрузку панели, выбранный формат сохранён");

  await page.click("#convertAllBtn");
  await page.waitForFunction(
    () => [...document.querySelectorAll("#queueList .queue-item")].every((n) => n.dataset.status === "done" || n.dataset.status === "error"),
    null,
    { timeout: 180_000 },
  );
  const statuses = await page.$$eval("#queueList .queue-item", (n) => n.map((x) => x.dataset.status));
  if (statuses.includes("error")) console.log(await page.textContent("#log"));
  assert.deepEqual(statuses, ["done", "done"]);
  console.log("✓ оба файла сконвертированы");

  // Автосохранение через chrome.downloads (blob: из offscreen-документа).
  const items = await page.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      const all = await chrome.downloads.search({});
      if (all.length >= 2 && all.every((d) => d.state === "complete")) return all;
      await new Promise((r) => setTimeout(r, 200));
    }
    return chrome.downloads.search({});
  });
  const names = items.map((d) => d.filename.replace(/\\/g, "/"));
  assert.equal(items.length, 2);
  assert.ok(items.every((d) => d.state === "complete" && d.fileSize > 0), "загрузки завершены");
  // Playwright перехватывает загрузки и даёт им GUID-имена, поэтому путь,
  // переданный в chrome.downloads.download, проверяем по карточке задачи.
  const notes = await page.$$eval("#queueList .qi-saved-note", (n) => n.map((x) => x.textContent));
  assert.deepEqual(notes, ["Saved to Downloads/VideoConverter/first clip.mp4", "Saved to Downloads/VideoConverter/second.mp3"]);

  // Длительности проверяем по реальным файлам на диске.
  const files = items.map((d) => d.filename);
  for (const f of files) {
    const path = existsSync(f) ? f : join(downloadsDir, readdirSync(downloadsDir).find((x) => f.endsWith(x)) ?? "");
    const dur = await durationOf(path);
    console.log(`  ${f.split(/[\\/]/).pop()}: ${dur.toFixed(2)} с`);
    assert.ok(dur > 3.8, `полная длительность у ${f}`);
  }
  console.log("✓ автосохранение в Downloads/VideoConverter, оба файла полной длительности");

  // «Скачать ещё раз» — из IndexedDB прямо в панели.
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#queueList .queue-item").first().locator(".qi-download").click(),
  ]);
  assert.equal(dl.suggestedFilename(), "first clip.mp4");
  console.log("✓ «Скачать ещё раз» отдаёт файл из IndexedDB");

  await page.click("#clearDoneBtn");
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 0);
  console.log("✓ «Убрать завершённые»");

  // Отмена идущей конвертации (terminate воркера) + раскадровка следом.
  await page.setInputFiles("#fileInput", [join(work, "long.mp4"), join(work, "second.mp4")]);
  await page.waitForFunction(() => document.querySelectorAll("#queueList .queue-item").length === 2);
  const story = page.locator("#queueList .queue-item").nth(1);
  await story.locator(".qi-toggle-config").click();
  await story.locator(".qi-format-preset").selectOption("frames:jpg");
  await page.waitForTimeout(300);
  await page.click("#convertAllBtn");
  await page.waitForFunction(() => {
    const fill = document.querySelector('#queueList .queue-item[data-status="converting"] .qi-meter-fill');
    return fill && parseInt(fill.style.width) > 0;
  }, null, { timeout: 60_000 });
  const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
  assert.match(badge, /^\d+$/, "на значке процент текущего файла");
  await page.locator("#queueList .queue-item").first().locator(".qi-remove").click();
  await page.waitForFunction(
    () => {
      const items = [...document.querySelectorAll("#queueList .queue-item")];
      return items.length === 1 && items[0].dataset.status === "done";
    },
    null,
    { timeout: 60_000 },
  );
  const note = await page.textContent("#queueList .qi-saved-note");
  assert.match(note, /^2 frames · Saved to Downloads\/VideoConverter\/second_frames\.zip$/);
  console.log("✓ отмена идущей задачи, затем раскадровка (2 кадра в ZIP, интервал 2 с) отработала на новом воркере");

  assert.deepEqual(errors, [], "ошибок JS на странице нет");
  console.log("\nE2E OK");
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await context.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
