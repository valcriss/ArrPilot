import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

test("exact movie group review, explicit confirmation, unknown tail and recovery", async ({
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
        nativeMovieId: n,
        tmdbId: n + 380,
        monitored: true,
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
                kind: "radarr",
                name: "Radarr fictif",
                state: "active-read-only",
                version: "7.0.3.10918",
                movieMonitoringEnabled: true,
              },
            ],
            truncated: false,
          },
        });
      calls.push(q);
      switch (q.action) {
        case "movie-monitoring-inspect": {
          const item = plan.items.find(
            (e) => e.nativeMovieId === q.query.nativeMovieId,
          );
          if (!item) throw Error("unexpected movie");
          const identity = {
            source: item.source,
            nativeMovieId: item.nativeMovieId,
            tmdbId: item.tmdbId,
          };
          expect(q.query).toEqual(identity);
          const before = item.nativeMovieId === 22;
          return route.fulfill({
            json: {
              state: "movie-monitoring-inspection",
              ...identity,
              title: "Film " + item.nativeMovieId,
              year: 2020,
              monitored: before,
              effectiveMonitored: before,
              hasFile: false,
              searchRequested: false,
            },
          });
        }
        case "movie-monitoring-batch-prepare":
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
                  ? { ...e, outcome: "already-configured" }
                  : {
                      ...e,
                      outcome: "ready",
                      title: "Film " + e.nativeMovieId,
                      year: 2020,
                      before: false,
                      after: true,
                      hasFile: false,
                      futureAutomaticSearchPossible: true,
                    },
              ),
            },
          });
        case "movie-monitoring-batch-confirm":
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
        case "movie-monitoring-batch-receipts":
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
                        ...e,
                        operationId: operationId(i),
                        channel: "web",
                        beforeMonitored: false,
                        state: i === 1 ? "change-observed" : "outcome-unknown",
                        reason:
                          i === 1 ? "change-observed" : "transport-unknown",
                        createdAtMs: 1000,
                        updatedAtMs: 1001,
                        searchRequested: false,
                        download: "not-verified",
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
      .getByText("Modifier la surveillance d’un film Radarr", { exact: true })
      .click();
    const panel = page.locator("details").filter({
      has: page.getByText("Modifier la surveillance d’un film Radarr", {
        exact: true,
      }),
    });
    for (const e of plan.items) {
      await panel
        .getByLabel("Identifiant Radarr du film", { exact: true })
        .fill(String(e.nativeMovieId));
      await panel
        .getByLabel("Identifiant TMDB du film", { exact: true })
        .fill(String(e.tmdbId));
      await panel
        .getByRole("button", { name: "Vérifier le film existant" })
        .click();
      await expect(
        panel.getByText(
          new RegExp("Film " + e.nativeMovieId + " · TMDB " + e.tmdbId),
        ),
      ).toBeVisible();
      await panel.getByLabel("Surveillance souhaitée").selectOption("true");
      await panel
        .getByRole("button", {
          name: "Ajouter à la sélection groupée de surveillance",
        })
        .click();
      await expect(
        panel.getByText(
          "Ajouté au lot de surveillance, aucun changement lancé.",
        ),
      ).toBeVisible();
    }
    const group = page.locator("details").filter({
      has: page.getByText("Sélection groupée de surveillance des films", {
        exact: true,
      }),
    });
    await expect(group.getByText("Radarr fictif: 4")).toBeVisible();
    await group
      .getByRole("button", {
        name: "Préparer la revue de surveillance groupée",
      })
      .click();
    await expect(
      group.getByText(/TMDB 402 · #22 · Déjà configuré/u),
    ).toBeVisible();
    await expect(
      group.getByText(/Film 21 · non surveillé → surveillé/u),
    ).toBeVisible();
    expect(
      calls.filter((q) => q.action === "movie-monitoring-batch-confirm"),
    ).toHaveLength(0);
    await group
      .getByRole("button", {
        name: "Confirmer les changements de surveillance prêts",
      })
      .click();
    await expect(
      group.getByText(/TMDB 401 · #21 · surveillé · Changement exact observé/u),
    ).toBeVisible();
    await expect(
      group.getByText(/TMDB 403 · #23 · surveillé · Résultat inconnu/u),
    ).toBeVisible();
    await expect(
      group.getByText(/TMDB 404 · #24 · surveillé · Non tenté/u),
    ).toBeVisible();
    await group
      .getByRole("button", { name: "Relire les reçus de surveillance groupée" })
      .click();
    await expect(
      group.getByText(/TMDB 404 · #24 · surveillé · Reçu non visible/u),
    ).toBeVisible();
    expect(
      calls.filter((q) => q.action === "movie-monitoring-batch-confirm"),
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
