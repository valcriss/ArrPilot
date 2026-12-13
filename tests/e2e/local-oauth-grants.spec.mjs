import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("the local Web account can revoke its own OAuth consent without touching another account", async ({
  page,
  browser,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--oauth-grants"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  let other;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const endpoint = demo.url + "/api/v1/demo/mcp/oauth-grants";
    expect((await request.get(endpoint)).status()).toBe(401);

    async function login(target, user) {
      await target.goto(demo.url);
      await target.getByLabel("Adresse e-mail").fill(user.email);
      await target.getByLabel("Mot de passe").fill(user.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByLabel("Code de vérification").fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await target.getByRole("button", { name: "Continuer" }).click();
      await target
        .getByRole("button", { name: "Connexion MCP", exact: true })
        .click();
      return target.getByRole("region", { name: "Autorisations MCP de démo" });
    }

    const panel = await login(page, demo);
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
    await page.reload();
    await page
      .getByRole("button", { name: "Connexion MCP", exact: true })
      .click();
    await expect(panel).toContainText("Aucune autorisation de démo.");

    other = await browser.newContext({
      viewport: page.viewportSize() ?? undefined,
    });
    const observer = await other.newPage();
    const observerPanel = await login(observer, demo.fixtureObserver);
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
