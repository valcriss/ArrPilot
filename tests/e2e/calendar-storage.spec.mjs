import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("the opt-in SQLite calendar demo retains only current feeds after reopening", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--calendar-storage"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const feed = demo.url + "/api/v1/demo/library/calendar-feed.ics";
    const manage = demo.url + "/api/v1/demo/library/calendar-feeds";
    const access = (secret) =>
      request.get(feed, {
        headers: { Authorization: "Bearer " + secret },
        maxRedirects: 0,
      });
    async function reopen() {
      const result = once(child, "message", {
        signal: globalThis.AbortSignal.timeout(3000),
      });
      child.send("reopen-fixture-calendar-store");
      expect(await result).toEqual(["fixture-calendar-store-reopened"]);
    }
    const observer = demo.fixtureObserver;
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(observer.email);
    await page.getByLabel("Mot de passe").fill(observer.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Agenda", exact: true }).click();

    const panel = page.getByRole("region", { name: "Flux iCal de démo" });
    const open = () =>
      panel
        .getByRole("button", { name: "Gérer les flux iCal", exact: true })
        .click();
    const row = panel.getByRole("listitem").filter({ hasText: "sonarr-east" });
    await open();
    await panel
      .getByRole("combobox", { name: "Horizon (jours)" })
      .selectOption("180");
    await panel.getByRole("spinbutton", { name: "Validité (jours)" }).fill("8");
    await panel.getByRole("button", { name: "Créer le flux" }).click();
    const created = panel.getByRole("group", { name: "Flux créé" });
    await expect(created).toBeVisible();
    const old = await created.locator("code").textContent();
    expect(typeof old === "string" && old.length === 43).toBe(true);
    const saved = (await (await page.request.get(manage)).json()).feeds;
    expect(saved).toHaveLength(1);
    expect(saved[0].selection).toMatchObject({
      horizonDays: 180,
      lifetimeDays: 8,
    });
    await reopen();
    await page.reload();
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    await open();
    await expect(row).toContainText("Horizon (jours): 180");
    expect((await panel.textContent()).includes(old)).toBe(false);
    expect((await access(old)).status()).toBe(200);
    expect((await (await page.request.get(manage)).json()).feeds).toEqual(
      saved,
    );

    await row
      .getByRole("button", { name: /^Remplacer le secret du flux /u })
      .click();
    await row
      .getByRole("button", { name: "Remplacer le secret", exact: true })
      .click();
    const rotated = panel.getByRole("group", { name: "Secret remplacé" });
    await expect(rotated).toBeVisible();
    const replacement = await rotated.locator("code").textContent();
    expect(
      typeof replacement === "string" &&
        replacement.length === 43 &&
        replacement !== old,
    ).toBe(true);
    await reopen();
    expect((await access(old)).status()).toBe(404);
    await rotated
      .getByRole("button", { name: "Vérifier la lecture locale" })
      .click();
    await expect(rotated).toContainText("Lecture locale confirmée.");
    expect((await (await page.request.get(manage)).json()).feeds).toEqual(
      saved,
    );

    await row.getByRole("button", { name: /^Révoquer le flux /u }).click();
    await expect(panel.getByText("Flux révoqué.")).toBeVisible();
    await reopen();
    await panel
      .getByRole("button", { name: "Fermer la gestion des flux iCal" })
      .click();
    await open();
    await expect(panel.getByText("Aucun flux accessible.")).toBeVisible();
    expect((await access(old)).status()).toBe(404);
    expect((await access(replacement)).status()).toBe(404);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
