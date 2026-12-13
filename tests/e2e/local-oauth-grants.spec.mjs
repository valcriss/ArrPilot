import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("the local Web keeps grant lists and selective revocation after SQLite reopens", async ({
  page,
  browser,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--oauth-grants-storage"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let other;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const endpoint = demo.url + "/api/v1/demo/mcp/oauth-grants";
    expect((await request.get(endpoint)).status()).toBe(401);
    const check = demo.url + "/api/v1/demo/mcp/connection-check";
    expect((await request.get(check)).status()).toBe(401);

    const consentPanel = (target) =>
      target.getByRole("region", { name: "Autoriser un client MCP de démo" });
    async function login(target, user, handle) {
      await target.goto(demo.url + "/#oauth-consent=" + handle);
      await target.getByLabel("Adresse e-mail").fill(user.email);
      await target.getByLabel("Mot de passe").fill(user.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByLabel("Code de vérification").fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await target.getByRole("button", { name: "Continuer" }).click();
      await expect(consentPanel(target)).toBeVisible();
      return target.getByRole("region", { name: "Autorisations MCP de démo" });
    }

    const panel = await login(page, demo, demo.fixtureOAuthConsent.approve);
    const consent = consentPanel(page);
    await expect(consent).toContainText("Client local Orion");
    const approve = consent.getByRole("button", {
      name: "Autoriser les sources choisies",
    });
    await expect(approve).toBeDisabled();
    await expect(
      consent.getByRole("checkbox", { name: "radarr-main" }),
    ).not.toBeChecked();
    await consent.getByRole("checkbox", { name: "sonarr-main" }).check();
    const renewal = consent.getByRole("checkbox", {
      name: "Autoriser le renouvellement de cette connexion de démo",
    });
    await expect(renewal).not.toBeChecked();
    await renewal.check();
    await approve.click();
    await expect(consent.getByRole("status")).toContainText(
      "Accord enregistré.",
    );

    await expect(panel).toContainText("Client local Atlas");
    await expect(panel).toContainText("radarr-main, sonarr-main");
    await expect(panel).not.toContainText("Client local Boréal");
    const widthFits = () =>
      page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.document.documentElement.clientWidth,
      );
    expect(await widthFits()).toBe(true);
    async function reopen() {
      const completed = once(child, "message");
      child.send("reopen-fixture-oauth-store");
      expect((await completed)[0]).toBe("fixture-oauth-store-reopened");
    }
    const diagnostic = page.getByRole("region", {
      name: "Vérification locale du MCP",
    });
    const run = diagnostic.getByRole("button", {
      name: "Lancer la vérification locale",
    });
    const result = () =>
      diagnostic.getByRole("list", {
        name: "Résultats de la vérification locale",
      });
    await expect(result()).toHaveCount(0);
    await expect(diagnostic).toContainText(
      "Claude, ChatGPT et le HTTPS public ne sont pas testés ici.",
    );
    expect((await page.request.post(check)).status()).toBe(405);
    await run.click();
    await expect(result().getByRole("listitem")).toHaveText([
      "Découverte des métadonnées : Vérifié",
      "Refus de lecture sans jeton : Vérifié",
      "Lecture du catalogue fictif via le SDK MCP : Vérifié",
    ]);
    await page.route(check, (route) =>
      route.fulfill({
        json: {
          environment: "local_fixture",
          realHost: "not_tested",
          results: [
            { stage: "discovery", outcome: "passed" },
            { stage: "protectedRead", outcome: "failed" },
            { stage: "catalogueRead", outcome: "not_run" },
          ],
        },
      }),
    );
    await run.click();
    await expect(result().getByRole("listitem")).toHaveText([
      "Découverte des métadonnées : Vérifié",
      "Refus de lecture sans jeton : Échec",
      "Lecture du catalogue fictif via le SDK MCP : Non exécuté",
    ]);
    await page.unroute(check);
    await page.route(check, (route) => route.fulfill({ status: 503 }));
    await run.click();
    await expect(diagnostic.getByRole("alert")).toBeVisible();
    await expect(result()).toHaveCount(0);
    await page.unroute(check);
    await run.click();
    await expect(result().getByRole("listitem")).toHaveCount(3);
    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    const english = page.getByRole("region", {
      name: "Local MCP connection check",
    });
    await expect(english).toContainText(
      "This check does not test Claude, ChatGPT or public HTTPS.",
    );
    await expect(english.getByRole("listitem")).toHaveText([
      "Resource metadata discovery : Passed",
      "Unauthenticated read refused : Passed",
      "Sample catalogue read through the MCP SDK : Passed",
    ]);
    await page.getByLabel("Language", { exact: true }).selectOption("fr");
    const before = await (await page.request.get(endpoint)).json();
    await reopen();
    expect((await (await page.request.get(endpoint)).json()).grants).toEqual(
      before.grants,
    );
    const revoke = panel.getByRole("button", {
      name: "Retirer l’autorisation",
    });
    await revoke.click();
    await panel.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(panel).toContainText("Client local Atlas");
    await revoke.click();
    await panel.getByRole("button", { name: "Confirmer le retrait" }).click();
    await expect(panel.getByRole("status")).toHaveText("Autorisation retirée.");
    await expect(panel).toContainText("Aucune autorisation de démo.");
    await reopen();
    await page.reload();
    await page
      .getByRole("button", { name: "Connexion MCP", exact: true })
      .click();
    await expect(panel).toContainText("Aucune autorisation de démo.");

    other = await browser.newContext({
      viewport: page.viewportSize() ?? undefined,
    });
    const observer = await other.newPage();
    const observerPanel = await login(
      observer,
      demo.fixtureObserver,
      demo.fixtureOAuthConsent.deny,
    );
    const denial = consentPanel(observer);
    await expect(denial).toContainText("Client local Véga");
    await expect(
      denial.getByRole("checkbox", { name: "sonarr-east" }),
    ).not.toBeChecked();
    await expect(
      denial.getByRole("checkbox", {
        name: "Autoriser le renouvellement de cette connexion de démo",
      }),
    ).toHaveCount(0);
    await denial.getByRole("button", { name: "Refuser la connexion" }).click();
    await expect(denial.getByRole("status")).toHaveText("Connexion refusée.");
    await expect(observerPanel).toContainText("Client local Boréal");
    await expect(observerPanel).toContainText("sonarr-east");
    await expect(observerPanel).not.toContainText("Client local Atlas");
  } finally {
    await other?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
