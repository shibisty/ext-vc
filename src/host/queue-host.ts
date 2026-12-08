// Queue host: lives in the offscreen document (Chrome) or in the background page
// (Firefox). Holds the queue, runs jobs one at a time, saves the results.
// Everything browser-dependent is moved into HostPlatform — so the class
// is fully testable in Node with a fake engine and platform.

import type { HostEvent, HostRequest, QueueState } from "../shared/messages";
import type { Job, Settings } from "../shared/types";
import type { QueueDb } from "../shared/db";
import { blobKey } from "../shared/db";
import { buildFfmpegArgs, buildFramesArgs, extForFormat, isOutputFormat, mimeForFormat } from "../shared/presets";
import { expectedOutputDuration } from "../shared/ffmpeg-log";
import { baseName, safeFileName, withFolder } from "../shared/format";
import { buildZip } from "../shared/zip";
import { loadLang, resolveLang, t, type Lang } from "../shared/i18n";
import type { Engine } from "./engine";
import { EngineError } from "./engine";
import { applyPatch, badgeFor, createJob, reorder, restoreQueue } from "./queue-ops";

export interface HostPlatform {
  broadcast(event: HostEvent): void;
  setBadge(text: string, color: string): void;
  getSettings(): Promise<Settings>;
  /** Saves a blob to Downloads; filename may include a subfolder. */
  download(blob: Blob, filename: string, saveAs: boolean): Promise<void>;
}

export interface HostDeps {
  db: QueueDb;
  engine: Engine;
  platform: HostPlatform;
  now?: () => number;
}

const LOG_LIMIT = 400;

/** "Downloads/<folder>/" as shown to the user. */
const downloadsPath = (folder: string) => `Downloads/${folder ? folder + "/" : ""}`;

