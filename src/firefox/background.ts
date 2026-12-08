// Firefox background page (MV2, persistent). Firefox has no chrome.offscreen,
// but it has a persistent background page with DOM and Worker — it plays the role
// of the offscreen document: the queue lives here, and all APIs are available directly.

import { QueueHost, type HostPlatform } from "../host/queue-host";
import { QueueDb } from "../shared/db";
import { isBackgroundRequest, isHostRequest, listen } from "../shared/messages";
import { loadSettings } from "../shared/settings";
import { createEngine } from "../host/create-worker";
import { temporaryBlobUrl } from "../host/blob-urls";
import { ext } from "../shared/api";

type BrowserActionApi = {
  setBadgeText(d: { text: string }): Promise<void>;
  setBadgeBackgroundColor(d: { color: string }): Promise<void>;
};
const browserAction = (ext as unknown as { browserAction: BrowserActionApi }).browserAction;

const platform: HostPlatform = {
  broadcast(event) {
    ext.runtime.sendMessage(event).catch(() => {});
  },
  setBadge(text, color) {
    browserAction.setBadgeText({ text }).catch(() => {});
    browserAction.setBadgeBackgroundColor({ color }).catch(() => {});
  },
  getSettings: () => loadSettings(ext.storage.local),
  async download(blob, filename, saveAs) {
    const url = temporaryBlobUrl(blob, saveAs);
    await ext.downloads.download({ url, filename, saveAs, conflictAction: "uniquify" });
  },
};

async function main() {
  const db = await QueueDb.open();
  const host = new QueueHost({ db, engine: createEngine(), platform });
  const ready = host.init();
  listen(ext.runtime, isHostRequest, async (msg) => {
    await ready;
    return host.handle(msg);
  });
  listen(ext.runtime, isBackgroundRequest, async (msg) => {
    if (msg.type === "getSettings") return loadSettings(ext.storage.local);
    return { ok: true };
  });
  await ready;
}

// First installation: open the welcome page (language, accessibility settings, tour).
ext.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void ext.tabs.create({ url: ext.runtime.getURL("panel.html?welcome&mode=tab") });
});

void main();
