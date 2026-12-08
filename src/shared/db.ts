// IndexedDB storage for the queue. Shared by all extension pages (same origin):
// the panel puts the source File straight in here, the queue host reads it from here, and
// the conversion result goes here too. This replaced the old scheme of base64
// and sending 8 MB chunks via runtime.sendMessage: no 33% bloat, no copies of
// the whole video in memory, and the queue survives a browser restart.

import type { Job } from "./types";

const DB_NAME = "video-converter";
const DB_VERSION = 1;
const JOBS = "jobs";
const BLOBS = "blobs";
const KV = "kv";

export type BlobKind = "src" | "out";
export const blobKey = (kind: BlobKind, id: string) => `${kind}:${id}`;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}

export class QueueDb {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB, name = DB_NAME): Promise<QueueDb> {
    const open = factory.open(name, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
    };
    return new QueueDb(await req(open));
  }

  close(): void {
    this.db.close();
  }

  async putJobs(jobs: Job[]): Promise<void> {
    const tx = this.db.transaction(JOBS, "readwrite");
    const store = tx.objectStore(JOBS);
    for (const job of jobs) store.put(job);
    await done(tx);
  }

  async deleteJob(id: string): Promise<void> {
    const tx = this.db.transaction([JOBS, BLOBS], "readwrite");
    tx.objectStore(JOBS).delete(id);
    tx.objectStore(BLOBS).delete(blobKey("src", id));
    tx.objectStore(BLOBS).delete(blobKey("out", id));
    await done(tx);
  }

  async allJobs(): Promise<Job[]> {
    const tx = this.db.transaction(JOBS, "readonly");
    return req(tx.objectStore(JOBS).getAll() as IDBRequest<Job[]>);
  }

  async putBlob(key: string, blob: Blob): Promise<void> {
    const tx = this.db.transaction(BLOBS, "readwrite");
    tx.objectStore(BLOBS).put(blob, key);
    await done(tx);
  }

  async getBlob(key: string): Promise<Blob | undefined> {
    const tx = this.db.transaction(BLOBS, "readonly");
    return req(tx.objectStore(BLOBS).get(key) as IDBRequest<Blob | undefined>);
  }

  async deleteBlob(key: string): Promise<void> {
    const tx = this.db.transaction(BLOBS, "readwrite");
    tx.objectStore(BLOBS).delete(key);
    await done(tx);
  }

  async blobKeys(): Promise<string[]> {
    const tx = this.db.transaction(BLOBS, "readonly");
    return (await req(tx.objectStore(BLOBS).getAllKeys())).map(String);
  }

  async getKV<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction(KV, "readonly");
    return req(tx.objectStore(KV).get(key) as IDBRequest<T | undefined>);
  }

  async setKV(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction(KV, "readwrite");
    tx.objectStore(KV).put(value, key);
    await done(tx);
  }
}
