import { expect, test } from "@playwright/test";

test("a started process is alive but cannot claim deployment readiness", async ({
  page,
}) => {
  const live = await page.goto("/health/live");
  expect(live?.status()).toBe(200);
  expect(await live?.json()).toEqual({ status: "ok" });

  const ready = await page.goto("/health/ready");
  expect(ready?.status()).toBe(503);
  expect(await ready?.json()).toEqual({ status: "not_ready" });
});
