// The panel: both the popup and the side panel (Chrome side panel / Firefox sidebar).
// Keeps no queue state of its own — everything comes from the host; it writes files
// straight to IndexedDB and sends only metadata to the host.

import "./panel.css";
import { applyA11y, announce, isOnboarded, loadA11y } from "./a11y";
import { ext, IS_FIREFOX, errorMessage } from "../shared/api";
import { LANGS, applyI18n, languageName, loadLang, resolveLang, t, type Lang } from "../shared/i18n";
import { isHostEvent, type QueueState } from "../shared/messages";
import { loadSettings } from "../shared/settings";
import { blobKey, QueueDb } from "../shared/db";
import { sanitizeFolder, uuid } from "../shared/format";
import type { CustomPreset, Job, JobConfig, Settings, SourceMeta } from "../shared/types";
import { createJob, overallProgress } from "../host/queue-ops";
import { probeFile, captureFrame } from "./probe";
import { QueueView, type ViewContext } from "./queue-view";
import { PresetsScreen } from "./presets-screen";
import { sendToHost } from "./host-client";
import { A11yDialog } from "./a11y-dialog";
import { Tour, type TourStep } from "./tour";

// Accessibility settings go on <html> before anything renders — no flash of the default look.
applyA11y(loadA11y());

const LARGE_FILE_WARN_BYTES = 400 * 1024 * 1024;
const OVERALL_SEGMENTS = 24;

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const params = new URLSearchParams(location.search);
const isSidePanel = params.get("mode") === "sidepanel";
/** Opened as a regular tab: the welcome page after installation, or ?mode=tab. */
const isPage = params.has("welcome") || params.get("mode") === "tab";
document.body.classList.toggle("side-panel-mode", isSidePanel);
document.body.classList.toggle("page-mode", isPage);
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

// ---------------------------------------------------------------- screens
const screens = { main: byId("mainScreen"), settings: byId("settingsScreen"), presets: byId("presetsScreen") };
function showScreen(name: keyof typeof screens): void {
  for (const [key, el] of Object.entries(screens)) el.classList.toggle("hidden", key !== name);
}

// ---------------------------------------------------------------- theme and language
function applyTheme(mode: Settings["theme"]): void {
  const light = mode === "light" || (mode === "auto" && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
}

async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  settings = { ...settings, [key]: value };
  await ext.storage.local.set({ [key]: value });
}

