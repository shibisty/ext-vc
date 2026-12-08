# Video Converter — a conversion queue on ffmpeg.wasm (Chrome + Firefox)

Converts video and audio right in the browser: nothing is uploaded anywhere.
A queue of files that keeps working in the background (you can close the popup), ready-made
presets, trim, crop, a storyboard of frames, your own presets, 52 interface languages and
accessibility settings. TypeScript + Vite, builds for Chrome (MV3) and Firefox (MV2).

How it works inside and what could be improved: [ARCHITECTURE.md](ARCHITECTURE.md).

## Screenshots

| | |
|---|---|
| ![Queue with trim and crop](docs/screenshots/queue.png) | ![Converting in the background](docs/screenshots/progress.png) |
| **Queue.** Per-file format or preset, trim and crop over a preview frame. | **Converting.** Files run one by one in the background; results go to Downloads. |
| ![Welcome after installation](docs/screenshots/welcome.png) | ![Tour of the screen](docs/screenshots/tour.png) |
| **First start.** Language, theme and accessibility right after installation. | **Tour.** Eleven short steps over the real interface, fully keyboard-driven. |
| ![High contrast and larger text](docs/screenshots/contrast.png) | ![Accessibility settings](docs/screenshots/a11y.png) |
| **High contrast** with 130 % text and a readable font (light theme). | **Accessibility** dialog, available at any time with ♿. |
| ![Side panel in Japanese](docs/screenshots/japanese.png) | ![Side panel in Arabic](docs/screenshots/arabic.png) |
| **Side panel**, Japanese interface, fine-tuning open. | **Right-to-left** layout for Arabic, Hebrew and Persian. |
| ![Custom presets](docs/screenshots/presets.png) | ![Settings](docs/screenshots/settings.png) |
| **My presets.** Save a format with its parameters. | **Settings.** Language, theme, save folder. |

