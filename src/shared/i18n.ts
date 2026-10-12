// Локализация ru/en/uk. Словари типизированы: у en полный набор ключей,
// у остальных — тот же набор (проверяется тестом tests/unit/i18n.test.ts).

export type Lang = "ru" | "en" | "uk";
type Value = string | ((...args: never[]) => string);

export function plural(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
  return forms[2];
}

const en = {
  appTitle: "Transcode",
  tagline: "LOCAL · IN-BROWSER · FFMPEG.WASM",
  dropHint: "Drop files here",
  dropHintSub: "or click to choose (multiple allowed)",
  queueEmpty: "Queue is empty",
  overall: "Overall progress",
  convertAll: "Convert all",
  pause: "Pause",
  resume: "Resume",
  clearDone: "Clear finished",
  formatPreset: "Format / preset",
  presetGroupLabel: "Presets",
  myPresetsGroupLabel: "My presets",
  videoGroupLabel: "Video",
  audioGroupLabel: "Audio",
  framesGroupLabel: "Storyboard",
  framesPng: "Frames (PNG)",
  framesJpg: "Frames (JPG)",
  fineTune: "Fine-tune",
  resolution: "Resolution",
  resolutionSource: "Source",
  videoBitrate: "Video bitrate",
  audioBitrate: "Audio bitrate",
  fps: "Frame rate",
  crf: "Quality (CRF)",
  trimCrop: "Trim & crop",
  cropReset: "Reset",
  cropPreviewTime: "Preview frame, sec",
  storyboardEvery: "Every, sec",
  settings: "Settings",
  language: "Language",
  languageAuto: "Auto (browser)",
  theme: "Theme",
  themeDark: "Dark",
  themeLight: "Light",
  themeAuto: "System",
  back: "Back",
  add: "Add",
  configure: "Settings for this file",
  dragToReorder: "Drag to reorder",
  statusPending: "queued",
  statusConverting: "converting",
  statusDone: "done",
  statusError: "error",
  statusUploading: "adding…",
  remove: "Remove",
  retry: "Retry",
  engineReady: "Engine ready",
  log: "Log",
  openInSidePanel: "Open in side panel",
  pinSidePanel: "Always open in side panel",
  presetsManage: "My presets",
  presetsTitle: "My presets",
  presetsEmpty: "You don't have any custom presets yet",
  presetsNameLabel: "Name",
  presetsSave: "Save",
  presetsCancel: "Cancel",
  presetsDelete: "Delete",
  presetsEdit: "Edit",
  filesCount: (n: number) => `${n} file${n === 1 ? "" : "s"}`,
  warnLargeFile:
    "This file is over 400 MB — in-browser conversion may run out of memory or take a very long time. Desktop ffmpeg is recommended for files this size.",
  autoSavedTo: (path: string) => `Saved to Downloads/${path}`,
  askEachTimeSaved: "Save dialog opened",
  downloadAgain: "Download again",
  downloadFolder: "Save folder (inside Downloads)",
  downloadFolderHint:
    "Browsers can't save outside the Downloads folder — this is a subfolder inside it. Leave empty to save directly into Downloads.",
  askEachTime: "Ask where to save every file (instead of auto-saving)",
  framesAsZip: "Pack storyboard frames into one ZIP file",
  busyHint: "Converting in the background — you can close this window, the queue keeps going.",
  restoredPaused: "The queue was restored after a browser restart and is paused. Press “Resume” to continue.",
  interrupted: "Interrupted: the browser was closed during conversion",
  cancelled: "cancelled by user",
  addFailed: (name: string, err: string) => `⚠ Could not add “${name}”: ${err}`,
  sidePanelFailed: (err: string) => `Could not open the side panel: ${err}`,
  errorPrefix: (err: string) => `Error: ${err}`,
  savedLog: (folder: string) => `Saved to Downloads${folder ? "/" + folder : ""}/`,
  saveFailed: (err: string) => `Could not save the file: ${err}`,
  framesZipSaved: (n: number, folder: string) => `${n} frames saved to Downloads${folder ? "/" + folder : ""}/ as one ZIP`,
  framesSaved: (n: number) => `Frames saved: ${n}`,
  framesCount: (n: number) => `${n} frames`,
  noOutput: "ffmpeg did not produce an output file",
  noFrames: "ffmpeg did not produce any frames",
  exitCode: (code: number) => `ffmpeg exited with code ${code}`,
  storageMissing: "The source file is no longer available — remove it and add it again",
  preset_web: "For Web",
  preset_web_desc: "MP4 (H.264/AAC), up to 1080p, balanced bitrate — fits most websites and social networks.",
  preset_nokia: "For Nokia",
  preset_nokia_desc:
    "Old feature-phone style: 3GP, tiny 176×144, low bitrate. Not a byte-exact copy of the original format (this ffmpeg build has no AMR audio codec), but the spirit and limits are the same.",
  preset_sonyericsson: "For Sony Ericsson",
  preset_sonyericsson_desc: "Mid-2000s phone style: 3GP, QVGA 320×240, a bit higher bitrate than the “Nokia” preset.",
  preset_custom: "Custom",
  preset_custom_desc: "Full manual control over encoding parameters.",
  gifLabel: "GIF (animation)",
};

