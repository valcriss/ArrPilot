import { expect, test } from "@playwright/test";
import { readDemoSeries } from "../../apps/server/dist/application/demo-series.js";

const origin = "http://127.0.0.1:31438";

async function openDemo(page, reply) {
  // Inject the same marker the authenticated local demo host will serve.
  await page.route(origin + "/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain('<div id="root">');
    await route.fulfill({
      response,
      body: html.replace(
        '<div id="root">',
        '<div id="root" data-sonarr-fixture>',
      ),
    });
  });
  await page.route(origin + "/api/v1/demo/series", async (route) => {
    expect(route.request().method()).toBe("GET");
    await route.fulfill(reply);
  });
  await page.goto(origin);
}

test("opt-in Sonarr demo displays each fixture row and filters in French and English", async ({
  page,
}) => {
  const payload = readDemoSeries();
  await openDemo(page, { json: payload });
  await expect(
    page.getByRole("heading", { name: "Séries Sonarr de démonstration" }),
  ).toBeVisible();
  for (const row of payload.series) {
    const match = page.getByRole("row").filter({ hasText: row.title });
    await expect(match).toContainText(String(row.year));
    await expect(match).toContainText(row.monitored ? "Suivie" : "Non suivie");
  }
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(
    payload.series.length + 1,
  );
  await page.getByRole("searchbox").fill("latitude zero");
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("row", { name: /Latitude Zéro/ })).toBeVisible();
  await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Sonarr demo series" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => globalThis.document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => globalThis.innerWidth));
});

test("opt-in Sonarr demo shows an error when the session is unavailable", async ({
  page,
}) => {
  await openDemo(page, { status: 401, json: { error: "unauthorized" } });
  await expect(page.getByRole("alert")).toHaveText(
    "Les séries de test ne sont pas disponibles.",
  );
  await expect(page.getByRole("table")).toHaveCount(0);
});
