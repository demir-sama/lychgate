import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  // tsconfig keeps jsx as "preserve" for Next; tests render components with the automatic runtime.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    globalSetup: ["tests/setup/extension-assets.ts"],
    include: ["tests/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts"],
      reporter: ["text", "json-summary"],
    },
  },
});