export type I18nKey = keyof typeof en;
type Dict = { [K in I18nKey]: (typeof en)[K] };

const ru: Dict = {
  appTitle: "Transcode",
  tagline: "ЛОКАЛЬНО · В БРАУЗЕРЕ · FFMPEG.WASM",
  dropHint: "Перетащите файлы сюда",
  dropHintSub: "или нажмите, чтобы выбрать (можно несколько)",
  queueEmpty: "Очередь пуста",
  overall: "Общий прогресс",
  convertAll: "Конвертировать всё",
  pause: "Пауза",
  resume: "Продолжить",
  clearDone: "Убрать завершённые",
  formatPreset: "Формат / пресет",
  presetGroupLabel: "Пресеты",
  myPresetsGroupLabel: "Мои пресеты",
  videoGroupLabel: "Видео",
  audioGroupLabel: "Аудио",
  framesGroupLabel: "Раскадровка",
  framesPng: "Кадры (PNG)",
  framesJpg: "Кадры (JPG)",
  fineTune: "Тонкая настройка",
  resolution: "Разрешение",
  resolutionSource: "Исходное",
  videoBitrate: "Битрейт видео",
  audioBitrate: "Битрейт звука",
  fps: "Кадров в секунду",
  crf: "Качество (CRF)",
  trimCrop: "Обрезка и кроп",
  cropReset: "Сбросить",
  cropPreviewTime: "Кадр для примера, сек",
  storyboardEvery: "Каждые, сек",
  settings: "Настройки",
  language: "Язык",
  languageAuto: "Авто (браузер)",
  theme: "Тема",
  themeDark: "Тёмная",
  themeLight: "Светлая",
  themeAuto: "Системная",
  back: "Назад",
  add: "Добавить",
  configure: "Настройки файла",
  dragToReorder: "Перетащите, чтобы изменить порядок",
  statusPending: "в очереди",
  statusConverting: "конвертация",
  statusDone: "готово",
  statusError: "ошибка",
  statusUploading: "добавляется…",
  remove: "Убрать",
  retry: "Повторить",
  engineReady: "Движок готов",
  log: "Журнал",
  openInSidePanel: "Открыть в боковой панели",
  pinSidePanel: "Всегда открывать в боковой панели",
  presetsManage: "Мои пресеты",
  presetsTitle: "Мои пресеты",
  presetsEmpty: "У вас пока нет своих пресетов",
  presetsNameLabel: "Название",
  presetsSave: "Сохранить",
  presetsCancel: "Отмена",
  presetsDelete: "Удалить",
  presetsEdit: "Изменить",
  filesCount: (n: number) => `${n} ${plural(n, ["файл", "файла", "файлов"])}`,
  warnLargeFile:
    "Файл больше 400 МБ — конвертация в браузере может не справиться (не хватит памяти или займёт очень долго). Для таких файлов лучше настольный ffmpeg.",
  autoSavedTo: (path: string) => `Сохранено в Downloads/${path}`,
  askEachTimeSaved: "Открыт диалог сохранения",
  downloadAgain: "Скачать ещё раз",
  downloadFolder: "Папка сохранения (внутри Downloads)",
  downloadFolderHint:
    "Браузер не даёт сохранять файлы вне папки Downloads — это подпапка внутри неё. Оставьте пустым, чтобы сохранять прямо в Downloads.",
  askEachTime: "Каждый раз спрашивать, куда сохранить (вместо автосохранения)",
  framesAsZip: "Паковать кадры раскадровки в один ZIP-файл",
  busyHint: "Идёт конвертация в фоне — окно можно закрыть, очередь продолжит работу.",
  restoredPaused: "Очередь восстановлена после перезапуска браузера и стоит на паузе. Нажмите «Продолжить».",
  interrupted: "Прервано: браузер был закрыт во время конвертации",
  cancelled: "отменено пользователем",
  addFailed: (name: string, err: string) => `⚠ Не удалось добавить «${name}»: ${err}`,
  sidePanelFailed: (err: string) => `Не удалось открыть боковую панель: ${err}`,
  errorPrefix: (err: string) => `Ошибка: ${err}`,
  savedLog: (folder: string) => `Сохранено в Downloads${folder ? "/" + folder : ""}/`,
  saveFailed: (err: string) => `Не удалось сохранить файл: ${err}`,
  framesZipSaved: (n: number, folder: string) =>
    `${n} ${plural(n, ["кадр", "кадра", "кадров"])} сохранено в Downloads${folder ? "/" + folder : ""}/ одним ZIP`,
  framesSaved: (n: number) => `Сохранено кадров: ${n}`,
  framesCount: (n: number) => `${n} ${plural(n, ["кадр", "кадра", "кадров"])}`,
  noOutput: "ffmpeg не создал выходной файл",
  noFrames: "ffmpeg не создал ни одного кадра",
  exitCode: (code: number) => `ffmpeg завершился с кодом ${code}`,
  storageMissing: "Исходный файл больше недоступен — уберите его и добавьте заново",
  preset_web: "Для Web",
  preset_web_desc: "MP4 (H.264/AAC), до 1080p, сбалансированный битрейт — подходит для большинства сайтов и соцсетей.",
  preset_nokia: "Для Nokia",
  preset_nokia_desc:
    "Стилизация под старые кнопочные телефоны: 3GP, крошечное разрешение 176×144, низкий битрейт. Не побайтовая копия оригинального формата (в этой сборке ffmpeg нет кодека AMR для звука), но по духу и ограничениям — то самое.",
  preset_sonyericsson: "Для Sony Ericsson",
  preset_sonyericsson_desc: "Стилизация под телефоны середины 2000-х: 3GP, QVGA 320×240, чуть выше битрейт, чем у пресета «Nokia».",
  preset_custom: "Свой вариант",
  preset_custom_desc: "Полный ручной контроль над параметрами кодирования.",
  gifLabel: "GIF (анимация)",
};

