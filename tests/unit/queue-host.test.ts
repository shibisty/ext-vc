import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadLang } from "../../src/shared/i18n";
import { IDBFactory } from "fake-indexeddb";
import { QueueHost, type HostPlatform } from "../../src/host/queue-host";
import { EngineError, type Engine, type EngineCallbacks } from "../../src/host/engine";
import type { EngineResult, EngineTask } from "../../src/engine/protocol";
import { QueueDb, blobKey } from "../../src/shared/db";
import type { HostEvent } from "../../src/shared/messages";
import { DEFAULT_SETTINGS, type Settings } from "../../src/shared/types";
import { config, meta } from "./helpers";

// Russian strings are asserted below; non-English dictionaries load lazily.
beforeAll(() => loadLang("ru"));

class FakeEngine implements Engine {
  tasks: EngineTask[] = [];
  behavior: (task: EngineTask, input: ArrayBuffer) => Promise<EngineResult> = async (task) =>
    task.kind === "convert"
      ? { kind: "convert", output: new TextEncoder().encode("converted").buffer as ArrayBuffer }
      : { kind: "frames", frames: [1, 2, 3].map((i) => ({ name: `frame_000${i}.png`, data: new Uint8Array([i]).buffer as ArrayBuffer })) };
  private rejectCurrent: ((e: Error) => void) | null = null;

  async warmUp() {}
  run(task: EngineTask, input: ArrayBuffer, cb: EngineCallbacks): Promise<EngineResult> {
    this.tasks.push(task);
    cb.onProgress(0.5);
    return new Promise((resolve, reject) => {
      this.rejectCurrent = reject;
      this.behavior(task, input).then(resolve, reject);
    });
  }
  cancel() {
    this.rejectCurrent?.(new EngineError("CANCELLED"));
  }
}

class FakePlatform implements HostPlatform {
  events: HostEvent[] = [];
  downloads: { filename: string; saveAs: boolean; size: number }[] = [];
  badge = "";
  settings: Settings = { ...DEFAULT_SETTINGS, language: "en" };
  failDownloads = false;
  broadcast(e: HostEvent) {
    this.events.push(e);
  }
  setBadge(text: string) {
    this.badge = text;
  }
  async getSettings() {
    return this.settings;
  }
  async download(blob: Blob, filename: string, saveAs: boolean) {
    if (this.failDownloads) throw new Error("disk full");
    this.downloads.push({ filename, saveAs, size: blob.size });
  }
}

let db: QueueDb;
let engine: FakeEngine;
let platform: FakePlatform;
let host: QueueHost;

async function addDraft(id: string, extra = {}, metaExtra = {}) {
  await db.putBlob(blobKey("src", id), new Blob([new Uint8Array(100)]));
  await host.handle({ target: "host", type: "addJob", meta: meta(id, metaExtra), config: config(extra) });
}

beforeEach(async () => {
  db = await QueueDb.open(new IDBFactory());
  engine = new FakeEngine();
  platform = new FakePlatform();
  host = new QueueHost({ db, engine, platform });
  await host.init();
});

