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
  const submitEvidence = await page.evaluate(() => {
    const form = globalThis.document.querySelector("form");
    return {
      valid: form.checkValidity(),
      inputs: [...form.querySelectorAll("input")].map((input) => ({
        id: input.id,
        disabled: input.disabled,
        empty: input.value.length === 0,
        valid: input.validity.valid,
      })),
    };
  });
  expect(
    submitEvidence,
    "Login fixture validity: " + JSON.stringify(submitEvidence),
  ).toMatchObject({
    valid: true,
  });
  const events = [];
  const isStep = (request) => new URL(request.url()).pathname === endpoint;
  const recordRequest = (request) => {
    if (isStep(request)) events.push("request:" + request.method());
  };
  const recordFailure = (request) => {
    if (isStep(request)) events.push("request-failed");
  };
  const recordError = (error) => {
    // Classify known JS errors without logging arbitrary page messages.
    events.push(
      /duplicate|already been declared|declaration/iu.test(error.message)
        ? "js-declaration"
        : "js:" + error.name,
    );
  };
  page.on("request", recordRequest);
  page.on("requestfailed", recordFailure);
  page.on("pageerror", recordError);
  try {
    const responsePromise = page
      .waitForResponse(
        (response) =>
          isStep(response.request()) && response.request().method() === "POST",
        { timeout: 8000 },
      )
      .catch(() => null);
    await page.keyboard.press("Enter");
    const response = await responsePromise;
    if (!response) {
      const browserEvidence = await page.evaluate(() => ({
        ...globalThis.__arrpilotLoginEvidence,
        status:
          globalThis.document.querySelector("#status")?.textContent ===
          "Connexion indisponible. Réessaie."
            ? "unavailable"
            : globalThis.document.querySelector("#status")?.textContent
              ? "other"
              : "empty",
        buttonDisabled: globalThis.document.querySelector("button")?.disabled,
      }));
      throw new Error(
        "Login POST response absent: " +
          JSON.stringify({ events, submitEvidence, browserEvidence }),
      );
    }
    const headers = await response.request().allHeaders();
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
  } finally {
    page.off("request", recordRequest);
    page.off("requestfailed", recordFailure);
    page.off("pageerror", recordError);
  }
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
    await page.addInitScript(() => {
      const evidence = { submits: 0, invalids: 0, violations: [], errors: [] };
      globalThis.__arrpilotLoginEvidence = evidence;
      globalThis.document.addEventListener(
        "submit",
        () => {
          evidence.submits += 1;
        },
        true,
      );
      globalThis.document.addEventListener(
        "invalid",
        () => {
          evidence.invalids += 1;
        },
        true,
      );
      globalThis.document.addEventListener(
        "securitypolicyviolation",
        (event) => {
          if (
            [
              "script-src",
              "script-src-elem",
              "connect-src",
              "form-action",
            ].includes(event.effectiveDirective)
          )
            evidence.violations.push(event.effectiveDirective);
        },
      );
      globalThis.addEventListener("error", (event) => {
        evidence.errors.push(
          /duplicate|already been declared|declaration/iu.test(
            event.message ?? "",
          )
            ? "js-declaration"
            : "js-error",
        );
      });
    });
    await page.goto(fixture.url);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await check(page, "login FR");
    const email = page.getByLabel("Adresse e-mail");
    const password = page.getByLabel("Mot de passe");
    // The fictitious administrator has an IDN domain. WebKit's email input
    // rejects Unicode that the server deliberately canonicalizes to ASCII.
    expect(
      [...fixture.email].some((character) => character.charCodeAt(0) > 127),
    ).toBe(true);
    await expect(email).toHaveAttribute("inputmode", "email");
    await expect(email).toHaveAttribute("autocomplete", "username");
    await email.fill(fixture.email);
    await expect(email).toHaveValue(fixture.email);
    await page.keyboard.press("Tab");
    await expect(password).toBeFocused();
    await password.fill(fixture.password);
    await submitLoginStep(
      page,
      "/api/v1/demo/login/password",
      new URL(fixture.url).origin,
    );
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await expect(page.getByLabel("Code de vérification")).toBeFocused();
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