const uk: Dict = {
  appTitle: "Transcode",
  tagline: "ЛОКАЛЬНО · У БРАУЗЕРІ · FFMPEG.WASM",
  dropHint: "Перетягніть файли сюди",
  dropHintSub: "або натисніть, щоб обрати (можна декілька)",
  queueEmpty: "Черга порожня",
  overall: "Загальний прогрес",
  convertAll: "Конвертувати все",
  pause: "Пауза",
  resume: "Продовжити",
  clearDone: "Прибрати завершені",
  formatPreset: "Формат / пресет",
  presetGroupLabel: "Пресети",
  myPresetsGroupLabel: "Мої пресети",
  videoGroupLabel: "Відео",
  audioGroupLabel: "Аудіо",
  framesGroupLabel: "Розкадровка",
  framesPng: "Кадри (PNG)",
  framesJpg: "Кадри (JPG)",
  fineTune: "Тонке налаштування",
  resolution: "Роздільність",
  resolutionSource: "Вихідна",
  videoBitrate: "Бітрейт відео",
  audioBitrate: "Бітрейт звуку",
  fps: "Кадрів на секунду",
  crf: "Якість (CRF)",
  trimCrop: "Обрізка та кроп",
  cropReset: "Скинути",
  cropPreviewTime: "Кадр для прикладу, сек",
  storyboardEvery: "Кожні, сек",
  settings: "Налаштування",
  language: "Мова",
  languageAuto: "Авто (браузер)",
  theme: "Тема",
  themeDark: "Темна",
  themeLight: "Світла",
  themeAuto: "Системна",
  back: "Назад",
  add: "Додати",
  configure: "Налаштування файлу",
  dragToReorder: "Перетягніть, щоб змінити порядок",
  statusPending: "у черзі",
  statusConverting: "конвертація",
  statusDone: "готово",
  statusError: "помилка",
  statusUploading: "додається…",
  remove: "Прибрати",
  retry: "Повторити",
  engineReady: "Рушій готовий",
  log: "Журнал",
  openInSidePanel: "Відкрити в бічній панелі",
  pinSidePanel: "Завжди відкривати в бічній панелі",
  presetsManage: "Мої пресети",
  presetsTitle: "Мої пресети",
  presetsEmpty: "У вас поки немає власних пресетів",
  presetsNameLabel: "Назва",
  presetsSave: "Зберегти",
  presetsCancel: "Скасувати",
  presetsDelete: "Видалити",
  presetsEdit: "Змінити",
  filesCount: (n: number) => `${n} ${plural(n, ["файл", "файли", "файлів"])}`,
  warnLargeFile:
    "Файл більший за 400 МБ — конвертація в браузері може не впоратись (забракне пам'яті або це триватиме дуже довго). Для таких файлів краще настільний ffmpeg.",
  autoSavedTo: (path: string) => `Збережено в Downloads/${path}`,
  askEachTimeSaved: "Відкрито діалог збереження",
  downloadAgain: "Завантажити ще раз",
  downloadFolder: "Папка збереження (всередині Downloads)",
  downloadFolderHint:
    "Браузер не дозволяє зберігати файли поза Downloads — це підпапка всередині неї. Залиште порожнім, щоб зберігати прямо в Downloads.",
  askEachTime: "Щоразу питати, куди зберегти (замість автозбереження)",
  framesAsZip: "Пакувати кадри розкадровки в один ZIP-файл",
  busyHint: "Іде конвертація у фоні — вікно можна закрити, черга продовжить роботу.",
  restoredPaused: "Чергу відновлено після перезапуску браузера, вона на паузі. Натисніть «Продовжити».",
  interrupted: "Перервано: браузер було закрито під час конвертації",
  cancelled: "скасовано користувачем",
  addFailed: (name: string, err: string) => `⚠ Не вдалося додати «${name}»: ${err}`,
  sidePanelFailed: (err: string) => `Не вдалося відкрити бічну панель: ${err}`,
  errorPrefix: (err: string) => `Помилка: ${err}`,
  savedLog: (folder: string) => `Збережено в Downloads${folder ? "/" + folder : ""}/`,
  saveFailed: (err: string) => `Не вдалося зберегти файл: ${err}`,
  framesZipSaved: (n: number, folder: string) =>
    `${n} ${plural(n, ["кадр", "кадри", "кадрів"])} збережено в Downloads${folder ? "/" + folder : ""}/ одним ZIP`,
  framesSaved: (n: number) => `Збережено кадрів: ${n}`,
  framesCount: (n: number) => `${n} ${plural(n, ["кадр", "кадри", "кадрів"])}`,
  noOutput: "ffmpeg не створив вихідний файл",
  noFrames: "ffmpeg не створив жодного кадру",
  exitCode: (code: number) => `ffmpeg завершився з кодом ${code}`,
  storageMissing: "Вихідний файл більше недоступний — приберіть його та додайте знову",
  preset_web: "Для Web",
  preset_web_desc: "MP4 (H.264/AAC), до 1080p, збалансований бітрейт — підходить для більшості сайтів і соцмереж.",
  preset_nokia: "Для Nokia",
  preset_nokia_desc:
    "Стилізація під старі кнопкові телефони: 3GP, крихітна роздільність 176×144, низький бітрейт. Не побайтова копія оригінального формату (у цій збірці ffmpeg немає кодека AMR для звуку), але за духом і обмеженнями — те саме.",
  preset_sonyericsson: "Для Sony Ericsson",
  preset_sonyericsson_desc: "Стилізація під телефони середини 2000-х: 3GP, QVGA 320×240, трохи вищий бітрейт, ніж у пресета «Nokia».",
  preset_custom: "Свій варіант",
  preset_custom_desc: "Повний ручний контроль над параметрами кодування.",
  gifLabel: "GIF (анімація)",
};

