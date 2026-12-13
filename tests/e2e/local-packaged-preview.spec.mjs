import process from "node:process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

test("the packaged preview requires two factors and labels the fictional experience", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await expect(
      page.getByText("Prévisualisation locale :", { exact: false }),
    ).toHaveCount(0);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await expect(
      page.getByText("Prévisualisation locale :", { exact: false }),
    ).toHaveCount(0);
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByRole("heading", { name: "Vue d’ensemble" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "les données affichées sont fictives" }),
    ).toBeVisible();
    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "No Arr instance is connected" }),
    ).toBeVisible();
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
