import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  productionPwaAsset,
  productionPwaHead,
} from "../../apps/server/dist/http/production-pwa.js";

test("production PWA stays network-only for private content and gives a static offline screen", async ({
  page,
  context,
}) => {
  let privateVersion = 1;
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.writeHead(405).end();
    const asset = productionPwaAsset(req.url);
    if (asset) {
      res.setHeader("Content-Type", asset.contentType);
      if ("worker" in asset) {
        res.setHeader("Service-Worker-Allowed", "/");
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self'; connect-src 'self'",
        );
      }
      return res.end(asset.body);
    }
    if (req.url === "/api/private") {
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify({ value: "private-fixture-" + privateVersion }),
      );
    }
    if (req.url !== "/" && req.url !== "/login")
      return res.writeHead(404).end();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; connect-src 'self'; manifest-src 'self'; img-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    return res.end(
      `<!doctype html><html lang="fr"><head><title>ArrPilot fixture</title>${productionPwaHead}<script src="/pwa/register.js" defer></script></head><body><h1>private fixture ${privateVersion}</h1></body></html>`,
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.goto(origin + "/");
    await expect(page.getByRole("heading")).toHaveText("private fixture 1");
    await page.evaluate(async () => {
      await globalThis.navigator.serviceWorker.ready;
    });
    await expect
      .poll(() =>
        page.evaluate(
          () => globalThis.navigator.serviceWorker.controller !== null,
        ),
      )
      .toBe(true);
    const manifest = await page.evaluate(async () =>
      (
        await globalThis.fetch(
          globalThis.document.querySelector('link[rel="manifest"]').href,
        )
      ).json(),
    );
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    privateVersion = 2;
    await page.reload();
    await expect(page.getByRole("heading")).toHaveText("private fixture 2");
    expect(
      await page.evaluate(async () =>
        (await globalThis.fetch("/api/private")).json(),
      ),
    ).toEqual({ value: "private-fixture-2" });
    expect(await page.evaluate(() => globalThis.caches.keys())).toEqual([]);
    await context.setOffline(true);
    const offline = await page.reload();
    expect(offline.status()).toBe(503);
    await expect(page.getByRole("heading")).toHaveText(
      "ArrPilot est hors connexion",
    );
    await expect(page.getByText("private fixture 2")).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        globalThis.fetch("/api/private").then(
          () => "unexpected",
          () => "offline",
        ),
      ),
    ).toBe("offline");
    expect(await page.evaluate(() => globalThis.caches.keys())).toEqual([]);
    await context.setOffline(false);
    privateVersion = 3;
    await page.getByText("Réessayer / Try again").click();
    await expect(page.getByRole("heading")).toHaveText("private fixture 3");
  } finally {
    await context.setOffline(false);
    await new Promise((resolve) => server.close(resolve));
  }
});
