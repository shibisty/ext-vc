// Sends requests to the queue host. In Chrome the host is an offscreen document
// that may not exist yet (the service worker creates it), so the first request
// goes through ensureHost and is retried until a receiver appears.

import { ext, errorMessage } from "../shared/api";
import type { BackgroundRequest, HostRequest } from "../shared/messages";

type Req = HostRequest extends infer R ? (R extends HostRequest ? Omit<R, "target"> : never) : never;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function ensureHost(): Promise<void> {
  await ext.runtime.sendMessage({ target: "background", type: "ensureHost" } satisfies BackgroundRequest).catch(() => {});
}

export async function sendToHost<T = unknown>(req: Req, attempts = 20): Promise<T> {
  const msg = { target: "host", ...req } as HostRequest;
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await ext.runtime.sendMessage(msg);
      // undefined = no receiver yet (offscreen document is starting up).
      if (res !== undefined) return res as T;
    } catch (e) {
      lastError = e;
      if (/length|size|exceeded/i.test(errorMessage(e))) throw e;
    }
    if (i === 0) await ensureHost();
    await sleep(150);
  }
  throw lastError ?? new Error("queue host is not responding");
}
