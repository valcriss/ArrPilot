import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const uncertain of [false, true])
  test(
    "Sonarr mode review and non-atomic exact receipt recovery " +
      (uncertain ? "lost first response" : "both observed"),
    async ({ page }) => {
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
        const identity = { source, seriesId: 21, tvdbId: 401 },
          planDigest = "a".repeat(64),
          reviewId = "11111111-2222-4333-8444-555555555555";
        const steps = [
          {
            operation: "remove-only",
            operationId: "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
            count: 1,
          },
          {
            operation: "add-only",
            operationId: "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
            count: 1,
          },
        ];
        const query = {
          ...identity,
          strategy: "replacement",
          includeSpecials: false,
          mode: { kind: "missing-file" },
        };
        const changes = [
          {
            seasonNumber: 1,
            episodeNumber: 1,
            hasFile: true,
            before: true,
            after: false,
            beforeEffective: true,
            afterEffective: false,
          },
          {
            seasonNumber: 1,
            episodeNumber: 2,
            hasFile: false,
            before: false,
            after: true,
            beforeEffective: false,
            afterEffective: true,
          },
        ];
        let submitted = false,
          observed = false;
        const calls = [];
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
          let json = { state: "not-submitted" };
          if (q.action === "episode-mode-prepare") {
            expect(q.query).toEqual(query);
            json = {
              ...query,
              state: "episode-mode-review",
              asOfMs: 1798076700000,
              summary: {
                configured: 1,
                eligible: 2,
                selected: 1,
                additions: 1,
                removals: 1,
                untouchedSpecials: 1,
                eligibleUndated: 0,
                seriesMonitored: true,
              },
              reviewId,
              planDigest,
              expiresInMs: 120000,
              changes,
              steps,
              authorization: "confirmation-required",
              atomic: false,
              searchRequested: false,
              seriesActivationRequested: false,
              seasonFlagsChanged: false,
              futurePolicyChanged: false,
              fileMoveRequested: false,
              downloadCancellation: false,
            };
          } else if (q.action === "episode-mode-cancel") {
            expect(q.query).toEqual({ source, reviewId, planDigest });
            json = { state: "review-cancelled", source, reviewId };
          } else if (q.action === "episode-mode-confirm") {
            expect(q.query).toEqual({
              source,
              reviewId,
              planDigest,
              confirmedByUser: true,
            });
            expect(submitted).toBe(false);
            submitted = true;
            json = {
              ...identity,
              state: "mode-execution",
              reviewId,
              planDigest,
              atomic: false,
              searchRequested: false,
              finalObservation: uncertain ? "not-complete" : "matched",
              steps: steps.map((s, i) => ({
                operation: s.operation,
                operationId: s.operationId,
                outcome: uncertain
                  ? i
                    ? "not-attempted"
                    : "needs-reconciliation"
                  : "change-observed",
              })),
            };
          } else if (
            q.action === "episode-monitoring-receipt" ||
            q.action === "episode-monitoring-reconcile"
          ) {
            const i = steps.findIndex(
              (s) => s.operationId === q.query.operationId,
            );
            if (submitted && i >= 0 && !(uncertain && i === 1)) {
              if (q.action === "episode-monitoring-reconcile") observed = true;
              json = {
                state: "episode-monitoring-receipt",
                receipt: {
                  ...identity,
                  operationId: steps[i].operationId,
                  operation: steps[i].operation,
                  changedIds: [12 + i],
                  targets: [
                    {
                      id: 12 + i,
                      tvdbId: 22 + i,
                      seasonNumber: 1,
                      episodeNumber: 1 + i,
                    },
                  ],
                  state:
                    uncertain && !observed
                      ? "outcome-unknown"
                      : "change-observed",
                  searchRequested: false,
                  seriesActivationRequested: false,
                },
              };
            }
          }
          return route.fulfill({ json });
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        const panel = page.locator("details[data-episode-mode]");
        await panel
          .getByText("Appliquer un mode de surveillance Sonarr", {
            exact: true,
          })
          .click();
        await panel
          .getByLabel("Identifiant Sonarr de la série", { exact: true })
          .fill("21");
        await panel
          .getByLabel("Identifiant TVDB de la série", { exact: true })
          .fill("401");
        await panel
          .getByRole("combobox", { name: "Mode", exact: true })
          .selectOption("missing-file");
        await panel
          .getByRole("combobox", { name: "Stratégie", exact: true })
          .selectOption("replacement");
        await panel
          .getByRole("button", { name: "Préparer la revue du mode" })
          .click();
        await expect(
          panel.getByText(/S01E01 · suivi → non suivi/u),
        ).toBeVisible();
        await expect(
          panel.getByText(/S01E02 · non suivi → suivi/u),
        ).toBeVisible();
        await expect(
          panel.getByText(/1 sélectionnés · \+1 \/ −1 · 1 spéciaux exclus/u),
        ).toBeVisible();
        expect(
          calls.filter((x) => x.action === "episode-mode-confirm"),
        ).toHaveLength(0);
        await panel
          .getByRole("button", { name: "Annuler la revue du mode" })
          .click();
        await expect(
          panel.getByText(/Revue annulée localement/u),
        ).toBeVisible();
        await panel
          .getByRole("button", { name: "Préparer la revue du mode" })
          .click();
        await expect(
          panel.getByRole("button", {
            name: "Confirmer cette modification du mode",
          }),
        ).toBeVisible();
        await panel
          .getByRole("button", { name: "Confirmer cette modification du mode" })
          .click();
        await expect(
          panel.getByText(
            uncertain
              ? /Résultat partiel ou contexte changé/u
              : /Changements exacts observés/u,
          ),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", {
            name: "Confirmer cette modification du mode",
          }),
        ).toBeHidden();
        const childRows = panel.locator("[data-mode-receipts] li");
        await expect(childRows).toHaveCount(2);
        await childRows
          .nth(0)
          .getByRole("button", { name: "Relire le reçu" })
          .click();
        await expect(
          childRows
            .nth(0)
            .getByText(uncertain ? "Inconnu" : "Changement observé", {
              exact: true,
            }),
        ).toBeVisible();
        if (uncertain) {
          await childRows
            .nth(0)
            .getByRole("button", { name: "Vérifier sans réessayer" })
            .click();
          await expect(
            childRows.nth(0).getByText("Changement observé", { exact: true }),
          ).toBeVisible();
          await childRows
            .nth(1)
            .getByRole("button", { name: "Relire le reçu" })
            .click();
          await expect(
            childRows
              .nth(1)
              .getByText(/Reçu non visible : aucune preuve d’absence/u),
          ).toBeVisible();
        }
        expect(
          calls.filter((x) => x.action === "episode-mode-confirm"),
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
    },
  );
