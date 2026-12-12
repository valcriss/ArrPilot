import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("the browser and local MCP explain both isolated catalogues", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--dual-arr"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const libraryPath = demo.url + "/api/v1/demo/library";
    expect((await request.get(libraryPath)).status()).toBe(401);

    async function compare(resource, name) {
      const web = await page.request.get(libraryPath + resource);
      expect(web.status()).toBe(200);
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + demo.fixtureMcpToken,
          "MCP-Protocol-Version": "2025-11-25",
        },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: {} },
        },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      const contentType = response.headers()["content-type"];
      const json = contentType?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      const snapshot = await web.json();
      expect(JSON.parse(json).result.structuredContent).toEqual(snapshot);
      return snapshot;
    }

    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "Série fictive" }),
    ).toContainText("sonarr-main");
    const { sources } = await compare("", "list_demo_library_sources");
    expect(sources).toMatchObject([
      {
        id: "radarr-main",
        kind: "radarr",
        library: { movies: [{ id: 21, title: "Film fictif" }] },
      },
      {
        id: "sonarr-main",
        kind: "sonarr",
        library: { series: [{ id: 21, title: "Série fictive" }] },
      },
    ]);

    await page.getByText("Ouvrir les épisodes manquants").click();
    const episode = page
      .getByRole("table", { name: "Épisodes manquants par source" })
      .getByRole("row")
      .filter({ hasText: "Série fictive" });
    await expect(episode).toContainText("sonarr-main");
    const episodes = await compare(
      "/missing-episodes",
      "list_demo_missing_episodes",
    );
    expect(episodes.rows).toMatchObject([
      {
        source: "sonarr-main",
        series: { id: 21 },
        season: 1,
        episode: 1,
        state: "eligible",
      },
    ]);

    await page.getByRole("button", { name: "Films", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "Film fictif" }),
    ).toContainText("radarr-main");
    await page.getByText("Ouvrir les films manquants").click();
    const film = page
      .getByRole("table", { name: "Films manquants par source" })
      .getByRole("row")
      .filter({ hasText: "Film fictif" });
    await expect(film).toContainText("Seuil atteint, aucun fichier déclaré");
    const films = await compare("/missing-films", "list_demo_missing_films");
    expect(films.rows).toMatchObject([
      {
        source: "radarr-main",
        film: { id: 21 },
        state: "eligible",
        dateSources: ["digital"],
      },
    ]);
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
