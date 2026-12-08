// Service worker (Chrome MV3). It's unloaded when idle, so it stores
// nothing. Its jobs: bring up the offscreen document (where the queue lives) and make
// API calls on its behalf that offscreen pages can't access (they only have
// chrome.runtime): downloads, action (badge), storage.

import { listen, isBackgroundRequest, type DownloadResult } from "../shared/messages";
import { loadSettings } from "../shared/settings";
import { errorMessage } from "../shared/api";

const OFFSCREEN_URL = "offscreen.html";
const WELCOME_URL = "panel.html?welcome&mode=tab";
let creating: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL(OFFSCREEN_URL);
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (existing.length) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: [chrome.offscreen.Reason.WORKERS, chrome.offscreen.Reason.BLOBS],
      justification: "Runs ffmpeg.wasm in a Worker to convert the user's local video/audio files.",
    })
    .catch((e) => {
      if (!/single offscreen/i.test(errorMessage(e))) throw e;
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

async function applyPanelBehavior(): Promise<void> {
  const settings = await loadSettings(chrome.storage.local);
  await chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: settings.openSidePanelOnClick }).catch(() => {});
}

chrome.runtime.onInstalled.addListener((details) => {
  void ensureOffscreen().catch(() => {});
  // First installation: open the welcome page (language, accessibility settings, tour).
  if (details.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL(WELCOME_URL) });
});
chrome.runtime.onStartup.addListener(() => void ensureOffscreen().catch(() => {}));
void ensureOffscreen().catch(() => {});
void applyPanelBehavior();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.openSidePanelOnClick) void applyPanelBehavior();
});

listen(chrome.runtime, isBackgroundRequest, async (msg): Promise<unknown> => {
  switch (msg.type) {
    case "ensureHost":
      await ensureOffscreen();
      return { ok: true };
    case "getSettings":
      return loadSettings(chrome.storage.local);
    case "setBadge":
      await chrome.action.setBadgeText({ text: msg.text });
      await chrome.action.setBadgeBackgroundColor({ color: msg.color });
      return { ok: true };
    case "download":
      try {
        // The URL is a blob: from this extension's offscreen document.
        const downloadId = await chrome.downloads.download({
          url: msg.url,
          filename: msg.filename,
          saveAs: msg.saveAs,
          conflictAction: "uniquify",
        });
        return { ok: true, downloadId } satisfies DownloadResult;
      } catch (e) {
        return { ok: false, error: errorMessage(e) } satisfies DownloadResult;
      }
  }
});
