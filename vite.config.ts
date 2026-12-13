import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// Tauri expects a fixed dev port and a relative build output.
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "es2022", outDir: "dist", sourcemap: true },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // CI sets MEMEFORGE_BUILD for dev builds so testers can tell them apart.
    __APP_BUILD__: JSON.stringify(process.env.MEMEFORGE_BUILD ?? ""),
  },
});