export const I18N: Record<Lang, Dict> = { en, ru, uk };
export const LANGS: Lang[] = ["ru", "en", "uk"];

export function isLang(v: unknown): v is Lang {
  return v === "ru" || v === "en" || v === "uk";
}

export function detectDefaultLanguage(languages: readonly string[] = globalThis.navigator?.languages ?? []): Lang {
  for (const raw of languages) {
    const l = raw.toLowerCase();
    if (l.startsWith("ru")) return "ru";
    if (l.startsWith("uk")) return "uk";
    if (l.startsWith("en")) return "en";
  }
  return "en";
}

export function resolveLang(setting: string | undefined): Lang {
  return isLang(setting) ? setting : detectDefaultLanguage();
}

type Args<K extends I18nKey> = (typeof en)[K] extends (...a: infer A) => string ? A : [];

export function t<K extends I18nKey>(lang: Lang, key: K, ...args: Args<K>): string {
  const value: Value = (I18N[lang] ?? en)[key] ?? en[key];
  return typeof value === "function" ? (value as (...a: unknown[]) => string)(...args) : value;
}

/** Переводит элементы с data-i18n / data-i18n-title / data-i18n-placeholder внутри root. */
export function applyI18n(lang: Lang, root: ParentNode = document): void {
  if (root === document) document.documentElement.lang = lang;
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(lang, el.dataset.i18n as I18nKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const text = t(lang, el.dataset.i18nTitle as I18nKey);
    el.title = text;
    el.setAttribute("aria-label", text);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => {
    el.setAttribute("placeholder", t(lang, el.dataset.i18nPlaceholder as I18nKey));
  });
}
