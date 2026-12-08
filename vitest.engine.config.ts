import { defineConfig } from "vitest/config";

// Integration tests on the real ffmpeg.wasm (@ffmpeg/core-st) under Node.
export default defineConfig({
  test: {
    include: ["tests/engine/**/*.test.ts"],
    environment: "node",
    testTimeout: 180_000,
    hookTimeout: 120_000,
    pool: "forks",
  },
});
