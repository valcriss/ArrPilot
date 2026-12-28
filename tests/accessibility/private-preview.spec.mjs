import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { URL } from "node:url";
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
async function submitLoginStep(page, endpoint, expectedOrigin) {
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === endpoint &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Continuer" }).click();
  const response = await responsePromise;
  const headers = await response.request().allHeaders();
  // Classify only request metadata; never log a credential, cookie or raw header.
  const origin = headers.origin;
  expect({
    status: response.status(),
    origin:
      origin === expectedOrigin
        ? "same-origin"
        : origin === "null"
          ? "null"
          : origin === undefined
            ? "missing"
            : "other",
    fetchSite:
      headers["sec-fetch-site"] === "same-origin"
        ? "same-origin"
        : headers["sec-fetch-site"] === undefined
          ? "missing"
          : "other",
  }).toMatchObject({ status: 204, origin: "same-origin" });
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
    await submitLoginStep(
      page,
      "/api/v1/demo/login/password",
      new URL(fixture.url).origin,
    );
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await check(page, "MFA FR");
    await page
      .getByLabel("Code de vérification")
      .fill(localPreviewFixtureCode());
    await submitLoginStep(
      page,
      "/api/v1/demo/login/totp",
      new URL(fixture.url).origin,
    );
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
