// Генерация manifest.json под цель сборки. Chrome — MV3 (service worker +
// offscreen-документ + side panel). Firefox — MV2 с постоянной фоновой
// страницей: offscreen API там нет, а фоновая страница MV3 в Firefox
// выгружается по простою и убила бы конвертацию посреди файла.

export type Target = "chrome" | "firefox";

const ICONS = { 16: "icons/icon16.png", 48: "icons/icon48.png", 128: "icons/icon128.png" };
const CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

export const GECKO_ID = "video-converter@shibisty";

export function buildManifest(target: Target, version: string): Record<string, unknown> {
  const common = {
    name: "Video Converter (ffmpeg.wasm)",
    version,
    description: "Очередь конвертации видео/аудио прямо в браузере на базе ffmpeg.wasm. Без загрузки на сервер.",
    icons: ICONS,
  };
  const action = { default_popup: "panel.html", default_icon: ICONS, default_title: "Video Converter" };

  if (target === "chrome") {
    return {
      manifest_version: 3,
      ...common,
      minimum_chrome_version: "116",
      action,
      background: { service_worker: "background.js", type: "module" },
      side_panel: { default_path: "panel.html?mode=sidepanel" },
      permissions: ["offscreen", "storage", "unlimitedStorage", "downloads", "sidePanel"],
      content_security_policy: { extension_pages: `${CSP}; worker-src 'self'` },
    };
  }

  return {
    manifest_version: 2,
    ...common,
    browser_action: action,
    background: { page: "background.html", persistent: true },
    sidebar_action: {
      default_panel: "panel.html?mode=sidepanel",
      default_icon: ICONS,
      default_title: "Video Converter",
      open_at_install: false,
    },
    permissions: ["storage", "unlimitedStorage", "downloads"],
    content_security_policy: CSP,
    browser_specific_settings: {
      gecko: {
        id: GECKO_ID,
        strict_min_version: "115.0",
        // Расширение ничего никуда не отправляет — всё локально.
        data_collection_permissions: { required: ["none"] },
      },
    },
  };
}
