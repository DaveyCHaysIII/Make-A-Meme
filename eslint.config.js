import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".bench", "src-tauri/target", "playwright-report", "test-results", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // The document model must stay pure: no DOM, no GL, no platform.
    files: ["src/model/**/*.ts", "src/commands/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["**/render/**", "**/ui/**", "**/platform/**", "**/tools/**", "@tauri-apps/*"] },
      ],
      "no-restricted-globals": ["error", "document", "window", "HTMLCanvasElement", "WebGL2RenderingContext"],
    },
  },
  {
    // e2e tests take `test` from helpers/test.ts, which runs the image leak check after each (#73).
    files: ["tests/e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test", "expect"],
              message: "Import test and expect from ./helpers/test, which runs the image leak check (#73).",
            },
          ],
        },
      ],
    },
  },
);
