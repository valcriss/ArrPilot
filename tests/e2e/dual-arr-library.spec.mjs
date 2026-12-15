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
    const diagnosticsPath = libraryPath + "/source-diagnostics";
    expect((await request.get(diagnosticsPath)).status()).toBe(401);

    async function callMcp(name, input) {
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
          params: { name, arguments: input ?? {} },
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
      return JSON.parse(json).result.structuredContent;
    }

    async function compare(resource, name, input) {
      const web =
        input === undefined
          ? await page.request.get(libraryPath + resource)
          : await page.request.post(libraryPath + resource, {
              headers: { Origin: demo.url },
              data: input,
            });
      expect(web.status()).toBe(200);
      const snapshot = await web.json();
      expect(await callMcp(name, input)).toEqual(snapshot);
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

    const comparison = "/isolated-release-comparison";
    const tool = "compare_isolated_arr_releases";
    const filmTarget = {
      source: "radarr-main",
      target: { kind: "film", movieId: 21, tmdbId: 42 },
    };
    const episodeTarget = {
      source: "sonarr-main",
      target: {
        kind: "episode",
        episodeId: 8,
        seriesId: 21,
        seasonNumber: 1,
        episodeNumber: 1,
      },
    };
    expect(
      (
        await request.post(libraryPath + comparison, {
          headers: { Origin: demo.url },
          data: episodeTarget,
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(libraryPath + comparison, {
          headers: { Origin: "https://example.invalid" },
          data: episodeTarget,
        })
      ).status(),
    ).toBe(403);
    const filmComparison = await compare(comparison, tool, filmTarget);
    expect(filmComparison).toEqual({
      status: "observed",
      rows: [
        {
          rank: 1,
          scope: "film",
          decision: "approved",
          qualityId: 8,
          sizeBytes: 125000000,
          customFormatScore: 18,
          rejectionCount: 0,
        },
      ],
      omitted: 0,
    });
    const episodeComparison = await compare(comparison, tool, episodeTarget);
    expect({
      ...episodeComparison,
      rows: episodeComparison.rows.slice(0, 2),
    }).toMatchObject({
      status: "partial",
      rows: [
        { rank: 1, scope: "episode", decision: "approved" },
        { rank: 2, scope: "pack", decision: "rejected" },
      ],
      omitted: 1,
    });
    expect(JSON.stringify(episodeComparison)).not.toMatch(
      /https|guid|reviewRef|not-an-action-reference/iu,
    );
    expect(
      await compare(comparison, tool, {
        ...episodeTarget,
        source: "radarr-main",
      }),
    ).toEqual({ status: "unavailable" });
    expect(
      await compare(comparison, tool, {
        ...filmTarget,
        target: { ...filmTarget.target, tmdbId: 99 },
      }),
    ).toEqual({ status: "unavailable" });

    const pageResource = "/isolated-release-page";
    const pageTool = "read_isolated_arr_release_page";
    const firstInput = { ...episodeTarget, pageSize: 1 };
    const webReleasePage = async (data) => {
      const response = await page.request.post(libraryPath + pageResource, {
        headers: { Origin: demo.url },
        data,
      });
      expect(response.status()).toBe(200);
      return response.json();
    };
    const firstWebPage = await webReleasePage(firstInput);
    const firstMcpPage = await callMcp(pageTool, firstInput);
    const { sessionId: webSession, ...webEvidence } = firstWebPage;
    const { sessionId: mcpSession, ...mcpEvidence } = firstMcpPage;
    expect(webSession).not.toEqual(mcpSession);
    expect(webEvidence).toEqual(mcpEvidence);
    expect(webEvidence).toMatchObject({
      status: "partial",
      feedHealth: "unverified",
      total: 12,
      rows: [{ rank: 1 }],
    });
    const packPage = await webReleasePage({
      ...firstInput,
      sessionId: webSession,
      page: 2,
    });
    expect(packPage).toMatchObject({ rows: [{ rank: 2, scope: "pack" }] });
    expect(
      await callMcp(pageTool, {
        ...firstInput,
        sessionId: mcpSession,
        filter: "compatible",
      }),
    ).toMatchObject({
      total: 1,
      rows: [{ rank: 1, scope: "episode" }],
    });
    expect(
      await webReleasePage({ ...firstInput, sessionId: mcpSession }),
    ).toEqual({ status: "unavailable" });
    expect(
      await callMcp(pageTool, { ...firstInput, sessionId: webSession }),
    ).toEqual({ status: "unavailable" });

    await page.getByText("Ouvrir les épisodes manquants").click();
    const episode = page
      .getByRole("table", { name: "Épisodes manquants par source" })
      .getByRole("row")
      .filter({ hasText: "Série fictive" });
    await expect(episode).toContainText("sonarr-main");
    const openEpisode = episode.getByRole("button", {
      name: "Comparer les résultats",
    });
    await openEpisode.click();
    const episodeDialog = page.getByRole("dialog", {
      name: "Comparaison : Série fictive · S01E01",
    });
    await expect(episodeDialog).toBeVisible();
    await expect(
      episodeDialog.getByText("Résultats partiels. Lignes non vérifiées : 1."),
    ).toBeVisible();
    await expect(
      episodeDialog.getByText("Rang 1 · Épisode exact"),
    ).toBeVisible();
    await expect(episodeDialog.getByText("Rang 2 · Pack")).toBeVisible();
    await expect(episodeDialog.getByText("Rejeté par la source")).toBeVisible();
    await expect(episodeDialog.getByRole("link")).toHaveCount(0);
    let historyCalls = 0;
    await page.route("**/isolated-native-history", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({
        source: episodeTarget.source,
        target: {
          kind: "episode",
          seriesId: episodeTarget.target.seriesId,
          seasonNumber: 1,
          episodeNumber: 1,
        },
      });
      historyCalls++;
      await route.fulfill({
        json: {
          status:
            historyCalls === 1
              ? "observed"
              : historyCalls === 2
                ? "unverified"
                : "unavailable",
          ...(historyCalls < 3
            ? {
                evidence: historyCalls === 1 ? ["import-recorded"] : [],
                receiptCorrelation: "not-established",
                fileEvidence: "not-checked",
              }
            : {}),
        },
      });
    });
    const readHistory = episodeDialog.getByRole("button", {
      name: "Consulter l’historique de recette",
    });
    await expect(readHistory).toBeVisible();
    expect(historyCalls).toBe(0);
    await readHistory.click();
    await expect(
      episodeDialog.getByText("Import enregistré", { exact: true }),
    ).toBeVisible();
    await expect(
      episodeDialog.getByText(/Aucun lien établi avec un reçu ArrPilot/),
    ).toBeVisible();
    await readHistory.click();
    await expect(
      episodeDialog.getByText("Page incomplète ou non vérifiée."),
    ).toBeVisible();
    await expect(
      episodeDialog.getByText("Import enregistré", { exact: true }),
    ).toHaveCount(0);
    await readHistory.click();
    await expect(
      episodeDialog.getByText("Historique indisponible.", { exact: true }),
    ).toBeVisible();
    const nextPage = episodeDialog.getByRole("button", { name: "Suivante" });
    await expect(episodeDialog.getByText("Page 1 sur 2")).toBeVisible();
    await nextPage.click();
    await expect(
      episodeDialog.getByText("Rang 12 · Épisode exact"),
    ).toBeVisible();
    await expect(
      episodeDialog.getByText("Rang 1 · Épisode exact", { exact: true }),
    ).toHaveCount(0);
    await expect(nextPage).toBeDisabled();
    await expect(nextPage).toBeFocused();
    await episodeDialog.getByRole("button", { name: "Précédente" }).click();
    await expect(
      episodeDialog.getByText("Rang 1 · Épisode exact", { exact: true }),
    ).toBeVisible();
    await episodeDialog
      .getByRole("combobox", { name: "Filtrer les résultats" })
      .selectOption("compatible");
    await expect(
      episodeDialog.getByText("Rang 1 · Épisode exact"),
    ).toBeVisible();
    await expect(episodeDialog.getByText("Rang 2 · Pack")).toHaveCount(0);
    await episodeDialog
      .getByRole("combobox", { name: "Filtrer les résultats" })
      .selectOption("pack");
    await expect(episodeDialog.getByText("Rang 2 · Pack")).toBeVisible();
    await expect(episodeDialog.getByText("Rang 1 · Épisode exact")).toHaveCount(
      0,
    );
    await episodeDialog
      .getByRole("button", { name: "Fermer la comparaison" })
      .click();
    await expect(episodeDialog).toHaveCount(0);
    await expect(openEpisode).toBeFocused();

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
    const openFilm = film.getByRole("button", {
      name: "Comparer les résultats",
    });
    await openFilm.click();
    const filmDialog = page.getByRole("dialog", {
      name: "Comparaison : Film fictif",
    });
    await expect(filmDialog.getByText("Rang 1 · Film exact")).toBeVisible();
    await filmDialog.press("Escape");
    await expect(filmDialog).toHaveCount(0);
    await page.route(libraryPath + pageResource, (route) =>
      route.fulfill({
        json: {
          status: "empty",
          feedHealth: "unverified",
          sessionId: webSession,
          page: 1,
          pageSize: 10,
          filter: "all",
          total: 0,
          omitted: 0,
          rows: [],
        },
      }),
    );
    await openFilm.click();
    await expect(filmDialog.getByRole("status")).toContainText(
      "Le bon fonctionnement du flux n’est pas confirmé.",
    );
    await expect(filmDialog.getByRole("alert")).toHaveCount(0);
    await filmDialog.press("Escape");
    await expect(filmDialog).toHaveCount(0);
    await page.unroute(libraryPath + pageResource);
    await page.route(libraryPath + pageResource, (route) =>
      route.fulfill({ json: { status: "unavailable" } }),
    );
    await openFilm.click();
    await expect(filmDialog.getByRole("alert")).toContainText(
      "Aucun ancien résultat affiché.",
    );
    await expect(filmDialog.getByText("Rang 1 · Film exact")).toHaveCount(0);
    await filmDialog
      .getByRole("button", { name: "Fermer la comparaison" })
      .click();
    await page.unroute(libraryPath + pageResource);

    const films = await compare("/missing-films", "list_demo_missing_films");
    expect(films.rows).toMatchObject([
      {
        source: "radarr-main",
        film: { id: 21 },
        state: "eligible",
        dateSources: ["digital"],
      },
    ]);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const diagnosticPanel = page.getByRole("region", {
      name: "Diagnostic des sources Sonarr et Radarr",
    });
    const sonarr = diagnosticPanel.getByRole("group", { name: "sonarr-main" });
    const radarr = diagnosticPanel.getByRole("group", { name: "radarr-main" });
    await expect(sonarr).toContainText("Catalogue lisible");
    await expect(radarr).toContainText("Catalogue lisible");
    await expect(sonarr).toContainText("4.0.20.3014");

    const fetched = await page.request.get(diagnosticsPath);
    expect(fetched.status()).toBe(200);
    const report = await fetched.json();
    await page.route(diagnosticsPath, async (route) =>
      route.fulfill({
        json: {
          ...report,
          sources: report.sources.map((row) =>
            row.kind === "sonarr"
              ? {
                  id: row.id,
                  kind: row.kind,
                  state: "unavailable",
                  observedVersion: "4.0.20.3015",
                  reason: "version-unverified",
                }
              : { ...row, itemCount: 0, queue: "unavailable" },
          ),
        },
      }),
    );
    await diagnosticPanel
      .getByRole("button", { name: "Relire le diagnostic" })
      .click();
    await expect(sonarr).toContainText(
      "La version observée n’est pas vérifiée",
    );
    await expect(radarr).toContainText("Catalogue vide et lisible");
    await expect(radarr).toContainText("transferts inconnus");

    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    const englishPanel = page.getByRole("region", {
      name: "Sonarr and Radarr source diagnostics",
    });
    await expect(
      englishPanel.getByRole("group", { name: "sonarr-main" }),
    ).toContainText("The observed version is not verified by this fixture");

    await page.unroute(diagnosticsPath);
    await page.route(diagnosticsPath, async (route) =>
      route.fulfill({ status: 503 }),
    );
    await englishPanel
      .getByRole("button", { name: "Check sources again" })
      .click();
    await expect(englishPanel.getByRole("alert")).toContainText(
      "No old result is shown",
    );
    await expect(
      englishPanel.getByRole("group", { name: "sonarr-main" }),
    ).toHaveCount(0);
    await expect(
      englishPanel.getByRole("group", { name: "radarr-main" }),
    ).toHaveCount(0);
    await page.unroute(diagnosticsPath);
    await page.route(diagnosticsPath, async (route) =>
      route.fulfill({ json: { ...report, sources: [] } }),
    );
    await englishPanel
      .getByRole("button", { name: "Check sources again" })
      .click();
    await expect(
      englishPanel.getByText("This account has no accessible sources."),
    ).toBeVisible();
    await expect(englishPanel.getByRole("alert")).toHaveCount(0);
    await expect(englishPanel.getByRole("group")).toHaveCount(0);
    await page.unroute(diagnosticsPath);
    await englishPanel
      .getByRole("button", { name: "Check sources again" })
      .click();
    await expect(
      englishPanel.getByRole("group", { name: "radarr-main" }),
    ).toContainText("Catalogue readable");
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
