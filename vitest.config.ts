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
      // The process entry point is exercised by the Playwright smoke tests.
      exclude: ["apps/server/src/main.ts"],
      include: ["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"],
      reporter: ["text", "lcov"],
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
