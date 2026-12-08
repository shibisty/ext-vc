# Video Converter (ext-vc) Architecture

## Overview

```
 ┌─────────────── panel (popup / side panel / sidebar) ────────────────┐
 │ src/ui/panel.ts   ← keyed queue rendering (queue-view.ts)           │
 │   File ──► IndexedDB (src:<id>)          metadata ──► host (message)│
 └─────────────────────────────────────────────────────────────────────┘
                 │ HostRequest                    ▲ HostEvent (state/progress/log)
                 ▼                                │
 ┌──────────────── queue host: src/host/queue-host.ts ─────────────────┐
 │ Chrome: offscreen.html (src/chrome/offscreen.ts)                    │
 │ Firefox: background.html, MV2 persistent (src/firefox/background.ts)│
 │  • queue + state → IndexedDB (survives a browser restart)           │
 │  • WebAssembly.Module is compiled ONCE (engine.ts)                  │
 │  • each task gets a new Worker ──► fresh ffmpeg instance            │
 │  • output → IndexedDB (out:<id>) → blob: URL → downloads            │
 └─────────────────────────────────────────────────────────────────────┘
                 │ ToWorker {task, input, module}   ▲ FromWorker
                 ▼                                  │
 ┌──────── src/engine/worker.ts (classic, importScripts core) ─────────┐
 │ run-ffmpeg.ts: callMain / runConvert / runFrames                    │
 └─────────────────────────────────────────────────────────────────────┘
 Chrome service worker (src/chrome/background.ts): spawns the offscreen
 document and handles downloads / action (badge) / storage on its behalf.
```

`src/shared/*` contains pure modules with no browser APIs (except `api.ts` and `db.ts`):
presets and ffmpeg argument building, i18n, the message protocol, zip, formatters.

## What changed from the JS version, and why

