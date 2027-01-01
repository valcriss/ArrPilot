import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import process from "node:process";
import { createInterface } from "node:readline";
import { test, expect } from "@playwright/test";
import { productVersion } from "../../packages/core/dist/index.js";

const script = "apps/server/test/local-demo-harness.mjs";

async function startPassword(page, demo, person) {
  await page.goto(demo.url);
  await page.getByLabel("Adresse e-mail").fill(person.email);
  await page.getByLabel("Mot de passe").fill(person.password);
  await page.getByRole("button", { name: "Continuer" }).click();
}

async function finishTotp(page, demo) {
  const totp = page.getByLabel("Code de vérification");
  await expect(totp).toBeVisible();
  await totp.fill(
    execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim(),
  );
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(demo.url + "/");
}

test("installation diagnostics require current administration and clear stale flags", async ({
  page,
  request,
  browser,
}, testInfo) => {
  const child = spawn(process.execPath, [script, "--observer"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  const signalFixture = async (command, acknowledgment) => {
    const changed = once(child, "message");
    child.send(command);
    expect((await changed)[0]).toBe(acknowledgment);
  };
  try {
    const connection = await reader[Symbol.asyncIterator]().next();
    expect(connection.done).toBe(false);
    const demo = JSON.parse(connection.value);
    const api = demo.url + "/api/v1/demo/installation-diagnostics";
    expect((await request.get(api)).status()).toBe(401);
    await startPassword(page, demo, demo);
    expect((await page.request.get(api)).status()).toBe(401);
    await finishTotp(page, demo);

    const backend = await page.request.get(api);
    expect(backend.status()).toBe(200);
    expect(backend.headers()["cache-control"]).toBe("no-store");
    expect(await backend.json()).toEqual({
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
      readiness: "not-assessed",
    });
    expect((await page.request.post(api)).status()).toBe(404);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const french = page.getByRole("region", {
      name: "Diagnostic de l’installation",
    });
    await expect(french.getByText("Schéma vérifié au démarrage")).toBeVisible();
    await expect(french.getByText("Confirmé", { exact: true })).toBeVisible();
    await expect(french.getByText("Non évaluée")).toBeVisible();
    await expect(french.getByText("Version de l’application")).toBeVisible();
    await expect(
      french.getByText(productVersion, { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    await french.screenshot({
      path: testInfo.outputPath("arrpilot-installation-diagnostics.png"),
    });

    await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
    const english = page.getByRole("region", {
      name: "Installation diagnostics",
    });
    await expect(english.getByText("Schema verified at startup")).toBeVisible();
    await expect(english.getByText("Not assessed")).toBeVisible();
    await expect(english.getByText("Application version")).toBeVisible();
    await expect(
      english.getByText(productVersion, { exact: true }),
    ).toBeVisible();
    const refresh = english.getByRole("button", {
      name: "Refresh diagnostics",
    });
    await signalFixture(
      "pause-installation-diagnostics",
      "fixture-installation-diagnostics-changed",
    );
    await refresh.press("Enter");
    await expect(english.getByRole("alert")).toHaveText(
      "Diagnostics are unavailable. Try again shortly.",
    );
    await expect(english.getByText("Schema verified at startup")).toHaveCount(
      0,
    );

    observerContext = await browser.newContext();
    const observer = await observerContext.newPage();
    await startPassword(observer, demo, demo.fixtureObserver);
    await finishTotp(observer, demo);
    expect((await observer.request.get(api)).status()).toBe(403);
    await observer
      .getByRole("button", { name: "Instances", exact: true })
      .click();
    await expect(
      observer.getByRole("region", { name: "Diagnostic de l’installation" }),
    ).toHaveCount(0);

    await signalFixture(
      "resume-installation-diagnostics",
      "fixture-installation-diagnostics-changed",
    );
    await refresh.click();
    await expect(english.getByText("Schema verified at startup")).toBeVisible();
    await signalFixture(
      "demote-fixture-administrator",
      "fixture-administrator-demoted",
    );
    // The old administrator session lost its assurance; the independent
    // authenticated observer above must still receive a scope denial (403).
    expect((await page.request.get(api)).status()).toBe(401);
    await refresh.click();
    await expect(english).toHaveCount(0);
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
  }
});
