import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const kind of ["radarr", "sonarr"])
  for (const cutoff of [false, true])
    test(
      "persistent monitoring rule UI: " +
        kind +
        (cutoff ? " configured cutoff" : " duration"),
      async ({ page }) => {
        test.setTimeout(60000);
        const child = spawn(
          process.execPath,
          [
            "apps/server/test/local-preview-browser-fixture.mjs",
            "source-setup",
          ],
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
            ruleId = "11111111-2222-4333-8444-555555555555",
            proof = "66666666-7777-4888-8999-aaaaaaaaaaaa",
            revisedId = "22222222-3333-4444-8555-666666666666",
            revisedProof = "77777777-8888-4999-aaaa-bbbbbbbbbbbb",
            targetKind = kind === "radarr" ? "radarr-movie" : "sonarr-series";
          let recorded = null,
            prepared = null,
            confirmed = 0,
            predecessor = null;
          await page.route("**/api/v1/demo/instance-drafts", async (route) => {
            const response = await route.fetch(),
              body = await response.json();
            await route.fulfill({
              response,
              json: { ...body, activeConnectionsAvailable: true, items: [] },
            });
          });
          await page.route(
            "**/api/v1/local/active-arr-connections",
            (route) => {
              const input = route.request().postDataJSON();
              if (input.action === "list")
                return route.fulfill({
                  json: {
                    state: "listed",
                    items: [
                      {
                        id,
                        kind,
                        name: "Fixture",
                        state: "active-read-only",
                        version:
                          kind === "radarr" ? "7.0.3.10918" : "4.0.20.3014",
                        movieMonitoringEnabled: kind === "radarr",
                        seriesMonitoringPolicyEnabled: kind === "sonarr",
                      },
                    ],
                    truncated: false,
                  },
                });
              if (input.action !== "monitoring-rule")
                return route.fulfill({ json: { state: "denied" } });
              expect(input.draftId).toBe(id);
              const c = input.command,
                q = c.query;
              if (c.action === "list")
                return route.fulfill({
                  json: {
                    state: "rule-list",
                    source: id,
                    targetKind,
                    entries: recorded
                      ? [recorded, ...(predecessor ? [predecessor] : [])]
                      : [],
                    counts: {
                      scheduled: recorded?.status === "scheduled" ? 1 : 0,
                      suspended: recorded?.status === "suspended" ? 1 : 0,
                      completed: 0,
                      cancelled: predecessor ? 1 : 0,
                    },
                    next: null,
                    automationAvailable: true,
                    qualityCutoffAvailable: cutoff,
                  },
                });
              if (c.action === "prepare") {
                expect(q.target.kind).toBe(targetKind);
                prepared = q;
                if (q.replacesRuleId)
                  expect(q.replacesRuleId).toBe(recorded.ruleId);
                return route.fulfill({
                  json: {
                    state: "monitoring-rule-preview",
                    proof: q.replacesRuleId ? revisedProof : proof,
                    ruleId: q.replacesRuleId ? revisedId : ruleId,
                    ...(q.replacesRuleId
                      ? {
                          replaces: {
                            ruleId: recorded.ruleId,
                            updatedAtMs: recorded.updatedAtMs,
                            status: recorded.status,
                            startAtMs: recorded.startAtMs,
                            desiredMonitored: recorded.desiredMonitored,
                            finalPolicy: recorded.finalPolicy,
                          },
                        }
                      : {}),
                    target: q.target,
                    source: id,
                    startAtMs: q.startAtMs,
                    before: false,
                    after: true,
                    finalPolicy: q.finalPolicy,
                    ...(cutoff
                      ? {
                          qualityTarget: {
                            profileId: 11,
                            cutoffId: 1001,
                            cutoffResolved: true,
                            basis: "configured-quality-order",
                            state: "not-satisfied",
                            customFormatsEvaluated: false,
                            diskEvidence: "not-checked",
                          },
                        }
                      : {}),
                    expiresInMs: 120000,
                    explicitConfirmationRequired: true,
                    searchRequested: false,
                    startOperationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
                    restoreOperationId: "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa",
                  },
                });
              }
              if (c.action === "confirm") {
                expect(q).toEqual({
                  source: id,
                  targetKind,
                  ruleId: prepared.replacesRuleId ? revisedId : ruleId,
                  proof: prepared.replacesRuleId ? revisedProof : proof,
                  confirmedByUser: true,
                  ...(prepared.replacesRuleId
                    ? { replacesRuleId: ruleId }
                    : {}),
                });
                confirmed++;
                if (prepared.replacesRuleId)
                  predecessor = {
                    ...recorded,
                    status: "cancelled",
                    reason: "operator",
                    nextCheckMs: null,
                    supersededBy: revisedId,
                  };
                recorded = {
                  state: "rule-recorded",
                  ruleId: prepared.replacesRuleId ? revisedId : ruleId,
                  ...(prepared.replacesRuleId ? { supersedes: ruleId } : {}),
                  source: id,
                  target: prepared.target,
                  channel: "web",
                  status: "scheduled",
                  reason: "confirmed",
                  initialMonitored: false,
                  desiredMonitored: true,
                  startAtMs: prepared.startAtMs,
                  finalPolicy: prepared.finalPolicy,
                  nextCheckMs: prepared.startAtMs,
                  approvedAtMs: Date.now(),
                  updatedAtMs: Date.now(),
                  runs: [],
                  runsTruncated: false,
                };
                return route.fulfill({ json: recorded });
              }
              if (c.action === "pause") {
                expect(q.confirmedByUser).toBe(true);
                recorded = {
                  ...recorded,
                  status: "suspended",
                  reason: "operator-pause",
                  nextCheckMs: null,
                };
                return route.fulfill({ json: recorded });
              }
              return route.fulfill({ json: { state: "not-submitted" } });
            },
          );
          let overviewCalls = 0,
            invalidOverview = false;
          await page.route("**/api/v1/local/active-arr-review", (route) => {
            const input = route.request().postDataJSON();
            expect(input.action).toBe("review");
            expect(input.review).toBe("monitoring-summary");
            expect(input.draftId).toBe(id);
            const q = input.query;
            expect(q.source).toBe(id);
            expect(q.kind).toBe(kind);
            expect(q.recommendations).toBe(true);
            expect(q.seriesSamples).toEqual(
              kind === "sonarr" ? [{ seriesId: 21, tvdbId: 401 }] : [],
            );
            overviewCalls++;
            return route.fulfill({
              json: {
                state: "observed",
                source: invalidOverview ? "different" : id,
                kind,
                observedAt: "2026-12-24T00:00:00Z",
                copies: { total: 2, monitored: 1, unmonitored: 1 },
                scope: "verified-source-copies",
                diskEvidence: "not-checked",
                ...(kind === "sonarr"
                  ? {
                      episodes: {
                        coverage: "observed",
                        scope: "selected-series-only",
                        requested: 1,
                        verified: 1,
                        totalObserved: 2,
                        configured: {
                          monitored: 1,
                          unmonitored: 1,
                          unknown: 0,
                        },
                        effective: { monitored: 0, unmonitored: 2, unknown: 0 },
                        airedMissingUnmonitored: 1,
                        futurePolicy: { all: 0, none: 1, unknown: 0 },
                      },
                    }
                  : {}),
                recommendations: {
                  state: "observed",
                  coverage: "bounded-candidates-only",
                  preferences: "checked",
                  effect: "advisory-only",
                  truncated: false,
                  candidates: [
                    kind === "sonarr"
                      ? {
                          target: {
                            kind: "episode",
                            seriesId: 21,
                            episodeId: 123,
                            seasonNumber: 1,
                            episodeNumber: 2,
                          },
                          reason: "parent-unmonitored",
                        }
                      : {
                          target: { kind: "film", movieId: 21, tmdbId: 401 },
                          reason: "film-file-missing-unmonitored",
                        },
                  ],
                },
              },
            });
          });
          await page
            .getByRole("link", { name: "Configurer une instance" })
            .click();
          if (!cutoff) {
            const summary = page.locator("[data-monitoring-summary=true]");
            await summary.locator("summary").click();
            if (kind === "sonarr")
              await summary.getByLabel(/Séries \(facultatif/).fill("21/401");
            await summary
              .getByLabel("Recommandations consultatives selon mes préférences")
              .check();
            await summary
              .getByRole("button", { name: "Actualiser la synthèse" })
              .click();
            await expect(
              summary.getByText("Observation consultative actualisée."),
            ).toBeVisible();
            await expect(summary.getByText(/Copies : 2/)).toBeVisible();
            if (kind === "sonarr") {
              await expect(
                summary.getByText(/Effectif : 0 suivis, 2 non suivis/),
              ).toBeVisible();
              await expect(
                summary.getByText(/Futures saisons, politique déclarée/),
              ).toBeVisible();
            }
            await expect(
              summary.getByText(/À examiner \(conseils seulement\)/),
            ).toBeVisible();
            expect(overviewCalls).toBe(1);
            invalidOverview = true;
            await summary
              .getByRole("button", { name: "Actualiser la synthèse" })
              .click();
            await expect(
              summary.getByText("Synthèse non vérifiée."),
            ).toBeVisible();
            await expect(summary.getByText(/Copies : 2/)).toHaveCount(0);
            expect(overviewCalls).toBe(2);
            await summary.locator("summary").click();
          }

          const panel = page.locator("[data-monitoring-automation=true]");
          await panel.locator("summary").click();
          await expect(panel.getByText("Moteur disponible.")).toBeVisible();
          await panel
            .getByLabel(
              kind === "radarr" ? "Identifiant Radarr" : "Identifiant Sonarr",
            )
            .fill("21");
          await panel
            .getByLabel(
              kind === "radarr" ? "Identifiant TMDB" : "Identifiant TVDB",
            )
            .fill("401");
          const start = new Date(Date.now() + 3600000);
          const local = new Date(
            start.getTime() - start.getTimezoneOffset() * 60000,
          )
            .toISOString()
            .slice(0, 16);
          await panel.getByLabel("Début (heure locale)").fill(local);
          const restoration = panel.getByRole("combobox", {
            name: "Restauration",
            exact: true,
          });
          if (cutoff) {
            await restoration.selectOption("cutoff");
            if (kind === "sonarr") {
              await panel
                .getByLabel("Positions (S01E01, S02E03)")
                .fill("S00E01, S01E02");
              await panel.getByLabel("Inclure explicitement S00").check();
            }
            await panel
              .getByLabel("Intervalle de condition (minutes)")
              .fill("30");
          } else {
            await expect(
              restoration.locator("option[value=cutoff]"),
            ).toBeDisabled();
            await restoration.selectOption("duration");
            await panel
              .getByLabel("Minutes après démarrage observé")
              .fill("45");
          }
          await panel
            .getByRole("button", { name: "Préparer la règle" })
            .click();
          await expect(panel.getByText(/À confirmer/)).toBeVisible();
          if (cutoff)
            await expect(
              panel.getByText(/Profil #11 \/ seuil #1001/),
            ).toBeVisible();
          expect(confirmed).toBe(0);
          await panel
            .getByRole("button", { name: "Confirmer la règle automatique" })
            .click();
          await expect(
            panel.getByText(/Règle confirmée et enregistrée/),
          ).toBeVisible();
          expect(confirmed).toBe(1);
          expect(prepared.finalPolicy).toEqual(
            cutoff
              ? {
                  kind: "condition",
                  condition:
                    kind === "radarr"
                      ? { kind: "movie-profile-cutoff" }
                      : {
                          kind: "episode-profile-cutoff",
                          positions: [
                            { seasonNumber: 0, episodeNumber: 1 },
                            { seasonNumber: 1, episodeNumber: 2 },
                          ],
                          includeSpecials: true,
                        },
                  pollMs: 1800000,
                }
              : { kind: "duration", durationMs: 2700000 },
          );
          await panel
            .getByRole("button", { name: "Modifier la règle" })
            .click();
          await expect(
            panel.getByText(/l’ancienne règle reste active/),
          ).toBeVisible();
          await expect(
            panel.getByLabel(
              kind === "radarr" ? "Identifiant Radarr" : "Identifiant Sonarr",
            ),
          ).toBeDisabled();
          if (cutoff)
            await panel
              .getByLabel("Intervalle de condition (minutes)")
              .fill("60");
          else
            await panel
              .getByLabel("Minutes après démarrage observé")
              .fill("90");
          await panel
            .getByRole("button", { name: "Préparer la règle" })
            .click();
          await expect(panel.getByText(/Ancienne règle :/)).toBeVisible();
          expect(confirmed).toBe(1);
          await panel
            .getByRole("button", { name: "Confirmer la règle automatique" })
            .click();
          await expect(
            panel.getByText(/Règle confirmée et enregistrée/),
          ).toBeVisible();
          expect(confirmed).toBe(2);
          expect(recorded.supersedes).toBe(ruleId);
          await panel
            .getByRole("button", { name: "Actualiser les règles" })
            .click();
          await expect(
            panel.getByText(new RegExp("Remplacée par : " + revisedId)),
          ).toBeVisible();
          await panel
            .getByRole("button", { name: "Mettre en pause sans restaurer" })
            .click();
          await expect(
            panel.getByText(/Règle arrêtée localement/),
          ).toBeVisible();
          expect(recorded.status).toBe("suspended");
          expect(
            await page.evaluate(
              () =>
                globalThis.document.documentElement.scrollWidth <=
                globalThis.window.innerWidth + 1,
            ),
          ).toBe(true);
        } finally {
          child.kill();
          await once(child, "exit").catch(() => {});
          reader.close();
        }
      },
    );
