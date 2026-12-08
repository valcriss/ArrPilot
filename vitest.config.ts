import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Unit tests can run before compilation; the process smoke uses dist.
      "@arrpilot/core": fileURLToPath(
        new URL("./packages/core/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: [
      "apps/**/*.test.ts",
      "packages/**/*.test.ts",
      "tests/integration/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      // Entry points are checked through the process smoke and OpenAPI export.
      exclude: [
        "apps/server/src/main.ts",
        "apps/server/src/print-openapi.ts",
        // Compiled SQLite composition is exercised by the Node startup suite.
        "apps/server/src/infrastructure/offline-bootstrap.ts",
        "apps/server/src/cli/local-admin.ts",
        "apps/server/src/local-admin.ts",
        // The compiled local listener and session have an independent socket/SQLite coverage gate.
        "apps/server/src/http/local-bootstrap-endpoint.ts",
        "apps/server/src/http/local-bootstrap-page.ts",
        "apps/server/src/infrastructure/local-bootstrap-session.ts",
        "apps/server/src/application/resolve-web-session.ts",
        "apps/server/src/application/local-totp-enrollment.ts",
        "apps/server/src/http/local-enrollment-admission-transport.ts",
        // Prisma repositories have isolated Node integration coverage with its own floor.
        "packages/database/src/settings-repository.ts",
        "packages/database/src/settings-transaction.ts",
        "packages/database/src/offline-transaction.ts",
        "packages/database/src/first-admin.ts",
        "packages/database/src/issue-bootstrap-token.ts",
        // The compiled TOTP repository has a dedicated real SQLite coverage gate.
        "packages/database/src/web-totp-factor.ts",
        "packages/database/src/web-password-factor.ts",
        "packages/database/src/generated/**",
      ],
      include: ["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"],
      reporter: ["text", "lcov"],
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
