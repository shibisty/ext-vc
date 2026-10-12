// Панель: и попап, и боковая панель (Chrome side panel / Firefox sidebar).
// Своего состояния очереди не держит — всё приходит от хоста; файлы кладёт
// прямо в IndexedDB, хосту отправляет только метаданные.

import "./panel.css";
import { ext, IS_FIREFOX, errorMessage } from "../shared/api";
import { applyI18n, resolveLang, t, type Lang } from "../shared/i18n";
import { isHostEvent, type QueueState } from "../shared/messages";
import { loadSettings } from "../shared/settings";
import { blobKey, QueueDb } from "../shared/db";
import { sanitizeFolder, uuid } from "../shared/format";
import type { CustomPreset, Job, JobConfig, Settings, SourceMeta } from "../shared/types";
import { overallProgress } from "../host/queue-ops";
import { probeFile, captureFrame } from "./probe";
import { QueueView, type ViewContext } from "./queue-view";
import { PresetsScreen } from "./presets-screen";
import { sendToHost } from "./host-client";

const LARGE_FILE_WARN_BYTES = 400 * 1024 * 1024;
const OVERALL_SEGMENTS = 24;

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const isSidePanel = new URLSearchParams(location.search).get("mode") === "sidepanel";
document.body.classList.toggle("side-panel-mode", isSidePanel);
document.body.classList.toggle("is-firefox", IS_FIREFOX);

let settings: Settings;
let lang: Lang = "en";
let queue: Job[] = [];
let paused = false;
const localFiles = new Map<string, File>();
const dbPromise = QueueDb.open();

const logEl = byId<HTMLPreElement>("log");
function log(line: string): void {
  logEl.textContent += line + "\n";
  logEl.scrollTop = logEl.scrollHeight;
}

// ---------------------------------------------------------------- экраны
const screens = { main: byId("mainScreen"), settings: byId("settingsScreen"), presets: byId("presetsScreen") };
function showScreen(name: keyof typeof screens): void {
  for (const [key, el] of Object.entries(screens)) el.classList.toggle("hidden", key !== name);
}

// ---------------------------------------------------------------- тема и язык
function applyTheme(mode: Settings["theme"]): void {
  const light = mode === "light" || (mode === "auto" && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
}

async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  settings = { ...settings, [key]: value };
  await ext.storage.local.set({ [key]: value });
}

function initSettingsScreen(): void {
  const languageSelect = byId<HTMLSelectElement>("languageSelect");
  const themeSelect = byId<HTMLSelectElement>("themeSelect");
  const folderInput = byId<HTMLInputElement>("downloadFolderInput");
  const askEachTime = byId<HTMLInputElement>("askEachTimeCheck");
  const framesAsZip = byId<HTMLInputElement>("framesAsZipCheck");

  languageSelect.value = settings.language;
  themeSelect.value = settings.theme;
  folderInput.value = settings.downloadFolder;
  askEachTime.checked = settings.askEachTime;
  framesAsZip.checked = settings.framesAsZip;

  languageSelect.addEventListener("change", async () => {
    await saveSetting("language", languageSelect.value as Settings["language"]);
    lang = resolveLang(settings.language);
    refreshTexts();
  });
  themeSelect.addEventListener("change", async () => {
    await saveSetting("theme", themeSelect.value as Settings["theme"]);
    applyTheme(settings.theme);
  });
  folderInput.addEventListener("change", async () => {
    folderInput.value = sanitizeFolder(folderInput.value);
    await saveSetting("downloadFolder", folderInput.value);
  });
  askEachTime.addEventListener("change", () => void saveSetting("askEachTime", askEachTime.checked));
  framesAsZip.addEventListener("change", () => void saveSetting("framesAsZip", framesAsZip.checked));
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme(settings.theme));
}

// ---------------------------------------------------------------- боковая панель
function initSidePanelButtons(): void {
  const openBtn = byId("openSidePanelBtn");
  const pinBtn = byId("pinSidePanelBtn");
  openBtn.classList.toggle("hidden", isSidePanel);
  // В Firefox нет аналога setPanelBehavior — «закрепить» там не имеет смысла.
  pinBtn.classList.toggle("hidden", IS_FIREFOX);
  pinBtn.classList.toggle("active", settings.openSidePanelOnClick);

  openBtn.addEventListener("click", async () => {
    try {
      // Константа сборки: ветка другого браузера вырезается Rollup'ом.
      if (import.meta.env.MODE === "firefox") {
        await (ext as unknown as { sidebarAction: { open(): Promise<void> } }).sidebarAction.open();
      } else {
        const win = await chrome.windows.getCurrent();
        await chrome.sidePanel.open({ windowId: win.id! });
      }
      if (!isSidePanel) window.close();
    } catch (e) {
      log(t(lang, "sidePanelFailed", errorMessage(e)));
    }
  });
  pinBtn.addEventListener("click", async () => {
    await saveSetting("openSidePanelOnClick", !settings.openSidePanelOnClick);
    pinBtn.classList.toggle("active", settings.openSidePanelOnClick);
  });
}

