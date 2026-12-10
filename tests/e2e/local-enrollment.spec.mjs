import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { URL } from "node:url";
import { expect, test } from "@playwright/test";
import { runLocalAdmin } from "../../apps/server/dist/cli/local-admin.js";
import { initializeOfflineAdministrator } from "../../apps/server/dist/infrastructure/offline-bootstrap.js";
import { fixture } from "../../apps/server/test/bootstrap-fixture.mjs";

function currentCode(seed) {
  const bits = Array.from(seed, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    bits.match(/.{8}/gu).map((part) => Number.parseInt(part, 2)),
  );
  try {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const mac = createHmac("sha1", key).update(counter).digest();
    return String(
      (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fff_ffff) % 1_000_000,
    ).padStart(6, "0");
  } finally {
    key.fill(0);
  }
}

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("admitted administrator enrolls from the dedicated local screen", async ({
      page,
      request,
    }) => {
      const cleanup = [];
      const { file, input, withDb } = await fixture({
        after: (work) => cleanup.push(work),
      });
      const created = await initializeOfflineAdministrator(file, input);
      expect(created.kind).toBe("created");
      const abort = new globalThis.AbortController();
      const ready = Promise.withResolvers();
      let origin;
      const run = runLocalAdmin(
        ["totp-serve"],
        {
          ARRPILOT_DATABASE_FILE: file,
          ARRPILOT_ENCRYPTION_KEY: "83".repeat(32),
        },
        {
          isTerminal: true,
          isInputTerminal: true,
          stderr: () => ready.reject(new Error("Local enrollment unavailable")),
          stdout: (line) => {
            if (!origin) origin = line.trim();
            else ready.resolve(line.trim().split(": ")[1]);
          },
        },
        abort.signal,
      );
      try {
        const terminal = await ready.promise;
        const fr = locale === "fr-FR";
        expect((await request.get("/")).status()).toBe(404);
        expect((await request.get(origin + "/other")).status()).toBe(404);
        const external = [];
        page.on("request", (req) => {
          if (!req.url().startsWith(origin + "/"))
            external.push(new URL(req.url()).origin);
        });
        const response = await page.goto(origin);
        expect(response.status()).toBe(200);
        expect(response.headers()["content-language"]).toBe(fr ? "fr" : "en");
        expect(response.headers()["cache-control"]).toBe("no-store");
        expect(response.headers()["content-security-policy"]).toContain(
          "form-action 'none'",
        );
        await expect(
          page.getByRole("heading", {
            name: fr
              ? "Activer la double authentification"
              : "Enable two-factor authentication",
          }),
        ).toBeVisible();
        const actualWidth = await page
          .locator("body")
          .evaluate((el) => el.scrollWidth);
        expect(actualWidth).toBeLessThanOrEqual(page.viewportSize().width);
        const key = page.locator("#setup-key");
        await expect(key).toBeHidden();
        await page.locator("#terminal-code").fill(terminal);
        await page.locator("#admission button").click();
        await expect(page.locator("#terminal-code")).toHaveValue("");
        await page
          .locator("#email")
          .fill("fixture.admin@xn--exmple-cua.invalid");
        await page.locator("#password").fill(input.password);
        await page.locator("#identity button").click();
        await expect(key).toBeVisible();
        await expect(page.locator("#password")).toHaveValue("");
        const factor = () =>
          withDb((db) =>
            db
              .prepare(
                "SELECT confirmed_at_ms, secret_envelope FROM totp_factors",
              )
              .get(),
          );
        expect(factor().confirmed_at_ms).toBeNull();
        const seed = await key.textContent();
        expect(factor().secret_envelope).not.toContain(seed);
        await page.locator("#totp-code").fill(currentCode(seed));
        await page.locator("#confirmation button").click();
        await expect(page.locator("p#status[role=status]")).toHaveText(
          fr
            ? "Double authentification activée. Tu peux fermer cet écran."
            : "Two-factor authentication enabled. You can close this screen.",
        );
        await expect(key).toHaveText("");
        await expect(page.locator("#totp-code")).toHaveValue("");
        expect(page.url()).toBe(origin + "/");
        expect(await page.context().cookies()).toEqual([]);
        expect(
          await page.evaluate(() => [
            globalThis.localStorage.length,
            globalThis.sessionStorage.length,
          ]),
        ).toEqual([0, 0]);
        expect(external).toEqual([]);
        expect(await run).toBe(0);
        expect(factor().confirmed_at_ms).toBeGreaterThan(0);
        expect(
          withDb(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
          ),
        ).toBe(0);
      } finally {
        abort.abort();
        await run;
        for (const work of cleanup.reverse()) await work();
      }
    });
  });
}
