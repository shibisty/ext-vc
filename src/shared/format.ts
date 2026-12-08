// Small formatters and utilities shared by the UI and the host.

export function humanSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function humanTime(sec: number | string | null | undefined): string {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function escapeHtml(str: string): string {
  return String(str).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, "") || fileName;
}

/**
 * File name for chrome.downloads: no characters forbidden on Windows, no
 * leading dots/spaces (otherwise downloads.download fails with "Invalid filename").
 */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 180);
  return cleaned || "file";
}

/** Subfolder inside Downloads: each segment is sanitized, ".." and empty ones are dropped. */
export function sanitizeFolder(folder: string): string {
  return folder
    .split(/[\\/]+/)
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .map(safeFileName)
    .join("/");
}

export function withFolder(folder: string, fileName: string): string {
  const f = sanitizeFolder(folder);
  return f ? `${f}/${fileName}` : fileName;
}

export function uuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