| Before | After | Why |
|---|---|---|
| One ffmpeg instance for the whole queue | A fresh instance per task, created from a cached `WebAssembly.Module` (~20 ms) | **Bug:** the second and subsequent files in the queue were silently truncated. A repeated `_main()` call inherits ffmpeg's global state: the 2nd mkv came out as 30 frames of 50, an mp3 after a video as 1.15 s of 2.06 s. Proof: `tests/engine/formats.test.ts` → "why a worker per task". |
| File bytes sent as base64 in 8 MB chunks via `runtime.sendMessage`, the whole queue held in offscreen memory | The panel writes the file straight to IndexedDB; only metadata goes over messages | base64 adds 33%, there were several full copies of the video in RAM, and messages have a size limit. The blob now lives on disk, and the queue survives a browser restart (it is restored in a paused state). |
| Saving: base64 → chunks → `data:` URL assembled in the service worker | `blob:` URL from offscreen → `chrome.downloads.download` | No copies and no `data:` URL size limit. Verified e2e in Chromium. |
| Cancel = `terminate()` the worker + reload the engine | Same, but the worker is single-use anyway | WASM memory cannot shrink, so a large file used to leave a bloated heap behind. |
| Full list re-render on every event | Keyed rendering: a card is recreated only if its task changed | Previously, progress on a neighboring file closed the open configurator, reset focus, and piled up `resize` listeners on `window`. |
| Chrome only | Chrome MV3 + Firefox MV2 | Firefox has no `offscreen`; a persistent background page takes the role of the offscreen document (Firefox's MV3 background is unloaded when idle and would kill the conversion). |
| `download-libs.sh/.ps1` | `@ffmpeg/core-st@0.11.1` in `dependencies` + `postinstall` copies it to `public/lib/ffmpeg/` | The version is pinned in the lockfile. The files on the user's disk matched the npm package byte for byte (sha256). |

## Fixed bugs in ffmpeg arguments (src/shared/presets.ts)

All verified against real ffmpeg.wasm (`npm run test:engine`):

1. **Trimming "to the end" cut off the tail.** The "to" slider is integer-valued and defaults to `floor(duration)`, which produced `-t floor(duration)`: up to 0.99 s lost on every file. "To the end" now means no `-t`.
2. **yuv444p/odd dimensions.** Screen recordings and PNG sequences produced H.264 High 4:4:4, which does not play in browsers or on phones. Added `-pix_fmt yuv420p` and rounding to even dimensions (crop, proportional scale).
3. **VP9 is ~15× faster**: `-deadline realtime -cpu-used 8` (2 s instead of 31 s on a 2-second 720p clip in single-threaded wasm), CRF on the VP9 scale (32).
4. **Fine-tuning was ignored for presets**: resolution for "For Web" and video bitrate for H.264 (CRF was always used there). CRF 0 (lossless) was lost (`0 || 23`).
5. **GIF**: `fps` was duplicated; it now uses its own palette (`palettegen/paletteuse`), with no banding or dithering noise.
6. **"AAC (M4A)"** wrote a bare ADTS `.aac` stream; it now produces a real `.m4a`.
7. MP4/MOV get `+faststart` (video starts playing before it is fully loaded).
8. A full-frame crop no longer adds a redundant filter.

Other: file names are stripped of characters forbidden on Windows (otherwise `downloads.download` fails with "Invalid filename"), and the subfolder of `..`; preset texts, "Original", and button tooltips are localized; "Fine-tuning" now offers 320×240 and 176×144 (previously a custom preset using them showed an empty select); audio files are no longer offered video formats and video presets; `innerHTML` with user data is gone (a preset named `<img onerror>` no longer executes).

## Remaining limitations (and where they come from)

- **~1 GiB for everything.** In `@ffmpeg/core-st` 0.11 the WASM heap is capped at 16384 pages = 1 GiB, and there is no WORKERFS: input, output, and codec working memory must all fit together. Hence the 400 MB warning.
- **Single thread.** Without `SharedArrayBuffer`, only `core-st` is available.
- **No AMR** in the build (see README for how to build your own).
- **Preview/duration** come from `<video>`: for containers the browser cannot open (MKV/AVI/FLV in Chrome) there is no duration, trimming, or cropping; conversion still works.
- **Firefox:** on some systems, opening the file dialog closes the popup along with the selection; adding files from the sidebar (the ▤ button) or by drag and drop is more reliable.

## Roadmap (most valuable first)

1. **Multithreading via cross-origin isolation.** Chrome lets an extension enable COOP/COEP in the manifest (`cross_origin_opener_policy` / `cross_origin_embedder_policy`), which makes `SharedArrayBuffer` available in the offscreen document and allows using `@ffmpeg/core-mt`. Expected 2–4× faster on x264. Risk (lessons from ScreenRec): core 0.12 is an ES module and needs a module worker, and CSP/blob: behave differently in extensions than on websites. Do it in a separate branch, behind a flag, with the same `test:engine` suite.
2. **WebCodecs as a fast path.** For the most common scenarios (MP4/H.264, WebM/VP9, trim, crop, scale), the hardware `VideoEncoder` is several times faster than wasm-x264 and is not bound by 1 GiB (frames are streamed). ffmpeg.wasm stays for the exotic cases (3GP, AVI, WMA, GIF, frame extraction). The `Engine` abstraction in `host/engine.ts` already allows plugging in a second engine.
3. **ffmpeg-based probe.** If `<video>` fails to open a file, ask ffmpeg for duration/dimensions (`-i` in a single-use worker, ~0.1 s) and render a preview frame with `-frames:v 1`. Trimming and cropping would then work for MKV/AVI/FLV.
4. **Large files.** Move to core 0.12 (it has WORKERFS: input is read lazily from a Blob without being copied into the heap) and/or write output to OPFS. Combined with item 1, this removes most of the 1 GiB limit.
5. **Notification when the queue finishes** (`chrome.notifications`, no new install-time warnings) and an ETA based on the `time=` rate.
6. **Cancel without losing the draft:** currently "×" on a running task deletes it; this could become "Stop" → return to drafts.

## Interface: languages, accessibility, tour

- **i18n (`src/shared/i18n.ts`, `src/locales/*.json`).** 52 languages. `en.json` is the reference and is
  bundled; the other dictionaries are loaded on demand through `import.meta.glob` (one small chunk each), so
  the popup does not pay for 51 languages. Messages are strings with `{param}` placeholders or plural objects
  keyed by `Intl.PluralRules` categories — no functions, so dictionaries are plain JSON that translators and
  `scripts/check-locales.mjs` can work with. The queue host loads the same dictionaries for its log lines.
  `src/shared/langs.ts` holds the codes without Vite APIs, so Node-side code and tests can import them.
  The store `_locales` (54: the 52 languages + `en_GB`, `en_US`) are
  committed in `public/_locales`, written by `scripts/store-locales.mjs` from `storeDescription`; a build plugin
  fails if they drift from the dictionaries.
- **Accessibility (`src/ui/a11y.ts`).** Settings live in `localStorage` (synchronous — applied before the first
  paint, no flash) and are shared by the popup, the side panel and the welcome tab. They become `--fs` and the
  `hc` / `rf` / `rm` / `fr` classes on `<html>`; `panel.css` scales every font size with `calc(Npx * var(--fs))`.
  Defaults follow `prefers-contrast`, `forced-colors` and `prefers-reduced-motion`.
- **First run.** `runtime.onInstalled` with `reason === "install"` opens `panel.html?welcome&mode=tab`; the
  panel shows the accessibility dialog in welcome mode (plus language and theme) once, sets `vc.onboarded`
  and removes `welcome` from the address.
- **Tour (`src/ui/tour.ts`).** A highlight "hole" plus a card; steps whose element is hidden are skipped, so
  the side panel gets a shorter tour. On an empty queue the tour inserts a sample card rendered by the real
  `QueueView` with no-op callbacks, and removes it afterwards.

## Tests

| Command | What it checks | Time |
|---|---|---|
| `npm test` | 135 unit tests: ffmpeg arguments, the queue (the whole host with fake engine/platform and fake-indexeddb: cancel, pause, retry, recovery after restart, orphans), keyed rendering in jsdom, i18n (all 51 dictionaries against en.json: keys, placeholders, plural forms; browser-language matching; lazy loading), manifests, zip | ~3 s |
| `npm run test:engine` | 27 integration tests on **real** ffmpeg.wasm under Node: all 15 formats, presets on vertical video, yuv444 → yuv420, odd-sized crop, trimming, PNG/JPG frame extraction, the "second file truncated" regression | ~25 s |
| `npm run test:e2e` | The built extension in Chromium (Playwright). `chrome.e2e.mjs`: 2 files → MP4 + MP3, panel reload, auto-save via `chrome.downloads`, full durations of downloaded files, "Download again", badge, cancelling a running task, frame extraction to ZIP. `a11y.e2e.mjs`: welcome tab after installation, language and accessibility settings, the 11-step keyboard tour, keyboard reorder and crop, screen-reader announcements, RTL | ~1.5 min |
| `npm run typecheck` | `tsc --noEmit`, strict + noUncheckedIndexedAccess | |

The Firefox build passes `web-ext lint` (0 errors/warnings) but has not been run in Firefox itself, since it is not available in the development environment.
