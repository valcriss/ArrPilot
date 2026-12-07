import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "apps/**/*.test.ts",
      "packages/**/*.test.ts",
      "tests/integration/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      // Entry points are checked through the process smoke and OpenAPI export.
      exclude: ["apps/server/src/main.ts", "apps/server/src/print-openapi.ts"],
      include: ["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"],
      reporter: ["text", "lcov"],
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
