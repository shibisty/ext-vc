// Чтение/запись настроек в storage.local с умолчаниями.

import { DEFAULT_SETTINGS, type Settings } from "./types";
import { sanitizeFolder } from "./format";

export function normalizeSettings(raw: Partial<Record<keyof Settings, unknown>>): Settings {
  const s = { ...DEFAULT_SETTINGS };
  if (raw.language === "ru" || raw.language === "en" || raw.language === "uk" || raw.language === "auto") s.language = raw.language;
  if (raw.theme === "dark" || raw.theme === "light" || raw.theme === "auto") s.theme = raw.theme;
  if (typeof raw.downloadFolder === "string") s.downloadFolder = sanitizeFolder(raw.downloadFolder);
  if (typeof raw.askEachTime === "boolean") s.askEachTime = raw.askEachTime;
  if (typeof raw.framesAsZip === "boolean") s.framesAsZip = raw.framesAsZip;
  if (typeof raw.openSidePanelOnClick === "boolean") s.openSidePanelOnClick = raw.openSidePanelOnClick;
  if (Array.isArray(raw.customPresets)) s.customPresets = raw.customPresets as Settings["customPresets"];
  return s;
}

export const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

export async function loadSettings(storage: chrome.storage.StorageArea): Promise<Settings> {
  return normalizeSettings((await storage.get(SETTINGS_KEYS)) as Partial<Settings>);
}