export class QueueHost {
  private queue: Job[] = [];
  private paused = false;
  private processing = false;
  private engineReady = false;
  private log: string[] = [];
  private lang: Lang = "en";
  private readonly now: () => number;
  private persistChain: Promise<void> = Promise.resolve();
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly deps: HostDeps) {
    this.now = deps.now ?? Date.now;
  }

  async init(): Promise<void> {
    const [jobs, order] = await Promise.all([this.deps.db.allJobs(), this.deps.db.getKV<string[]>("order")]);
    const restored = restoreQueue(jobs, order);
    this.queue = restored.queue;
    this.paused = restored.paused;
    await this.dropOrphanBlobs();
    await this.refreshLang();
    if (this.paused) this.pushLog(t(this.lang, "restoredPaused"));
    this.broadcastState();
    this.deps.engine.warmUp().then(
      () => {
        this.engineReady = true;
        this.emit({ source: "host", type: "engineReady" });
      },
      (err) => this.emit({ source: "host", type: "error", message: this.describeError(err) }),
    );
  }

  getState(): QueueState & { log: string[] } {
    return { queue: this.queue, paused: this.paused, engineReady: this.engineReady, log: this.log };
  }

  /** Handler for requests from the panel. Returns a response (for getState) or ok. */
  async handle(req: HostRequest): Promise<unknown> {
    switch (req.type) {
      case "getState":
        return this.getState();

      case "addJob": {
        if (this.find(req.meta.id)) return { ok: true };
        this.queue.push(createJob(req.meta, req.config, this.now()));
        this.changed();
        return { ok: true };
      }

      case "updateJob": {
        const job = this.find(req.id);
        if (job && applyPatch(job, req.patch)) this.changed();
        return { ok: true };
      }

      case "startAll":
        for (const j of this.queue) if (j.status === "draft") j.status = "pending";
        this.changed();
        void this.process();
        return { ok: true };

      case "removeJob": {
        const job = this.find(req.id);
        if (!job) return { ok: true };
        if (job.status === "converting") this.deps.engine.cancel();
        this.queue = this.queue.filter((j) => j.id !== req.id);
        await this.deps.db.deleteJob(req.id);
        this.changed();
        return { ok: true };
      }

      case "retryJob": {
        const job = this.find(req.id);
        if (job?.status === "error") {
          job.status = "pending";
          job.error = null;
          job.progress = 0;
          this.changed();
          void this.process();
        }
        return { ok: true };
      }

      case "clearDone": {
        const done = this.queue.filter((j) => j.status === "done");
        this.queue = this.queue.filter((j) => j.status !== "done");
        await Promise.all(done.map((j) => this.deps.db.deleteJob(j.id)));
        this.changed();
        return { ok: true };
      }

      case "reorder":
        this.queue = reorder(this.queue, req.orderedIds);
        this.changed();
        return { ok: true };

      case "pause":
        this.paused = true;
        this.changed();
        return { ok: true };

      case "resume":
        this.paused = false;
        this.changed();
        void this.process();
        return { ok: true };
    }
  }

  /** For tests: wait until the queue stops processing. */
  whenIdle(): Promise<void> {
    if (!this.processing) return this.persistChain;
    return new Promise<void>((resolve) => this.idleWaiters.push(resolve)).then(() => this.persistChain);
  }

  // ---------------------------------------------------------------------------

  /** Files of jobs that are no longer in the queue (e.g. the browser closed mid-removal). */
  private async dropOrphanBlobs(): Promise<void> {
    const ids = new Set(this.queue.map((j) => j.id));
    const keys = await this.deps.db.blobKeys();
    await Promise.all(keys.filter((k) => !ids.has(k.slice(k.indexOf(":") + 1))).map((k) => this.deps.db.deleteBlob(k)));
  }

  /** The job may have been removed from the queue during async steps before/after the engine. */
  private assertAlive(job: Job): void {
    if (!this.find(job.id)) throw new Error("CANCELLED");
  }

  private find(id: string): Job | undefined {
    return this.queue.find((j) => j.id === id);
  }

  private emit(event: HostEvent): void {
    this.deps.platform.broadcast(event);
  }

  private pushLog(line: string, jobId?: string): void {
    this.log.push(line);
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
    this.emit({ source: "host", type: "log", jobId, message: line });
  }

  private broadcastState(): void {
    this.emit({ source: "host", type: "state", queue: this.queue, paused: this.paused, engineReady: this.engineReady });
    const badge = badgeFor(this.queue);
    this.deps.platform.setBadge(badge.text, badge.color);
  }

  /** State changed: broadcast and (sequentially) save to IndexedDB. */
  private changed(): void {
    this.broadcastState();
    const snapshot = this.queue.map((j) => ({ ...j }));
    const order = snapshot.map((j) => j.id);
    this.persistChain = this.persistChain
      .then(() => this.deps.db.putJobs(snapshot))
      .then(() => this.deps.db.setKV("order", order))
      .catch((err) => this.pushLog(t(this.lang, "errorPrefix", { error: this.describeError(err) })));
  }

  private setProgress(job: Job, progress: number): void {
    job.progress = progress;
    this.emit({ source: "host", type: "progress", jobId: job.id, progress });
    const badge = badgeFor(this.queue);
    this.deps.platform.setBadge(badge.text, badge.color);
  }

  private async refreshLang(): Promise<Settings> {
    const settings = await this.deps.platform.getSettings();
    this.lang = await loadLang(resolveLang(settings.language));
    return settings;
  }

  private describeError(err: unknown): string {
    const raw = String((err as Error)?.message ?? err);
    if (err instanceof EngineError && err.code !== undefined) return t(this.lang, "exitCode", { code: err.code });
    if (raw === "CANCELLED") return t(this.lang, "cancelled");
    if (raw.startsWith("NO_OUTPUT")) return t(this.lang, "noOutput");
    if (raw === "NO_FRAMES") return t(this.lang, "noFrames");
    if (raw === "SOURCE_MISSING") return t(this.lang, "storageMissing");
    if (raw === "CORE_MISSING") return t(this.lang, "coreMissing");
    return raw;
  }

  private async process(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      for (;;) {
        if (this.paused) break;
        const job = this.queue.find((j) => j.status === "pending");
        if (!job) break;
        await this.runJob(job);
      }
    } finally {
      this.processing = false;
      const waiters = this.idleWaiters.splice(0);
      waiters.forEach((w) => w());
    }
  }

  private async runJob(job: Job): Promise<void> {
    job.status = "converting";
    job.progress = 0;
    job.error = null;
    this.changed();
    const settings = await this.refreshLang();

    try {
      const src = await this.deps.db.getBlob(blobKey("src", job.id));
      if (!src) throw new Error("SOURCE_MISSING");
      const input = await src.arrayBuffer();
      this.assertAlive(job);
      if (job.kind === "frames") await this.runFrames(job, input, settings);
      else await this.runConvert(job, input, settings);
      // The job may have been removed from the queue while it was running.
      if (!this.find(job.id)) return;
      job.status = "done";
      job.progress = 1;
      // The source is no longer needed (retry is only possible for errors) — free up the space.
      await this.deps.db.deleteBlob(blobKey("src", job.id));
    } catch (err) {
      if (!this.find(job.id)) return;
      job.status = "error";
      job.error = this.describeError(err);
      this.pushLog(t(this.lang, "errorPrefix", { error: `${job.name}: ${job.error}` }), job.id);
    }
    this.changed();
  }

  private inputName(job: Job): string {
    const m = /\.([a-z0-9]{1,5})$/i.exec(job.name);
    return `in_${job.id.slice(0, 8)}${m ? "." + m[1]!.toLowerCase() : ""}`;
  }

  private async runConvert(job: Job, input: ArrayBuffer, settings: Settings): Promise<void> {
    const format = String(job.format);
    if (!isOutputFormat(format)) throw new Error(`unknown format ${format}`);
    const ext = extForFormat(format);
    const outputName = `out_${job.id.slice(0, 8)}.${ext}`;
    const inputName = this.inputName(job);
    const args = buildFfmpegArgs({ ...job, format, inputName, outputName });

    const result = await this.deps.engine.run(
      { kind: "convert", jobId: job.id, args, inputName, outputName, expectedDuration: expectedOutputDuration(job.duration, job.trim) },
      input,
      { onProgress: (p) => this.setProgress(job, p), onLog: (line) => this.pushLog(line, job.id) },
    );
    if (result.kind !== "convert") throw new Error("unexpected engine result");
    this.assertAlive(job);

    const mime = mimeForFormat(format);
    const blob = new Blob([result.output], { type: mime });
    await this.deps.db.putBlob(blobKey("out", job.id), blob);
    job.resultFormat = format;
    job.resultMime = mime;
    job.resultSizeBytes = blob.size;
    job.resultFileName = safeFileName(`${baseName(job.name)}.${ext}`);

    const filename = withFolder(settings.downloadFolder, job.resultFileName);
    try {
      await this.deps.platform.download(blob, filename, settings.askEachTime);
      job.autoSaved = true;
      job.savedPath = settings.askEachTime ? null : filename;
      this.pushLog(
        settings.askEachTime ? t(this.lang, "askEachTimeSaved") : t(this.lang, "savedLog", { path: downloadsPath(settings.downloadFolder) }),
        job.id,
      );
    } catch (err) {
      job.autoSaved = false;
      this.pushLog(t(this.lang, "saveFailed", { error: this.describeError(err) }), job.id);
    }
  }

  private async runFrames(job: Job, input: ArrayBuffer, settings: Settings): Promise<void> {
    const ext = job.frameFormat === "jpg" ? "jpg" : "png";
    const framePrefix = `frm_${job.id.slice(0, 8)}_`;
    const inputName = this.inputName(job);
    const args = buildFramesArgs({ inputName, pattern: `${framePrefix}%04d.${ext}`, interval: job.frameInterval, frameFormat: ext });

    const result = await this.deps.engine.run(
      { kind: "frames", jobId: job.id, args, inputName, framePrefix, ext },
      input,
      { onProgress: (p) => this.setProgress(job, p * 0.9), onLog: (line) => this.pushLog(line, job.id) },
    );
    if (result.kind !== "frames") throw new Error("unexpected engine result");
    this.assertAlive(job);

    const base = safeFileName(baseName(job.name));
    const zip = new Blob([buildZip(result.frames.map((f) => ({ name: f.name, data: new Uint8Array(f.data) })))], {
      type: "application/zip",
    });
    // Always keep the ZIP — "Download again" works from it.
    await this.deps.db.putBlob(blobKey("out", job.id), zip);
    job.resultFormat = "zip";
    job.resultMime = "application/zip";
    job.resultSizeBytes = zip.size;
    job.resultFileName = `${base}_frames.zip`;
    job.framesSaved = result.frames.length;

    if (settings.framesAsZip) {
      const filename = withFolder(settings.downloadFolder, job.resultFileName);
      try {
        await this.deps.platform.download(zip, filename, false);
        job.savedPath = filename;
        job.autoSaved = true;
        this.pushLog(t(this.lang, "framesZipSaved", { n: result.frames.length, path: downloadsPath(settings.downloadFolder) }), job.id);
      } catch (err) {
        job.autoSaved = false;
        this.pushLog(t(this.lang, "saveFailed", { error: this.describeError(err) }), job.id);
      }
    } else {
      const mime = mimeForFormat(ext);
      let saved = 0;
      for (const [i, frame] of result.frames.entries()) {
        try {
          await this.deps.platform.download(
            new Blob([frame.data], { type: mime }),
            withFolder(settings.downloadFolder, `${base}_frames/${frame.name}`),
            false,
          );
          saved++;
        } catch (err) {
          this.pushLog(`${frame.name}: ${t(this.lang, "saveFailed", { error: this.describeError(err) })}`, job.id);
        }
        this.setProgress(job, 0.9 + (0.1 * (i + 1)) / result.frames.length);
      }
      job.autoSaved = saved > 0;
      job.savedPath = saved ? withFolder(settings.downloadFolder, `${base}_frames/`) : null;
      this.pushLog(t(this.lang, "framesSaved", { n: saved }), job.id);
    }
  }
}
