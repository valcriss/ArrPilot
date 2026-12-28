import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const uncertain of [false, true])
  test(
    "independent Sonarr season flag review, receipt and inverse" +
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
            seasonNumber: 0,
            seasonConfigured: false,
            seasonEffective: false,
            monitorNewItems: "none",
            configuredEpisodes: 2,
            effectiveEpisodes: 0,
            totalEpisodes: 3,
          },
          after = { ...before, seasonConfigured: true };
        const change = {
            seasonNumber: 0,
            monitored: true,
            includeSpecials: true,
          },
          effect = {
            searchRequested: false,
            fileMoveRequested: false,
            episodeFlagsChanged: false,
            seriesFlagChanged: false,
            futureSeasonPolicyChanged: false,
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
          seasonNumber: 0,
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
                    ...(granted ? { seasonMonitoringPolicyEnabled: true } : {}),
                  },
                ],
                truncated: false,
              },
            });
          calls.push(q);
          let json;
          switch (q.action) {
            case "season-policy-access-status":
              json = {
                state: q.action,
                enabled: granted,
                writeHeld: false,
                nativeQualified: true,
              };
              break;
            case "season-policy-access-prepare":
              json = {
                state: "season-policy-access-preview",
                enable: true,
                proof: accessProof,
                expiresInMs: 120000,
                effect: "allow-explicit-exact-season-policy-only",
              };
              break;
            case "season-policy-access-confirm":
              expect(q.proof).toBe(accessProof);
              granted = true;
              json = { state: "season-policy-access-changed", enabled: true };
              break;
            case "season-policy-inspect":
              expect(q.query).toEqual({ ...identity, seasonNumber: 0 });
              json = {
                state: "season-policy-inspection",
                ...identity,
                seasonNumber: 0,
                flags: submitted && !undone ? after : before,
                searchRequested: false,
              };
              break;
            case "season-policy-prepare":
              expect(q.query).toEqual({ ...identity, change });
              json = {
                state: "season-policy-review",
                ...identity,
                change,
                proof,
                expiresInMs: 120000,
                before,
                after,
                ...effect,
              };
              break;
            case "season-policy-confirm":
              expect(q.query).toEqual({ source: id, proof });
              expect(submitted).toBe(false);
              submitted = true;
              json = {
                state: "journal-result",
                result: { state: "recorded", receipt: receipt() },
              };
              break;
            case "season-policy-receipt":
              json = { state: "season-policy-receipt", receipt: receipt() };
              break;
            case "season-policy-reconcile":
              observed = true;
              json = { state: "season-policy-receipt", receipt: receipt() };
              break;
            case "season-policy-history":
              json = {
                state: "season-policy-history",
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
            case "season-policy-undo-prepare":
              expect(q.query).toEqual({ source: id, operationId: proof });
              json = {
                state: "season-policy-undo-review",
                ...identity,
                change: {
                  seasonNumber: 0,
                  monitored: false,
                  includeSpecials: true,
                },
                proof: inverse,
                undoOf: proof,
                expiresInMs: 120000,
                before: after,
                after: before,
                ...effect,
                downloadCancellation: false,
              };
              break;
            case "season-policy-undo-confirm":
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
            name: "Vérifier l’autorisation du suivi de saison",
          })
          .click();
        await page
          .getByRole("button", {
            name: "Autoriser le suivi de saison",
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
            name: "Autoriser le suivi de saison",
            exact: true,
          }),
        ).toHaveCount(0);
        const panel = page.getByRole("region", {
          name: "Drapeau de suivi de saison",
        });
        await panel.getByLabel("Identifiant Sonarr").fill("21");
        await panel.getByLabel("Identifiant TVDB").fill("401");
        await panel.getByLabel("Numéro de saison").fill("0");
        await panel
          .getByRole("button", { name: "Lire le drapeau de saison" })
          .click();
        await expect(
          panel.getByText("Suivi global : non", { exact: false }),
        ).toBeVisible();
        await panel
          .getByLabel("Modification du drapeau de saison")
          .selectOption("on");
        await expect(
          panel.getByRole("button", {
            name: "Préparer la modification de saison",
          }),
        ).toBeDisabled();
        await panel
          .getByLabel("Inclure explicitement les spéciaux S00")
          .check();
        await panel
          .getByRole("button", {
            name: "Préparer la modification de saison",
          })
          .click();
        await expect(
          panel.getByText("À confirmer :", { exact: false }),
        ).toBeVisible();
        expect(submitted).toBe(false);
        await panel
          .getByRole("button", { name: "Confirmer le drapeau de saison" })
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
            .getByRole("button", { name: "Réconcilier le reçu de saison" })
            .click();
          await expect(
            panel.getByText("changement observé", { exact: false }),
          ).toBeVisible();
        }
        await panel
          .getByRole("button", { name: "Historique de saison", exact: true })
          .click();
        await panel
          .getByRole("button", { name: "Préparer l’inverse de saison" })
          .click();
        await expect(
          panel.getByText("À confirmer :", { exact: false }),
        ).toBeVisible();
        expect(undone).toBe(false);
        await panel
          .getByRole("button", { name: "Confirmer l’inverse de saison" })
          .click();
        await expect(
          panel.getByText("S00 oui → non", { exact: false }),
        ).toBeVisible();
        expect(undone).toBe(true);
        expect(
          calls.filter((q) => q.action === "season-policy-confirm"),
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

test("season policy OAuth consent is source-specific and explicitly separate from search and addition", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    [
      "apps/server/test/local-preview-browser-fixture.mjs",
      "private-season-policy-consent",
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
        /Cette autorisation permet de modifier après validation le drapeau d’une saison existante/u,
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
        name: /Autoriser uniquement les modifications explicites des drapeaux de saison/u,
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
      seasonPolicy: true,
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
