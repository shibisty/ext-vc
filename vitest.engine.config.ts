import { defineConfig } from "vitest/config";

// Интеграционные тесты на настоящем ffmpeg.wasm (@ffmpeg/core-st) под Node.
export default defineConfig({
  test: {
    include: ["tests/engine/**/*.test.ts"],
    environment: "node",
    testTimeout: 180_000,
    hookTimeout: 120_000,
    pool: "forks",
  },
});
