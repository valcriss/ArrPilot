import { defineConfig, devices } from "@playwright/test";

const origin = "http://127.0.0.1:31437";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: origin,
    trace: "retain-on-failure",
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? {
          launchOptions: {
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
          },
        }
      : {}),
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    { name: "chromium-mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "pnpm --filter @arrpilot/server start",
      env: { ARRPILOT_PORT: "31437" },
      url: `${origin}/health/live`,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @arrpilot/web preview --port 31438 --strictPort",
      url: "http://127.0.0.1:31438",
      reuseExistingServer: false,
    },
  ],
});