describe("QueueHost", () => {
  it("a draft doesn't start on its own; startAll converts, stores the result and downloads it to the folder", async () => {
    await addDraft("a");
    expect(host.getState().queue[0]!.status).toBe("draft");
    expect(engine.tasks).toHaveLength(0);

    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();

    const job = host.getState().queue[0]!;
    expect(job.status).toBe("done");
    expect(job.resultFileName).toBe("a.mp4");
    expect(job.savedPath).toBe("VideoConverter/a.mp4");
    expect(platform.downloads).toEqual([{ filename: "VideoConverter/a.mp4", saveAs: false, size: 9 }]);
    expect(await db.getBlob(blobKey("out", "a"))).toBeTruthy();
    // The source is deleted after success so IndexedDB space doesn't pile up.
    expect(await db.getBlob(blobKey("src", "a"))).toBeUndefined();
    expect(platform.events.some((e) => e.type === "progress")).toBe(true);
  });

  it("ffmpeg args are built from job settings (AAC → .m4a)", async () => {
    await addDraft("a", { format: "aac", presetId: "custom" }, { isAudio: true });
    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();
    const task = engine.tasks[0]!;
    expect(task.kind).toBe("convert");
    if (task.kind === "convert") {
      expect(task.outputName.endsWith(".m4a")).toBe(true);
      expect(task.args).toContain("-vn");
      expect(task.expectedDuration).toBe(10);
    }
    expect(platform.downloads[0]!.filename).toBe("VideoConverter/a.m4a");
  });

  it("edits are accepted only for drafts", async () => {
    await addDraft("a");
    await host.handle({ target: "host", type: "updateJob", id: "a", patch: { format: "webm" } });
    expect(host.getState().queue[0]!.format).toBe("webm");
    engine.behavior = () => new Promise(() => {}); // hangs
    await host.handle({ target: "host", type: "startAll" });
    await host.handle({ target: "host", type: "updateJob", id: "a", patch: { format: "mkv" } });
    expect(host.getState().queue[0]!.format).toBe("webm");
  });

  it("removing a running job cancels the engine and leaves no files", async () => {
    await addDraft("a");
    await addDraft("b");
    let release!: () => void;
    engine.behavior = (task) =>
      task.jobId === "a"
        ? new Promise(() => {})
        : new Promise((resolve) => {
            release = () => resolve({ kind: "convert", output: new ArrayBuffer(4) });
            release();
          });
    await host.handle({ target: "host", type: "startAll" });
    await new Promise((r) => setTimeout(r, 20));
    expect(host.getState().queue[0]!.status).toBe("converting");

    await host.handle({ target: "host", type: "removeJob", id: "a" });
    await host.whenIdle();

    expect(host.getState().queue.map((j) => [j.id, j.status])).toEqual([["b", "done"]]);
    expect((await db.blobKeys()).filter((k) => k.endsWith(":a"))).toEqual([]);
  });

  it("ffmpeg error → localized text, then retry", async () => {
    platform.settings = { ...platform.settings, language: "ru" };
    await addDraft("a");
    engine.behavior = async () => {
      throw new EngineError("ffmpeg exited with code 1", 1);
    };
    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();
    const failed = host.getState().queue[0]!;
    expect(failed.status).toBe("error");
    expect(failed.error).toBe("ffmpeg завершился с кодом 1");
    // The source is kept after an error — otherwise there'd be nothing to retry.
    expect(await db.getBlob(blobKey("src", "a"))).toBeTruthy();

    engine.behavior = async () => ({ kind: "convert", output: new ArrayBuffer(8) });
    await host.handle({ target: "host", type: "retryJob", id: "a" });
    await host.whenIdle();
    expect(host.getState().queue[0]!.status).toBe("done");
  });

  it("if saving fails the job is still done and the result is available for \"Download again\"", async () => {
    platform.failDownloads = true;
    await addDraft("a");
    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();
    const j = host.getState().queue[0]!;
    expect(j.status).toBe("done");
    expect(j.autoSaved).toBe(false);
    expect(await db.getBlob(blobKey("out", "a"))).toBeTruthy();
  });

  it("frame extraction: ZIP is always stored, individual frames only if ZIP is off", async () => {
    platform.settings = { ...platform.settings, framesAsZip: false, downloadFolder: "" };
    await addDraft("a", { kind: "frames", format: "png", frameFormat: "png" });
    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();
    expect(platform.downloads.map((d) => d.filename)).toEqual([
      "a_frames/frame_0001.png",
      "a_frames/frame_0002.png",
      "a_frames/frame_0003.png",
    ]);
    const j = host.getState().queue[0]!;
    expect(j.framesSaved).toBe(3);
    expect(j.resultFileName).toBe("a_frames.zip");
    expect((await db.getBlob(blobKey("out", "a")))!.size).toBeGreaterThan(0);
  });

  it("pause stops the queue after the current job", async () => {
    await addDraft("a");
    await addDraft("b");
    let finishA!: () => void;
    engine.behavior = (task) =>
      task.jobId === "a"
        ? new Promise((resolve) => (finishA = () => resolve({ kind: "convert", output: new ArrayBuffer(1) })))
        : Promise.resolve({ kind: "convert", output: new ArrayBuffer(1) });
    await host.handle({ target: "host", type: "startAll" });
    await new Promise((r) => setTimeout(r, 20));
    await host.handle({ target: "host", type: "pause" });
    finishA();
    await host.whenIdle();
    expect(host.getState().queue.map((j) => j.status)).toEqual(["done", "pending"]);
    await host.handle({ target: "host", type: "resume" });
    await host.whenIdle();
    expect(host.getState().queue.map((j) => j.status)).toEqual(["done", "done"]);
  });

  it("survives a restart: queue is restored paused, orphaned files are deleted", async () => {
    await addDraft("a");
    await addDraft("b");
    engine.behavior = () => new Promise(() => {});
    await host.handle({ target: "host", type: "startAll" });
    await new Promise((r) => setTimeout(r, 20));
    await db.putBlob(blobKey("out", "ghost"), new Blob(["x"]));
    // "Browser was closed": a new host on the same database.
    await new Promise((r) => setTimeout(r, 20));
    const host2 = new QueueHost({ db, engine: new FakeEngine(), platform });
    await host2.init();
    const state = host2.getState();
    expect(state.paused).toBe(true);
    expect(state.queue.map((j) => [j.id, j.status])).toEqual([
      ["a", "pending"],
      ["b", "pending"],
    ]);
    expect(await db.blobKeys()).not.toContain(blobKey("out", "ghost"));
    expect(state.log.at(-1)).toContain("paused");
  });

  it("clearDone removes finished jobs and their results", async () => {
    await addDraft("a");
    await host.handle({ target: "host", type: "startAll" });
    await host.whenIdle();
    await host.handle({ target: "host", type: "clearDone" });
    expect(host.getState().queue).toEqual([]);
    expect(await db.blobKeys()).toEqual([]);
  });
});
