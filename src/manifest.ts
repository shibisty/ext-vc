// Generates manifest.json for the build target. Chrome — MV3 (service worker +
// offscreen document + side panel). Firefox — MV2 with a persistent background
// page: there's no offscreen API there, and an MV3 background page in Firefox
// is unloaded when idle and would kill a conversion mid-file.

export type Target = "chrome" | "firefox";

const ICONS = { 16: "icons/icon16.png", 48: "icons/icon48.png", 128: "icons/icon128.png" };
const CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

export const GECKO_ID = "video-converter@shibisty";

// The name and description come from public/_locales/<code>/messages.json (54 locales), generated
// from the interface dictionaries by scripts/store-locales.mjs.

export function buildManifest(target: Target, version: string): Record<string, unknown> {
  const common = {
    name: "__MSG_appName__",
    version,
    description: "__MSG_appDesc__",
    default_locale: "en",
    icons: ICONS,
  };
  const action = { default_popup: "panel.html", default_icon: ICONS, default_title: "__MSG_appName__" };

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
      default_title: "__MSG_appName__",
      open_at_install: false,
    },
    permissions: ["storage", "unlimitedStorage", "downloads"],
    content_security_policy: CSP,
    browser_specific_settings: {
      gecko: {
        id: GECKO_ID,
        strict_min_version: "115.0",
        // The extension doesn't send anything anywhere — everything is local.
        data_collection_permissions: { required: ["none"] },
      },
    },
  };
}
