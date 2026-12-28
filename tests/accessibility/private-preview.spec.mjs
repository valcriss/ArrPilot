import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { localPreviewFixtureCode } from "../../apps/server/test/local-preview-fixture.mjs";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
async function check(page, label) {
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  // Only rule IDs and selector locations are retained, never HTML or input values.
  const violations = result.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    targets: v.nodes.map((n) => n.target),
  }));
  expect(violations, label).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
    label + " responsive width",
  ).toBe(true);
}
test("private login MFA and authenticated source setup have no automated WCAG A/AA violations", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const first = await reader[Symbol.asyncIterator]().next();
    expect(first.done).toBe(false);
    const fixture = JSON.parse(first.value);
    expect(fixture.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/?$/u);
    await page.goto(fixture.url);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await check(page, "login FR");
    await page.getByLabel("Adresse e-mail").fill(fixture.email);
    await page.getByLabel("Mot de passe").fill(fixture.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await check(page, "MFA FR");
    await page
      .getByLabel("Code de vérification")
      .fill(localPreviewFixtureCode());
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByRole("link", { name: "Configurer une instance" }),
    ).toBeVisible();
    await check(page, "authenticated FR");
    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    await expect(
      page.getByRole("heading", { name: "Overview", exact: true }),
    ).toBeVisible();
    await check(page, "authenticated EN");
    await page.getByLabel("Language", { exact: true }).selectOption("fr");
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await expect(
      page.getByRole("heading", { name: "Configurer une instance" }),
    ).toBeVisible();
    await check(page, "source configuration FR");
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      expect((await exited)[0]).toBe(0);
    }
  }
});
