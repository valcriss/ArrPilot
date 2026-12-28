import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

async function withFixture(mode, work) {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", mode],
    {
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    await work(JSON.parse(ready.value));
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
}
async function signIn(page, demo, url = demo.url) {
  await page.goto(url);
  await page.getByLabel("Adresse e-mail").fill(demo.email);
  await page.getByLabel("Mot de passe").fill(demo.password);
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByLabel("Code de vérification").fill(demo.code);
  await page.getByRole("button", { name: "Continuer" }).click();
}

test("release grab OAuth consent needs an explicit permission checkbox and exact selected source", async ({
  page,
}) => {
  await withFixture("private-release-grab-consent", async (demo) => {
    const path = "/api/v1/local-mcp/consent/" + demo.handle;
    expect((await page.request.get(demo.url + path)).status()).toBe(401);
    await signIn(page, demo, demo.url + "/login#oauth-consent=" + demo.handle);
    await expect(
      page.getByText(
        /Ce droit permet de demander à Arr le téléchargement d’une seule release exacte/u,
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: demo.sources[1] }),
    ).toHaveCount(0);
    const approve = page.getByRole("button", {
      name: "Autoriser les sources choisies",
      exact: true,
    });
    const consent = page.getByRole("checkbox", {
      name: /J’autorise uniquement les demandes de téléchargement de releases exactes/u,
    });
    await expect(consent).not.toBeChecked();
    await page.getByRole("checkbox", { name: demo.sources[0] }).check();
    await expect(approve).toBeDisabled();
    await expect(
      page.getByRole("checkbox", { name: /lecture de mes préférences/u }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", { name: /ajouts de films/u }),
    ).toHaveCount(0);
    await consent.check();
    await expect(approve).toBeEnabled();
    const pending = page.waitForResponse(
      (r) =>
        new globalThis.URL(r.url()).pathname === path &&
        r.request().method() === "POST",
    );
    await approve.click();
    const resp = await pending;
    expect(resp.status()).toBe(204);
    expect(resp.request().postDataJSON()).toEqual({
      kind: "approve",
      sources: [demo.sources[0]],
      releaseGrab: true,
    });
    await expect(
      page.getByText("Autorisation enregistrée.", { exact: false }),
    ).toBeVisible();
    expect((await page.request.get(demo.url + path)).status()).toBe(404);
  });
});

for (const { uncertain, film } of [
  { uncertain: false, film: true },
  { uncertain: true, film: true },
  { uncertain: false, film: false },
])
  test(
    "active release grab Web requires distinct grant and selection and one explicit request " +
      (film
        ? uncertain
          ? "with uncertainty"
          : "with acknowledgment"
        : "with exact episode history"),
    async ({ page }) => {
      test.setTimeout(60_000);
      await withFixture("source-setup", async (demo) => {
        await signIn(page, demo);
        const id = "arr-00000000-0000-0000-0000-000000000001",
          sessionId = "9a242fea-2770-4b79-9caf-503971b45ce0",
          preparationRef = "a1b2c3d4-e5f6-4a12-8b34-c5d6e7f8a9b0",
          receiptId = "a1b2c3d4-e5f6-4a12-8b34-c5d6e7f8a9b1",
          grantProof = "11111111-2222-4333-8444-555555555555",
          op = "22222222-3333-4444-8555-666666666666";
        const lookup = film
          ? { kind: "film", movieId: 8 }
          : { kind: "episode", seriesId: 8, seasonNumber: 1, episodeNumber: 1 };
        const resolved = film
          ? { ...lookup, tmdbId: 401 }
          : { ...lookup, episodeId: 91 };
        const sourceName = film ? "Radarr grab fictif" : "Sonarr grab fictif";
        const receiptTime = "2026-01-01T00:03:00Z";
        let historyReads = 0;
        let granted = false,
          qualified = true,
          writes = 0,
          reviewCalls = 0,
          blocked = true,
          grantChanges = 0;
        await page.route("**/api/v1/demo/instance-drafts", async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: {
              ...(await response.json()),
              activeConnectionsAvailable: true,
              items: [],
            },
          });
        });
        await page.route(
          "**/api/v1/local/active-arr-connections",
          async (route) => {
            const q = route.request().postDataJSON();
            expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
            if (q.action === "list")
              return route.fulfill({
                json: {
                  state: "listed",
                  items: [
                    {
                      id,
                      kind: film ? "radarr" : "sonarr",
                      name: sourceName,
                      state: "active-read-only",
                      version: film ? "7.0.3.10918" : "4.0.20.3014",
                      ...(granted ? { releaseGrabEnabled: true } : {}),
                    },
                  ],
                  truncated: false,
                },
              });
            if (q.action === "release-grab-access-status")
              return route.fulfill({
                json: {
                  state: "release-grab-access-status",
                  enabled: granted,
                  qualified,
                  writeHeld: false,
                },
              });
            if (q.action === "release-grab-access-prepare") {
              expect(q).toEqual({
                action: "release-grab-access-prepare",
                draftId: id,
                enable: !granted,
              });
              return route.fulfill({
                json: {
                  state: "release-grab-access-preview",
                  enable: q.enable,
                  proof: grantProof,
                  expiresInMs: 120000,
                  effect: q.enable
                    ? "allow-explicit-release-grab-only"
                    : "revoke-release-grab-no-transfer-cancellation",
                },
              });
            }
            if (q.action === "release-grab-access-confirm") {
              expect(q).toEqual({
                action: "release-grab-access-confirm",
                draftId: id,
                enable: !granted,
                proof: grantProof,
              });
              granted = q.enable;
              grantChanges++;
              return route.fulfill({
                json: {
                  state: "release-grab-access-changed",
                  enabled: granted,
                },
              });
            }
            if (q.action === "journal") {
              expect(q.draftId).toBe(id);
              return route.fulfill({
                json: {
                  state: "journal",
                  next: null,
                  receipts: [
                    {
                      operationId: op,
                      sourceId: id,
                      sourceBinding: "current-activation",
                      operation: "release-grab",
                      channel: "web",
                      target: resolved,
                      state: uncertain ? "outcome-unknown" : "accepted",
                      reason: uncertain
                        ? "ambiguous-response"
                        : "adapter-accepted",
                      createdAt: receiptTime,
                      updatedAt: receiptTime,
                      dispatchAdmittedAt: receiptTime,
                      nativeCommandId: null,
                      transfer: "not-checked",
                      file: "not-checked",
                      events: [
                        {
                          sequence: 1,
                          state: uncertain ? "outcome-unknown" : "accepted",
                          reason: uncertain
                            ? "ambiguous-response"
                            : "adapter-accepted",
                          origin: "adapter",
                          observedAt: receiptTime,
                        },
                      ],
                    },
                  ],
                },
              });
            }
            if (q.action === "command-status") {
              expect(q.draftId).toBe(id);
              expect(q.operationId).toBe(op);
              historyReads++;
              return route.fulfill({
                json: {
                  state: "release-history-context",
                  source: id,
                  operationId: op,
                  receiptState: uncertain ? "outcome-unknown" : "accepted",
                  observedAt: receiptTime,
                  windowStart: new Date(
                    Date.parse(receiptTime) - 120000,
                  ).toISOString(),
                  timeToleranceSeconds: 120,
                  identity: "current-activation-target-only",
                  receiptCorrelation: "not-established",
                  releaseEvidence: {
                    state: "observed",
                    basis: "reported-result-not-receipt-correlation",
                    examinedGrabEvents: 1,
                    torrentMatches: 0,
                    referenceMatches: 1,
                    conflicting: 0,
                    unverifiable: 0,
                    nonmatching: 0,
                  },
                  lifecycle: {
                    state: "observed",
                    basis: "reported-transfer-and-target-not-receipt",
                    queue: {
                      state: "observed",
                      observedAt: receiptTime,
                      reportedState: "downloading",
                      progress: 25,
                    },
                    history: {
                      state: "observed",
                      coverage: "complete-first-page",
                      observedAt: receiptTime,
                      examined: 1,
                      totalRecords: 1,
                      grabs: 1,
                      imports: 0,
                      failures: 0,
                      other: 0,
                      datesUnverified: 0,
                    },
                    targetFile: "none-declared",
                    diskFileVerified: false,
                  },
                  transfer: "not-checked",
                  file: "not-checked",
                  history: {
                    coverage: "complete-first-page",
                    totalRecords: 1,
                    examined: 1,
                    grabRecordedInWindow: 1,
                    importRecordedInWindow: 0,
                    failureRecordedInWindow: 0,
                    otherEventsInWindow: 0,
                    beforeWindow: 0,
                    timeUnverified: 0,
                  },
                },
              });
            }
            if (q.action === "release-grab-execute") {
              writes++;
              expect(q).toEqual({
                action: "release-grab-execute",
                draftId: id,
                query: {
                  source: id,
                  target: resolved,
                  sessionId,
                  preparationRef,
                  confirmed: true,
                },
              });
              return route.fulfill({
                json: {
                  state: "staged",
                  operationId: op,
                  acknowledgment: uncertain
                    ? "needs-reconciliation"
                    : "accepted",
                  transfer: "not-checked",
                  file: "not-checked",
                },
              });
            }
            return route.fulfill({ json: { state: "denied" } });
          },
        );
        const row = {
          rank: 1,
          scope: film ? "film" : "episode",
          decision: "approved",
          title: "Synthetic exact candidate",
          indexer: "Fixture",
          protocol: "usenet",
          ageDays: 2,
          qualityName: "HDTV",
          reportedResolution: 1080,
          customFormatNames: [],
          qualityId: 5,
          sizeBytes: 1024,
          customFormatScore: 4,
          rejectionCount: 0,
          mappedEpisodeNumbers: film ? null : [1],
          fullSeason: film ? null : false,
        };
        const empty = {
          state: "observed",
          observedAt: "2026-01-01T00:03:00Z",
          examined: 0,
          totalRecords: 0,
          more: false,
          matches: [],
        };
        await page.route("**/api/v1/local/active-arr-review", async (route) => {
          const q = route.request().postDataJSON();
          if (q.review !== "releases")
            return route.fulfill({ status: 404, json: {} });
          reviewCalls++;
          const input = q.query;
          expect(q.draftId).toBe(id);
          expect(input.target).toEqual(lookup);
          return route.fulfill({
            json: {
              status: "observed",
              source: id,
              target: resolved,
              sessionId,
              observedAt: "2026-01-01T00:00:00Z",
              feedHealth: "unverified",
              filter: input.filter,
              page: 1,
              pageSize: 10,
              nextPage: null,
              total: 1,
              compatible: 1,
              rejected: 0,
              packs: 0,
              observedRows: 1,
              omitted: 0,
              truncated: false,
              nativeRows: 1,
              rows: [row],
              ...(input.prepareRank !== undefined
                ? {
                    preparation: {
                      status: "revalidated",
                      rank: 1,
                      candidate: row,
                      currentRank: 1,
                      observedAt: "2026-01-01T00:02:00Z",
                      preparationRef,
                      expiresAt: "2026-01-01T00:07:00Z",
                      duplicateCheck: "not-proven",
                      execution: "not-authorized",
                    },
                  }
                : {}),
              ...(input.confirmPreparationRef !== undefined
                ? {
                    confirmation: {
                      status: blocked
                        ? "blocked-matching-evidence"
                        : "selection-recorded",
                      preparationRef,
                      receiptId,
                      rank: 1,
                      currentRank: 1,
                      candidate: row,
                      preparedAt: "2026-01-01T00:02:00Z",
                      confirmedAt: "2026-01-01T00:03:00Z",
                      decision: "earlier-observation",
                      execution: "not-authorized",
                      command: "not-sent",
                      duplicateEvidence: {
                        scope: "first-queue-and-history-pages",
                        nativeFilter: film ? "movie" : "series",
                        ...(film ? {} : { historyFilter: "episode" }),
                        result: blocked ? "matching-evidence" : "not-proven",
                        queue: blocked
                          ? {
                              ...empty,
                              examined: 1,
                              totalRecords: 1,
                              matches: [{ rowId: 5, basis: "torrent-hash" }],
                            }
                          : empty,
                        history: empty,
                      },
                    },
                  }
                : {}),
            },
          });
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        // The dashboard source selector may have the same title in a hidden
        // option. Scope the assertion to the actual active source label.
        const source = page
          .locator("#draft-rows > li > p")
          .filter({ hasText: sourceName });
        await expect(source).toHaveCount(1);
        await expect(source).toBeVisible();
        const panel = page.locator("details").filter({
          has: page.getByText("Recherche interactive de releases", {
            exact: true,
          }),
        });
        await panel
          .getByText("Recherche interactive de releases", { exact: true })
          .click();
        const read = panel.getByRole("button", {
          name: "Vérifier le droit de téléchargement",
        });
        const submit = panel.getByRole("button", {
          name: "Demander ce téléchargement",
        });
        await expect(submit).toHaveCount(0);
        qualified = false;
        await read.click();
        await expect(
          panel.getByText("Fonction non qualifiée.", { exact: false }),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", { name: "Préparer l’autorisation" }),
        ).toHaveCount(0);
        qualified = true;
        await read.click();
        await panel
          .getByRole("button", { name: "Préparer l’autorisation" })
          .click();
        expect(grantChanges).toBe(0);
        await panel
          .getByRole("button", { name: "Confirmer le changement de droit" })
          .click();
        await expect(
          panel.getByText("Droit modifié.", { exact: false }),
        ).toBeVisible();
        expect(grantChanges).toBe(1);
        expect(writes).toBe(0);
        await read.click();
        await expect(
          panel.getByText("Droit source autorisé.", { exact: true }),
        ).toBeVisible();
        await panel
          .getByLabel(
            film
              ? "Identifiant natif du film"
              : "Identifiant natif de la série",
          )
          .fill("8");
        if (!film) {
          await panel.getByLabel("Saison", { exact: true }).fill("1");
          await panel.getByLabel("Épisode", { exact: true }).fill("1");
        }
        // Selecting the target resets access UI; status is checked explicitly again.
        await read.click();
        await panel
          .getByRole("button", { name: "Rechercher les releases" })
          .click();
        await expect(
          panel.getByText("Synthetic exact candidate", { exact: false }),
        ).toBeVisible();
        await panel.getByLabel("Rang à préparer").fill("1");
        await panel
          .getByRole("button", { name: "Rechercher à nouveau et préparer" })
          .click();
        const confirm = panel.getByRole("button", {
          name: "Confirmer cette sélection (sans télécharger)",
        });
        await expect(confirm).toBeEnabled();
        await confirm.click();
        await expect(
          panel.getByText("Sélection bloquée : indice de doublon natif.", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(submit).toHaveCount(0);
        expect(writes).toBe(0);
        blocked = false;
        await panel
          .getByRole("button", { name: "Rechercher à nouveau et préparer" })
          .click();
        await expect(confirm).toBeEnabled();
        await confirm.click();
        await expect(
          panel.getByText("Sélection enregistrée pour cette session.", {
            exact: true,
          }),
        ).toBeVisible();
        if (!film)
          await expect(
            panel.getByText(
              "File de la série ; historique filtré sur cet épisode exact.",
              { exact: true },
            ),
          ).toBeVisible();
        await expect(submit).toBeDisabled();
        await panel
          .getByRole("checkbox", {
            name: /Je confirme la demande de téléchargement/u,
          })
          .check();
        await expect(submit).toBeEnabled();
        expect(writes).toBe(0);
        await submit.click();
        await expect(
          panel.getByText(
            uncertain
              ? /Résultat incertain. Consulte le journal/u
              : /Demande acceptée par Arr. Aucun transfert ni fichier vérifié/u,
          ),
        ).toBeVisible();
        expect(writes).toBe(1);
        expect(reviewCalls).toBe(5);
        await expect(submit).toHaveCount(0);
        await expect(panel.getByText(op, { exact: false })).toBeVisible();
        await page
          .getByRole("button", { name: "Consulter le journal des commandes" })
          .click();
        await page
          .getByText("Détails et preuves du journal", { exact: true })
          .click();
        await page
          .getByRole("button", { name: "Consulter l’historique de la cible" })
          .click();
        await expect(
          page.getByText(
            /Historique de la cible uniquement \(aucun lien établi avec ce reçu\)/u,
          ),
        ).toBeVisible();
        await expect(page.getByText(/1 grabs enregistrés/u)).toBeVisible();
        await expect(
          page.getByText(/0 empreintes torrent, 1 références/u),
        ).toBeVisible();
        await expect(page.getByText(/Téléchargement · 25 %/u)).toBeVisible();
        await expect(
          page.getByText(/Présence sur disque non vérifiée/u),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: "Rapprocher le reçu (preuve terminale)",
          }),
        ).toHaveCount(0);
        expect(historyReads).toBe(1);
        expect(writes).toBe(1);
      });
    },
  );
