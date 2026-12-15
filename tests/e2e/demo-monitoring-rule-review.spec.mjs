import { expect, test } from "@playwright/test";

const web = "http://127.0.0.1:31438/";
const path = "**/api/v1/demo/library/monitoring-rule-review";

test("private fixture shows the reason, then clears it when the selection changes", async ({
  page,
}) => {
  await page.goto(web);
  await expect(
    page.getByRole("region", { name: "Règle suspendue" }),
  ).toHaveCount(0);
  await page.route(web, async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const body = html.replace(
      'id="root"',
      'id="root" data-monitoring-rule-review-fixture',
    );
    expect(body).not.toBe(html);
    await route.fulfill({ response, body });
  });
  const calls = [];
  await page.route(path, async (route) => {
    const input = route.request().postDataJSON();
    calls.push(input);
    await route.fulfill({
      json:
        input.ruleId === "fixture-restored-rule" ||
        input.ruleId === "fixture-undated-rule"
          ? {
              state: "suspended",
              reason: "restored",
              suspensionObservedAt:
                input.ruleId === "fixture-restored-rule"
                  ? "2026-12-15T03:21:00.000Z"
                  : null,
              source: "disabled",
              access: "read-only-recorded",
              externalState: "not-checked",
            }
          : { state: "not-visible" },
    });
  });
  await page.reload();
  const panel = page.getByRole("region", { name: "Règle suspendue" });
  const input = panel.getByLabel("Identifiant exact de la règle");
  const submit = panel.getByRole("button", { name: "Examiner", exact: true });
  await expect(submit).toBeDisabled();
  await input.fill("fixture-restored-rule");
  await submit.click();
  const status = panel.getByRole("status");
  await expect(status).toContainText("Suspendue après restauration.");
  await expect(status).toContainText("La source est désactivée.");
  await expect(status).toContainText("Aucune reprise lancée.");
  await expect(status.locator("time")).toHaveAttribute(
    "datetime",
    "2026-12-15T03:21:00.000Z",
  );
  await input.fill("fixture-undated-rule");
  await submit.click();
  await expect(status).toContainText("Date de suspension inconnue.");
  await expect(status.locator("time")).toHaveCount(0);
  await input.fill("fixture-not-visible");
  await expect(status).not.toContainText("Suspendue après restauration.");
  await submit.click();
  await expect(status).toContainText("Règle introuvable ou inaccessible.");
  await page
    .getByRole("combobox")
    .filter({ has: page.locator('option[value="en"]') })
    .selectOption("en");
  await expect(
    page.getByRole("region", { name: "Suspended rule" }).getByRole("status"),
  ).toContainText("Rule not found or inaccessible.");
  expect(calls).toEqual([
    { ruleId: "fixture-restored-rule" },
    { ruleId: "fixture-undated-rule" },
    { ruleId: "fixture-not-visible" },
  ]);
});
