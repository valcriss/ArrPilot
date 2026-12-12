import { expect, test } from "@playwright/test";

test("a started process is alive but cannot claim deployment readiness", async ({
  page,
}) => {
  const live = await page.goto("/health/live");
  expect(live?.status()).toBe(200);
  expect(await live?.json()).toEqual({ status: "ok" });

  const api = await page.goto("/api/v1/");
  expect(api?.status()).toBe(200);
  expect(await api?.json()).toEqual({ service: "arrpilot", apiVersion: "v1" });

  for (const suffix of [
    "calendar-feeds",
    "calendar-feed.ics",
    "digest-preference",
  ]) {
    expect(
      (await page.request.get("/api/v1/demo/library/" + suffix)).status(),
    ).toBe(404);
  }

  expect(
    (await page.request.get("/api/v1/demo/installation-diagnostics")).status(),
  ).toBe(404);

  const ready = await page.goto("/health/ready");
  expect(ready?.status()).toBe(503);
  expect(await ready?.json()).toEqual({ status: "not_ready" });
});
