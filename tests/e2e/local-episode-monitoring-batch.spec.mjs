import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

test("exact episode group review, explicit confirmation, unknown tail and recovery", async ({
  page,
}) => {
  test.setTimeout(60000);
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const demo = JSON.parse(
      (await reader[Symbol.asyncIterator]().next()).value,
    );
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    const source = "arr-00000000-0000-0000-0000-000000000001";
    const batchRef = "11111111-2222-4333-8444-555555555555",
      planDigest = "a".repeat(64);
    const plan = {
      items: [22, 21, 23, 24].map((n) => ({
        source,
        seriesId: n,
        tvdbId: n + 380,
        operation: "add-only",
        includeSpecials: true,
        positions: [
          { seasonNumber: 0, episodeNumber: 1 },
          { seasonNumber: 1, episodeNumber: 1 },
        ],
      })),
    };
    const operationId = (i) =>
      "aaaaaaaa-bbbb-4ccc-8ddd-" + String(i).padStart(12, "0");
    const calls = [];
    let confirmed = false;
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch(),
        body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, activeConnectionsAvailable: true, items: [] },
      });
    });
    await page.route("**/api/v1/local/active-arr-connections", (route) => {
      const q = route.request().postDataJSON();
      if (q.action === "list")
        return route.fulfill({
          json: {
            state: "listed",
            items: [
              {
                id: source,
                kind: "sonarr",
                name: "Sonarr fictif",
                state: "active-read-only",
                version: "4.0.20.3014",
                episodeMonitoringEnabled: true,
              },
            ],
            truncated: false,
          },
        });
      calls.push(q);
      switch (q.action) {
        case "episode-monitoring-inspect": {
          const item = plan.items.find((e) => e.seriesId === q.query.seriesId);
          if (!item) throw Error("unexpected series");
          const identity = {
            source: item.source,
            seriesId: item.seriesId,
            tvdbId: item.tvdbId,
          };
          expect(q.query).toEqual(identity);
          const before = item.seriesId === 22;
          return route.fulfill({
            json: {
              state: "episode-monitoring-inspection",
              ...identity,
              seriesMonitored: true,
              episodes: [
                {
                  seasonNumber: 0,
                  episodeNumber: 1,
                  monitored: before,
                  hasFile: false,
                },
                {
                  seasonNumber: 1,
                  episodeNumber: 1,
                  monitored: true,
                  hasFile: true,
                },
              ],
              searchRequested: false,
            },
          });
        }
        case "episode-monitoring-batch-prepare":
          expect(q.query).toEqual(plan);
          return route.fulfill({
            json: {
              state: "batch-review",
              batchRef,
              planDigest,
              expiresInMs: 120000,
              confirmable: true,
              authorization: "confirmation-required",
              searchRequested: false,
              entries: plan.items.map((e, i) =>
                i === 0
                  ? {
                      ...e,
                      outcome: "already-configured",
                      seriesMonitored: true,
                    }
                  : {
                      ...e,
                      outcome: "ready",
                      seriesMonitored: true,
                      episodes: [
                        {
                          seasonNumber: 0,
                          episodeNumber: 1,
                          before: false,
                          after: true,
                          hasFile: false,
                        },
                        {
                          seasonNumber: 1,
                          episodeNumber: 1,
                          before: true,
                          after: true,
                          hasFile: true,
                        },
                      ],
                    },
              ),
            },
          });
        case "episode-monitoring-batch-confirm":
          expect(q.query).toEqual({ batchRef, planDigest });
          expect(confirmed).toBe(false);
          confirmed = true;
          return route.fulfill({
            json: {
              state: "batch-result",
              batchRef,
              planDigest,
              transfer: "not-verified",
              entries: plan.items.map((e, i) => ({
                ...e,
                operationId: operationId(i),
                outcome: [
                  "already-configured",
                  "change-observed",
                  "outcome-unknown",
                  "not-attempted",
                ][i],
                searchRequested: false,
                download: "not-verified",
              })),
            },
          });
        case "episode-monitoring-batch-receipts":
          expect(q.query).toEqual({ batchRef, plan });
          return route.fulfill({
            json: {
              state: "batch-receipts",
              batchRef,
              planDigest,
              absence: "not-established",
              entries: plan.items.map((e, i) =>
                i === 0 || i === 3
                  ? { ...e, operationId: operationId(i), state: "not-visible" }
                  : {
                      ...e,
                      operationId: operationId(i),
                      state: "visible",
                      receipt: {
                        source: e.source,
                        seriesId: e.seriesId,
                        tvdbId: e.tvdbId,
                        operation: e.operation,
                        operationId: operationId(i),
                        targets: e.positions.map((p, n) => ({
                          ...p,
                          id: 100 + n,
                          tvdbId: 500 + n,
                        })),
                        changedIds: [100],
                        state: i === 1 ? "change-observed" : "outcome-unknown",
                        reason:
                          i === 1 ? "change-observed" : "transport-unknown",
                        createdAtMs: 1000,
                        updatedAtMs: 1001,
                        searchRequested: false,
                        seriesActivationRequested: false,
                      },
                    },
              ),
            },
          });
        default:
          return route.fulfill({ json: { state: "denied" } });
      }
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByText("Modifier la surveillance des épisodes Sonarr", {
        exact: true,
      })
      .click();
    const panel = page.locator("details").filter({
      has: page.getByText("Modifier la surveillance des épisodes Sonarr", {
        exact: true,
      }),
    });
    for (const e of plan.items) {
      await panel
        .getByLabel("Identifiant Sonarr de la série", { exact: true })
        .fill(String(e.seriesId));
      await panel
        .getByLabel("Identifiant TVDB de la série", { exact: true })
        .fill(String(e.tvdbId));
      await panel
        .getByRole("button", { name: "Lire les épisodes existants" })
        .click();
      await expect(panel.getByText("2 épisodes vérifiés.")).toBeVisible();
      await panel
        .getByLabel("Autoriser la sélection des épisodes spéciaux S00")
        .check();
      await panel
        .getByLabel("Épisodes à modifier (100 maximum)")
        .selectOption(["0", "1"]);
      await panel
        .getByRole("button", {
          name: "Ajouter les épisodes à la sélection groupée",
        })
        .click();
      await expect(
        panel.getByText("Épisodes ajoutés au lot, aucun changement lancé."),
      ).toBeVisible();
    }
    const group = page.locator("details").filter({
      has: page.getByText("Sélection groupée de surveillance des épisodes", {
        exact: true,
      }),
    });
    await expect(group.getByText("Sonarr fictif: 8")).toBeVisible();
    await group
      .getByRole("button", {
        name: "Préparer la revue groupée des épisodes",
      })
      .click();
    await expect(
      group.getByText(/TVDB 402 · #22 · Déjà configuré/u),
    ).toBeVisible();
    await expect(
      group.getByText(
        /TVDB 401 · #21 · Prêt.*S00E01 non surveillé → surveillé/u,
      ),
    ).toBeVisible();
    expect(
      calls.filter((q) => q.action === "episode-monitoring-batch-confirm"),
    ).toHaveLength(0);
    await group
      .getByRole("button", {
        name: "Confirmer les changements d’épisodes prêts",
      })
      .click();
    await expect(
      group.getByText(
        /TVDB 401 · #21 · S00E01, S01E01 · surveillé · Changement exact observé/u,
      ),
    ).toBeVisible();
    await expect(
      group.getByText(
        /TVDB 403 · #23 · S00E01, S01E01 · surveillé · Résultat inconnu/u,
      ),
    ).toBeVisible();
    await expect(
      group.getByText(
        /TVDB 404 · #24 · S00E01, S01E01 · surveillé · Non tenté/u,
      ),
    ).toBeVisible();
    await group
      .getByRole("button", { name: "Relire les reçus du lot d’épisodes" })
      .click();
    await expect(
      group.getByText(
        /TVDB 404 · #24 · S00E01, S01E01 · surveillé · Reçu non visible/u,
      ),
    ).toBeVisible();
    expect(
      calls.filter((q) => q.action === "episode-monitoring-batch-confirm"),
    ).toHaveLength(1);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