The screenshots are made by `tools/screenshots.mjs` from the built extension (see [Screenshots](#making-the-screenshots)).

## Building

Node.js 20+ is required.

```bash
npm install          # also copies ffmpeg-core into public/lib/ffmpeg/
npm run build        # dist/chrome and dist/firefox
```

- **Chrome / Edge / Brave:** `chrome://extensions` → "Developer mode" → "Load unpacked" → the `dist/chrome` folder.
- **Firefox 115+:** `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on" → `dist/firefox/manifest.json`.

Development: `npm run dev` (Chrome) / `npm run dev:firefox` rebuild on every change; press "Reload" on the
extension afterwards.

Store packages: `npm run zip` → `dist/video-converter-<version>-{chrome,firefox}.zip`.

## Features

- **Queue and multiple files** — drop several files at once and add more at any time. Each file goes
  straight into the extension's storage (IndexedDB), so drafts survive closing the popup and even a
  **browser restart** (the queue comes back paused — press "Resume").
- **Background work** — ffmpeg runs in a Worker inside an offscreen document (Chrome) or the background
  page (Firefox). The extension icon shows the progress of the current file.
- **Auto-save** to `Downloads/<subfolder>`, or a "Save as" dialog for every file.
  "Download again" works while the job is in the list.
- **Presets:** "For Web" (MP4 up to 1080p), "For Nokia", "For Sony Ericsson" (3GP, styled after old
  phones; the audio is AAC — this ffmpeg build has no AMR). Your own presets: ★ in the header.
- **Fine-tuning:** resolution, video/audio bitrate, frame rate, CRF — these override the preset.
- **Trim and crop:** a two-handle "from–to" slider and a frame over a preview image.
- **Storyboard:** PNG/JPG frames at a chosen interval, as one ZIP or as separate files.
- **Reordering** by drag and drop or with Alt + ↑ / Alt + ↓ (drafts and queued files).
- **Side panel:** ▤ opens it, 📌 (Chrome only) makes the toolbar icon always open it there.
- Formats: MP4, WebM, MKV, AVI, MOV, 3GP, FLV, MPEG-TS, GIF, MP3, WAV, OGG (Opus), AAC (M4A), FLAC, WMA.

## Accessibility

On the first installation the extension opens a welcome tab: choose the language, the theme and the
accessibility settings, then take the tour or skip it. Later the same settings are under ♿ in the
header and in Settings; the tour is under **?**.

| Setting | What it does |
|---|---|
| Text size | 100–175 %. All text, icon buttons and the popup width grow with it. |
| High contrast | Black/white palette with yellow accents (dark theme) or black on white with dark-orange accents (light theme), 2 px borders, no translucent fills. |
| Readable font | Atkinson Hyperlegible / Verdana instead of the system and monospace fonts; small caps labels become normal text. |
| Reduce motion | Turns off all animations and transitions. |
| Always show the keyboard focus | A thick focus outline also on mouse focus (keyboard focus is always visible anyway). |
| Announce finished files | Screen readers say "file X: conversion finished / failed" through an `aria-live` region. |

High contrast and reduced motion are on by default when the operating system asks for them
(`prefers-contrast`, `forced-colors`, `prefers-reduced-motion`). The settings are shared by the popup,
the side panel and the welcome tab.

**Keyboard:** everything is reachable with Tab. The drop zone opens the file picker with Enter / Space.
On a file card, Alt + ↑ / Alt + ↓ moves it in the queue (the focus stays on it). In the crop frame the
arrow keys move it and Shift + arrows resize it. In the tour: → / Enter — next, ← — back, Esc — close
(mirrored for right-to-left languages); Tab stays inside the tour card.

**Screen readers:** icon buttons have names, progress bars are `role=progressbar` with their value,
the trim sliders and the crop frame are labeled, the dialogs are real modal `<dialog>` elements.

## Languages

52 interface languages: English, Arabic, Amharic, Bulgarian, Bengali, Catalan, Czech, Danish, German,
Greek, Spanish (Spain and Latin America), Estonian, Persian, Finnish, Filipino, French, Gujarati, Hebrew,
Hindi, Croatian, Hungarian, Indonesian, Italian, Japanese, Kannada, Korean, Lithuanian, Latvian,
Malayalam, Marathi, Malay, Dutch, Norwegian, Polish, Portuguese (Brazil and Portugal), Romanian,
Russian, Slovak, Slovenian, Serbian, Swedish, Swahili, Tamil, Telugu, Thai, Turkish, Ukrainian,
Vietnamese, Chinese (Simplified and Traditional).

- "Auto" follows the browser's language list (`pt-BR` → Brazilian Portuguese, `zh-Hant`/`zh-TW` →
  Traditional Chinese, `es-MX` → Latin American Spanish, `nb`/`nn` → Norwegian, …), English otherwise.
- Arabic, Hebrew and Persian switch the page to right-to-left; sliders, the crop frame, sizes and
  file names stay left-to-right.
- Dictionaries live in `src/locales/<code>.json`. English is bundled; every other language is a
  separate chunk loaded on demand. Messages use `{param}` placeholders and plural forms chosen by
  `Intl.PluralRules`.
- The store name and description live in `public/_locales/<code>/messages.json` — 54 locales:
  the 52 interface languages plus `en_GB` and `en_US`. They are generated from the `storeDescription`
  key of the same dictionaries by `npm run locales`; the build stops with a hint if they are out of
  sync, so a store never shows a stale description. The name "Video Converter (ffmpeg.wasm)" is a brand
  and is not translated.
- `node scripts/check-locales.mjs` checks every dictionary against `en.json`: the same keys and
  placeholders, the plural forms the language needs, a store description of at most 132 characters.

The translations were made with AI assistance and have not been reviewed by native speakers yet —
corrections are welcome.

## Tests

```bash
npm run typecheck
npm test               # unit tests, ~3 s
npm run test:engine    # the real ffmpeg.wasm under Node, ~30 s
npm run test:e2e       # the built extension in Chromium via Playwright, ~1.5 min
npm run check          # typecheck + unit + engine
```

`test:e2e` needs a Chromium that can load extensions, once: `npx playwright install chromium`
(or point `CHROME_PATH` at your own Chromium). Regular Google Chrome does not load unpacked extensions
from the command line.

- `tests/e2e/chrome.e2e.mjs` — conversion: two files to MP4 + MP3, panel reload, auto-save through
  `chrome.downloads`, full durations of the saved files, "Download again", the badge, cancelling a running
  job, storyboard to ZIP.
- `tests/e2e/a11y.e2e.mjs` — the welcome tab after installation, 52 languages, settings applied and
  remembered, the 11-step keyboard tour, Esc and focus trapping, Alt + ↓ reordering, the crop frame from
  the keyboard, screen-reader announcements, right-to-left Arabic.

### Making the screenshots

```bash
npm run build:chrome
node tools/screenshots.mjs              # → docs/screenshots/*.png
ONLY=queue,tour node tools/screenshots.mjs
```

The sample clips are generated by ffmpeg.wasm itself (WebM, so the open-source Chromium can show
preview frames).

## Limitations

- Single-threaded ffmpeg.wasm: large files convert slowly. The engine has 1 GiB of memory for input +
  output + codec work — files over ~400 MB may not fit (a warning appears when such a file is added).
- Browsers can only save inside the system Downloads folder; the "save folder" setting is a subfolder
  in it.
- Duration, preview, trim and crop work for formats the browser can open itself (MP4/WebM/MOV/MP3…).
  MKV/AVI/FLV and the like are converted, but without trim and crop.
- Firefox: on some systems the file dialog closes the popup — add files from the side panel (▤) or by
  drag and drop.

## Project layout

```
src/
├── manifest.ts            # manifest.json for chrome / firefox
├── panel.html             # the shared UI: popup, side panel, welcome tab
├── offscreen.html         # Chrome: queue host
├── background.html        # Firefox: queue host (persistent background page)
├── chrome/                # service worker + offscreen document
├── firefox/               # background page
├── host/                  # the queue (queue-host.ts), engine client, pure queue operations
├── engine/                # Worker with ffmpeg-core, running commands
├── locales/               # 52 interface dictionaries (en.json is the reference)
├── shared/                # presets and ffmpeg arguments, i18n, IndexedDB, messages
└── ui/                    # panel, keyed queue rendering, crop, presets screen,
                           # accessibility (a11y.ts, a11y-dialog.ts), tour (tour.ts)
public/_locales/           # store name + description in 54 locales (npm run locales)
public/icons/              # icons (lib/ffmpeg/ appears after npm install)
docs/screenshots/          # README screenshots (tools/screenshots.mjs)
scripts/                   # copy-ffmpeg.mjs, zip.mjs, check-locales.mjs, store-locales.mjs
tests/{unit,engine,e2e}/
```

## A fuller ffmpeg build (more codecs, old formats)

The bundled `@ffmpeg/core-st` 0.11.1 is already quite complete: H.264 and H.265 (libx264 / libx265),
VP8/VP9, MP3 (LAME), AAC (native and fdk-aac — rare in free builds), Opus, Vorbis, Theora, WebP,
ASS/SSA subtitles. The notable gap is **AMR**, the voice codec of old phones: it is almost never part of
ready-made ffmpeg.wasm builds because of licensing restrictions on libopencore-amr, and there is no
ready alternative build that includes it.

If you need it, the only way is to build `@ffmpeg/core` yourself:

1. You need Docker 23.0+ and `make`. The first build takes about an hour (later ones are faster thanks to
   the layer cache).
2. Clone `https://github.com/ffmpegwasm/ffmpeg.wasm` (a monorepo; the core is built from the `Dockerfile`
   in its root).
3. To add `libopencore-amrnb` / `libopencore-amrwb`, follow the existing libraries (e.g. `libvpx` in the
   same `Dockerfile`) and add:
   - a build stage for the library (`FROM emsdk-base AS libopencore-amr-builder ...`, compiling it from source);
   - `COPY --from=libopencore-amr-builder $INSTALL_DIR $INSTALL_DIR` into the `ffmpeg-base` stage;
   - `--enable-libopencore-amrnb --enable-libopencore-amrwb --enable-version3` (AMR requires GPLv3, not just
     GPLv2) in the `ffmpeg-builder` stage;
   - linking the libraries in `FFMPEG_LIBS` in the `ffmpeg-wasm-builder` stage.
4. Run `make prd` (single-threaded production build) — the result appears in `packages/core/dist/`.
5. The official documentation with the exact steps (it shows removing a library; adding one is the
   reverse): https://ffmpegwasm.netlify.app/docs/contribution/core

Note that the current ffmpeg.wasm repository builds the 0.12 core, which is an ES module with a different
API; using it in this extension also needs the changes described in ARCHITECTURE.md ("Proposals").
It is not trivial (you need to build `libopencore-amr` itself with Emscripten and adjust the
configuration), but it is doable.
