import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:31438" });

test("uses the available space and keeps every section reachable", async ({
  page,
}, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const mobile = testInfo.project.name === "chromium-mobile";
  if (!mobile) await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Vue d’ensemble" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  if (!mobile) {
    const bounds = await page.evaluate(() => ({
      asideRight: document.querySelector("aside")?.getBoundingClientRect()
        .right,
      mainLeft: document.querySelector("main")?.getBoundingClientRect().left,
      mainRight: document.querySelector("main")?.getBoundingClientRect().right,
      viewport: innerWidth,
    }));
    expect(bounds.mainLeft).toBe(bounds.asideRight);
    expect(bounds.mainRight).toBe(bounds.viewport);
  }

  await page.getByRole("button", { name: "Films", exact: true }).click();
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("searchbox").fill("ambre");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("searchbox").fill("catalogue introuvable");
  await expect(
    page.getByText("Aucun titre ne correspond au filtre."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Connexion MCP" }).click();
  await expect(page.getByText("Non connecté", { exact: true })).toHaveCount(2);
  await page.getByRole("radio", { name: /Le Signal d’Ambre \(1989\)/ }).check();
  await expect(page.locator("output")).toContainText(
    /Sélection locale : Le Signal d’Ambre \(1989\).*Aucune action déclenchée\./,
  );
  await page.getByText("Voir le résultat structuré simulé").click();
  await expect(page.locator("details[open] pre")).toContainText(
    '"sideEffects": []',
  );
  await page.getByRole("button", { name: "Thème sombre" }).click();
  await expect(
    page.getByRole("button", { name: "Thème clair" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(pageErrors).toEqual([]);
});

test("shows partial observations without misrepresenting an unavailable instance as empty", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Scénario de démonstration").selectOption("partial");
  await expect(
    page.getByText("Données partielles.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.locator("#instance").selectOption("uhd");
  await expect(
    page.getByText("La file de cette instance ne peut pas être consultée."),
  ).toBeVisible();
  await page.getByLabel("Scénario de démonstration").selectOption("empty");
  await expect(
    page.getByText("Aucune instance configurée dans ce scénario."),
  ).toBeVisible();
  await expect(
    page.getByText("Données partielles.", { exact: true }),
  ).toHaveCount(0);
});

test("switches the interface to English without changing fictional titles", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const mobile = testInfo.project.name === "chromium-mobile";
  if (!mobile) await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(
    page.getByRole("heading", { name: "Vue d’ensemble" }),
  ).toBeVisible();
  if (mobile) {
    await page.screenshot({
      path: testInfo.outputPath("arrpilot-preview.png"),
      fullPage: true,
    });
  }
  await page.getByLabel("Langue", { exact: true }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(
    page.getByText("Le Signal d’Ambre", { exact: true }),
  ).toBeVisible();
  if (!mobile) {
    await page.screenshot({
      path: testInfo.outputPath("arrpilot-preview.png"),
      fullPage: true,
    });
  }
  await page.getByLabel("Demo scenario").selectOption("partial");
  await expect(page.getByText("Partial data.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Movies", exact: true }).click();
  await page.getByRole("searchbox").fill("ambre");
  await expect(page.getByText("1 result", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.getByLabel("Language", { exact: true }).selectOption("fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("previews ambiguous, partial and expired MCP results without carrying a selection forward", async ({
  page,
}, testInfo) => {
  const unexpectedRequests: string[] = [];
  page.on("request", (request) => {
    if (
      !request.url().startsWith("http://127.0.0.1:31438/") ||
      request.method() !== "GET"
    )
      unexpectedRequests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Connexion MCP" }).click();
  const radios = page.getByRole("radio");
  await expect(radios).toHaveCount(2);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  const oldFilm = page.getByRole("radio", {
    name: /1989.*Films HD.*Archives fictives HD/,
  });
  await oldFilm.focus();
  await page.keyboard.press("Space");
  await expect(oldFilm).toBeChecked();
  const scenario = page.getByLabel("Scénario de sélection");
  await scenario.selectOption("partial");
  await expect(radios).toHaveCount(1);
  await expect(oldFilm).not.toBeChecked();
  await page.getByText("Voir la version texte", { exact: true }).click();
  const text = page.locator("details[open] pre");
  await expect(text).toContainText("Résultats partiels");
  await expect(text).toContainText("demo-ambre-1989");
  await expect(text).not.toContainText("demo-ambre-2025");
  await scenario.selectOption("expired");
  await expect(radios).toHaveCount(0);
  await expect(text).toContainText("Recherche expirée");
  await expect(text).not.toContainText("demo-ambre-1989");
  await page
    .getByRole("button", { name: "Relancer la recherche fictive" })
    .click();
  await expect(scenario).toBeFocused();
  await expect(radios).toHaveCount(2);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  expect(unexpectedRequests).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("mcp-selection.png"),
    fullPage: true,
  });
});
