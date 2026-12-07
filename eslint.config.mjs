import js from "@eslint/js";
import ts from "typescript-eslint";

export default ts.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/test-results/**",
      "**/playwright-report/**",
      "**/.turbo/**",
      "**/.cache/**",
      "packages/database/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@arrpilot/*/*",
                "**/apps/*/src/**",
                "**/packages/*/src/**",
              ],
              message:
                "Import workspace packages through their public entry points.",
            },
          ],
        },
      ],
    },
  },
);
