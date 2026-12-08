// Offscreen document (Chrome): the queue lives here. ffmpeg itself runs in
// a separate Worker per job, so the document always stays responsive.

import { QueueHost, type HostPlatform } from "../host/queue-host";
import { QueueDb } from "../shared/db";
import { isHostRequest, listen, type BackgroundRequest, type DownloadResult } from "../shared/messages";
import { normalizeSettings } from "../shared/settings";
import { createEngine } from "../host/create-worker";
import { temporaryBlobUrl } from "../host/blob-urls";
import type { Settings } from "../shared/types";

const toBackground = <T>(msg: BackgroundRequest) => chrome.runtime.sendMessage<BackgroundRequest, T>(msg);

const platform: HostPlatform = {
  broadcast(event) {
    chrome.runtime.sendMessage(event).catch(() => {
      /* no panels are open — that's fine */
    });
  },
  setBadge(text, color) {
    toBackground({ target: "background", type: "setBadge", text, color }).catch(() => {});
  },
  async getSettings() {
    const raw = await toBackground<Partial<Settings>>({ target: "background", type: "getSettings" }).catch(() => ({}));
    return normalizeSettings(raw ?? {});
  },
  async download(blob, filename, saveAs) {
    const url = temporaryBlobUrl(blob, saveAs);
    const res = await toBackground<DownloadResult>({ target: "background", type: "download", url, filename, saveAs });
    if (!res?.ok) throw new Error(res?.error || "download failed");
  },
};

async function main() {
  const db = await QueueDb.open();
  const host = new QueueHost({ db, engine: createEngine(), platform });
  // The listener is registered before init(), but replies wait for the queue to be restored.
  const ready = host.init();
  listen(chrome.runtime, isHostRequest, async (msg) => {
    await ready;
    return host.handle(msg);
  });
  await ready;
}

void main();
