import { defineConfig, type Plugin } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { buildManifest, type Target } from "./src/manifest";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

function manifestPlugin(target: Target): Plugin {
  return {
    name: "extension-manifest",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: JSON.stringify(buildManifest(target, pkg.version), null, 2),
      });
    },
  };
}

function checkCorePlugin(): Plugin {
  return {
    name: "check-ffmpeg-core",
    buildStart() {
      try {
        readFileSync(resolve(__dirname, "public/lib/ffmpeg/ffmpeg-core.wasm"), { flag: "r" });
      } catch {
        this.warn("public/lib/ffmpeg/ffmpeg-core.* не найдены — выполните `npm install` (скрипт postinstall их скопирует).");
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const target: Target = mode === "firefox" ? "firefox" : "chrome";
  const src = resolve(__dirname, "src");
  const input: Record<string, string> =
    target === "chrome"
      ? { panel: resolve(src, "panel.html"), offscreen: resolve(src, "offscreen.html"), background: resolve(src, "chrome/background.ts") }
      : { panel: resolve(src, "panel.html"), background: resolve(src, "background.html") };

  return {
    root: src,
    publicDir: resolve(__dirname, "public"),
    base: "./",
    build: {
      outDir: resolve(__dirname, "dist", target),
      emptyOutDir: true,
      target: target === "chrome" ? "chrome116" : "firefox115",
      minify: false,
      sourcemap: false,
      modulePreload: false,
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        input,
        output: {
          // Service worker должен лежать в корне под фиксированным именем.
          entryFileNames: (chunk) => (chunk.name === "background" && target === "chrome" ? "background.js" : "assets/[name]-[hash].js"),
        },
      },
    },
    worker: {
      // ffmpeg-core 0.11 — UMD-скрипт, грузится importScripts(): нужен classic-воркер.
      format: "iife",
    },
    plugins: [manifestPlugin(target), checkCorePlugin()],
  };
});
