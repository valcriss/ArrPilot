import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { loadLocalWebPreviewBundle } from "../../apps/server/dist/infrastructure/local-web-preview-bundle.js";

test("administrator health panel works without sources, switches language and clears on access loss", async ({
  page,
}) => {
  // Synthetic presentation only. Independent production TLS/SQLite tests
  // prove current administrator MFA, role rejection and revoked session.
  const bundle = await loadLocalWebPreviewBundle();
  const html = bundle.html.replace(
    "data-packaged-preview>",
    "data-packaged-preview data-private-business-context data-private-own-mfa data-private-system-health>",
  );
  let allowed = true,
    reads = 0;
  const capabilities = Object.fromEntries(
    [
      "administrator",
      "configured",
      "sources",
      "catalogue",
      "metadataSearch",
      "releaseSearch",
      "nativeMovieMonitoring",
      "nativeEpisodeMonitoring",
      "nativeGroupMonitoring",
      "wantedReview",
      "wantedPreferences",
      "wantedPreferencesWrite",
      "nativeTargetedSearch",
      "nativeReleaseGrab",
      "nativeMovieAddition",
      "nativeSeriesAddition",
      "statistics",
      "queue",
      "history",
      "journal",
      "notificationsHealth",
      "notificationsDownload",
      "notificationsCalendar",
      "diagnostics",
      "incidents",
      "calendar",
      "watch",
      "taste",
      "lists",
      "goals",
      "goalsWrite",
    ].map((key) => [key, key === "administrator"]),
  );
  const fixture = {
    observedAtMs: Date.now(),
    database: { journalMode: "wal", allocatedBytes: 1048576, reusableBytes: 0 },
    process: { uptimeSeconds: 30, rssBytes: 1048576 },
    sources: {
      enabled: 0,
      drafts: 1,
      operational: 0,
      degraded: 0,
      unavailable: 0,
      maintenance: 0,
      unknown: 0,
    },
    activeAlerts: 1,
    unresolvedCommands: 2,
    runtime: {
      scheduler: null,
      collector: null,
      mcpAvailable: false,
      backupStatus: "unknown",
    },
    extra: "private-fixture-must-not-render",
  };
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.writeHead(405).end();
    const asset = bundle.assets.get(req.url);
    if (asset)
      return res
        .writeHead(200, { "Content-Type": asset.contentType })
        .end(asset.body);
    const json = (value) =>
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(value));
    if (req.url === "/")
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(html);
    if (req.url === "/api/v1/local/active-arr-connections")
      return json({
        state: "listed",
        items: [],
        truncated: false,
        csrf: "a".repeat(43),
        capabilities,
      });
    if (req.url === "/api/v1/private/account/mfa")
      return json({
        factor: "confirmed",
        assurance: "mfa",
        policy: "administrator",
        canEnroll: false,
        canRemove: false,
      });
    if (req.url === "/health/details") {
      reads++;
      return allowed ? json(fixture) : res.writeHead(403).end();
    }
    return res.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const health = page.getByRole("region", {
      name: "Santé d’ArrPilot",
      exact: true,
    });
    await expect(health.getByText("Inconnu / non activé")).toBeVisible();
    await expect(health.getByText("WAL", { exact: true })).toBeVisible();
    await expect(health.getByText("1 MiB", { exact: true })).toHaveCount(2);
    await expect(
      health.getByText("private-fixture-must-not-render"),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    const english = page.getByRole("region", {
      name: "ArrPilot health",
      exact: true,
    });
    await expect(english.getByText("Unknown / not enabled")).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    const previousSuccess = Date.now() - 3 * 86400000;
    fixture.runtime.backupStatus = "missing-or-changed";
    fixture.runtime.backup = {
      enabled: true,
      state: "missing-or-changed",
      archiveEvidence: "missing-or-changed",
      lastSuccessAtMs: previousSuccess,
      attemptsToday: 3,
      overdue: true,
      privatePath: "private-fixture-must-not-render",
    };
    await english
      .getByRole("button", { name: "Refresh ArrPilot health" })
      .click();
    await expect(
      english.getByText("Current archive evidence", { exact: true }),
    ).toBeVisible();
    await expect(
      english.getByText("Missing or changed", { exact: true }),
    ).toHaveCount(2);
    await expect(
      english.getByText("Last successful backup", { exact: true }),
    ).toBeVisible();
    await expect(
      english.locator(
        'time[datetime="' + new Date(previousSuccess).toISOString() + '"]',
      ),
    ).toBeVisible();
    await expect(english.getByText("Over 48 h", { exact: true })).toBeVisible();
    await expect(
      english.getByText("private-fixture-must-not-render"),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    allowed = false;
    await english
      .getByRole("button", { name: "Refresh ArrPilot health" })
      .click();
    await expect(english).toHaveCount(0);
    expect(reads).toBeGreaterThanOrEqual(2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
