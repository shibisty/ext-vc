// Протокол сообщений между панелью (popup/side panel), хостом очереди
// (offscreen-документ в Chrome / фоновая страница в Firefox) и service worker.
// Байты файлов по сообщениям больше НЕ ходят — только метаданные; сами файлы
// лежат в IndexedDB (см. db.ts).

import type { Job, JobConfig, SourceMeta } from "./types";

export interface QueueState {
  queue: Job[];
  paused: boolean;
  engineReady: boolean;
}

/** Панель → хост. */
export type HostRequest =
  | { target: "host"; type: "getState" }
  | { target: "host"; type: "addJob"; meta: SourceMeta; config: JobConfig }
  | { target: "host"; type: "updateJob"; id: string; patch: Partial<JobConfig> }
  | { target: "host"; type: "startAll" }
  | { target: "host"; type: "removeJob"; id: string }
  | { target: "host"; type: "retryJob"; id: string }
  | { target: "host"; type: "clearDone" }
  | { target: "host"; type: "reorder"; orderedIds: string[] }
  | { target: "host"; type: "pause" }
  | { target: "host"; type: "resume" };

/** Хост → все открытые панели (широковещательно). */
export type HostEvent =
  | ({ source: "host"; type: "state" } & QueueState)
  | { source: "host"; type: "progress"; jobId: string; progress: number }
  | { source: "host"; type: "log"; jobId?: string; message: string }
  | { source: "host"; type: "engineReady" }
  | { source: "host"; type: "error"; message: string };

/** Кому угодно → service worker (только Chrome). */
export type BackgroundRequest =
  | { target: "background"; type: "ensureHost" }
  | { target: "background"; type: "download"; url: string; filename: string; saveAs: boolean }
  | { target: "background"; type: "setBadge"; text: string; color: string }
  | { target: "background"; type: "getSettings" };

export type AnyMessage = HostRequest | HostEvent | BackgroundRequest;

export interface DownloadResult {
  ok: boolean;
  downloadId?: number;
  error?: string;
}

export function isHostRequest(m: unknown): m is HostRequest {
  return !!m && typeof m === "object" && (m as { target?: unknown }).target === "host";
}

export function isHostEvent(m: unknown): m is HostEvent {
  return !!m && typeof m === "object" && (m as { source?: unknown }).source === "host";
}

export function isBackgroundRequest(m: unknown): m is BackgroundRequest {
  return !!m && typeof m === "object" && (m as { target?: unknown }).target === "background";
}

type Handler<M> = (msg: M, sender: chrome.runtime.MessageSender) => unknown;

/**
 * Обёртка над onMessage: обработчик возвращает значение или промис; ответ
 * отправляется через sendResponse (`return true`) — так работает и в Chrome,
 * и в Firefox. `undefined` = «не моё сообщение / ответа не будет».
 */
export function listen<M>(
  runtime: typeof chrome.runtime,
  guard: (m: unknown) => m is M,
  handler: Handler<M>,
): void {
  runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
    if (!guard(msg)) return undefined;
    let result: unknown;
    try {
      result = handler(msg, sender);
    } catch (err) {
      sendResponse({ ok: false, error: String((err as Error)?.message ?? err) });
      return undefined;
    }
    if (result === undefined) return undefined;
    Promise.resolve(result).then(
      (value) => sendResponse(value),
      (err) => sendResponse({ ok: false, error: String((err as Error)?.message ?? err) }),
    );
    return true;
  });
}
