import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

test("active Radarr collections read precise known members and prepare only a chosen film", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const demo = JSON.parse(
      (await reader[Symbol.asyncIterator]().next()).value,
    );
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    const id = "arr-00000000-0000-0000-0000-000000000001";
    const calls = [],
      writes = [];
    let denied = false;
    const context = {
      source: id,
      observedAtMs: Date.now(),
      version: "7.0.3.10918",
      catalogueScope: "known-by-this-radarr",
      fileEvidence: "not-checked",
    };
    const collection = {
      nativeId: 8,
      tmdbId: 777,
      title: "Saga fictive",
      monitored: false,
      searchOnAdd: false,
      knownMemberCount: 3,
      registeredCount: 1,
      notRegisteredCount: 2,
      excludedCount: 1,
      metadataCompleteness: "not-established",
    };
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch(),
        body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, activeConnectionsAvailable: true, items: [] },
      });
    });
    await page.route("**/api/v1/local/active-arr-connections", (route) => {
      const q = route.request().postDataJSON();
      if (q.action !== "list") {
        writes.push(q);
        return route.fulfill({ json: { state: "denied" } });
      }
      return route.fulfill({
        json: {
          state: "listed",
          items: [
            {
              id,
              kind: "radarr",
              name: "Radarr fictif",
              state: "active-read-only",
              version: "7.0.3.10918",
            },
          ],
          truncated: false,
        },
      });
    });
    await page.route("**/api/v1/local/active-arr-review", (route) => {
      const q = route.request().postDataJSON();
      calls.push(q);
      expect(q.review).toBe("radarr-collections");
      expect(q.draftId).toBe(id);
      if (denied) return route.fulfill({ status: 404 });
      if (q.query.selection.mode === "known")
        return route.fulfill({
          json: { state: "known", ...context, collections: [collection] },
        });
      expect(q.query.selection).toEqual({ mode: "tmdb", id: 777 });
      return route.fulfill({
        json: {
          state: "detail",
          ...context,
          collection: {
            ...collection,
            members: [
              {
                tmdbId: 401,
                title: "Premier film",
                imdbId: null,
                year: 2024,
                releaseState: "released",
                registration: "reported-registered",
                excluded: false,
                file: "not-checked",
              },
              {
                tmdbId: 402,
                title: "Suite annoncée",
                imdbId: null,
                year: 2035,
                releaseState: "announced",
                registration: "reported-not-registered",
                excluded: false,
                file: "not-checked",
              },
              {
                tmdbId: 403,
                title: "Film exclu",
                imdbId: null,
                year: null,
                releaseState: "unknown",
                registration: "reported-not-registered",
                excluded: true,
                file: "not-checked",
              },
            ],
          },
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const heading = page.getByText("Collections connues de Radarr", {
      exact: true,
    });
    await expect(heading).toBeVisible();
    await heading.click();
    expect(calls).toEqual([]);
    const read = page.getByRole("button", {
      name: "Lire les collections connues",
    });
    await read.click();
    await expect(
      page.getByText(/Saga fictive · TMDB 777 · 3 films connus/u),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Voir les films connus · Saga fictive" })
      .click();
    await expect(
      page.getByText(
        /Premier film.*Inscrit selon Radarr.*Fichier non vérifié/u,
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/Suite annoncée.*Annoncé.*Non inscrit selon Radarr/u),
    ).toBeVisible();
    await expect(page.getByText(/Film exclu.*Exclu/u)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Préparer cet ajout · Film exclu" }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Préparer cet ajout · Suite annoncée" })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Identifiant TMDB du film" }),
    ).toHaveValue("402");
    expect(calls.map((q) => q.query.selection)).toEqual([
      { mode: "known" },
      { mode: "tmdb", id: 777 },
    ]);
    expect(writes).toEqual([]);
    denied = true;
    await read.click();
    await expect(
      page.getByText(/Lecture active indisponible ou autorisation retirée/u),
    ).toBeVisible();
    await expect(page.getByText(/Premier film/u)).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: "Voir les films connus · Saga fictive",
      }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
