import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";
for (const kind of ["radarr", "sonarr"])
  test("persistent monitoring rule UI: " + kind, async ({ page }) => {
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
        ruleId = "11111111-2222-4333-8444-555555555555",
        proof = "66666666-7777-4888-8999-aaaaaaaaaaaa",
        targetKind = kind === "radarr" ? "radarr-movie" : "sonarr-series";
      let recorded = null,
        prepared = null,
        confirmed = 0;
      await page.route("**/api/v1/demo/instance-drafts", async (route) => {
        const response = await route.fetch(),
          body = await response.json();
        await route.fulfill({
          response,
          json: { ...body, activeConnectionsAvailable: true, items: [] },
        });
      });
      await page.route("**/api/v1/local/active-arr-connections", (route) => {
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
                  version: kind === "radarr" ? "7.0.3.10918" : "4.0.20.3014",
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
              entries: recorded ? [recorded] : [],
              next: null,
              automationAvailable: true,
            },
          });
        if (c.action === "prepare") {
          expect(q.target.kind).toBe(targetKind);
          prepared = q;
          return route.fulfill({
            json: {
              state: "monitoring-rule-preview",
              proof,
              ruleId,
              target: q.target,
              source: id,
              startAtMs: q.startAtMs,
              before: false,
              after: true,
              finalPolicy: q.finalPolicy,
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
            ruleId,
            proof,
            confirmedByUser: true,
          });
          confirmed++;
          recorded = {
            state: "rule-recorded",
            ruleId,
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
      });
      await page.getByRole("link", { name: "Configurer une instance" }).click();
      const panel = page.locator("[data-monitoring-automation=true]");
      await panel.locator("summary").click();
      await expect(panel.getByText("Moteur disponible.")).toBeVisible();
      await panel
        .getByLabel(
          kind === "radarr" ? "Identifiant Radarr" : "Identifiant Sonarr",
        )
        .fill("21");
      await panel
        .getByLabel(kind === "radarr" ? "Identifiant TMDB" : "Identifiant TVDB")
        .fill("401");
      const start = new Date(Date.now() + 3600000);
      const local = new Date(
        start.getTime() - start.getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16);
      await panel.getByLabel("Début (heure locale)").fill(local);
      await panel
        .getByRole("combobox", { name: "Restauration", exact: true })
        .selectOption("duration");
      await panel.getByLabel("Minutes après démarrage observé").fill("45");
      await panel.getByRole("button", { name: "Préparer la règle" }).click();
      await expect(panel.getByText(/À confirmer/)).toBeVisible();
      expect(confirmed).toBe(0);
      await panel
        .getByRole("button", { name: "Confirmer la règle automatique" })
        .click();
      await expect(
        panel.getByText(/Règle confirmée et enregistrée/),
      ).toBeVisible();
      expect(confirmed).toBe(1);
      expect(prepared.finalPolicy).toEqual({
        kind: "duration",
        durationMs: 2700000,
      });
      await panel
        .getByRole("button", { name: "Mettre en pause sans restaurer" })
        .click();
      await expect(panel.getByText(/Règle arrêtée localement/)).toBeVisible();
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
  });
