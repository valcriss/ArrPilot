import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const uncertain of [false, true])
  test(
    "exact Sonarr episode monitoring Web review and " +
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
          reviewProof = "66666666-7777-4888-8999-aaaaaaaaaaaa",
          undoProof = "77777777-8888-4999-aaaa-bbbbbbbbbbbb";
        const identity = { source: id, seriesId: 21, tvdbId: 401 };
        const episodes = [
          {
            seasonNumber: 0,
            episodeNumber: 1,
            monitored: false,
            hasFile: false,
          },
          {
            seasonNumber: 1,
            episodeNumber: 1,
            monitored: false,
            hasFile: true,
          },
          {
            seasonNumber: 1,
            episodeNumber: 2,
            monitored: true,
            hasFile: false,
          },
        ];
        const calls = [];
        let granted = false,
          submitted = false,
          observed = false,
          undone = false;
        const receipt = () => ({
          operationId: reviewProof,
          ...identity,
          operation: "add-only",
          targets: [
            { id: 33, tvdbId: 501, seasonNumber: 0, episodeNumber: 1 },
            { id: 34, tvdbId: 502, seasonNumber: 1, episodeNumber: 1 },
          ],
          changedIds: [33, 34],
          state: uncertain && !observed ? "outcome-unknown" : "change-observed",
          reason:
            uncertain && !observed ? "transport-unknown" : "change-observed",
          createdAtMs: 1000,
          updatedAtMs: 1001,
          searchRequested: false,
          seriesActivationRequested: false,
        });
        const inverseReceipt = () => ({
          ...receipt(),
          operationId: undoProof,
          operation: "remove-only",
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
                    ...(granted ? { episodeMonitoringEnabled: true } : {}),
                  },
                ],
                truncated: false,
              },
            });
          calls.push(q);
          switch (q.action) {
            case "episode-monitoring-access-status":
              return route.fulfill({
                json: {
                  state: "episode-monitoring-access-status",
                  enabled: granted,
                  writeHeld: false,
                  nativeQualified: true,
                },
              });
            case "episode-monitoring-access-prepare":
              return route.fulfill({
                json: {
                  state: "episode-monitoring-access-preview",
                  enable: true,
                  proof: accessProof,
                  expiresInMs: 120000,
                  effect: "allow-explicit-exact-episode-monitoring-only",
                },
              });
            case "episode-monitoring-access-confirm":
              expect(q.proof).toBe(accessProof);
              granted = true;
              return route.fulfill({
                json: {
                  state: "episode-monitoring-access-changed",
                  enabled: true,
                },
              });
            case "episode-monitoring-inspect":
              expect(q.query).toEqual(identity);
              return route.fulfill({
                json: {
                  state: "episode-monitoring-inspection",
                  ...identity,
                  seriesMonitored: true,
                  episodes,
                  searchRequested: false,
                },
              });
            case "episode-monitoring-prepare":
              expect(q.query).toEqual({
                ...identity,
                operation: "add-only",
                includeSpecials: true,
                positions: [
                  { seasonNumber: 0, episodeNumber: 1 },
                  { seasonNumber: 1, episodeNumber: 1 },
                ],
              });
              return route.fulfill({
                json: {
                  state: "episode-monitoring-review",
                  ...identity,
                  operation: "add-only",
                  proof: reviewProof,
                  expiresInMs: 120000,
                  episodes: episodes.slice(0, 2).map((e) => ({
                    seasonNumber: e.seasonNumber,
                    episodeNumber: e.episodeNumber,
                    before: e.monitored,
                    after: true,
                    hasFile: e.hasFile,
                  })),
                  includeSpecials: true,
                  seriesActivationRequested: false,
                  searchRequested: false,
                  seasonFlagsChanged: false,
                  futurePolicyChanged: false,
                  authorization: "confirmation-required",
                },
              });
            case "episode-monitoring-history":
              expect(q.query).toEqual({ source: id, limit: 10, before: null });
              return route.fulfill({
                json: {
                  state: "episode-monitoring-history",
                  source: id,
                  entries: [
                    ...(undone
                      ? [
                          {
                            actor: "fixture-owner",
                            channel: "web",
                            receipt: inverseReceipt(),
                            undoOf: reviewProof,
                            events: [
                              {
                                observedAtMs: 2001,
                                state: "change-observed",
                                reason: "change-observed",
                              },
                            ],
                          },
                        ]
                      : []),
                    {
                      actor: "fixture-owner",
                      channel: "web",
                      receipt: receipt(),
                      undoOf: null,
                      events: [
                        {
                          observedAtMs: 1001,
                          state: "change-observed",
                          reason: "change-observed",
                        },
                      ],
                    },
                  ],
                  next: null,
                },
              });
            case "episode-monitoring-undo-prepare":
              expect(q.query).toEqual({ source: id, operationId: reviewProof });
              expect(undone).toBe(false);
              return route.fulfill({
                json: {
                  state: "episode-monitoring-undo-review",
                  ...identity,
                  operation: "remove-only",
                  proof: undoProof,
                  undoOf: reviewProof,
                  expiresInMs: 120000,
                  episodes: episodes
                    .slice(0, 2)
                    .map((e) => ({
                      seasonNumber: e.seasonNumber,
                      episodeNumber: e.episodeNumber,
                      before: true,
                      after: false,
                      hasFile: e.hasFile,
                    })),
                  includeSpecials: true,
                  seriesActivationRequested: false,
                  searchRequested: false,
                  seasonFlagsChanged: false,
                  futurePolicyChanged: false,
                  authorization: "confirmation-required",
                  downloadCancellation: false,
                },
              });
            case "episode-monitoring-undo-confirm":
              expect(q.query).toEqual({ source: id, proof: undoProof });
              expect(undone).toBe(false);
              undone = true;
              return route.fulfill({
                json: {
                  state: "journal-result",
                  result: { state: "recorded", receipt: inverseReceipt() },
                },
              });
            case "episode-monitoring-confirm":
              expect(q.query).toEqual({ source: id, proof: reviewProof });
              expect(submitted).toBe(false);
              submitted = true;
              return route.fulfill({
                json: {
                  state: "journal-result",
                  result: { state: "recorded", receipt: receipt() },
                },
              });
            case "episode-monitoring-receipt":
              return route.fulfill({
                json: {
                  state: "episode-monitoring-receipt",
                  receipt: receipt(),
                },
              });
            case "episode-monitoring-reconcile":
              expect(q.query).toEqual({ source: id, operationId: reviewProof });
              observed = true;
              return route.fulfill({
                json: {
                  state: "episode-monitoring-receipt",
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
          name: "Vérifier l’autorisation de surveillance des épisodes",
        });
        await verify.click();
        await page
          .getByRole("button", {
            name: "Autoriser la surveillance des épisodes",
            exact: true,
          })
          .click();
        await expect(
          page.getByText(
            /Autoriser seulement la surveillance exacte confirmée des épisodes/u,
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
            name: "Autoriser la surveillance des épisodes",
            exact: true,
          }),
        ).toHaveCount(0);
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
        await panel
          .getByLabel("Identifiant Sonarr de la série", { exact: true })
          .fill("21");
        await panel
          .getByLabel("Identifiant TVDB de la série", { exact: true })
          .fill("401");
        await panel
          .getByRole("button", { name: "Lire les épisodes existants" })
          .click();
        await expect(panel.getByText("3 épisodes vérifiés.")).toBeVisible();
        const list = panel.getByLabel("Épisodes à modifier (100 maximum)");
        await expect(list.locator("option").first()).toBeDisabled();
        await panel
          .getByLabel("Autoriser la sélection des épisodes spéciaux S00")
          .check();
        await list.selectOption(["0", "1"]);
        await panel
          .getByRole("button", { name: "Préparer la modification exacte" })
          .click();
        await expect(
          panel.getByText(/S00E01 non suivi → suivi/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "episode-monitoring-confirm"),
        ).toHaveLength(0);
        await panel
          .getByRole("button", { name: "Confirmer cette surveillance" })
          .click();
        await expect(
          panel.getByText(
            uncertain
              ? /Résultat inconnu, ne pas réessayer/u
              : /Changement exact observé/u,
          ),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", { name: "Confirmer cette surveillance" }),
        ).toBeHidden();
        if (uncertain) {
          await panel
            .getByRole("button", { name: "Vérifier l’état sans réessayer" })
            .click();
          await expect(
            panel.getByText(/Changement exact observé/u),
          ).toBeVisible();
        }
        await panel
          .getByRole("button", { name: "Relire le reçu de surveillance" })
          .click();
        await expect(
          panel.getByText(/Changement exact observé/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "episode-monitoring-confirm"),
        ).toHaveLength(1);
        await panel
          .getByRole("button", {
            name: "Lire l’historique de surveillance des épisodes",
          })
          .click();
        await expect(
          panel.getByText(
            "Historique propriétaire. Une annulation reste à vérifier.",
          ),
        ).toBeVisible();
        await panel
          .getByRole("button", { name: "Prévisualiser l’annulation" })
          .click();
        await expect(
          panel.getByText(/Vérifie l’annulation : S00E01 suivi → non suivi/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "episode-monitoring-undo-confirm"),
        ).toHaveLength(0);
        await panel
          .getByRole("button", { name: "Annuler cette revue" })
          .click();
        await panel
          .getByRole("button", { name: "Prévisualiser l’annulation" })
          .click();
        await panel
          .getByRole("button", {
            name: "Confirmer l’annulation de cette surveillance",
          })
          .click();
        await expect(
          panel.getByText(/Changement exact observé · 2 épisode/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "episode-monitoring-undo-confirm"),
        ).toHaveLength(1);
        await panel
          .getByRole("button", {
            name: "Lire l’historique de surveillance des épisodes",
          })
          .click();
        await expect(panel.getByText(/Annulation liée/u)).toBeVisible();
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
test("episode monitoring OAuth consent is source-specific and explicitly separate from search and addition", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    [
      "apps/server/test/local-preview-browser-fixture.mjs",
      "private-episode-monitoring-consent",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const demo = JSON.parse(
      (await reader[Symbol.asyncIterator]().next()).value,
    );
    const path = "/api/v1/local-mcp/consent/" + demo.handle;
    expect((await page.request.get(demo.url + path)).status()).toBe(401);
    await page.goto(demo.url + "/login#oauth-consent=" + demo.handle);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByText("browser-private-client")).toHaveCount(0);
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByText(
        /Autorisation explicite de surveillance exacte des épisodes Sonarr/u,
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: demo.sources[0] }),
    ).toHaveCount(0);
    const approve = page.getByRole("button", {
      name: "Autoriser les sources choisies",
      exact: true,
    });
    await expect(approve).toBeDisabled();
    await expect(
      page.getByRole("checkbox", { name: demo.sources[1] }),
    ).not.toBeChecked();
    await page.getByRole("checkbox", { name: demo.sources[1] }).check();
    await expect(approve).toBeDisabled();
    await expect(
      page.getByRole("checkbox", {
        name: /J’autorise la recherche de métadonnées/u,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", {
        name: /J’autorise uniquement les ajouts confirmés de séries/u,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("checkbox", {
        name: /J’autorise la modification exacte des épisodes sélectionnés/u,
      })
      .check();
    await expect(approve).toBeEnabled();
    const pending = page.waitForResponse(
      (r) =>
        new globalThis.URL(r.url()).pathname === path &&
        r.request().method() === "POST",
    );
    await approve.click();
    const response = await pending;
    expect(response.status()).toBe(204);
    expect(response.request().postDataJSON()).toEqual({
      kind: "approve",
      sources: [demo.sources[1]],
      seriesMonitor: true,
    });
    await expect(
      page.getByText("Autorisation enregistrée.", { exact: false }),
    ).toBeVisible();
    expect((await page.request.get(demo.url + path)).status()).toBe(404);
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