/** "Auto" + every interface language under its own name, sorted alphabetically. */
function fillLanguages(select: HTMLSelectElement): void {
  const auto = Object.assign(document.createElement("option"), { value: "auto", textContent: t(lang, "languageAuto") });
  const options = [...LANGS]
    .map((code) => ({ code, name: languageName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .map(({ code, name }) => {
      const o = Object.assign(document.createElement("option"), { value: code, textContent: name });
      o.lang = code.replace("_", "-");
      return o;
    });
  select.replaceChildren(auto, ...options);
  select.value = settings.language;
}

/** Changes the interface language everywhere in this page (the host picks it up on its next job). */
async function setLanguage(value: string): Promise<void> {
  await saveSetting("language", value as Settings["language"]);
  lang = await loadLang(resolveLang(settings.language));
  refreshTexts();
}

async function setTheme(value: string): Promise<void> {
  await saveSetting("theme", value as Settings["theme"]);
  applyTheme(settings.theme);
  byId<HTMLSelectElement>("themeSelect").value = settings.theme;
}

function initSettingsScreen(): void {
  const languageSelect = byId<HTMLSelectElement>("languageSelect");
  const themeSelect = byId<HTMLSelectElement>("themeSelect");
  const folderInput = byId<HTMLInputElement>("downloadFolderInput");
  const askEachTime = byId<HTMLInputElement>("askEachTimeCheck");
  const framesAsZip = byId<HTMLInputElement>("framesAsZipCheck");

  fillLanguages(languageSelect);
  themeSelect.value = settings.theme;
  folderInput.value = settings.downloadFolder;
  askEachTime.checked = settings.askEachTime;
  framesAsZip.checked = settings.framesAsZip;

  languageSelect.addEventListener("change", () => void setLanguage(languageSelect.value));
  themeSelect.addEventListener("change", () => void setTheme(themeSelect.value));
  folderInput.addEventListener("change", async () => {
    folderInput.value = sanitizeFolder(folderInput.value);
    await saveSetting("downloadFolder", folderInput.value);
  });
  askEachTime.addEventListener("change", () => void saveSetting("askEachTime", askEachTime.checked));
  framesAsZip.addEventListener("change", () => void saveSetting("framesAsZip", framesAsZip.checked));
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme(settings.theme));
}

// ---------------------------------------------------------------- side panel
function initSidePanelButtons(): void {
  const openBtn = byId("openSidePanelBtn");
  const pinBtn = byId("pinSidePanelBtn");
  openBtn.classList.toggle("hidden", isSidePanel);
  // Firefox has no equivalent of setPanelBehavior, so "pin" makes no sense there.
  pinBtn.classList.toggle("hidden", IS_FIREFOX);
  pinBtn.classList.toggle("active", settings.openSidePanelOnClick);

  openBtn.addEventListener("click", async () => {
    try {
      // Build-time constant: Rollup strips the other browser's branch.
      if (import.meta.env.MODE === "firefox") {
        await (ext as unknown as { sidebarAction: { open(): Promise<void> } }).sidebarAction.open();
      } else {
        const win = await chrome.windows.getCurrent();
        await chrome.sidePanel.open({ windowId: win.id! });
      }
      if (!isSidePanel) window.close();
    } catch (e) {
      log(t(lang, "sidePanelFailed", { error: errorMessage(e) }));
    }
  });
  pinBtn.addEventListener("click", async () => {
    await saveSetting("openSidePanelOnClick", !settings.openSidePanelOnClick);
    pinBtn.classList.toggle("active", settings.openSidePanelOnClick);
  });
}

// ---------------------------------------------------------------- file intake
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
      // Bytes go to IndexedDB first, then the job to the host — the host never sees
      // a job without its file (there used to be an intermediate "uploading" status).
      await db.putBlob(blobKey("src", meta.id), file);
      localFiles.set(meta.id, file);
      await sendToHost({ type: "addJob", meta, config: defaultConfig(meta, probe) });
    } catch (e) {
      log(t(lang, "addFailed", { name: file.name, error: errorMessage(e) }));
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

// ---------------------------------------------------------------- queue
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
  overallMeter.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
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
  fillLanguages(byId<HTMLSelectElement>("languageSelect"));
  view.setContext(viewContext());
  renderQueue();
  a11yDialog?.relabel();
}

/** Tells screen readers about files that just finished or failed. */
function announceChanges(prev: Job[], next: Job[]): void {
  const before = new Map(prev.map((j) => [j.id, j.status]));
  for (const job of next) {
    const was = before.get(job.id);
    if (!was || was === job.status) continue;
    if (job.status === "done") announce(t(lang, "srDone", { name: job.name }));
    else if (job.status === "error") announce(t(lang, "srError", { name: job.name }));
  }
}

function applyState(state: QueueState): void {
  announceChanges(queue, state.queue);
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

// ---------------------------------------------------------------- accessibility dialog and tour
let a11yDialog: A11yDialog | null = null;

/** A sample file card shown by the tour when the queue is still empty. */
function sampleJob(): Job {
  const job = createJob(
    { id: "tour-sample", name: "example.mp4", sizeBytes: 48_300_000, duration: 95, videoWidth: 1920, videoHeight: 1080, isAudio: false },
    {
      kind: "convert", format: "mp4", presetId: "web", customPresetId: null, custom: {}, trim: { start: 0, end: 95 },
      crop: null, frameInterval: 2, frameFormat: "png", thumbTime: 0, thumbDataUrl: null,
    },
    Date.now(),
  );
  return job;
}

const tour = new Tour({
  getLang: () => lang,
  prepare() {
    a11yDialog?.close();
    showScreen("main");
    const cleanups: (() => void)[] = [];
    if (!queue.length) {
      const list = Object.assign(document.createElement("ul"), { id: "tourSample", className: "queue-list" });
      list.append(view.renderSample(sampleJob()));
      byId("queueList").before(list);
      byId("queueEmptyHint").classList.add("tour-hide");
      cleanups.push(() => list.remove(), () => byId("queueEmptyHint").classList.remove("tour-hide"));
    }
    const convert = byId("convertAllBtn");
    convert.classList.add("tour-temp");
    cleanups.push(() => convert.classList.remove("tour-temp"));
    return () => cleanups.forEach((c) => c());
  },
  steps(): TourStep[] {
    const card = "#tourSample > li, #queueList > li";
    const openConfig = () => document.querySelector(card)?.querySelector(".qi-config")?.classList.remove("hidden");
    return [
      { id: "drop", target: "#dropZone", title: "tour_drop_t", text: "tour_drop" },
      { id: "card", target: card, title: "tour_card_t", text: "tour_card" },
      { id: "format", target: `:is(${card}) .qi-format-preset`, title: "tour_format_t", text: "tour_format", before: openConfig },
      { id: "config", target: `:is(${card}) .qi-toggle-config`, title: "tour_config_t", text: "tour_config" },
      { id: "convert", target: "#convertAllBtn", title: "tour_convert_t", text: "tour_convert" },
      { id: "presets", target: "#headerPresetsBtn", title: "tour_presets_t", text: "tour_presets" },
      { id: "sidepanel", target: "#openSidePanelBtn", title: "tour_sidepanel_t", text: "tour_sidepanel" },
      { id: "a11y", target: "#a11yBtn", title: "tour_a11y_t", text: "tour_a11y" },
      { id: "settings", target: "#settingsBtn", title: "tour_settings_t", text: "tour_settings" },
      { id: "help", target: "#tourBtn", title: "tour_help_t", text: "tour_help" },
      { id: "log", target: "#logDetails", title: "tour_log_t", text: "tour_log" },
    ];
  },
});

function initA11yAndTour(): void {
  a11yDialog = new A11yDialog({
    getLang: () => lang,
    fillLanguages,
    getLanguageSetting: () => settings.language,
    setLanguage,
    getTheme: () => settings.theme,
    setTheme,
    startTour: () => tour.start(),
  });
  byId("a11yBtn").addEventListener("click", () => a11yDialog!.open());
  byId("settingsA11yBtn").addEventListener("click", () => a11yDialog!.open());
  byId("tourBtn").addEventListener("click", () => tour.start());
  byId("settingsTourBtn").addEventListener("click", () => tour.start());

  // First start after installation: background opens panel.html?welcome in a tab.
  if (params.has("welcome")) {
    history.replaceState(null, "", location.pathname + (params.get("mode") ? `?mode=${params.get("mode")}` : ""));
    if (!isOnboarded()) a11yDialog.open(true);
  }
}

// ---------------------------------------------------------------- initialization
async function init(): Promise<void> {
  settings = await loadSettings(ext.storage.local);
  lang = await loadLang(resolveLang(settings.language));
  applyTheme(settings.theme);
  applyI18n(lang);
  view.setContext(viewContext());

  initSettingsScreen();
  initSidePanelButtons();
  initDropZone();
  initToolbar();
  initA11yAndTour();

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
        log(t(lang, "errorPrefix", { error: msg.message }));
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
    log(t(lang, "errorPrefix", { error: errorMessage(e) }));
  }
}

void init();
