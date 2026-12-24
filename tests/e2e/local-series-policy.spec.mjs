import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const uncertain of [false, true])
  test(
    "independent Sonarr policy review, receipt and inverse" +
      (uncertain ? " (lost response)" : ""),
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
        const id = "arr-00000000-0000-0000-0000-000000000001",
          accessProof = "11111111-2222-4333-8444-555555555555",
          proof = "66666666-7777-4888-8999-aaaaaaaaaaaa",
          inverse = "77777777-8888-4999-aaaa-bbbbbbbbbbbb",
          identity = { source: id, seriesId: 21, tvdbId: 401 };
        const before = {
            seriesMonitored: false,
            monitorNewItems: "none",
            configuredEpisodes: 2,
            effectiveEpisodes: 0,
            configuredSeasons: 1,
            totalEpisodes: 3,
          },
          after = { ...before, monitorNewItems: "all" };
        const change = { kind: "future-seasons", monitorNewItems: "all" },
          effect = {
            searchRequested: false,
            fileMoveRequested: false,
            episodeFlagsChanged: false,
            seasonFlagsChanged: false,
            authorization: "confirmation-required",
          };
        let granted = false,
          submitted = false,
          observed = false,
          undone = false;
        const calls = [];
        const receipt = () => ({
          operationId: proof,
          ...identity,
          channel: "web",
          policyKind: "future-seasons",
          beforeEnabled: false,
          enabled: true,
          state: uncertain && !observed ? "outcome-unknown" : "change-observed",
          reason:
            uncertain && !observed ? "transport-unknown" : "change-observed",
          createdAtMs: 1000,
          updatedAtMs: 1001,
          searchRequested: false,
          download: "not-verified",
        });
        const inverseReceipt = () => ({
          ...receipt(),
          operationId: inverse,
          beforeEnabled: true,
          enabled: false,
          createdAtMs: 2000,
          updatedAtMs: 2001,
          state: "change-observed",
          reason: "change-observed",
        });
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
                    id,
                    kind: "sonarr",
                    name: "Sonarr fictif",
                    state: "active-read-only",
                    version: "4.0.20.3014",
                    ...(granted ? { seriesMonitoringPolicyEnabled: true } : {}),
                  },
                ],
                truncated: false,
              },
            });
          calls.push(q);
          let json;
          switch (q.action) {
            case "series-policy-access-status":
              json = {
                state: q.action,
                enabled: granted,
                writeHeld: false,
                nativeQualified: true,
              };
              break;
            case "series-policy-access-prepare":
              json = {
                state: "series-policy-access-preview",
                enable: true,
                proof: accessProof,
                expiresInMs: 120000,
                effect: "allow-explicit-exact-series-policy-only",
              };
              break;
            case "series-policy-access-confirm":
              expect(q.proof).toBe(accessProof);
              granted = true;
              json = { state: "series-policy-access-changed", enabled: true };
              break;
            case "series-policy-inspect":
              expect(q.query).toEqual(identity);
              json = {
                state: "series-policy-inspection",
                ...identity,
                flags: submitted && !undone ? after : before,
                searchRequested: false,
              };
              break;
            case "series-policy-prepare":
              expect(q.query).toEqual({ ...identity, change });
              json = {
                state: "series-policy-review",
                ...identity,
                change,
                proof,
                expiresInMs: 120000,
                before,
                after,
                ...effect,
              };
              break;
            case "series-policy-confirm":
              expect(q.query).toEqual({ source: id, proof });
              expect(submitted).toBe(false);
              submitted = true;
              json = {
                state: "journal-result",
                result: { state: "recorded", receipt: receipt() },
              };
              break;
            case "series-policy-receipt":
              json = { state: "series-policy-receipt", receipt: receipt() };
              break;
            case "series-policy-reconcile":
              observed = true;
              json = { state: "series-policy-receipt", receipt: receipt() };
              break;
            case "series-policy-history":
              json = {
                state: "series-policy-history",
                source: id,
                entries: submitted
                  ? [
                      {
                        actor: "owner",
                        receipt: receipt(),
                        undoOf: null,
                        events: [
                          {
                            observedAtMs: 1001,
                            state: receipt().state,
                            reason: receipt().reason,
                          },
                        ],
                      },
                    ]
                  : [],
                next: null,
              };
              break;
            case "series-policy-undo-prepare":
              expect(q.query).toEqual({ source: id, operationId: proof });
              json = {
                state: "series-policy-undo-review",
                ...identity,
                change: { kind: "future-seasons", monitorNewItems: "none" },
                proof: inverse,
                undoOf: proof,
                expiresInMs: 120000,
                before: after,
                after: before,
                ...effect,
                downloadCancellation: false,
              };
              break;
            case "series-policy-undo-confirm":
              expect(q.query).toEqual({ source: id, proof: inverse });
              undone = true;
              json = {
                state: "journal-result",
                result: { state: "recorded", receipt: inverseReceipt() },
              };
              break;
            default:
              return route.fulfill({ status: 403, json: { state: "denied" } });
          }
          return route.fulfill({ json });
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        await page
          .getByRole("button", {
            name: "Vérifier l’autorisation de politique de suivi",
          })
          .click();
        await page
          .getByRole("button", {
            name: "Autoriser la politique de suivi",
            exact: true,
          })
          .click();
        await expect(
          page.getByText("Autoriser les changements explicites", {
            exact: false,
          }),
        ).toBeVisible();
        await page
          .getByRole("button", {
            name: "Confirmer le changement d’autorisation",
          })
          .click();
        await expect(
          page.getByRole("button", {
            name: "Autoriser la politique de suivi",
            exact: true,
          }),
        ).toHaveCount(0);
        const panel = page.getByRole("region", {
          name: "Politique de suivi de la série",
        });
        await panel.getByLabel("Identifiant Sonarr").fill("21");
        await panel.getByLabel("Identifiant TVDB").fill("401");
        await panel
          .getByRole("button", { name: "Lire la politique de suivi" })
          .click();
        await expect(
          panel.getByText("Suivi global : non", { exact: false }),
        ).toBeVisible();
        await panel
          .getByLabel("Modification exacte de politique")
          .selectOption("future-all");
        await panel
          .getByRole("button", {
            name: "Préparer la modification de politique",
          })
          .click();
        await expect(
          panel.getByText("À confirmer :", { exact: false }),
        ).toBeVisible();
        expect(submitted).toBe(false);
        await panel
          .getByRole("button", { name: "Confirmer cette politique" })
          .click();
        await expect(
          panel.getByText(
            uncertain ? "résultat inconnu" : "changement observé",
            { exact: false },
          ),
        ).toBeVisible();
        expect(submitted).toBe(true);
        if (uncertain) {
          await panel
            .getByRole("button", { name: "Réconcilier le reçu de politique" })
            .click();
          await expect(
            panel.getByText("changement observé", { exact: false }),
          ).toBeVisible();
        }
        await panel
          .getByRole("button", { name: "Historique de politique", exact: true })
          .click();
        await panel
          .getByRole("button", { name: "Préparer l’inverse de politique" })
          .click();
        await expect(
          panel.getByText("À confirmer :", { exact: false }),
        ).toBeVisible();
        expect(undone).toBe(false);
        await panel
          .getByRole("button", { name: "Confirmer l’inverse de politique" })
          .click();
        await expect(
          panel.getByText("futures saisons oui → non", { exact: false }),
        ).toBeVisible();
        expect(undone).toBe(true);
        expect(
          calls.filter((q) => q.action === "series-policy-confirm"),
        ).toHaveLength(1);
        expect(
          calls.some((q) => q.action.startsWith("episode-monitoring")),
        ).toBe(false);
      } finally {
        reader.close();
        child.kill();
        await once(child, "exit").catch(() => {});
      }
    },
  );