// ---------------------------------------------------------------- приём файлов
const uploadingList = byId<HTMLUListElement>("uploadingList");

function defaultConfig(meta: SourceMeta, probe: Awaited<ReturnType<typeof probeFile>>): JobConfig {
  return {
    kind: "convert",
    format: probe.isAudio ? "mp3" : "mp4",
    presetId: probe.isAudio ? "custom" : "web",
    customPresetId: null,
    custom: {},
    trim: { start: 0, end: Math.floor(probe.duration || 0) },
    crop: probe.width && probe.height ? { x: 0, y: 0, w: probe.width, h: probe.height } : null,
    frameInterval: 2,
    frameFormat: "png",
    thumbTime: probe.thumbTime,
    thumbDataUrl: probe.thumbDataUrl,
  };
}

async function addFiles(files: File[]): Promise<void> {
  const db = await dbPromise;
  for (const file of files) {
    if (file.size > LARGE_FILE_WARN_BYTES) log(`⚠ ${file.name}: ${t(lang, "warnLargeFile")}`);
    const placeholder = document.createElement("li");
    placeholder.className = "queue-item uploading";
    const el = (tag: string, cls: string, text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const info = el("div", "qi-info");
    info.append(el("div", "qi-name", file.name));
    const row = el("div", "qi-row");
    row.append(info, el("span", "qi-status", t(lang, "statusUploading")));
    placeholder.append(row);
    uploadingList.appendChild(placeholder);
    try {
      const probe = await probeFile(file);
      const meta: SourceMeta = {
        id: uuid(),
        name: file.name,
        sizeBytes: file.size,
        duration: probe.duration,
        videoWidth: probe.width,
        videoHeight: probe.height,
        isAudio: probe.isAudio,
      };
      // Сначала байты в IndexedDB, потом задача хосту — хост никогда не видит
      // задачу без файла (раньше был промежуточный статус «докачивается»).
      await db.putBlob(blobKey("src", meta.id), file);
      localFiles.set(meta.id, file);
      await sendToHost({ type: "addJob", meta, config: defaultConfig(meta, probe) });
    } catch (e) {
      log(t(lang, "addFailed", file.name, errorMessage(e)));
      byId<HTMLDetailsElement>("logDetails").open = true;
    } finally {
      placeholder.remove();
    }
  }
}

function initDropZone(): void {
  const dropZone = byId("dropZone");
  const fileInput = byId<HTMLInputElement>("fileInput");
  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) void addFiles([...fileInput.files]);
    fileInput.value = "";
  });
  for (const type of ["dragover", "dragenter"]) {
    dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
  }
  for (const type of ["dragleave", "drop"]) {
    dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
    });
  }
  dropZone.addEventListener("drop", (e) => {
    const files = (e as DragEvent).dataTransfer?.files;
    if (files?.length) void addFiles([...files]);
  });
}

// ---------------------------------------------------------------- очередь
const overallSection = byId("overallSection");
const overallMeter = byId("overallMeter");
for (let i = 0; i < OVERALL_SEGMENTS; i++) {
  const seg = document.createElement("div");
  seg.className = "meter-seg";
  overallMeter.appendChild(seg);
}

function updateOverall(): void {
  const fraction = overallProgress(queue);
  overallSection.classList.toggle("hidden", fraction === null);
  if (fraction === null) return;
  const on = Math.round(fraction * OVERALL_SEGMENTS);
  [...overallMeter.children].forEach((s, i) => s.classList.toggle("on", i < on));
  byId("overallPercent").textContent = `${Math.round(fraction * 100)}%`;
}

