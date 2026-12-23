import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const uncertain of [false, true])
  test(
    "exact Radarr movie monitoring Web review and " +
      (uncertain ? "unknown receipt" : "observed receipt"),
    async ({ page }) => {
      test.setTimeout(60_000);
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
          reviewProof = "66666666-7777-4888-8999-aaaaaaaaaaaa";
        const identity = { source: id, nativeMovieId: 81, tmdbId: 401 };
        const calls = [];
        let granted = false,
          submitted = false,
          observed = false;
        const receipt = () => ({
          operationId: reviewProof,
          ...identity,
          channel: "web",
          beforeMonitored: false,
          monitored: true,
          state: uncertain && !observed ? "outcome-unknown" : "change-observed",
          reason:
            uncertain && !observed ? "transport-unknown" : "change-observed",
          createdAtMs: 1000,
          updatedAtMs: 1001,
          searchRequested: false,
          download: "not-verified",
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
                    kind: "radarr",
                    name: "Radarr fictif",
                    state: "active-read-only",
                    version: "7.0.3.10918",
                    ...(granted ? { movieMonitoringEnabled: true } : {}),
                  },
                ],
                truncated: false,
              },
            });
          calls.push(q);
          switch (q.action) {
            case "movie-monitoring-access-status":
              return route.fulfill({
                json: {
                  state: "movie-monitoring-access-status",
                  enabled: granted,
                  writeHeld: false,
                  nativeQualified: true,
                },
              });
            case "movie-monitoring-access-prepare":
              return route.fulfill({
                json: {
                  state: "movie-monitoring-access-preview",
                  enable: true,
                  proof: accessProof,
                  expiresInMs: 120000,
                  effect: "allow-explicit-exact-movie-monitoring-only",
                },
              });
            case "movie-monitoring-access-confirm":
              expect(q.proof).toBe(accessProof);
              granted = true;
              return route.fulfill({
                json: {
                  state: "movie-monitoring-access-changed",
                  enabled: true,
                },
              });
            case "movie-monitoring-inspect":
              expect(q.query).toEqual(identity);
              return route.fulfill({
                json: {
                  state: "movie-monitoring-inspection",
                  ...identity,
                  title: "Film fictif",
                  year: 2020,
                  monitored: false,
                  effectiveMonitored: false,
                  hasFile: true,
                  searchRequested: false,
                },
              });
            case "movie-monitoring-prepare":
              expect(q.query).toEqual({ ...identity, monitored: true });
              return route.fulfill({
                json: {
                  state: "movie-monitoring-review",
                  ...identity,
                  title: "Film fictif",
                  year: 2020,
                  before: false,
                  after: true,
                  hasFile: true,
                  proof: reviewProof,
                  expiresInMs: 120000,
                  futureAutomaticSearchPossible: true,
                  searchRequested: false,
                  otherSettingsChanged: false,
                  authorization: "confirmation-required",
                },
              });
            case "movie-monitoring-confirm":
              expect(q.query).toEqual({ source: id, proof: reviewProof });
              expect(submitted).toBe(false);
              submitted = true;
              return route.fulfill({
                json: {
                  state: "journal-result",
                  result: { state: "recorded", receipt: receipt() },
                },
              });
            case "movie-monitoring-receipt":
              return route.fulfill({
                json: {
                  state: "movie-monitoring-receipt",
                  receipt: receipt(),
                },
              });
            case "movie-monitoring-reconcile":
              expect(q.query).toEqual({ source: id, operationId: reviewProof });
              observed = true;
              return route.fulfill({
                json: {
                  state: "movie-monitoring-receipt",
                  receipt: receipt(),
                },
              });
            default:
              return route.fulfill({ json: { state: "denied" } });
          }
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        const verify = page.getByRole("button", {
          name: "Vérifier l’autorisation de surveillance des films",
        });
        await verify.click();
        await page
          .getByRole("button", {
            name: "Autoriser la surveillance des films",
            exact: true,
          })
          .click();
        await expect(
          page.getByText(
            /Autoriser seulement la surveillance exacte confirmée des films/u,
          ),
        ).toBeVisible();
        await page
          .getByRole("button", {
            name: "Confirmer le changement d’autorisation",
            exact: true,
          })
          .click();
        await expect(
          page.getByRole("button", {
            name: "Autoriser la surveillance des films",
            exact: true,
          }),
        ).toHaveCount(0);
        await page
          .getByText("Modifier la surveillance d’un film Radarr", {
            exact: true,
          })
          .click();
        const panel = page.locator("details").filter({
          has: page.getByText("Modifier la surveillance d’un film Radarr", {
            exact: true,
          }),
        });
        await panel
          .getByLabel("Identifiant Radarr du film", { exact: true })
          .fill("81");
        await panel
          .getByLabel("Identifiant TMDB du film", { exact: true })
          .fill("401");
        await panel
          .getByRole("button", { name: "Vérifier le film existant" })
          .click();
        await expect(
          panel.getByText(/Film fictif · TMDB 401 · #81 · non surveillé/u),
        ).toBeVisible();
        await panel
          .getByRole("button", { name: "Préparer la modification du film" })
          .click();
        await expect(
          panel.getByText(/non surveillé → surveillé/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "movie-monitoring-confirm"),
        ).toHaveLength(0);
        await panel
          .getByRole("button", { name: "Confirmer cette surveillance du film" })
          .click();
        await expect(
          panel.getByText(
            uncertain
              ? /Résultat inconnu, ne pas réessayer/u
              : /Changement exact observé/u,
          ),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", {
            name: "Confirmer cette surveillance du film",
          }),
        ).toBeHidden();
        if (uncertain) {
          await panel
            .getByRole("button", {
              name: "Vérifier l’état du film sans réessayer",
            })
            .click();
          await expect(
            panel.getByText(/Changement exact observé/u),
          ).toBeVisible();
        }
        await panel
          .getByRole("button", {
            name: "Relire le reçu de surveillance du film",
          })
          .click();
        await expect(
          panel.getByText(/Changement exact observé/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "movie-monitoring-confirm"),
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
