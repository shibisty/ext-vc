// Метаданные и превью-кадр локального файла через <video>/<audio> и canvas.

export interface Probe {
  duration: number;
  width: number;
  height: number;
  thumbDataUrl: string | null;
  thumbTime: number;
  isAudio: boolean;
}

const THUMB_MAX_W = 320;

function drawThumb(video: HTMLVideoElement): string | null {
  try {
    const w = video.videoWidth || 320;
    const h = video.videoHeight || 180;
    const scale = Math.min(1, THUMB_MAX_W / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

function looksLikeAudio(file: File): boolean {
  if (file.type.startsWith("audio/")) return true;
  if (file.type.startsWith("video/")) return false;
  return /\.(mp3|wav|ogg|oga|opus|aac|m4a|flac|wma|amr)$/i.test(file.name);
}

export function probeFile(file: File): Promise<Probe> {
  const empty: Probe = { duration: 0, width: 0, height: 0, thumbDataUrl: null, thumbTime: 0, isAudio: looksLikeAudio(file) };
  const url = URL.createObjectURL(file);
  const run = new Promise<Probe>((resolve) => {
    if (empty.isAudio) {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      audio.onloadedmetadata = () => resolve({ ...empty, duration: finite(audio.duration) });
      audio.onerror = () => resolve(empty);
      audio.src = url;
      return;
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      const base = { ...empty, duration: finite(video.duration), width: video.videoWidth, height: video.videoHeight };
      // Видео без видеодорожки (например, .mp4 только со звуком) — считаем аудио.
      if (!video.videoWidth) return resolve({ ...base, isAudio: true });
      video.onseeked = () => resolve({ ...base, thumbDataUrl: drawThumb(video), thumbTime: video.currentTime });
      video.currentTime = base.duration / 2;
    };
    video.onerror = () => resolve(empty);
    video.src = url;
  });
  // Неподдерживаемый браузером контейнер (mkv/avi/flv…) может не дать ни одного события.
  return withTimeout(run, 8000, empty).finally(() => URL.revokeObjectURL(url));
}

export function captureFrame(blob: Blob, atSeconds: number): Promise<string | null> {
  const url = URL.createObjectURL(blob);
  const run = new Promise<string | null>((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      video.onseeked = () => resolve(drawThumb(video));
      video.currentTime = Math.max(0, Math.min(atSeconds, (finite(video.duration) || atSeconds) - 0.05));
    };
    video.onerror = () => resolve(null);
    video.src = url;
  });
  return withTimeout(run, 8000, null).finally(() => URL.revokeObjectURL(url));
}

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}
