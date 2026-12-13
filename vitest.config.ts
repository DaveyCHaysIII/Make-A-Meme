import { defineConfig } from "vitest/config";

export default defineConfig({
  // Build-time constants (vite.config.ts sets the real ones).
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test"), __APP_BUILD__: JSON.stringify("") },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
