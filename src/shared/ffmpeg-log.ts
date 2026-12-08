// Parsing ffmpeg log lines: input duration and current position → progress 0..1.

export function parseTimestamp(str: string): number | null {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(str);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + parseFloat(m[3]!);
}

/**
 * Watches the log of a single ffmpeg command and computes progress.
 * `expectedDuration` — how many seconds will actually be encoded (accounting for trimming);
 * if not set, it's taken from the first "Duration:" line of the input file.
 */
export class ProgressTracker {
  private total: number;

  constructor(expectedDuration = 0) {
    this.total = expectedDuration > 0 ? expectedDuration : 0;
  }

  /** Returns the new progress if the line contains it, otherwise null. */
  feed(line: string): number | null {
    if (!this.total) {
      const dur = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(line);
      if (dur) {
        const s = parseTimestamp(dur[1]!);
        if (s) this.total = s;
        return null;
      }
    }
    const time = /time=\s*(-?\d+:\d+:\d+(?:\.\d+)?)/.exec(line);
    if (time && this.total > 0) {
      const s = parseTimestamp(time[1]!);
      if (s !== null) return Math.max(0, Math.min(1, s / this.total));
    }
    return null;
  }
}

/** How many seconds the result will have after trimming (for accurate progress). */
export function expectedOutputDuration(duration: number, trim: { start: number; end: number } | null | undefined): number {
  if (!duration) return 0;
  if (!trim) return duration;
  const start = Math.max(0, trim.start || 0);
  const toEnd = !trim.end || trim.end >= Math.floor(duration);
  const end = toEnd ? duration : Math.min(duration, trim.end);
  return Math.max(0, end - start);
}