async function downloadResult(job: Job): Promise<void> {
  const blob = await (await dbPromise).getBlob(blobKey("out", job.id));
  if (!blob) return log(t(lang, "storageMissing"));
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = job.resultFileName ?? job.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function regenerateThumb(job: Job, at: number): Promise<string | null> {
  const blob = localFiles.get(job.id) ?? (await (await dbPromise).getBlob(blobKey("src", job.id)));
  return blob ? captureFrame(blob, at) : null;
}

function viewContext(): ViewContext {
  return {
    lang,
    customPresets: settings.customPresets,
    update: (id, patch) => void sendToHost({ type: "updateJob", id, patch }).catch(() => {}),
    remove: (id) => {
      localFiles.delete(id);
      void sendToHost({ type: "removeJob", id }).catch(() => {});
    },
    retry: (id) => void sendToHost({ type: "retryJob", id }).catch(() => {}),
    reorder: (orderedIds) => void sendToHost({ type: "reorder", orderedIds }).catch(() => {}),
    downloadResult,
    regenerateThumb,
  };
}

const view = new QueueView(byId<HTMLUListElement>("queueList"), byId<HTMLTemplateElement>("queueItemTemplate"), {
  lang,
  customPresets: [],
} as unknown as ViewContext);

function renderQueue(): void {
  view.render(queue);
  byId("queueEmptyHint").classList.toggle("hidden", queue.length > 0);
  byId("convertAllBtn").classList.toggle("hidden", !queue.some((j) => j.status === "draft"));
  byId("clearDoneBtn").classList.toggle("hidden", !queue.some((j) => j.status === "done"));
  const active = queue.some((j) => j.status === "pending" || j.status === "converting");
  const pauseBtn = byId("pauseBtn");
  pauseBtn.classList.toggle("hidden", !active && !paused);
  pauseBtn.textContent = t(lang, paused ? "resume" : "pause");
  byId("busyHint").classList.toggle("hidden", !queue.some((j) => j.status === "converting"));
  updateOverall();
}

function refreshTexts(): void {
  applyI18n(lang);
  view.setContext(viewContext());
  renderQueue();
}

function applyState(state: QueueState): void {
  queue = state.queue;
  paused = state.paused;
  renderQueue();
}

function initToolbar(): void {
  const convertAll = byId<HTMLButtonElement>("convertAllBtn");
  convertAll.addEventListener("click", async () => {
    convertAll.disabled = true;
    try {
      await sendToHost({ type: "startAll" });
    } finally {
      convertAll.disabled = false;
    }
  });
  byId("pauseBtn").addEventListener("click", () => void sendToHost({ type: paused ? "resume" : "pause" }));
  byId("clearDoneBtn").addEventListener("click", () => void sendToHost({ type: "clearDone" }));
}

// ---------------------------------------------------------------- инициализация
async function init(): Promise<void> {
  settings = await loadSettings(ext.storage.local);
  lang = resolveLang(settings.language);
  applyTheme(settings.theme);
  applyI18n(lang);
  view.setContext(viewContext());

  initSettingsScreen();
  initSidePanelButtons();
  initDropZone();
  initToolbar();

  byId("settingsBtn").addEventListener("click", () => showScreen("settings"));
  byId("backBtn").addEventListener("click", () => showScreen("main"));
  const presetsScreen = new PresetsScreen({
    getLang: () => lang,
    getPresets: () => settings.customPresets,
    save: (presets: CustomPreset[]) => saveSetting("customPresets", presets),
  });
  byId("headerPresetsBtn").addEventListener("click", () => {
    presetsScreen.show();
    showScreen("presets");
  });
  byId("presetsBackBtn").addEventListener("click", () => {
    showScreen("main");
    view.setContext(viewContext());
    renderQueue();
  });

  ext.runtime.onMessage.addListener((msg: unknown) => {
    if (!isHostEvent(msg)) return;
    switch (msg.type) {
      case "state":
        applyState(msg);
        break;
      case "progress": {
        const job = queue.find((j) => j.id === msg.jobId);
        if (job) job.progress = msg.progress;
        view.setProgress(msg.jobId, msg.progress);
        updateOverall();
        break;
      }
      case "log":
        log(msg.message);
        break;
      case "engineReady":
        log(t(lang, "engineReady"));
        break;
      case "error":
        log(t(lang, "errorPrefix", msg.message));
        byId<HTMLDetailsElement>("logDetails").open = true;
        break;
    }
  });

  renderQueue();
  try {
    const state = await sendToHost<QueueState & { log: string[] }>({ type: "getState" });
    if (state.log?.length) logEl.textContent = state.log.join("\n") + "\n";
    if (state.engineReady) log(t(lang, "engineReady"));
    applyState(state);
  } catch (e) {
    log(t(lang, "errorPrefix", errorMessage(e)));
  }
}

void init();
