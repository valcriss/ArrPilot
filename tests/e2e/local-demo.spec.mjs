import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile as readDownloadedFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";
const accept = "application/json, text/event-stream";
const version = "2025-11-25";

test("local login unlocks the same fixture in the browser and MCP", async ({
  page,
  request,
  browser,
}) => {
  // This end-to-end journey contains thousands of lines of sequential browser
  // and MCP assertions. Budget the scenario independently of short smoke tests.
  test.setTimeout(90_000);
  const child = spawn(process.execPath, [script], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  const lines = reader[Symbol.asyncIterator]();
  let observerContext;
  try {
    const ready = await lines.next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const path = demo.url + "/api/v1/demo/series";
    const libraryPath = demo.url + "/api/v1/demo/library";
    expect((await request.get(libraryPath + "/calendar-feeds")).status()).toBe(
      404,
    );
    expect(
      (await request.get(libraryPath + "/calendar-feed.ics")).status(),
    ).toBe(404);
    const draftApi = demo.url + "/api/v1/demo/instance-drafts";
    const draftPage = demo.url + "/configuration/instances";
    expect((await request.get(draftApi)).status()).toBe(401);
    expect((await request.get(libraryPath)).status()).toBe(401);
    const monitoringPath = libraryPath + "/monitoring-summary";
    const evidencePath = libraryPath + "/monitoring-evidence";
    const exactEvidence = evidencePath + "?source=sonarr-main";
    expect((await request.get(exactEvidence)).status()).toBe(401);
    expect((await request.get(monitoringPath)).status()).toBe(401);
    const worksPath = libraryPath + "/works";
    const healthPath = libraryPath + "/health";
    const missingPath = libraryPath + "/missing-films";
    const episodesPath = libraryPath + "/missing-episodes";
    expect((await request.get(episodesPath)).status()).toBe(401);
    expect((await request.get(missingPath)).status()).toBe(401);
    expect((await request.get(healthPath)).status()).toBe(401);
    expect((await request.get(worksPath)).status()).toBe(401);
    const searchPath = libraryPath + "/search";
    expect((await request.get(searchPath + "?kind=sonarr")).status()).toBe(401);
    const seriesSeasonsPath = libraryPath + "/series-seasons";
    const eastSelection = {
      source: "sonarr-east",
      seriesId: 21,
      title: "Les Archives de l’Est",
      year: 2023,
    };
    const pauseUrl = libraryPath + "/series-pause-preview";
    const pauseRequest = {
      ...eastSelection,
      startsOn: "2026-12-10",
      endsOn: "2026-12-12",
      simulatedDay: "2026-12-10",
      expectedMonitored: true,
    };
    const pauseTool = (args = pauseRequest) => ({
      name: "preview_demo_series_pause",
      arguments: args,
    });

    const exactSeries =
      seriesSeasonsPath +
      "?source=sonarr-east&seriesId=21&year=2023&title=" +
      encodeURIComponent(eastSelection.title);
    expect((await request.get(exactSeries)).status()).toBe(401);
    const moviesPath = demo.url + "/api/v1/demo/movies";
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(moviesPath)).status()).toBe(401);
    expect((await request.post(demo.mcpUrl, { data: {} })).status()).toBe(401);

    await page.goto(demo.url);
    await expect(
      page.getByRole("heading", { name: "Connexion ArrPilot" }),
    ).toBeVisible();
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    const totp = page.getByLabel("Code de vérification");
    await expect(totp).toBeVisible();
    expect((await page.request.get(path)).status()).toBe(401);
    const code = execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim();
    await totp.fill(code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page).toHaveURL(demo.url + "/");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Sources indisponibles : sonarr-offline" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "Les Archives de l’Est" }),
    ).toContainText("sonarr-east");
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "Latitude Zéro" })
        .filter({ hasText: "sonarr-main" }),
    ).toContainText("sonarr-main");
    const yearFilter = page.getByRole("textbox", { name: "Année de la série" });
    await yearFilter.fill("2023");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
    await expect(page.getByText("Épisodes spéciaux (S00)")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: /^Voir les saisons de Les Archives de l’Est/,
      })
      .click();
    await expect(page.getByText("Épisodes spéciaux (S00)")).toBeVisible();
    await expect(page.getByText("Saison 2", { exact: true })).toBeVisible();
    const scope = page.getByRole("form", {
      name: "Prévisualiser le choix de saisons",
    });
    const mode = scope.getByRole("combobox", { name: "Périmètre des saisons" });
    const previewButton = scope.getByRole("button", {
      name: "Prévisualiser",
      exact: true,
    });
    await expect(mode).toHaveValue("");
    await expect(previewButton).toBeDisabled();
    await mode.selectOption("latest");
    await scope.getByRole("textbox", { name: "Nombre de saisons" }).fill("1");
    await previewButton.click();
    await expect(scope.getByRole("status")).toContainText(
      "Saisons retenues : S02.",
    );
    await scope
      .getByRole("checkbox", { name: "Inclure les épisodes spéciaux (S00)" })
      .check();
    await expect(scope.getByRole("status")).toHaveCount(0);
    await previewButton.click();
    await expect(scope.getByRole("status")).toContainText(
      "Saisons retenues : S00, S02.",
    );
    const future = scope.getByRole("combobox", {
      name: "Saisons futures",
      exact: true,
    });
    await expect(future).toHaveValue("");
    await future.selectOption("only");
    await previewButton.click();
    await expect(scope.getByRole("status")).toContainText(
      "est incompatible avec une sélection",
    );
    await expect(scope.getByRole("status")).not.toContainText(
      "Saisons retenues",
    );
    await mode.selectOption("");
    await expect(scope.getByRole("status")).toHaveCount(0);
    await previewButton.click();
    await expect(scope.getByRole("status")).toContainText(
      "Capacité Sonarr non vérifiée",
    );
    await expect(scope.getByRole("status")).not.toContainText(
      "Saisons retenues",
    );
    const openPause = page.getByText("Simuler une pause du suivi", {
      exact: true,
    });
    await openPause.click();
    const pauseForm = page.getByRole("form", {
      name: "Simuler une pause du suivi",
    });
    const pauseSubmit = pauseForm.getByRole("button", {
      name: "Voir la simulation",
    });
    await expect(pauseSubmit).toBeDisabled();
    await pauseForm.getByLabel("Début de la pause").fill(pauseRequest.startsOn);
    await pauseForm
      .getByLabel("Jour de restauration")
      .fill(pauseRequest.endsOn);
    const simulationDay = pauseForm.getByLabel("Jour simulé");
    await simulationDay.fill(pauseRequest.simulatedDay);
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "Pendant la pause simulée.",
    );
    await expect(pauseForm.getByRole("status")).toContainText(
      "Suivi observé : Suivie",
    );
    await expect(pauseForm.getByRole("status")).toContainText(
      "Suivi simulé : Non suivie",
    );
    await simulationDay.fill(pauseRequest.endsOn);
    await expect(pauseForm.getByRole("status")).toHaveCount(0);
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "À partir de la restauration simulée.",
    );
    await expect(pauseForm.getByRole("status")).toContainText(
      "Suivi simulé : Suivie",
    );
    await pauseForm
      .getByRole("checkbox", {
        name: "Attendre la présence des fichiers avant la reprise",
      })
      .check();
    await expect(pauseSubmit).toBeDisabled();
    const availableEpisode = pauseForm.getByRole("checkbox", {
      name: "S01E06",
      exact: true,
    });
    const missingEpisode = pauseForm.getByRole("checkbox", {
      name: "S01E05",
      exact: true,
    });
    await availableEpisode.check();
    await missingEpisode.check();
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "Attente : il manque un fichier pour au moins un épisode choisi.",
    );
    await missingEpisode.uncheck();
    await expect(pauseForm.getByRole("status")).toHaveCount(0);
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "Reprise simulée : les fichiers de tous les épisodes choisis sont présents.",
    );
    await pauseForm
      .getByRole("checkbox", {
        name: "Exiger aussi le seuil de qualité du profil Sonarr",
      })
      .check();
    await expect(pauseForm.getByRole("status")).toHaveCount(0);
    const belowCutoff = pauseForm.getByRole("checkbox", {
      name: "S01E09",
      exact: true,
    });
    await belowCutoff.check();
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "Attente : au moins un fichier choisi est sous le seuil de qualité du profil.",
    );
    await belowCutoff.uncheck();
    await pauseSubmit.click();
    await expect(pauseForm.getByRole("status")).toContainText(
      "Reprise simulée : tous les fichiers choisis atteignent le seuil de qualité du profil.",
    );
    await openPause.click();
    await page
      .getByRole("button", { name: "Réglages Sonarr", exact: true })
      .click();
    const settings = page.getByRole("form", {
      name: "Prévisualiser les réglages Sonarr",
    });
    const kind = settings.getByRole("combobox", { name: "Type demandé" });
    const profile = settings.getByRole("combobox", { name: "Profil demandé" });
    const folder = settings.getByRole("combobox", { name: "Dossier demandé" });
    await expect(kind).toHaveValue("");
    await expect(
      profile.getByRole("option", { name: "HD · sonarr-east", exact: true }),
    ).toHaveCount(1);
    await expect(
      profile.getByRole("option", { name: "HD · sonarr-main", exact: true }),
    ).toHaveCount(0);
    await expect(profile).toHaveValue("");
    await expect(folder).toHaveValue("");
    await kind.selectOption("anime");
    await profile.selectOption("11");
    await folder.selectOption("31");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await expect(settings.getByRole("status")).toContainText(
      "Type demandé : Anime",
    );
    await expect(settings.getByRole("status")).toContainText(
      "/demo/sonarr-east/media",
    );
    await expect(settings.getByText("Type observé : inconnu")).toBeVisible();
    await settings
      .getByRole("checkbox", { name: "Récapituler la demande" })
      .check();
    const reviewSeasons = settings.getByRole("textbox", {
      name: "Numéros des saisons à récapituler",
    });
    await expect(reviewSeasons).toHaveValue("");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await expect(settings.getByRole("status")).toContainText(
      "Choix manquants : Saisons.",
    );
    await reviewSeasons.fill("2,1");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await expect(settings.getByRole("status")).toContainText(
      "Saisons retenues : S01, S02.",
    );
    await expect(settings.getByRole("status")).toContainText(
      "Aucune capacité réelle vérifiée.",
    );
    const futureReview = settings.getByRole("combobox", {
      name: "Saisons futures",
    });
    const monitorReview = settings.getByRole("combobox", {
      name: "Surveillance demandée",
    });
    const searchReview = settings.getByRole("combobox", {
      name: "Recherche demandée",
    });
    await expect(futureReview).toHaveValue("");
    await expect(monitorReview).toHaveValue("");
    await expect(searchReview).toHaveValue("");
    await futureReview.selectOption("only");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await expect(settings.getByRole("status")).toContainText(
      "Choix incompatibles",
    );
    await futureReview.selectOption("exclude");
    await monitorReview.selectOption("scope");
    await searchReview.selectOption("later");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await expect(settings.getByRole("status")).toContainText(
      "Rechercher plus tard, sur le périmètre choisi",
    );
    await expect(settings.getByRole("status")).toContainText(
      "Aucune capacité réelle vérifiée.",
    );
    const batchPanel = page.getByRole("region", {
      name: "Aperçu groupé des séries",
    });
    const queueLabel = "Ajouter ce récapitulatif au lot";
    await expect(batchPanel).toHaveCount(0);
    await settings.getByRole("button", { name: queueLabel }).click();
    await expect(batchPanel.getByRole("listitem")).toHaveCount(1);
    await settings.getByRole("button", { name: queueLabel }).click();
    await expect(batchPanel.getByRole("status")).toContainText(
      "Cette copie figure déjà dans le lot",
    );
    await expect(batchPanel.getByRole("listitem")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Choisir des épisodes précis" })
      .click();
    const episodeForm = page.getByRole("form", {
      name: "Prévisualiser le choix d’épisodes",
    });
    const exactButton = episodeForm.getByRole("button", {
      name: "Prévisualiser",
      exact: true,
    });
    const regular = episodeForm.getByRole("checkbox", {
      name: "S02E01",
      exact: true,
    });
    const special = episodeForm.getByRole("checkbox", {
      name: "S00E01 (spécial)",
      exact: true,
    });
    await expect(regular).not.toBeChecked();
    await expect(special).not.toBeChecked();
    const noFile = episodeForm.getByRole("checkbox", {
      name: "S01E05",
      exact: true,
    });
    const withFile = episodeForm.getByRole("checkbox", {
      name: "S01E06",
      exact: true,
    });
    await expect(noFile).toHaveAccessibleDescription(
      "Non suivi · Aucun fichier signalé",
    );
    await expect(withFile).toHaveAccessibleDescription(
      "Suivi · Fichier présent",
    );
    await expect(
      episodeForm.getByText("Suivi · Fichier présent").first(),
    ).toBeVisible();
    await expect(exactButton).toBeDisabled();
    await regular.check();
    await special.check();
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "Épisodes retenus : S00E01, S02E01.",
    );
    await special.uncheck();
    await expect(episodeForm.getByRole("status")).toHaveCount(0);
    await expect(regular).toBeChecked();
    const monitor = episodeForm.getByRole("combobox", {
      name: "Surveillance demandée",
    });
    const search = episodeForm.getByRole("combobox", {
      name: "Recherche demandée",
    });
    await expect(monitor).toHaveValue("");
    await expect(search).toHaveValue("");
    await monitor.selectOption("none");
    await search.selectOption("now");
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "Choix incompatibles",
    );
    await monitor.selectOption("scope");
    await search.selectOption("later");
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "Épisodes retenus : S02E01.",
    );
    await expect(episodeForm.getByRole("status")).toContainText(
      "Aucune action lancée",
    );
    const comparisonMode = episodeForm.getByRole("combobox", {
      name: "Comparer les suivis",
    });
    await expect(comparisonMode).toHaveValue("");
    await noFile.check();
    await comparisonMode.selectOption("additive");
    await expect(monitor).toHaveCount(0);
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "S01E06 : suivi conservé",
    );
    await expect(episodeForm.getByRole("status")).toContainText(
      "S01E05 : suivi à activer",
    );
    await comparisonMode.selectOption("exclusive");
    await expect(episodeForm.getByRole("status")).toHaveCount(0);
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "S01E06 : suivi à retirer",
    );
    await expect(episodeForm.getByRole("status")).toContainText(
      "Aucun changement appliqué",
    );
    await expect(withFile).toHaveAccessibleDescription(
      "Suivi · Fichier présent",
    );
    await episodeForm
      .getByRole("combobox", { name: "Périmètre de comparaison" })
      .selectOption("seasons");
    const seasonOne = episodeForm.getByRole("checkbox", {
      name: "Saison 1",
      exact: true,
    });
    const seasonSpecial = episodeForm.getByRole("checkbox", {
      name: "Inclure les épisodes spéciaux (S00)",
      exact: true,
    });
    await expect(seasonOne).not.toBeChecked();
    await expect(seasonSpecial).not.toBeChecked();
    await expect(exactButton).toBeDisabled();
    await seasonOne.check();
    await exactButton.click();
    await expect(episodeForm.getByRole("status")).toContainText(
      "Saisons retenues : S01.",
    );
    await expect(episodeForm.getByRole("status")).toContainText(
      "S02E01 : suivi à retirer",
    );
    await expect(episodeForm.getByRole("status")).toContainText(
      "S00E01 : suivi conservé",
    );
    await yearFilter.fill("2022");
    await page
      .getByRole("row")
      .filter({ hasText: "sonarr-east" })
      .getByRole("button", { name: /^Voir les saisons de Latitude Zéro/ })
      .click();
    await page.getByRole("button", { name: "Réglages Sonarr" }).click();
    await settings
      .getByRole("checkbox", { name: "Récapituler la demande" })
      .check();
    await settings
      .getByRole("textbox", { name: "Numéros des saisons à récapituler" })
      .fill("999");
    await settings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await settings.getByRole("button", { name: queueLabel }).click();
    await expect(batchPanel.getByRole("listitem")).toHaveCount(2);
    await batchPanel
      .getByRole("button", { name: "Prévisualiser le lot" })
      .click();
    await expect(batchPanel.getByRole("status")).toContainText(
      "Aperçu du lot terminé",
    );
    await expect(batchPanel.getByRole("listitem").nth(0)).toContainText(
      "Les Archives de l’Est",
    );
    await expect(batchPanel.getByRole("listitem").nth(0)).toContainText(
      "Saisons retenues : S01, S02.",
    );
    await expect(batchPanel.getByRole("listitem").nth(1)).toContainText(
      "Latitude Zéro",
    );
    await expect(batchPanel.getByRole("listitem").nth(1)).toContainText(
      "Une saison ou un réglage demandé n’est pas observé.",
    );
    await batchPanel
      .getByRole("button", { name: "Retirer la demande 1" })
      .click();
    await expect(
      batchPanel.getByText("Latitude Zéro", { exact: false }),
    ).toHaveCount(0);
    await batchPanel
      .getByRole("button", { name: "Retirer la demande 1" })
      .click();
    await expect(batchPanel).toHaveCount(0);
    await yearFilter.fill("");
    await expect(episodeForm).toHaveCount(0);
    await expect(scope).toHaveCount(0);
    await expect(page.getByText("Épisodes spéciaux (S00)")).toHaveCount(0);
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    const libraryResponse = await page.request.get(libraryPath);
    expect(libraryResponse.status()).toBe(200);
    const webLibrary = await libraryResponse.json();
    expect(webLibrary.sources).toContainEqual({
      id: "sonarr-offline",
      kind: "sonarr",
      status: "unavailable",
    });
    const webResponse = await page.request.get(path);
    expect(webResponse.status()).toBe(200);
    const web = await webResponse.json();
    expect(web.series.length).toBeGreaterThan(0);
    const next = page.getByRole("button", { name: "Suivant", exact: true });
    const previous = page.getByRole("button", {
      name: "Précédent",
      exact: true,
    });
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Après la brume", { exact: true }),
    ).toBeVisible();
    await expect(next).toBeDisabled();
    const source = page.getByRole("combobox", { name: "Source", exact: true });
    await source.selectOption("sonarr-main");
    await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
    await expect(previous).toBeDisabled();
    for (const series of web.series) {
      await expect(page.getByText(series.title, { exact: true })).toBeVisible();
    }
    await expect(
      page.getByText("Les Archives de l’Est", { exact: true }),
    ).toHaveCount(0);
    const filter = page.getByRole("searchbox", { name: "Filtrer les titres" });
    await expect(
      page.getByRole("button", { name: /^Voir dans l’Agenda :/u }),
    ).toHaveCount(0);
    await filter.fill("LATITUDE zero");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
    await expect(
      page.getByText("Latitude Zéro", { exact: true }),
    ).toBeVisible();
    await filter.fill("");
    await source.selectOption("sonarr-offline");
    await expect(
      page.getByText("Sources indisponibles : sonarr-offline", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Aucun résultat dans les sources disponibles."),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
    await expect(
      page.getByText("Unavailable sources: sonarr-offline", { exact: true }),
    ).toBeVisible();
    await expect(source.locator('option[value="sonarr-offline"]')).toHaveText(
      "sonarr-offline (unavailable)",
    );
    await page.getByRole("combobox", { name: "Language" }).selectOption("fr");
    await source.selectOption("");
    await next.click();
    await expect(
      page.getByText("Après la brume", { exact: true }),
    ).toBeVisible();
    await previous.click();
    await expect(
      page.getByText("Les Archives de l’Est", { exact: true }),
    ).toBeVisible();

    const worksSummary = page.getByText("Ouvrir le regroupement des œuvres", {
      exact: true,
    });
    await worksSummary.click();
    await expect(
      page.getByText("Œuvres confirmées dans les sources lues : 1"),
    ).toBeVisible();
    await expect(page.getByText("Exemplaires observés : 5")).toBeVisible();
    await expect(page.getByText("sonarr-east · #44")).toBeVisible();
    await expect(page.getByText("sonarr-main · #21")).toBeVisible();
    await expect(
      page.getByText("Après la brume · sonarr-main · Identifiant absent"),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Les Jardins du Nord · sonarr-main · Identifiants contradictoires",
      ),
    ).toBeVisible();
    const webWorksResponse = await page.request.get(worksPath);
    expect(webWorksResponse.status()).toBe(200);
    const webWorks = await webWorksResponse.json();
    expect(webWorks.sources).toContainEqual({
      id: "sonarr-offline",
      kind: "sonarr",
      status: "unavailable",
    });
    expect(
      webWorks.works.find(({ identity }) => identity.service === "tvdb"),
    ).toMatchObject({
      identity: { service: "tvdb", id: 900021 },
      copies: [
        { source: "sonarr-east", media: { id: 44 } },
        { source: "sonarr-main", media: { id: 21 } },
      ],
    });
    expect(JSON.stringify(webWorks)).not.toContain("tt9800022");
    await worksSummary.click();

    async function mcp(method, params, id, token = demo.fixtureMcpToken) {
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: accept,
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": version,
        },
        data: { jsonrpc: "2.0", id, method, params },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      if (response.headers()["content-type"]?.startsWith("text/event-stream")) {
        const data = body.split("\n").find((line) => line.startsWith("data: "));
        return JSON.parse(data.slice(6));
      }
      return JSON.parse(body);
    }
    const init = await mcp(
      "initialize",
      {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "fixture-e2e", version: "1.0.0" },
      },
      1,
    );
    expect(init.result.protocolVersion).toBe(version);
    const tools = await mcp("tools/list", {}, 2);
    expect(tools.result.tools.map((tool) => tool.name)).toEqual([
      "list_library_series",
      "preview_demo_series_pause",
      "preview_demo_series_activation",
      "preview_demo_series_monitoring_batch",
      "preview_demo_mixed_monitoring_batch",
      "get_demo_monitoring_history",
      "preview_demo_monitoring_undo",
      "get_monitoring_recommendations",
      "get_monitoring_summary",
      "list_library_movies",
      "list_demo_library_sources",
      "search_demo_library",
      "search_demo_movie_catalogue",
      "preview_demo_movie_preparation",
      "list_demo_library_works",
      "list_demo_source_health",
      "list_demo_missing_films",
      "list_demo_film_candidates",
      "preview_demo_series_settings",
      "preview_demo_series_batch",
      "list_demo_series_seasons",
      "list_demo_series_episodes",
      "list_demo_missing_episodes",
      "list_demo_season_completeness",
      "search_demo_missing_media",
    ]);
    const data = await mcp(
      "tools/call",
      { name: "list_library_series", arguments: {} },
      3,
    );
    expect(data.result.structuredContent).toEqual(web);
    const pauseHeaders = { Origin: demo.url };
    const pauseWeb = await page.request.post(pauseUrl, {
      headers: pauseHeaders,
      data: pauseRequest,
    });
    expect(pauseWeb.status()).toBe(200);
    expect(pauseWeb.headers()["cache-control"]).toBe("no-store");
    const paused = await pauseWeb.json();
    expect(paused).toEqual({
      state: "preview",
      phase: "paused",
      observedMonitored: true,
      simulatedMonitored: false,
    });
    expect(
      (await mcp("tools/call", pauseTool(), 581)).result.structuredContent,
    ).toEqual(paused);
    expect(
      (
        await mcp(
          "tools/call",
          pauseTool({ ...pauseRequest, expectedMonitored: false }),
          582,
        )
      ).result.structuredContent,
    ).toEqual({ state: "conflict" });
    expect(
      (
        await page.request.post(pauseUrl, {
          headers: pauseHeaders,
          data: { ...pauseRequest, endsOn: pauseRequest.startsOn },
        })
      ).status(),
    ).toBe(400);

    const conditionalPause = {
      ...pauseRequest,
      simulatedDay: pauseRequest.endsOn,
      restoreWhenFilesPresent: [
        { season: 1, episode: 6 },
        { season: 1, episode: 5 },
      ],
    };
    const [conditionWeb, conditionMcp] = await Promise.all([
      page.request.post(pauseUrl, {
        headers: pauseHeaders,
        data: conditionalPause,
      }),
      mcp("tools/call", pauseTool(conditionalPause), 584),
    ]);
    expect(conditionWeb.status()).toBe(200);
    const condition = await conditionWeb.json();
    expect(condition).toEqual({ ...paused, phase: "waiting-for-files" });
    expect(conditionMcp.result.structuredContent).toEqual(condition);
    expect(
      (
        await mcp(
          "tools/call",
          pauseTool({
            ...conditionalPause,
            restoreWhenFilesPresent: [{ season: 1, episode: 111 }],
          }),
          585,
        )
      ).result.structuredContent,
    ).toEqual({ state: "unknown-episode" });

    const qualityPause = {
      ...conditionalPause,
      restoreAtProfileCutoff: true,
      restoreWhenFilesPresent: [{ season: 1, episode: 9 }],
    };
    const [qualityWeb, qualityMcp] = await Promise.all([
      page.request.post(pauseUrl, {
        headers: pauseHeaders,
        data: qualityPause,
      }),
      mcp("tools/call", pauseTool(qualityPause), 586),
    ]);
    expect(qualityWeb.status()).toBe(200);
    const cutoffResult = await qualityWeb.json();
    expect(cutoffResult).toEqual({ ...paused, phase: "waiting-for-quality" });
    expect(qualityMcp.result.structuredContent).toEqual(cutoffResult);
    const unverifiedQuality = {
      ...qualityPause,
      source: "sonarr-main",
      title: "Latitude Zéro",
      year: 2022,
      restoreWhenFilesPresent: [{ season: 1, episode: 1 }],
    };
    const [unknownQualityWeb, unknownQualityMcp] = await Promise.all([
      page.request.post(pauseUrl, {
        headers: pauseHeaders,
        data: unverifiedQuality,
      }),
      mcp("tools/call", pauseTool(unverifiedQuality), 587),
    ]);
    expect(unknownQualityWeb.status()).toBe(200);
    expect(await unknownQualityWeb.json()).toEqual({
      state: "unknown-quality",
    });
    expect(unknownQualityMcp.result.structuredContent).toEqual({
      state: "unknown-quality",
    });

    await page.getByRole("button", { name: "Films", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Films Radarr de démonstration" }),
    ).toBeVisible();
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    await worksSummary.click();
    await expect(
      page.getByText("Œuvres confirmées dans les sources lues : 5"),
    ).toBeVisible();
    await expect(page.getByText("Exemplaires observés : 6")).toBeVisible();
    await expect(
      page.getByText("radarr-main · #31 · Disponible"),
    ).toBeVisible();
    await expect(page.getByText("radarr-west · #71 · Absent")).toBeVisible();
    await worksSummary.click();
    await page.getByText("Ouvrir les films manquants").click();
    const missingList = page.getByRole("table", {
      name: "Films manquants par source",
    });
    await expect(missingList.locator("tbody tr")).toHaveCount(1);
    await expect(missingList).toContainText("Un ciel de papier");
    await expect(missingList).toContainText("Numérique / Physique");
    await expect(missingList).toContainText(
      "Seuil atteint, aucun fichier déclaré",
    );

    await expect(
      missingList.getByRole("columnheader", { name: "Date d’éligibilité" }),
    ).toBeVisible();
    await expect(
      missingList.getByRole("cell", { name: "0", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);

    await page.getByLabel("Inclure les copies non éligibles").check();
    await expect(missingList.locator("tbody tr")).toHaveCount(5);
    for (const reason of [
      "Non surveillé",
      "À venir",
      "Date de disponibilité inconnue",
      "Transfert ou import en cours",
    ]) {
      await expect(missingList).toContainText(reason);
    }
    const qualityOverview = page.getByRole("region", {
      name: "Synthèse qualité des films par instance",
    });
    await expect(qualityOverview).toContainText(
      "radarr-main · Exemplaires dans ce périmètre : 1",
    );
    await expect(qualityOverview).toContainText(
      "Résolution: 0 au seuil · 1 sous le seuil · 0 à vérifier",
    );
    await expect(qualityOverview).toContainText(
      "radarr-west · Aucun exemplaire dans ce périmètre",
    );
    const qualityEvidence = page.getByRole("list", {
      name: "Résolution des fichiers présents par source",
    });
    await expect(qualityEvidence.getByRole("listitem")).toHaveCount(1);
    await expect(qualityEvidence).toContainText(
      "L’Écho des dunes · radarr-main · En dessous de la cible",
    );
    await expect(qualityEvidence).toContainText(
      "Cible : 2160p · Déclarée par Radarr : 1080p",
    );
    await expect(qualityEvidence).toContainText(
      "Profil Radarr : Profil Cinéma (démo) · Coupure native : BluRay ou WEB 1080p",
    );
    await expect(qualityEvidence).toContainText(
      "Améliorations activées par le profil",
    );
    await expect(qualityEvidence).toContainText(
      "Qualité native : seuil atteint",
    );
    await expect(qualityEvidence).toContainText(
      "Formats reconnus : WEB démo (-5 pts), Audio démo (0 pts)",
    );
    await expect(qualityEvidence).toContainText(
      "Score de formats déclaré : -5 · Minimum : -10 (atteint) · Cible : 60 (non atteint)",
    );

    await expect(
      missingList.getByRole("row").filter({ hasText: "L’Écho des dunes" }),
    ).toContainText("radarr-west");
    await page.getByText("Films manquants par œuvre", { exact: true }).click();
    const groupedDunes = page.getByRole("list", {
      name: "L’Écho des dunes",
      exact: true,
    });
    await expect(groupedDunes).toContainText("radarr-main · Fichier présent");
    await expect(groupedDunes).toContainText("radarr-west · À venir");
    const mainCollection = page.getByRole("list", {
      name: "La Côte de papier · radarr-main",
    });
    const westCollection = page.getByRole("list", {
      name: "La Côte de papier · radarr-west",
    });
    await expect(mainCollection).toContainText(
      "L’Écho des dunes · Fichier présent",
    );
    await expect(mainCollection).toContainText(
      "Un ciel de papier · Fichier manquant et éligible",
    );
    await expect(westCollection).toContainText(
      "L’Écho des dunes · Pas encore éligible",
    );
    await expect(westCollection).toContainText(
      "Un ciel de papier · Non observé dans cette source",
    );
    await expect(
      page.getByText(
        "Seuls les membres connus sont affichés. La liste peut être incomplète.",
      ),
    ).toBeVisible();
    const filmFilters = page.getByRole("group", {
      name: "Filtres des manquants",
    });
    const filmGenre = filmFilters.getByRole("combobox", {
      name: "Genre",
      exact: true,
    });
    await filmGenre.selectOption("science-fiction");
    await expect(missingList.locator("tbody tr")).toHaveCount(1);
    await expect(groupedDunes).toHaveCount(0);
    await expect(missingList).toContainText("Drame, Science-fiction");
    await filmGenre.selectOption("");
    await filmFilters
      .getByRole("combobox", { name: "Source", exact: true })
      .selectOption("radarr-west");
    await expect(qualityOverview).not.toContainText("radarr-main");
    await expect(qualityOverview).toContainText("radarr-west");

    await filmFilters
      .getByRole("combobox", { name: "Statut", exact: true })
      .selectOption("unknown");
    await filmFilters
      .getByRole("combobox", { name: "Année du titre", exact: true })
      .selectOption("2026");
    await filmFilters
      .getByRole("combobox", { name: "Surveillance", exact: true })
      .selectOption("true");
    await filmFilters
      .getByRole("combobox", { name: "Trier par date", exact: true })
      .selectOption("date-desc");
    await expect(missingList.locator("tbody tr")).toHaveCount(1);
    await expect(missingList).toContainText("L’Heure du phare");
    await expect(mainCollection).toBeVisible();
    const searchMissing = (args) => ({
      name: "search_demo_missing_media",
      arguments: args,
    });
    const byFilmGenre = await mcp(
      "tools/call",
      searchMissing({ kind: "film", genre: "science-fiction" }),
      508,
    );
    expect(byFilmGenre.result.structuredContent.rows).toEqual([
      expect.objectContaining({
        title: "Un ciel de papier",
        genres: ["drama", "science-fiction"],
      }),
    ]);
    const filteredFilms = await mcp(
      "tools/call",
      searchMissing({
        kind: "film",
        source: "radarr-west",
        state: "unknown",
        year: 2026,
        monitored: true,
        sort: "date-desc",
      }),
      501,
    );
    expect(filteredFilms.result.structuredContent.rows).toEqual([
      expect.objectContaining({
        title: "L’Heure du phare",
        source: "radarr-west",
        state: "unknown",
        date: null,
        daysSinceKnownDate: null,
        dateSources: [],
        reason: "no-date-for-policy",
      }),
    ]);
    const cause = filmFilters.getByRole("combobox", { name: "Cause observée" });
    const age = filmFilters.getByRole("combobox", {
      name: "Jours depuis la date connue",
    });
    await cause.selectOption("no-date-for-policy");
    await expect(missingList.locator("tbody tr")).toHaveCount(1);
    await age.selectOption("0");
    await expect(missingList.locator("tbody tr")).toHaveCount(0);
    const unknownWithAge = await mcp(
      "tools/call",
      searchMissing({
        kind: "film",
        source: "radarr-west",
        reason: "no-date-for-policy",
        minAgeDays: 0,
      }),
      509,
    );
    expect(unknownWithAge.result.structuredContent.rows).toEqual([]);

    await filmFilters
      .getByRole("combobox", { name: "Statut", exact: true })
      .selectOption("in-progress");
    await cause.selectOption("file-in-transfer");
    await age.selectOption("90");
    await expect(missingList.locator("tbody tr")).toHaveCount(1);
    const byCauseAndAge = await mcp(
      "tools/call",
      searchMissing({
        kind: "film",
        source: "radarr-west",
        state: "in-progress",
        year: 2026,
        monitored: true,
        reason: "file-in-transfer",
        minAgeDays: 90,
        sort: "date-desc",
      }),
      510,
    );
    const matched = byCauseAndAge.result.structuredContent.rows;
    expect(matched).toMatchObject([
      {
        title: "Fenêtre sur l’orage",
        reason: "file-in-transfer",
        daysSinceKnownDate: 222,
      },
    ]);
    await expect(missingList.locator("tbody tr")).toContainText(
      matched[0].title,
    );
    await age.selectOption("365");
    await expect(missingList.locator("tbody tr")).toHaveCount(0);
    const invalidAge = await mcp(
      "tools/call",
      searchMissing({ kind: "film", minAgeDays: -1 }),
      511,
    );
    expect(invalidAge.result.isError).toBe(true);
    await page.getByText("Ouvrir les films manquants").click();
    const listMissing = { name: "list_demo_missing_films", arguments: {} };
    const webMissing = await (await page.request.get(missingPath)).json();
    for (const [source, id, eligibleOn, minimum, dateSources, state] of [
      [
        "radarr-main",
        32,
        "2026-12-09",
        "released",
        ["digital", "physical"],
        "eligible",
      ],
      ["radarr-west", 71, "2026-12-11", "released", ["digital"], "upcoming"],
      ["radarr-west", 72, null, "released", [], "unknown"],
      [
        "radarr-west",
        73,
        "2026-05-01",
        "theatrical",
        ["theatrical"],
        "in-progress",
      ],
    ]) {
      expect(
        webMissing.rows.find(
          (row) => row.source === source && row.film.id === id,
        ),
      ).toMatchObject({ eligibleOn, minimum, dateSources, state });
    }
    expect(webMissing.works).toContainEqual({
      tmdbId: 900031,
      unresolved: null,
      copies: [
        {
          source: "radarr-main",
          film: expect.objectContaining({ id: 31, hasFile: true }),
          state: "present",
        },
        {
          source: "radarr-west",
          film: expect.objectContaining({ id: 71, hasFile: false }),
          state: "upcoming",
        },
      ],
    });
    expect(JSON.stringify(webMissing)).not.toContain("private-movie-path");
    expect(JSON.stringify(webMissing)).not.toContain("private-profile-fixture");
    expect(JSON.stringify(webMissing)).not.toContain("qualityIds");
    expect(JSON.stringify(webMissing)).not.toContain("private-format-fixture");
    expect(JSON.stringify(webMissing)).not.toContain(
      "private-profile-only-format",
    );
    expect(JSON.stringify(webMissing)).not.toContain(
      "private-demo-queue-label",
    );
    expect(webMissing.sources).toContainEqual({
      id: "radarr-main",
      status: "available",
      queueObservation: "observed",
      collectionsObservation: "observed",
    });
    expect(webMissing.qualitySummary).toContainEqual({
      source: "radarr-main",
      observations: {
        covered: 1,
        resolution: { reached: 0, below: 1, unknown: 0 },
        nativeQuality: { reached: 1, below: 0, unknown: 0, notAllowed: 0 },
        scoreMinimum: { reached: 1, below: 0, unknown: 0 },
        scoreTarget: { reached: 0, below: 1, unknown: 0 },
      },
    });
    expect(webMissing.quality).toEqual([
      expect.objectContaining({
        source: "radarr-main",
        target: 2160,
        observed: 1080,
        state: "below-target",
        nativeQuality: { id: 7, state: "meets-cutoff" },
        matchedFormats: [
          { id: 21, name: "WEB démo", configuredPoints: -5 },
          { id: 34, name: "Audio démo", configuredPoints: 0 },
        ],
        formatScore: {
          observed: -5,
          meetsMinimum: true,
          meetsTarget: false,
          meetsEffectiveCutoff: false,
        },
        nativeProfile: {
          id: 7,
          name: "Profil Cinéma (démo)",
          cutoff: 1000,
          cutoffName: "BluRay ou WEB 1080p",
          upgradeAllowed: true,
          minFormatScore: -10,
          cutoffFormatScore: 60,
        },
        film: expect.objectContaining({ id: 31, hasFile: true }),
      }),
    ]);
    expect(
      webMissing.rows.some(
        ({ source, film }) => source === "radarr-main" && film.id === 31,
      ),
    ).toBe(false);
    expect(
      (await mcp("tools/call", listMissing, 41)).result.structuredContent,
    ).toEqual(webMissing);
    const moviesResponse = await page.request.get(moviesPath);
    expect(moviesResponse.status()).toBe(200);
    const webMovies = await moviesResponse.json();
    for (const movie of webMovies.movies) {
      const row = page.getByRole("row").filter({ hasText: movie.title });
      await expect(row).toContainText(movie.hasFile ? "Disponible" : "Absent");
    }
    const movieData = await mcp(
      "tools/call",
      { name: "list_library_movies", arguments: {} },
      4,
    );
    expect(movieData.result.structuredContent).toEqual(webMovies);
    const grouped = await mcp(
      "tools/call",
      { name: "list_demo_library_works", arguments: {} },
      7,
    );
    expect(grouped.result.structuredContent).toEqual(webWorks);
    const mixed = await mcp(
      "tools/call",
      { name: "list_demo_library_sources", arguments: {} },
      5,
    );
    expect(mixed.result.structuredContent).toEqual(webLibrary);
    const adminMonitoring = await page.request.get(monitoringPath);
    expect(adminMonitoring.status()).toBe(200);
    expect(adminMonitoring.headers()["cache-control"]).toBe("no-store");
    const monitoringCall = { name: "get_monitoring_summary", arguments: {} };
    const summary = await adminMonitoring.json();
    expect(
      (await mcp("tools/call", monitoringCall, 570)).result.structuredContent,
    ).toEqual(summary);
    expect(summary.sources).toContainEqual({
      id: "sonarr-offline",
      kind: "sonarr",
      status: "unavailable",
    });
    expect(summary.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "sonarr-main",
          episodes: expect.objectContaining({ scope: "observed-only" }),
        }),
        expect.objectContaining({
          id: "radarr-main",
          contents: expect.objectContaining({ monitored: expect.any(Number) }),
        }),
      ]),
    );
    await expect(page.getByText("sonarr-offline")).toHaveCount(0);
    let evidenceRequests = 0;
    page.on("request", (outgoing) => {
      if (outgoing.url() === exactEvidence) evidenceRequests++;
    });
    const openMonitoring = page.getByText("Ouvrir le bilan du suivi", {
      exact: true,
    });
    await openMonitoring.click();
    const monitoringPanel = page.getByRole("region", {
      name: "Bilan du suivi par source",
    });
    const mainMonitoring = monitoringPanel.getByRole("article", {
      name: "sonarr-main",
    });
    await expect(mainMonitoring).toContainText("Épisodes effectivement suivis");
    const { episodes: mainEpisodes } = summary.sources.find(
      ({ id }) => id === "sonarr-main",
    );
    await expect(mainMonitoring.locator("dd").last()).toHaveText(
      String(mainEpisodes.counts.effective),
    );
    const offlineMonitoring = monitoringPanel.getByRole("article", {
      name: "sonarr-offline",
    });
    await expect(offlineMonitoring).toContainText("Source indisponible.");
    await expect(offlineMonitoring.locator("dd")).toHaveCount(0);
    expect(evidenceRequests).toBe(0);
    await mainMonitoring
      .getByText("Vérifier les écarts de suivi", { exact: true })
      .click();
    await expect(mainMonitoring.getByRole("listitem")).toContainText(
      "Après la brume (2021) · #23",
    );
    await expect(mainMonitoring.getByRole("listitem")).toContainText("S01E02");
    await expect(mainMonitoring).toContainText("leur série est désactivée");
    expect(evidenceRequests).toBe(1);
    const evidenceCall = (source) => ({
      name: "get_monitoring_recommendations",
      arguments: { source },
    });
    const mainEvidence = await page.request.get(exactEvidence);
    expect(mainEvidence.status()).toBe(200);
    expect(mainEvidence.headers()["cache-control"]).toBe("no-store");
    const evidence = await mainEvidence.json();
    expect(
      (await mcp("tools/call", evidenceCall("sonarr-main"), 572)).result
        .structuredContent,
    ).toEqual(evidence);
    expect(evidence.rows).toEqual([
      {
        series: {
          id: 23,
          title: "Après la brume",
          year: 2021,
          monitored: false,
        },
        reason: "series-disabled",
        positions: [{ season: 1, episode: 2 }],
      },
    ]);
    expect(
      (await page.request.get(exactEvidence + "&source=sonarr-east")).status(),
    ).toBe(400);

    await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
    await expect(
      page.getByRole("region", { name: "Monitoring summary by source" }),
    ).toContainText("Source unavailable.");
    await page.getByRole("combobox", { name: "Language" }).selectOption("fr");
    await openMonitoring.click();
    await expect(monitoringPanel).toHaveCount(0);

    const firstSearch = await page.request.get(
      searchPath + "?kind=sonarr&limit=1",
    );
    expect(firstSearch.status()).toBe(200);
    const firstPage = await firstSearch.json();
    expect(firstPage.rows).toHaveLength(1);
    expect(firstPage.rows[0].source).toBe("sonarr-east");
    expect(firstPage.nextCursor).toBe("sonarr-east:21");
    const searched = await mcp(
      "tools/call",
      { name: "search_demo_library", arguments: { kind: "sonarr", limit: 1 } },
      6,
    );
    expect(searched.result.structuredContent).toEqual(firstPage);
    const yearSearch = await page.request.get(
      searchPath + "?kind=sonarr&title=archives&year=2023",
    );
    expect(yearSearch.status()).toBe(200);
    expect((await yearSearch.json()).rows).toEqual(firstPage.rows);
    const searchByYear = await mcp(
      "tools/call",
      {
        name: "search_demo_library",
        arguments: { kind: "sonarr", title: "archives", year: 2023 },
      },
      607,
    );
    expect(searchByYear.result.structuredContent).toEqual(
      await yearSearch.json(),
    );
    const listExactSeasons = {
      name: "list_demo_series_seasons",
      arguments: eastSelection,
    };
    expect(
      (await mcp("tools/call", listExactSeasons, 608)).result.structuredContent,
    ).toEqual({ observation: "observed", seasons: [0, 1, 2] });
    expect(await (await page.request.get(exactSeries)).json()).toEqual({
      observation: "observed",
      seasons: [0, 1, 2],
    });
    const previewLatest = { mode: "latest", count: 1, includeSpecials: true };
    const exactPreview =
      exactSeries +
      "&choice=" +
      encodeURIComponent(JSON.stringify(previewLatest));
    const expectLatest = {
      observation: "observed",
      seasons: [0, 1, 2],
      preview: { state: "resolved", numbers: [0, 2] },
    };
    expect(await (await page.request.get(exactPreview)).json()).toEqual(
      expectLatest,
    );
    const previewCall = {
      ...listExactSeasons,
      arguments: { ...eastSelection, choice: previewLatest },
    };
    expect(
      (await mcp("tools/call", previewCall, 610)).result.structuredContent,
    ).toEqual(expectLatest);
    const settingsUrl =
      exactSeries.replace("/series-seasons?", "/series-settings?") +
      "&seriesType=anime&profileId=11&folderId=99";
    expect((await request.get(settingsUrl)).status()).toBe(401);
    const settingsPreview = await (await page.request.get(settingsUrl)).json();
    expect(settingsPreview).toMatchObject({
      source: "sonarr-east",
      observedType: null,
      requestedType: "anime",
      profile: "selected",
      folder: "not-observed",
      catalogue: { source: "sonarr-east" },
    });
    const settingsCall = {
      name: "preview_demo_series_settings",
      arguments: {
        ...eastSelection,
        seriesType: "anime",
        profileId: 11,
        folderId: 99,
      },
    };
    expect(
      (await mcp("tools/call", settingsCall, 641)).result.structuredContent,
    ).toEqual(settingsPreview);
    const reviewUrl =
      settingsUrl.replace("folderId=99", "folderId=31") +
      "&reviewSeasons=%5B2%2C1%5D";
    const reviewCall = {
      ...settingsCall,
      arguments: {
        ...settingsCall.arguments,
        folderId: 31,
        reviewSeasons: [2, 1],
      },
    };
    const combinedReview = await (await page.request.get(reviewUrl)).json();
    expect(combinedReview.review).toEqual({
      observed: { observation: "observed", seasons: [0, 1, 2] },
      seasons: [1, 2],
      state: "consultative",
      missing: [],
      capability: "not-verified",
    });
    expect(
      (await mcp("tools/call", reviewCall, 643)).result.structuredContent,
    ).toEqual(combinedReview);
    const intentReviewUrl =
      reviewUrl + "&future=exclude&monitor=scope&search=later";
    const intentReviewCall = {
      ...reviewCall,
      arguments: {
        ...reviewCall.arguments,
        future: "exclude",
        monitor: "scope",
        search: "later",
      },
    };
    const combinedIntentReview = await (
      await page.request.get(intentReviewUrl)
    ).json();
    expect(combinedIntentReview.review).toMatchObject({
      state: "consultative",
      futurePreview: { intent: "exclude", state: "unverified" },
      intentPreview: {
        monitor: "scope",
        search: "later",
        state: "consultative",
        capability: "not-verified",
      },
    });
    expect(
      (await mcp("tools/call", intentReviewCall, 665)).result.structuredContent,
    ).toEqual(combinedIntentReview);
    const batchReviewCall = {
      name: "preview_demo_series_batch",
      arguments: {
        items: [
          intentReviewCall.arguments,
          {
            ...eastSelection,
            seriesId: 55,
            title: "Identité volontairement absente",
            reviewSeasons: [1],
          },
          {
            ...eastSelection,
            seriesId: 44,
            title: "Latitude Zéro",
            year: 2022,
            reviewSeasons: [999],
            profileId: 11,
          },
        ],
      },
    };
    const batchReviewed = (await mcp("tools/call", batchReviewCall, 667)).result
      .structuredContent;
    expect(batchReviewed).toMatchObject({
      capability: "not-verified",
      rows: [
        { index: 0, state: "reviewed", preview: combinedIntentReview },
        { index: 1, state: "unavailable" },
        {
          index: 2,
          state: "reviewed",
          preview: {
            source: "sonarr-east",
            review: { state: "not-observed", seasons: null },
          },
        },
      ],
    });
    expect(batchReviewed.rows[1]).toEqual({ index: 1, state: "unavailable" });
    const webBatchPath = "/api/v1/demo/library/series-batch-review";
    const webBatchUrl = demo.url + webBatchPath;
    const batchArguments = batchReviewCall.arguments;
    expect(
      (
        await request.post(webBatchUrl, {
          headers: { Origin: demo.url },
          data: batchArguments,
        })
      ).status(),
    ).toBe(401);
    expect((await page.request.get(webBatchUrl)).status()).toBe(404);
    const webBatch = await page.evaluate(
      async ({ path, data }) => {
        const response = await globalThis.fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(data),
        });
        return {
          status: response.status,
          cache: response.headers.get("cache-control"),
          result: await response.json(),
        };
      },
      { path: webBatchPath, data: batchArguments },
    );
    expect(webBatch).toEqual({
      status: 200,
      cache: "no-store",
      result: batchReviewed,
    });
    for (const [headers, data, status] of [
      [{ Origin: "https://example.invalid" }, batchArguments, 403],
      [{}, batchArguments, 403],
      [
        { Origin: demo.url },
        { items: [reviewCall.arguments, intentReviewCall.arguments] },
        400,
      ],
      [
        { Origin: demo.url, "Content-Type": "text/plain" },
        JSON.stringify(batchArguments),
        415,
      ],
      [
        { Origin: demo.url, "Content-Type": "application/json" },
        " ".repeat(24 * 1024 + 1),
        413,
      ],
    ])
      expect(
        (await page.request.post(webBatchUrl, { headers, data })).status(),
      ).toBe(status);
    const batchDuplicate = await mcp(
      "tools/call",
      {
        ...batchReviewCall,
        arguments: {
          items: [reviewCall.arguments, intentReviewCall.arguments],
        },
      },
      668,
    );
    expect(batchDuplicate.result?.structuredContent).toBeUndefined();
    expect(
      batchDuplicate.result?.isError === true ||
        batchDuplicate.error !== undefined,
    ).toBe(true);
    expect((await page.request.get(settingsUrl + "&search=now")).status()).toBe(
      400,
    );
    const badIntentReview = await mcp(
      "tools/call",
      {
        ...settingsCall,
        arguments: { ...settingsCall.arguments, search: "now" },
      },
      666,
    );
    expect(badIntentReview.result?.structuredContent).toBeUndefined();
    expect(
      badIntentReview.result?.isError === true ||
        badIntentReview.error !== undefined,
    ).toBe(true);

    expect(
      (
        await (
          await page.request.get(
            reviewUrl.replace("%5B2%2C1%5D", "%5B2%2C18%5D"),
          )
        ).json()
      ).review,
    ).toMatchObject({ seasons: null, state: "not-observed" });
    expect(
      (
        await page.request.get(reviewUrl.replace("%5B2%2C1%5D", "%5B"))
      ).status(),
    ).toBe(400);
    expect(
      (
        await page.request.get(
          settingsUrl.replace("sonarr-east", "sonarr-main"),
        )
      ).status(),
    ).toBe(404);
    const monitorOnlyUrl = exactPreview + "&monitor=scope&search=none";
    const monitorOnly = {
      ...expectLatest,
      intentPreview: {
        monitor: "scope",
        search: "none",
        state: "consultative",
        capability: "not-verified",
      },
    };
    expect(await (await page.request.get(monitorOnlyUrl)).json()).toEqual(
      monitorOnly,
    );
    expect(
      (
        await mcp(
          "tools/call",
          {
            ...previewCall,
            arguments: {
              ...previewCall.arguments,
              monitor: "scope",
              search: "none",
            },
          },
          651,
        )
      ).result.structuredContent,
    ).toEqual(monitorOnly);
    const noFutureUrl = exactPreview + "&future=exclude";
    const combined = {
      ...expectLatest,
      futurePreview: { intent: "exclude", state: "unverified" },
    };
    expect(await (await page.request.get(noFutureUrl)).json()).toEqual(
      combined,
    );
    expect(
      (
        await mcp(
          "tools/call",
          {
            ...previewCall,
            arguments: { ...previewCall.arguments, future: "exclude" },
          },
          631,
        )
      ).result.structuredContent,
    ).toEqual(combined);
    expect(
      (
        await mcp(
          "tools/call",
          {
            ...previewCall,
            arguments: { ...previewCall.arguments, future: "only" },
          },
          632,
        )
      ).result.structuredContent,
    ).toEqual({
      observation: "observed",
      seasons: [0, 1, 2],
      futurePreview: { intent: "only", state: "conflict" },
    });
    expect(
      (await page.request.get(exactSeries + "&future=verified")).status(),
    ).toBe(400);
    const unknownPreview = {
      ...listExactSeasons,
      arguments: {
        ...eastSelection,
        choice: { mode: "exact", numbers: [1, 18] },
      },
    };
    expect(
      (await mcp("tools/call", unknownPreview, 611)).result.structuredContent
        .preview,
    ).toEqual({ state: "unknown-season", numbers: null });
    const exactEpisodes = exactSeries.replace(
      "/series-seasons?",
      "/series-episodes?",
    );
    expect((await request.get(exactEpisodes)).status()).toBe(401);
    const requestedPositions = [
      { season: 2, episode: 1 },
      { season: 0, episode: 1 },
    ];
    const episodePreviewUrl =
      exactEpisodes +
      "&positions=" +
      encodeURIComponent(JSON.stringify(requestedPositions));
    const episodePreview = await (
      await page.request.get(episodePreviewUrl)
    ).json();
    expect(episodePreview).toMatchObject({
      observation: "observed",
      preview: {
        state: "resolved",
        positions: [...requestedPositions].reverse(),
      },
    });
    expect(episodePreview.observations).toMatchObject({
      seriesMonitored: true,
      episodes: expect.arrayContaining([
        {
          season: 1,
          episode: 5,
          monitored: false,
          effectivelyMonitored: false,
          hasFile: false,
        },
        {
          season: 1,
          episode: 6,
          monitored: true,
          effectivelyMonitored: true,
          hasFile: true,
        },
      ]),
    });
    const searchExactUrl = episodePreviewUrl + "&monitor=scope&search=later";
    const searchedEpisode = await (
      await page.request.get(searchExactUrl)
    ).json();
    expect(searchedEpisode).toEqual({
      ...episodePreview,
      intentPreview: {
        monitor: "scope",
        search: "later",
        state: "consultative",
        capability: "not-verified",
      },
    });
    const intentional = {
      name: "list_demo_series_episodes",
      arguments: {
        ...eastSelection,
        positions: requestedPositions,
        monitor: "scope",
        search: "later",
      },
    };
    expect(
      (await mcp("tools/call", intentional, 652)).result.structuredContent,
    ).toEqual(searchedEpisode);
    const comparisonPositions = [
      { season: 1, episode: 5 },
      { season: 2, episode: 1 },
    ];
    const comparisonUrl =
      exactEpisodes +
      "&monitoringMode=exclusive&positions=" +
      encodeURIComponent(JSON.stringify(comparisonPositions));
    const comparisonCall = {
      name: "list_demo_series_episodes",
      arguments: {
        ...eastSelection,
        positions: comparisonPositions,
        monitoringMode: "exclusive",
      },
    };
    const compared = await (await page.request.get(comparisonUrl)).json();
    expect(compared.monitoringPreview).toEqual({
      mode: "exclusive",
      state: "consultative",
      scope: "observed-only",
      effects: expect.arrayContaining([
        { season: 1, episode: 5, effect: "enable" },
        { season: 1, episode: 6, effect: "disable" },
        { season: 2, episode: 1, effect: "keep" },
      ]),
    });
    expect(
      (await mcp("tools/call", comparisonCall, 660)).result.structuredContent,
    ).toEqual(compared);
    expect(
      (await page.request.get(comparisonUrl + "&search=now")).status(),
    ).toBe(400);
    const mixedComparison = await mcp(
      "tools/call",
      {
        ...comparisonCall,
        arguments: { ...comparisonCall.arguments, search: "now" },
      },
      661,
    );
    expect(mixedComparison.result?.structuredContent).toBeUndefined();
    expect(
      mixedComparison.result?.isError === true ||
        mixedComparison.error !== undefined,
    ).toBe(true);
    const seasonComparisonUrl =
      exactEpisodes + "&monitoringMode=exclusive&monitoringSeasons=%5B1%5D";
    const seasonComparisonCall = {
      name: "list_demo_series_episodes",
      arguments: {
        ...eastSelection,
        monitoringMode: "exclusive",
        monitoringSeasons: [1],
      },
    };
    const bySeason = await (await page.request.get(seasonComparisonUrl)).json();
    expect(bySeason.monitoringPreview).toEqual({
      mode: "exclusive",
      state: "consultative",
      scope: "observed-only",
      seasons: [1],
      effects: expect.arrayContaining([
        { season: 0, episode: 1, effect: "keep" },
        { season: 1, episode: 5, effect: "enable" },
        { season: 2, episode: 1, effect: "disable" },
      ]),
    });
    expect(
      (await mcp("tools/call", seasonComparisonCall, 663)).result
        .structuredContent,
    ).toEqual(bySeason);
    expect(
      (
        await (
          await page.request.get(
            seasonComparisonUrl.replace("%5B1%5D", "%5B1%2C18%5D"),
          )
        ).json()
      ).monitoringPreview,
    ).toMatchObject({ state: "unknown-season", effects: null });
    expect(
      (
        await page.request.get(comparisonUrl + "&monitoringSeasons=%5B1%5D")
      ).status(),
    ).toBe(400);
    const episodeCall = {
      name: "list_demo_series_episodes",
      arguments: { ...eastSelection, positions: requestedPositions },
    };
    expect(
      (await mcp("tools/call", episodeCall, 621)).result.structuredContent,
    ).toEqual(episodePreview);
    expect(
      (
        await mcp(
          "tools/call",
          {
            ...episodeCall,
            arguments: {
              ...eastSelection,
              positions: [...requestedPositions, { season: 2, episode: 9 }],
            },
          },
          622,
        )
      ).result.structuredContent.preview,
    ).toEqual({ state: "unknown-episode", positions: null });
    expect(
      (
        await page.request.get(
          episodePreviewUrl.replace("sonarr-east", "sonarr-main"),
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.get(
          exactSeries.replace("sonarr-east", "sonarr-main"),
        )
      ).status(),
    ).toBe(404);
    const nextSearch = await page.request.get(
      searchPath +
        "?kind=sonarr&limit=1&after=" +
        encodeURIComponent(firstPage.nextCursor),
    );
    const nextPage = await nextSearch.json();
    expect(nextPage.rows[0].source).toBe("sonarr-east");
    expect(nextPage.rows[0].media.id).toBe(44);
    const nextSource = await page.request.get(
      searchPath +
        "?kind=sonarr&limit=1&after=" +
        encodeURIComponent(nextPage.nextCursor),
    );
    const repeatedId = await nextSource.json();
    expect(repeatedId.rows[0].source).toBe("sonarr-main");
    expect(repeatedId.rows[0].media.id).toBe(firstPage.rows[0].media.id);
    for (const suffix of [
      "?kind=sonarr&kind=radarr",
      "?kind=sonarr&source=radarr-main",
      "?kind=sonarr&source=sonarr-main&after=sonarr-east%3A21",
      "?kind=sonarr&limit=101",
    ]) {
      expect((await page.request.get(searchPath + suffix)).status()).toBe(400);
    }
    const offline = await page.request.get(
      searchPath + "?kind=sonarr&source=sonarr-offline",
    );
    expect(offline.status()).toBe(200);
    expect(await offline.json()).toMatchObject({
      rows: [],
      sources: expect.arrayContaining([
        { id: "sonarr-offline", status: "unavailable" },
      ]),
      nextCursor: null,
    });

    expect((await request.get(path)).status()).toBe(401);
    const cookies = await page.context().cookies();
    expect(cookies.map((cookie) => cookie.name)).toEqual([
      "arrpilot-dev-session",
    ]);
    expect(cookies[0].httpOnly).toBe(true);
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await expect(page).toHaveURL(draftPage);
    await expect(page.getByText("Aucun brouillon.")).toBeVisible();
    const before = await page.request.get(draftApi);
    expect(before.status()).toBe(200);
    expect(before.headers()["cache-control"]).toBe("no-store");
    const { csrf } = await before.json();
    const testPath = draftApi + "/test-connection";
    expect(
      (await request.post(testPath, { data: { kind: "sonarr" } })).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(testPath, {
          headers: { Origin: demo.url },
          data: { kind: "sonarr" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(testPath, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { kind: "sonarr", baseUrl: "https://example.invalid/" },
        })
      ).status(),
    ).toBe(400);
    const testConnection = page.getByRole("button", {
      name: "Tester la connexion de démonstration",
    });
    await page.getByLabel("Nom", { exact: true }).fill("Non enregistré");
    await page
      .getByLabel("Adresse de base")
      .fill("https://unused.example.invalid/");
    await page.getByLabel("Clé API").fill("not-for-fixture");
    const responsePromise = page.waitForResponse(
      (res) => res.url() === testPath && res.request().method() === "POST",
    );
    await testConnection.click();
    const probe = await responsePromise;
    expect(probe.request().postDataJSON()).toEqual({ kind: "sonarr" });
    expect(await probe.json()).toMatchObject({
      state: "reachable",
      version: "4.0.0.1",
      references: {
        profiles: [
          { id: 11, name: "Séries HD" },
          { id: 12, name: "Séries UHD" },
        ],
        folders: [{ id: 31, path: "/demo/series" }],
      },
    });
    await expect(
      page.getByText(
        "Connexion de test Sonarr réussie (version fictive 4.0.0.1).",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Clé API")).toHaveValue("not-for-fixture");
    await expect(page.getByText("Aucun brouillon.")).toBeVisible();
    const quality = page.getByLabel("Profil de qualité de test");
    const root = page.getByLabel("Dossier racine de test");
    const verifyDefaults = page.getByRole("button", {
      name: "Vérifier ces réglages",
    });
    await expect(verifyDefaults).toBeDisabled();
    await quality.selectOption("11");
    await root.selectOption("31");
    await verifyDefaults.click();
    await expect(
      page.getByText(
        "Aperçu : Séries HD · /demo/series. Aucun réglage enregistré.",
      ),
    ).toBeVisible();
    const wrongSelection = await page.request.post(testPath, {
      headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
      data: { kind: "sonarr", profileId: 21, folderId: 31 },
    });
    expect(wrongSelection.status()).toBe(409);
    expect(await wrongSelection.json()).toEqual({
      state: "profile-unavailable",
    });
    await expect(page.getByText("Aucun brouillon.")).toBeVisible();
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await testConnection.click();
    await expect(
      page.getByText(
        "Connexion de test Radarr réussie (version fictive 7.0.0.1).",
      ),
    ).toBeVisible();
    await expect(
      quality.getByRole("option", { name: "Séries HD" }),
    ).toHaveCount(0);
    await quality.selectOption("21");
    await root.selectOption("42");
    await verifyDefaults.click();
    await expect(
      page.getByText(
        "Aperçu : Films HD · /demo/films-famille. Aucun réglage enregistré.",
      ),
    ).toBeVisible();
    const rejected = await page.request.post(draftApi, {
      headers: { Origin: demo.url },
      data: { kind: "sonarr", name: "Sans jeton" },
    });
    expect(rejected.status()).toBe(403);
    const wrongOrigin = await page.request.post(draftApi, {
      headers: { Origin: "https://example.invalid", "X-ArrPilot-Csrf": csrf },
      data: { kind: "sonarr", name: "Autre origine" },
    });
    expect(wrongOrigin.status()).toBe(403);

    const draftName = "Films de recette";
    const fixtureKey = "fixture-draft-key";
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await page.getByLabel("Nom", { exact: true }).fill(draftName);
    await page
      .getByLabel("Adresse de base")
      .fill("https://radarr.example.invalid/arr/");
    await page.getByLabel("Clé API").fill(fixtureKey);
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    await expect(
      page.getByText("Brouillon enregistré.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Clé API")).toHaveValue("");
    await page.reload();
    await expect(
      page.locator("#draft-rows").getByRole("listitem"),
    ).toContainText(
      "Films de recette · Radarr · Brouillon · https://radarr.example.invalid/arr/ · Clé enregistrée",
    );
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
    ).toBeLessThanOrEqual(await page.evaluate(() => globalThis.innerWidth));
    const after = await page.request.get(draftApi);
    const draftPayload = await after.json();
    expect(draftPayload.items).toHaveLength(1);
    expect(draftPayload.items[0]).toMatchObject({
      kind: "radarr",
      name: draftName,
      state: "draft",
      hasApiKey: true,
    });
    expect(JSON.stringify(draftPayload)).not.toContain(fixtureKey);
    expect(Object.keys(draftPayload.items[0]).sort()).toEqual([
      "baseUrl",
      "hasApiKey",
      "id",
      "kind",
      "name",
      "state",
    ]);
    const draftId = draftPayload.items[0].id;
    const readiness = page.getByRole("button", {
      name: "Vérifier la préparation : " + draftName,
    });
    await readiness.click();
    await expect(
      page.getByText(
        "Aucun réglage de démonstration enregistré. Choisis un profil et un dossier.",
      ),
    ).toBeVisible();
    const incompatible = await page.request.post(testPath, {
      headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
      data: { kind: "sonarr", draftId, profileId: 11, folderId: 31 },
    });
    expect(incompatible.status()).toBe(409);
    expect(await incompatible.json()).toStrictEqual({
      state: "draft-unavailable",
    });

    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await testConnection.click();
    await expect(
      page.getByText(
        "Connexion de test Radarr réussie (version fictive 7.0.0.1).",
      ),
    ).toBeVisible();
    await quality.selectOption("21");
    await root.selectOption("42");
    const saveDefaults = page.getByRole("button", {
      name: "Enregistrer les réglages de démonstration",
    });
    await expect(saveDefaults).toBeDisabled();
    await page.getByLabel("Brouillon de destination").selectOption(draftId);
    await saveDefaults.click();
    await expect(
      page.getByText("Réglages de démonstration enregistrés sur le brouillon."),
    ).toBeVisible();
    const unavailable = await page.request.post(testPath, {
      headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
      data: { kind: "radarr", draftId, profileId: 11, folderId: 42 },
    });
    expect(unavailable.status()).toBe(409);
    expect(await unavailable.json()).toStrictEqual({
      state: "profile-unavailable",
    });
    await page.reload();
    await expect(
      page.locator("#draft-rows").getByRole("listitem"),
    ).toContainText(
      "Films de recette · Radarr · Brouillon · https://radarr.example.invalid/arr/ · Clé enregistrée · Réglages de démo : Films HD · /demo/films-famille",
    );
    await readiness.click();
    await expect(
      page.getByText(
        "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
      ),
    ).toBeVisible();
    await expect(
      page.getByText("L’activation est indisponible dans cette démo.", {
        exact: false,
      }),
    ).toBeVisible();
    const persistedDraft = await (await page.request.get(draftApi)).json();
    expect(persistedDraft.items[0].demoDefaults).toStrictEqual({
      provenance: "local-fixture",
      profile: { id: 21, name: "Films HD" },
      folder: { id: 42, path: "/demo/films-famille" },
    });
    await page.getByRole("link", { name: "Retour à la médiathèque" }).click();
    await expect(page).toHaveURL(demo.url + "/");

    const observer = demo.fixtureObserver;
    observerContext = await browser.newContext();
    const observerPage = await observerContext.newPage();
    await observerPage.goto(demo.url);
    await observerPage.getByLabel("Adresse e-mail").fill(observer.email);
    await observerPage.getByLabel("Mot de passe").fill(observer.password);
    await observerPage.getByRole("button", { name: "Continuer" }).click();
    await expect(observerPage.getByLabel("Code de vérification")).toBeVisible();
    const observerCode = execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim();
    await observerPage.getByLabel("Code de vérification").fill(observerCode);
    await observerPage.getByRole("button", { name: "Continuer" }).click();
    await expect(observerPage).toHaveURL(demo.url + "/");
    await expect(
      observerPage.getByText("Les Archives de l’Est", { exact: true }),
    ).toBeVisible();
    const observed = observerPage.request;
    expect((await observed.get(draftPage)).status()).toBe(403);
    expect((await observed.get(draftApi)).status()).toBe(403);
    expect(
      (
        await observed.post(testPath, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { kind: "radarr" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await observed.post(draftApi, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { kind: "radarr", name: "Observateur refusé" },
        })
      ).status(),
    ).toBe(403);
    const restrictedLibrary = await (await observed.get(libraryPath)).json();
    expect(restrictedLibrary.sources.map(({ id }) => id)).toEqual([
      "sonarr-east",
    ]);
    const restrictedWorks = await (await observed.get(worksPath)).json();
    expect(restrictedWorks.unresolved).toEqual([]);
    expect(restrictedWorks.works).toHaveLength(2);
    expect(
      restrictedWorks.works.flatMap(({ copies }) =>
        copies.map(({ source }) => source),
      ),
    ).toEqual(["sonarr-east", "sonarr-east"]);
    for (const hidden of [
      "sonarr-main",
      "sonarr-offline",
      "radarr-main",
      "Les Jardins du Nord",
    ]) {
      expect(
        JSON.stringify({ restrictedLibrary, restrictedWorks }),
      ).not.toContain(hidden);
    }
    await expect(observerPage.getByText("sonarr-offline")).toHaveCount(0);
    const observerHealth = await (await observed.get(healthPath)).json();
    expect(observerHealth.refreshToken).toBeNull();
    expect(observerHealth.sources[0]).toMatchObject({
      state: "available",
      diagnostic: "indexer-degraded",
      itemCount: 2,
    });
    expect(JSON.stringify(observerHealth)).not.toContain(
      "private-fixture-diagnostic",
    );
    expect(observerHealth.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
    await observerPage
      .getByRole("button", { name: "Instances", exact: true })
      .click();
    await expect(
      observerPage.getByRole("group", { name: "sonarr-east" }),
    ).toBeVisible();
    await expect(
      observerPage.getByText(
        "Indexeur en panne. La médiathèque reste accessible.",
      ),
    ).toBeVisible();
    await expect(
      observerPage.getByRole("group", { name: "sonarr-offline" }),
    ).toHaveCount(0);
    await expect(
      observerPage.getByRole("button", {
        name: "Rafraîchir les sources de démonstration",
      }),
    ).toHaveCount(0);
    const listHealth = { name: "list_demo_source_health", arguments: {} };
    expect(
      (await mcp("tools/call", listHealth, 31, observer.mcpToken)).result
        .structuredContent,
    ).toEqual({ sources: observerHealth.sources });
    expect((await observed.get(path)).status()).toBe(404);
    expect((await observed.get(moviesPath)).status()).toBe(404);

    await observerPage
      .getByRole("button", { name: "Séries", exact: true })
      .click();
    await observerPage.getByText("Ouvrir les épisodes manquants").click();
    const episodesList = observerPage.getByRole("table", {
      name: "Épisodes manquants par source",
    });
    await expect(episodesList.locator("tbody tr")).toHaveCount(2);
    await expect(episodesList).toContainText("Les Archives de l’Est · S01E01");
    await expect(
      episodesList.getByRole("columnheader", { name: "Date de diffusion" }),
    ).toBeVisible();
    await expect(
      episodesList.getByRole("cell", { name: "10", exact: true }),
    ).toBeVisible();
    await expect(episodesList).toContainText("Diffusion");
    const eligibleEpisodes = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", state: "eligible" }),
      507,
      observer.mcpToken,
    );
    expect(eligibleEpisodes.result.structuredContent.rows).toContainEqual(
      expect.objectContaining({
        mediaId: 21,
        episode: 1,
        date: "2026-11-29",
        daysSinceKnownDate: 10,
        dateSources: ["broadcast"],
        reason: "eligible-date-reached",
      }),
    );

    await observerPage.getByLabel("Inclure les copies non éligibles").check();
    await expect(episodesList.locator("tbody tr")).toHaveCount(9);
    for (const reason of [
      "Épisode spécial",
      "Non surveillé",
      "À venir",
      "Date de diffusion inconnue",
      "Transfert ou import en cours",
    ])
      await expect(episodesList).toContainText(reason);
    const seasons = observerPage.getByRole("list", {
      name: "Complétude par saison et par source",
    });
    await expect(seasons.getByRole("listitem")).toHaveCount(3);
    await expect(seasons).toContainText("2 / 6 diffusés connus avec fichier");
    await expect(seasons).toContainText(
      "2 / 5 surveillés et diffusés connus avec fichier",
    );
    await expect(seasons).toContainText("À venir : 1 · Date inconnue : 1");
    await expect(seasons).toContainText(
      "Épisodes manquants entre deux fichiers : 7",
    );
    await expect(seasons).toContainText("Aucun épisode diffusé connu");
    await expect(seasons).not.toContainText("sonarr-main");
    const seriesLifecycle = observerPage.getByRole("list", {
      name: "Statut des séries par source",
    });
    await expect(
      seriesLifecycle.getByText("En cours de diffusion"),
    ).toBeVisible();
    await expect(seriesLifecycle).toContainText(
      "Latitude Zéro · sonarr-east · Terminée, épisodes manquants observés",
    );
    await expect(seriesLifecycle).not.toContainText("sonarr-main");
    const listEpisodes = { name: "list_demo_missing_episodes", arguments: {} };
    const observerEpisodes = await (await observed.get(episodesPath)).json();
    expect(observerEpisodes.comparisons).toEqual([]);
    expect(observerEpisodes.sources.map(({ id }) => id)).toEqual([
      "sonarr-east",
    ]);
    expect(
      (await mcp("tools/call", listEpisodes, 44, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(observerEpisodes);
    const seasonSort = observerPage.getByRole("combobox", {
      name: "Trier les saisons par complétude",
    });
    const readSeasons = async (args) =>
      (
        await mcp(
          "tools/call",
          { name: "list_demo_season_completeness", arguments: args },
          560,
          observer.mcpToken,
        )
      ).result;
    const seasonItems = seasons.getByRole("listitem");
    await seasonSort.selectOption("least-complete");
    await expect(seasonItems.nth(0)).toContainText(
      "0 / 1 diffusés connus avec fichier",
    );
    await expect(seasonItems.nth(1)).toContainText(
      "2 / 6 diffusés connus avec fichier",
    );
    await expect(seasonItems.nth(2)).toContainText(
      "Aucun épisode diffusé connu",
    );
    const least = (await readSeasons({ sort: "least-complete" }))
      .structuredContent;
    expect(least.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
    expect(least.seasons.map(({ present, aired }) => [present, aired])).toEqual(
      [
        [0, 1],
        [2, 6],
        [0, 0],
      ],
    );
    await seasonSort.selectOption("most-complete");
    await expect(seasonItems.nth(0)).toContainText(
      "2 / 6 diffusés connus avec fichier",
    );
    await expect(seasonItems.nth(2)).toContainText(
      "Aucun épisode diffusé connu",
    );
    expect(
      (await readSeasons({ sort: "most-complete" })).structuredContent.seasons,
    ).toEqual([least.seasons[1], least.seasons[0], least.seasons[2]]);
    expect(
      (await readSeasons({ source: "sonarr-east", seriesId: 21, season: 2 }))
        .structuredContent.seasons,
    ).toEqual([least.seasons[2]]);
    expect(
      (await readSeasons({ source: "sonarr-main", sort: "most-complete" }))
        .structuredContent,
    ).toEqual({ asOf: observerEpisodes.asOf, sources: [], seasons: [] });
    expect((await readSeasons({ season: 1 })).isError).toBe(true);
    await seasonSort.selectOption("observed");
    expect(observerEpisodes.seriesStates).toEqual([
      expect.objectContaining({
        source: "sonarr-east",
        lifecycle: "continuing",
        endedWithKnownGaps: false,
      }),
      expect.objectContaining({
        source: "sonarr-east",
        lifecycle: "ended",
        endedWithKnownGaps: true,
      }),
    ]);
    const episodeFilters = observerPage.getByRole("group", {
      name: "Filtres des manquants",
    });
    const episodeGenre = episodeFilters.getByRole("combobox", {
      name: "Genre",
      exact: true,
    });
    await episodeGenre.selectOption("comedy");
    await expect(episodesList.locator("tbody tr")).toHaveCount(1);
    await expect(episodesList).toContainText("Comédie");
    const byEpisodeGenre = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", genre: "comedy" }),
      509,
      observer.mcpToken,
    );
    expect(byEpisodeGenre.result.structuredContent.rows).toEqual([
      expect.objectContaining({
        title: "Latitude Zéro",
        genres: ["comedy"],
        source: "sonarr-east",
      }),
    ]);
    const hiddenGenre = await mcp(
      "tools/call",
      searchMissing({ kind: "film", genre: "western" }),
      510,
      observer.mcpToken,
    );
    expect(hiddenGenre.result.structuredContent.rows).toEqual([]);
    await episodeGenre.selectOption("");

    await episodeFilters
      .getByRole("combobox", { name: "Surveillance", exact: true })
      .selectOption("false");
    await expect(episodesList.locator("tbody tr")).toHaveCount(2);
    const filteredEpisodes = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", monitored: false }),
      502,
      observer.mcpToken,
    );
    expect(
      filteredEpisodes.result.structuredContent.rows.map(
        ({ mediaId, episode }) => [mediaId, episode],
      ),
    ).toEqual([
      [21, 5],
      [44, 1],
    ]);
    const hiddenMissing = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", source: "sonarr-main" }),
      503,
      observer.mcpToken,
    );
    const unknownMissing = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", source: "unknown" }),
      504,
      observer.mcpToken,
    );
    expect(hiddenMissing.result).toEqual(unknownMissing.result);
    expect(hiddenMissing.result.structuredContent).toEqual({
      asOf: "2026-12-09",
      sources: [],
      rows: [],
    });
    const invalidMissing = await mcp(
      "tools/call",
      searchMissing({ kind: "episode", year: 9999 }),
      505,
      observer.mcpToken,
    );
    expect(invalidMissing.result).not.toHaveProperty("structuredContent");
    const adminEpisodes = await (await page.request.get(episodesPath)).json();
    const latitudeComparison = {
      source: "sonarr-east",
      seriesId: 44,
      season: 1,
      episode: 1,
      tvdbId: 900021,
      peers: [{ source: "sonarr-main", seriesId: 21, observation: "present" }],
    };
    expect(adminEpisodes.comparisons).toContainEqual(latitudeComparison);
    expect(
      (await mcp("tools/call", listEpisodes, 620)).result.structuredContent,
    ).toEqual(adminEpisodes);
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByText("Ouvrir les épisodes manquants").click();
    await page.getByLabel("Inclure les copies non éligibles").check();
    await page
      .getByText("Comparer les épisodes entre instances", { exact: true })
      .click();
    await expect(
      page.getByRole("list", {
        name: "Comparer les épisodes entre instances",
        exact: true,
      }),
    ).toContainText("sonarr-main · Fichier présent");

    const webEpisodeFilters = page.getByRole("group", {
      name: "Filtres des manquants",
    });
    const episodeSource = webEpisodeFilters.getByRole("combobox", {
      name: "Source",
      exact: true,
    });
    const episodeSeries = webEpisodeFilters.getByRole("combobox", {
      name: "Série",
      exact: true,
    });
    const episodeSeason = webEpisodeFilters.getByRole("combobox", {
      name: "Saison",
      exact: true,
    });
    const episodeTable = page.getByRole("table", {
      name: "Épisodes manquants par source",
    });
    await expect(episodeSeries).toBeDisabled();
    await expect(episodeSeason).toBeDisabled();
    await episodeSource.selectOption("sonarr-east");
    await expect(
      episodeSeries.getByRole("option", {
        name: "Les Archives de l’Est · #21",
      }),
    ).toHaveCount(1);
    await episodeSeries.selectOption("21");
    await episodeSeason.selectOption("2");
    await expect(episodeTable.locator("tbody tr")).toHaveCount(1);
    await expect(episodeTable).toContainText("Les Archives de l’Est · S02E01");
    await expect(
      page.getByText("Comparer les épisodes entre instances", { exact: true }),
    ).toHaveCount(0);
    const scopedEpisode = {
      kind: "episode",
      source: "sonarr-east",
      seriesId: 21,
      season: 2,
    };
    const filteredSeason = await mcp(
      "tools/call",
      searchMissing(scopedEpisode),
      621,
    );
    expect(filteredSeason.result.structuredContent.rows).toMatchObject([
      {
        source: "sonarr-east",
        mediaId: 21,
        season: 2,
        episode: 1,
        title: "Les Archives de l’Est",
      },
    ]);
    await episodeSeries.selectOption("44");
    await expect(episodeSeason).toHaveValue("");
    await episodeSeries.selectOption("21");
    await episodeSeason.selectOption("0");
    await expect(episodeTable).toContainText("Les Archives de l’Est · S00E01");
    await episodeSource.selectOption("sonarr-main");
    await expect(episodeSeries).toHaveValue("");
    await expect(episodeSeason).toHaveValue("");
    await expect(
      episodeSeries.getByRole("option", { name: "Latitude Zéro · #21" }),
    ).toHaveCount(1);
    await expect(
      episodeSeries.getByRole("option", {
        name: "Les Archives de l’Est · #21",
      }),
    ).toHaveCount(0);
    await episodeSeries.selectOption("21");
    await expect(
      page.getByText("Aucune copie dans cette sélection.", { exact: true }),
    ).toBeVisible();
    const reusedId = await mcp(
      "tools/call",
      searchMissing({ ...scopedEpisode, source: "sonarr-main" }),
      622,
    );
    expect(reusedId.result.structuredContent.rows).toEqual([]);

    const hiddenScoped = await mcp(
      "tools/call",
      searchMissing({ ...scopedEpisode, source: "sonarr-main" }),
      623,
      observer.mcpToken,
    );
    const unknownScoped = await mcp(
      "tools/call",
      searchMissing({ ...scopedEpisode, source: "unknown" }),
      624,
      observer.mcpToken,
    );
    expect(hiddenScoped.result).toEqual(unknownScoped.result);
    for (const [index, invalid] of [
      { kind: "episode", seriesId: 21 },
      { kind: "episode", season: 0 },
      { kind: "film", source: "radarr-main", seriesId: 31 },
      { kind: "film", source: "radarr-main", season: 1 },
    ].entries()) {
      const response = await mcp(
        "tools/call",
        searchMissing(invalid),
        625 + index,
      );
      expect(response.result?.structuredContent).toBeUndefined();
      expect(
        response.result?.isError === true || response.error !== undefined,
      ).toBe(true);
    }

    expect(adminEpisodes.sources).toContainEqual({
      id: "sonarr-offline",
      status: "unavailable",
    });
    expect(
      adminEpisodes.rows.some(({ source }) => source === "sonarr-offline"),
    ).toBe(false);
    expect(adminEpisodes.seasons.map(({ source }) => source)).toEqual(
      expect.arrayContaining(["sonarr-east", "sonarr-main"]),
    );
    expect(adminEpisodes.seasons.map(({ source }) => source)).not.toContain(
      "sonarr-offline",
    );
    expect(adminEpisodes.seriesStates).toContainEqual(
      expect.objectContaining({
        source: "sonarr-main",
        lifecycle: "unknown",
        endedWithKnownGaps: false,
      }),
    );
    expect(
      adminEpisodes.seriesStates.some(
        ({ source }) => source === "sonarr-offline",
      ),
    ).toBe(false);
    expect(adminEpisodes.rows).toContainEqual(
      expect.objectContaining({ source: "sonarr-main", state: "unmonitored" }),
    );
    const listWorks = { name: "list_demo_library_works", arguments: {} };
    const observerWorks = await mcp(
      "tools/call",
      listWorks,
      8,
      observer.mcpToken,
    );
    expect(observerWorks.result.structuredContent).toEqual(restrictedWorks);
    const observerLegacy = await mcp(
      "tools/call",
      { name: "list_library_series", arguments: {} },
      9,
      observer.mcpToken,
    );
    expect(observerLegacy.result.isError).toBe(true);
    const hiddenSource = await observed.get(
      searchPath + "?kind=sonarr&source=sonarr-offline",
    );
    const unknownSource = await observed.get(
      searchPath + "?kind=sonarr&source=unknown",
    );
    expect(hiddenSource.status()).toBe(400);
    expect(await hiddenSource.text()).toBe(await unknownSource.text());
    expect(unknownSource.status()).toBe(400);
    const hiddenMcp = await mcp(
      "tools/call",
      {
        name: "search_demo_library",
        arguments: { kind: "sonarr", source: "sonarr-offline" },
      },
      10,
      observer.mcpToken,
    );
    const unknownMcp = await mcp(
      "tools/call",
      {
        name: "search_demo_library",
        arguments: { kind: "sonarr", source: "unknown" },
      },
      11,
      observer.mcpToken,
    );
    expect(hiddenMcp.result).toEqual(unknownMcp.result);
    expect(hiddenMcp.result.isError).toBe(true);

    await page.goto(draftPage);
    const accessPath = demo.url + "/api/v1/demo/observer-access";
    const accessPayload = await (await page.request.get(draftApi)).json();
    const accessHeaders = {
      Origin: demo.url,
      "X-ArrPilot-Csrf": accessPayload.csrf,
    };
    const grantEast = { sourceId: "sonarr-east", expected: true, allow: false };
    expect((await observed.get(accessPath)).status()).toBe(403);
    expect(
      (
        await observed.post(accessPath, {
          headers: accessHeaders,
          data: grantEast,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(accessPath, {
          headers: { Origin: demo.url },
          data: grantEast,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(accessPath, {
          headers: accessHeaders,
          data: { ...grantEast, sourceId: "sonarr-main" },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await page.request.post(accessPath, {
          headers: accessHeaders,
          data: { ...grantEast, role: "administrator" },
        })
      ).status(),
    ).toBe(400);
    const updateAccess = async (label, allow) => {
      const verb = allow ? "Accorder" : "Retirer";
      await page
        .getByRole("button", { name: verb + " l’accès : " + label })
        .click();
      await page
        .getByRole("button", {
          name: "Confirmer : " + verb.toLowerCase() + " l’accès à " + label,
        })
        .click();
      await expect(
        page.getByRole("button", {
          name: (allow ? "Retirer" : "Accorder") + " l’accès : " + label,
        }),
      ).toBeVisible();
    };
    await page
      .getByRole("button", { name: "Retirer l’accès : Sonarr Est" })
      .click();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    expect(
      (await (await observed.get(libraryPath)).json()).sources.map(
        ({ id }) => id,
      ),
    ).toEqual(["sonarr-east"]);
    await updateAccess("Radarr principal", true);
    expect((await observed.get(exactSeries)).status()).toBe(200);
    await observerPage.goto(demo.url);
    await observerPage
      .getByRole("button", {
        name: /^Voir les saisons de Les Archives de l’Est/,
      })
      .click();
    await observerPage.getByRole("button", { name: "Réglages Sonarr" }).click();
    const observerSettings = observerPage.getByRole("form", {
      name: "Prévisualiser les réglages Sonarr",
    });
    await observerSettings
      .getByRole("checkbox", { name: "Récapituler la demande" })
      .check();
    await observerSettings
      .getByRole("button", { name: "Prévisualiser", exact: true })
      .click();
    await observerSettings.getByRole("button", { name: queueLabel }).click();
    const observerBatch = observerPage.getByRole("region", {
      name: "Aperçu groupé des séries",
    });
    const showObserverBatch = observerBatch.getByRole("button", {
      name: "Prévisualiser le lot",
    });
    await showObserverBatch.click();
    await expect(observerBatch.getByRole("listitem")).toContainText(
      "Les Archives de l’Est",
    );
    await observerPage
      .getByText("Ouvrir le bilan du suivi", { exact: true })
      .click();
    const observerMonitoring = observerPage.getByRole("region", {
      name: "Bilan du suivi par source",
    });
    const eastMonitoring = observerMonitoring.getByRole("article", {
      name: "sonarr-east",
    });
    await expect(eastMonitoring).toBeVisible();
    const eastEvidenceUrl = evidencePath + "?source=sonarr-east";
    await eastMonitoring
      .getByText("Vérifier les écarts de suivi", { exact: true })
      .click();
    const eastDisabled = eastMonitoring
      .getByRole("listitem")
      .filter({ hasText: "Latitude Zéro" });
    await expect(eastDisabled).toContainText("Latitude Zéro (2022) · #44");
    await expect(eastDisabled).toContainText("S01E01");
    const eastAiring = eastMonitoring.getByRole("region", {
      name: "Épisodes sans fichier et non suivis, à date de diffusion passée",
    });
    await expect(eastAiring.getByRole("listitem")).toContainText(
      "Les Archives de l’Est (2023) · #21",
    );
    await expect(eastAiring.getByRole("listitem")).toContainText(
      "S01E05 · 2026-12-08",
    );
    const eastEvidence = await (await observed.get(eastEvidenceUrl)).json();
    expect(eastEvidence.airedMissing).toMatchObject({
      asOf: "2026-12-09",
      rows: [
        {
          series: { id: 21 },
          positions: [{ season: 1, episode: 5, airedOn: "2026-12-08" }],
        },
      ],
    });
    expect(
      (
        await mcp(
          "tools/call",
          evidenceCall("sonarr-east"),
          574,
          observer.mcpToken,
        )
      ).result.structuredContent,
    ).toEqual(eastEvidence);
    await updateAccess("Sonarr Est", false);
    const revokedActivation = await observed.post(
      libraryPath + "/series-activation-preview",
      {
        headers: pauseHeaders,
        data: {
          source: "sonarr-east",
          seriesId: 44,
          title: "Latitude Zéro",
          year: 2022,
          expectedMonitored: false,
          activatesOn: "2026-12-12",
          simulatedDay: "2026-12-12",
        },
      },
    );
    expect(await revokedActivation.json()).toEqual({ state: "unavailable" });

    const revokedPause = await observed.post(pauseUrl, {
      headers: pauseHeaders,
      data: pauseRequest,
    });
    expect(await revokedPause.json()).toEqual({ state: "unavailable" });
    expect(
      (await mcp("tools/call", pauseTool(), 583, observer.mcpToken)).result
        .structuredContent,
    ).toEqual({ state: "unavailable" });

    expect((await observed.get(eastEvidenceUrl)).status()).toBe(404);
    expect(
      (
        await mcp(
          "tools/call",
          evidenceCall("sonarr-east"),
          573,
          observer.mcpToken,
        )
      ).result.isError,
    ).toBe(true);

    let releaseRefresh;
    const waitForRefresh = new Promise((resolve) => {
      releaseRefresh = resolve;
    });
    await observerPage.route(monitoringPath, async (route) => {
      await waitForRefresh;
      await route.continue();
    });
    try {
      await observerMonitoring
        .getByRole("button", { name: "Actualiser le bilan" })
        .click();
      await expect(observerMonitoring.getByRole("status")).toHaveText(
        "Chargement du bilan…",
      );
      await expect(eastMonitoring).toHaveCount(0);
    } finally {
      releaseRefresh();
    }
    await expect(
      observerMonitoring.getByRole("article", { name: "radarr-main" }),
    ).toBeVisible();
    await expect(eastMonitoring).toHaveCount(0);
    await observerPage.unroute(monitoringPath);
    const restrictedMonitoring = await observed.get(monitoringPath);
    expect(restrictedMonitoring.status()).toBe(200);
    const restrictedSummary = await restrictedMonitoring.json();
    expect(restrictedSummary.sources.map(({ id }) => id)).toEqual([
      "radarr-main",
    ]);
    expect(
      (await mcp("tools/call", monitoringCall, 571, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(restrictedSummary);
    await showObserverBatch.click();
    await expect(observerBatch.getByRole("listitem")).toContainText(
      "Récapitulatif indisponible.",
    );
    await expect(observerBatch.getByRole("listitem")).not.toContainText(
      "Les Archives de l’Est",
    );
    await expect(observerBatch.getByRole("listitem")).not.toContainText(
      "sonarr-east",
    );
    expect((await observed.get(exactSeries)).status()).toBe(404);
    expect((await observed.get(exactPreview)).status()).toBe(404);
    expect((await observed.get(noFutureUrl)).status()).toBe(404);
    expect(
      (await mcp("tools/call", batchReviewCall, 669, observer.mcpToken)).result
        .structuredContent,
    ).toEqual({
      capability: "not-verified",
      rows: [
        { index: 0, state: "unavailable" },
        { index: 1, state: "unavailable" },
        { index: 2, state: "unavailable" },
      ],
    });
    const hiddenBatchWeb = await observed.post(webBatchUrl, {
      headers: { Origin: demo.url },
      data: batchArguments,
    });
    expect(hiddenBatchWeb.status()).toBe(200);
    expect(await hiddenBatchWeb.json()).toEqual({
      capability: "not-verified",
      rows: [
        { index: 0, state: "unavailable" },
        { index: 1, state: "unavailable" },
        { index: 2, state: "unavailable" },
      ],
    });
    expect((await observed.get(intentReviewUrl)).status()).toBe(404);
    expect((await observed.get(reviewUrl)).status()).toBe(404);
    expect(
      (await mcp("tools/call", reviewCall, 644, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect((await observed.get(settingsUrl)).status()).toBe(404);
    expect((await observed.get(searchExactUrl)).status()).toBe(404);
    expect(
      (await mcp("tools/call", intentional, 653, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect(
      (await mcp("tools/call", settingsCall, 642, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect((await observed.get(seasonComparisonUrl)).status()).toBe(404);
    expect((await observed.get(comparisonUrl)).status()).toBe(404);
    expect(
      (await mcp("tools/call", comparisonCall, 662, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect((await observed.get(episodePreviewUrl)).status()).toBe(404);
    expect(
      (await mcp("tools/call", episodeCall, 623, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect(
      (await mcp("tools/call", previewCall, 612, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    expect(
      (await mcp("tools/call", listExactSeasons, 609, observer.mcpToken)).result
        .isError,
    ).toBe(true);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Accorder l’accès : Sonarr Est" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Retirer l’accès : Radarr principal" }),
    ).toBeVisible();
    await observerPage.reload();
    await expect(
      observerPage.getByText("Les Archives de l’Est", { exact: true }),
    ).toHaveCount(0);
    const observerMissing = await (await observed.get(missingPath)).json();
    expect(observerMissing.qualityComparisons).toEqual([]);
    expect(observerMissing.qualitySummary.map(({ source }) => source)).toEqual([
      "radarr-main",
    ]);
    expect(observerMissing.quality.map(({ source }) => source)).toEqual([
      "radarr-main",
    ]);
    expect(observerMissing.collections.map(({ source }) => source)).toEqual([
      "radarr-main",
    ]);
    expect(observerMissing.collections[0]).toMatchObject({
      id: "collection-9",
      members: expect.arrayContaining([
        { movieId: 32, title: "Un ciel de papier", state: "eligible" },
        { movieId: null, title: "L’Heure du phare", state: "unobserved" },
      ]),
    });
    expect(JSON.stringify(observerMissing)).not.toContain(
      "private-collection-path",
    );
    expect(observerMissing.works.some(({ tmdbId }) => tmdbId === 900031)).toBe(
      false,
    );
    expect(
      observerMissing.works
        .flatMap(({ copies }) => copies)
        .every(({ source }) => source === "radarr-main"),
    ).toBe(true);
    expect(observerMissing.sources.map(({ id }) => id)).toEqual([
      "radarr-main",
    ]);
    expect(
      observerMissing.rows.every(({ source }) => source === "radarr-main"),
    ).toBe(true);
    expect(
      (await mcp("tools/call", listMissing, 42, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(observerMissing);
    const noEpisodes = await (await observed.get(episodesPath)).json();
    expect(noEpisodes).toMatchObject({ sources: [], rows: [] });
    expect(
      (await mcp("tools/call", listEpisodes, 45, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(noEpisodes);
    const onlyFilms = await (await observed.get(worksPath)).json();
    expect(onlyFilms.sources.map(({ id }) => id)).toEqual(["radarr-main"]);
    expect(
      (await mcp("tools/call", listWorks, 20, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(onlyFilms);
    expect(
      (
        await page.request.post(accessPath, {
          headers: accessHeaders,
          data: grantEast,
        })
      ).status(),
    ).toBe(409);
    await updateAccess("Sonarr Est", true);
    await observerPage.reload();
    await expect(
      observerPage.getByText("Les Archives de l’Est", { exact: true }),
    ).toBeVisible();
    const restored = await (await observed.get(worksPath)).json();
    expect(restored.sources.map(({ id }) => id).sort()).toEqual([
      "radarr-main",
      "sonarr-east",
    ]);
    expect(
      (await mcp("tools/call", listWorks, 21, observer.mcpToken)).result
        .structuredContent,
    ).toEqual(restored);
    await updateAccess("Radarr principal", false);
    await updateAccess("Sonarr Est", false);
    const emptyWorks = await observed.get(worksPath);
    expect(emptyWorks.status()).toBe(200);
    expect(await emptyWorks.json()).toEqual({
      works: [],
      unresolved: [],
      sources: [],
    });
    expect(await (await observed.get(libraryPath)).json()).toEqual({
      sources: [],
    });
    const afterRevocation = await mcp(
      "tools/call",
      listWorks,
      12,
      observer.mcpToken,
    );
    expect((await (await observed.get(healthPath)).json()).sources).toEqual([]);
    expect(
      (await mcp("tools/call", listHealth, 35, observer.mcpToken)).result
        .structuredContent,
    ).toEqual({ sources: [] });
    expect(afterRevocation.result.structuredContent).toEqual({
      works: [],
      unresolved: [],
      sources: [],
    });
    expect((await observed.get(path)).status()).toBe(404);
    const disabled = once(child, "message");
    child.send("disable-fixture-observer");
    expect(await disabled).toEqual(["fixture-observer-disabled"]);
    expect((await observed.get(worksPath)).status()).toBe(401);
    const denied = await mcp("tools/call", listWorks, 13, observer.mcpToken);
    expect(denied.result.isError).toBe(true);
    expect(denied.result.structuredContent).toBeUndefined();
    expect((await page.request.get(worksPath)).status()).toBe(200);
    const healthBefore = await (await page.request.get(healthPath)).json();
    expect(
      healthBefore.sources.find(({ id }) => id === "radarr-main"),
    ).toMatchObject({
      state: "available",
      diagnostic: "unobserved",
    });
    expect(JSON.stringify(healthBefore)).not.toContain(
      "private-fixture-diagnostic",
    );
    expect(
      healthBefore.sources.find(({ id }) => id === "sonarr-offline"),
    ).toMatchObject({
      state: "unavailable",
      itemCount: null,
    });
    expect(
      (await mcp("tools/call", listHealth, 32)).result.structuredContent,
    ).toEqual({ sources: healthBefore.sources });
    expect(
      (
        await page.request.post(healthPath, {
          headers: { Origin: demo.url },
          data: {},
        })
      ).status(),
    ).toBe(403);
    await page.goto(demo.url);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const recovering = page.getByRole("group", { name: "sonarr-offline" });
    await expect(
      page
        .getByRole("group", { name: "radarr-main" })
        .getByText("Diagnostic des composants indisponible."),
    ).toBeVisible();
    await expect(
      recovering.getByText("Inaccessible", { exact: true }),
    ).toBeVisible();
    await expect(recovering.getByText("Médiathèque vide")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Rafraîchir les sources de démonstration" })
      .click();
    await expect(
      recovering.getByText("Accessible", { exact: true }),
    ).toBeVisible();
    await expect(recovering.getByText("Médiathèque vide")).toBeVisible();
    const healthAfter = await (await page.request.get(healthPath)).json();
    const recovered = healthAfter.sources.find(
      ({ id }) => id === "sonarr-offline",
    );
    expect(recovered).toMatchObject({ state: "available", itemCount: 0 });
    expect(
      recovered.checkedAt >
        healthBefore.sources.find(({ id }) => id === "sonarr-offline")
          .checkedAt,
    ).toBe(true);
    await expect(recovering.locator("time").first()).toHaveAttribute(
      "datetime",
      recovered.checkedAt,
    );
    expect(
      (await mcp("tools/call", listHealth, 33)).result.structuredContent,
    ).toEqual({ sources: healthAfter.sources });
    expect(recovered.changes.map(({ from, to }) => [from, to])).toEqual([
      ["unavailable", "available"],
      [null, "unavailable"],
    ]);
    await recovering.getByText("Dernières observations et transitions").click();
    await expect(
      recovering.getByText("Inaccessible → Accessible"),
    ).toBeVisible();
    const emptyPeerCatalogue = await (
      await page.request.get(episodesPath)
    ).json();
    expect(emptyPeerCatalogue.comparisons).toContainEqual({
      ...latitudeComparison,
      peers: [
        { source: "sonarr-main", seriesId: 21, observation: "unobserved" },
      ],
    });
    const unavailableCollections = await (
      await page.request.get(missingPath)
    ).json();
    expect(unavailableCollections.sources).toEqual([
      {
        id: "radarr-main",
        status: "available",
        queueObservation: "observed",
        collectionsObservation: "unavailable",
      },
      {
        id: "radarr-west",
        status: "available",
        queueObservation: "observed",
        collectionsObservation: "observed",
      },
    ]);
    expect(unavailableCollections.rows).toEqual(webMissing.rows);
    expect(unavailableCollections.quality).toEqual([
      expect.objectContaining({
        source: "radarr-main",
        observed: 1080,
        nativeProfile: null,
        nativeQuality: { id: 7, state: "unknown" },
        matchedFormats: [],
        formatScore: {
          observed: 0,
          meetsMinimum: null,
          meetsTarget: null,
          meetsEffectiveCutoff: null,
        },
      }),
    ]);

    expect(
      unavailableCollections.collections.map(({ source }) => source),
    ).toEqual(["radarr-west"]);
    expect(
      (await mcp("tools/call", listMissing, 610)).result.structuredContent,
    ).toEqual(unavailableCollections);
    expect(
      (
        await mcp(
          "tools/call",
          searchMissing({ kind: "film", source: "radarr-main" }),
          611,
        )
      ).result.structuredContent.sources,
    ).toEqual([unavailableCollections.sources[0]]);
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    await expect(
      page.getByText("Profil Radarr non vérifié", { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByText("Profil Ouest (démo)", { exact: false }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Collections indisponibles :" }),
    ).toHaveText("Collections indisponibles : radarr-main");
    await expect(
      page.getByRole("list", { name: "La Côte de papier · radarr-west" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    await recovering.getByText("Dernières observations et transitions").click();
    const simulate = page.getByRole("button", {
      name: "Simuler la panne de démonstration",
    });
    await simulate.click();
    await expect(
      recovering.getByText("Accessible → Inaccessible"),
    ).toBeVisible();
    const withFailure = await (await page.request.get(healthPath)).json();
    await simulate.click();
    await expect(simulate).toBeEnabled();
    const duplicate = await (await page.request.get(healthPath)).json();
    const episodeFailure = await (await page.request.get(episodesPath)).json();
    expect(episodeFailure.comparisons).toContainEqual({
      ...latitudeComparison,
      peers: [
        { source: "sonarr-main", seriesId: 21, observation: "unavailable" },
      ],
    });

    expect(episodeFailure.sources).toContainEqual({
      id: "sonarr-main",
      status: "available",
      queueObservation: "observed",
    });
    expect(episodeFailure.seriesStates).toContainEqual(
      expect.objectContaining({
        source: "sonarr-main",
        series: expect.objectContaining({ id: 23 }),
        episodesObservation: "unavailable",
        endedWithKnownGaps: false,
      }),
    );
    expect(
      episodeFailure.rows.some(
        ({ source, series }) => source === "sonarr-main" && series.id === 23,
      ),
    ).toBe(false);
    expect(
      episodeFailure.seasons.some(
        ({ source, series }) => source === "sonarr-main" && series.id === 23,
      ),
    ).toBe(false);
    expect(
      episodeFailure.rows.some(({ source }) => source === "sonarr-east"),
    ).toBe(true);
    expect(
      (await mcp("tools/call", listEpisodes, 46)).result.structuredContent,
    ).toEqual(episodeFailure);
    expect(episodeFailure.seriesStates).toContainEqual(
      expect.objectContaining({
        source: "sonarr-main",
        series: expect.objectContaining({ id: 22 }),
        episodesObservation: "empty",
      }),
    );
    expect(episodeFailure.seriesStates).toContainEqual(
      expect.objectContaining({
        source: "sonarr-east",
        series: expect.objectContaining({ id: 21 }),
        episodesObservation: "observed",
      }),
    );
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByText("Ouvrir les épisodes manquants").click();
    const statusesAfterFailure = page.getByRole("list", {
      name: "Statut des séries par source",
    });
    await expect(
      statusesAfterFailure.getByText("Liste d’épisodes indisponible", {
        exact: false,
      }),
    ).toHaveCount(2);
    await expect(statusesAfterFailure).toContainText("Liste d’épisodes vide");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "File de transfert indisponible :" }),
    ).toContainText("sonarr-east");
    expect(episodeFailure.sources).toContainEqual({
      id: "sonarr-east",
      status: "available",
      queueObservation: "unavailable",
    });
    expect(episodeFailure.rows).toContainEqual(
      expect.objectContaining({
        source: "sonarr-east",
        season: 1,
        episode: 1,
        state: "transfer-unknown",
        inProgress: false,
      }),
    );
    expect(
      episodeFailure.rows.some(
        ({ source, state }) => source === "sonarr-east" && state === "eligible",
      ),
    ).toBe(false);
    const partialMissing = await (await page.request.get(missingPath)).json();
    expect(partialMissing.sources).toContainEqual({
      id: "radarr-main",
      status: "available",
      queueObservation: "unavailable",
      collectionsObservation: "empty",
    });
    expect(partialMissing.rows).toContainEqual(
      expect.objectContaining({
        film: expect.objectContaining({ id: 32 }),
        state: "transfer-unknown",
      }),
    );
    expect(partialMissing.qualitySummary).toContainEqual({
      source: "radarr-west",
      observations: null,
    });
    expect(partialMissing.qualitySummary).toContainEqual(
      expect.objectContaining({
        source: "radarr-main",
        observations: expect.objectContaining({
          covered: 1,
          resolution: { reached: 0, below: 0, unknown: 1 },
        }),
      }),
    );
    expect(partialMissing.quality).toEqual([
      expect.objectContaining({
        source: "radarr-main",
        target: 2160,
        observed: null,
        state: "unknown",
        matchedFormats: null,
        formatScore: {
          observed: null,
          meetsMinimum: null,
          meetsTarget: null,
          meetsEffectiveCutoff: null,
        },
        film: expect.objectContaining({ id: 31, hasFile: true }),
      }),
    ]);
    expect(
      partialMissing.rows.some(
        ({ source, film }) => source === "radarr-main" && film.id === 31,
      ),
    ).toBe(false);
    // A successful collection response without members is not a failure.
    expect(partialMissing.collections).toEqual([]);
    expect(partialMissing.works.some(({ tmdbId }) => tmdbId === 900031)).toBe(
      false,
    );

    expect(partialMissing.sources).toContainEqual({
      id: "radarr-west",
      status: "unavailable",
    });
    expect(
      partialMissing.rows.every(({ source }) => source !== "radarr-west"),
    ).toBe(true);
    expect(
      (await mcp("tools/call", listMissing, 43)).result.structuredContent,
    ).toEqual(partialMissing);
    const filteredOffline = await mcp(
      "tools/call",
      searchMissing({ kind: "film", source: "radarr-west" }),
      506,
    );
    expect(filteredOffline.result.structuredContent).toEqual({
      asOf: partialMissing.asOf,
      sources: [{ id: "radarr-west", status: "unavailable" }],
      rows: [],
    });
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Aucun membre de collection signalé :" }),
    ).toHaveText("Aucun membre de collection signalé : radarr-main");
    await expect(
      page.getByText("Collections indisponibles :", { exact: false }),
    ).toHaveCount(0);
    const monitored = ({ sources }) =>
      sources.find(({ id }) => id === "sonarr-offline");
    expect(monitored(duplicate).changes).toHaveLength(3);
    expect(monitored(duplicate).changes).toEqual(
      monitored(withFailure).changes,
    );
    expect(
      (await mcp("tools/call", listHealth, 34)).result.structuredContent,
    ).toEqual({ sources: duplicate.sources });
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});

test("terminal demo exposes observer credentials only on explicit opt-in", async ({
  page,
  request,
}) => {
  async function withDemo(args, run) {
    const child = spawn(process.execPath, [script, ...args], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    const reader = createInterface({ input: child.stdout });
    const lines = reader[Symbol.asyncIterator]();
    try {
      const ready = await lines.next();
      expect(ready.done).toBe(false);
      const demo = JSON.parse(ready.value);
      expect(demo.url).toMatch(/^http:\/\/127\.0\.0\.1:[0-9]+$/u);
      expect(demo.mcpUrl).toBe(demo.url + "/mcp");
      await run(demo);
    } finally {
      reader.close();
      if (child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, "exit");
        child.kill("SIGTERM");
        expect((await stopped)[0]).toBe(0);
      }
    }
  }
  await withDemo([], async (demo) => {
    expect(Object.keys(demo).sort()).toEqual([
      "email",
      "fixtureMcpToken",
      "mcpUrl",
      "password",
      "url",
    ]);
  });
  await withDemo(["--observer"], async (demo) => {
    const observer = demo.fixtureObserver;
    expect(
      Boolean(observer?.password && observer.mcpToken !== demo.fixtureMcpToken),
    ).toBe(true);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(observer.email);
    await page.getByLabel("Mot de passe").fill(observer.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    const totp = page.getByLabel("Code de vérification");
    await expect(totp).toBeVisible();
    await totp.fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByText("Les Archives de l’Est", { exact: true }),
    ).toBeVisible();
    const web = await page.request.get(demo.url + "/api/v1/demo/library/works");
    expect(web.status()).toBe(200);
    const library = await web.json();
    expect(library.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
    const mcp = await request.post(demo.mcpUrl, {
      headers: {
        Accept: accept,
        Authorization: "Bearer " + observer.mcpToken,
        "MCP-Protocol-Version": version,
      },
      data: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_demo_library_works", arguments: {} },
      },
    });
    expect(mcp.status()).toBe(200);
    const body = await mcp.text();
    const contentType = mcp.headers()["content-type"];
    const payload = contentType?.startsWith("text/event-stream")
      ? body
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : body;
    expect(JSON.parse(payload).result.structuredContent).toEqual(library);

    const activationUrl =
      demo.url + "/api/v1/demo/library/series-activation-preview";
    const activationArgs = {
      source: "sonarr-east",
      seriesId: 44,
      title: "Latitude Zéro",
      year: 2022,
      expectedMonitored: false,
      activatesOn: "2026-12-12",
      simulatedDay: "2026-12-12",
    };
    const post = (args, origin = demo.url) =>
      page.request.post(activationUrl, {
        headers: { Origin: origin },
        data: args,
      });
    const mcpActivation = async (args, token = observer.mcpToken) =>
      (
        await readCandidateTool(
          request,
          { ...demo, fixtureMcpToken: token },
          args,
          "preview_demo_series_activation",
        )
      ).structuredContent;
    expect(
      (
        await request.post(activationUrl, {
          headers: { Origin: demo.url },
          data: activationArgs,
        })
      ).status(),
    ).toBe(401);
    expect((await post(activationArgs, "http://localhost:331")).status()).toBe(
      403,
    );
    expect(
      (await post({ ...activationArgs, expectedMonitored: true })).status(),
    ).toBe(400);
    expect(
      (await post({ ...activationArgs, endsOn: "2026-12-13" })).status(),
    ).toBe(400);

    await page
      .getByRole("button", {
        name: /Voir les saisons de Latitude Zéro.*sonarr-east/,
      })
      .click();
    await page
      .getByText("Simuler une activation du suivi", { exact: true })
      .click();
    const activationForm = page.getByRole("form", {
      name: "Simuler une activation du suivi",
    });
    const activate = activationForm.getByRole("button", {
      name: "Voir la simulation",
    });
    const simulationStatus = activationForm.getByRole("status");
    expect(await activate.isDisabled()).toBe(true);
    await activationForm
      .getByLabel("Jour d’activation")
      .fill(activationArgs.activatesOn);
    const chosenDay = activationForm.getByLabel("Jour simulé");
    await chosenDay.fill("2026-12-11");
    await activate.click();
    await expect(simulationStatus).toContainText("Avant l’activation simulée.");
    await expect(simulationStatus).toContainText("Suivi simulé : Non suivie");
    await chosenDay.fill(activationArgs.simulatedDay);
    await expect(simulationStatus).toHaveCount(0);
    await activate.click();
    await expect(simulationStatus).toContainText("Suivi observé : Non suivie");
    await expect(simulationStatus).toContainText("Suivi simulé : Suivie");

    const http = await post(activationArgs);
    expect(http.status()).toBe(200);
    expect(http.headers()["cache-control"]).toBe("no-store");
    const result = await http.json();
    expect(result).toEqual({
      state: "preview",
      phase: "activated",
      observedMonitored: false,
      simulatedMonitored: true,
    });
    expect(await mcpActivation(activationArgs)).toEqual(result);
    const otherCopy = {
      ...activationArgs,
      source: "sonarr-main",
      seriesId: 21,
    };
    expect(await (await post(otherCopy)).json()).toEqual({
      state: "unavailable",
    });
    expect(await mcpActivation(otherCopy)).toEqual({ state: "unavailable" });
    expect(await mcpActivation(otherCopy, demo.fixtureMcpToken)).toEqual({
      state: "conflict",
    });
  });
});

async function readCandidateTool(
  request,
  demo,
  args,
  tool = "list_demo_film_candidates",
) {
  const response = await request.post(demo.mcpUrl, {
    headers: {
      Accept: accept,
      Authorization: "Bearer " + demo.fixtureMcpToken,
      "MCP-Protocol-Version": version,
    },
    data: {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: tool, arguments: args },
    },
  });
  expect(response.status()).toBe(200);
  const body = await response.text();
  const contentType = response.headers()["content-type"];
  const payload = contentType?.startsWith("text/event-stream")
    ? body
        .split("\n")
        .find((line) => line.startsWith("data: "))
        ?.slice(6)
    : body;
  return JSON.parse(payload).result;
}

test("compares present copies without borrowing scores across Radarr sources", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--compare-copies"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    const totp = page.getByLabel("Code de vérification");
    await totp.fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    const comparison = page.getByRole("region", {
      name: "Comparer les copies du même film",
    });
    await expect(
      comparison.getByRole("heading", {
        name: "Les Balises du soir (TMDB 900078)",
      }),
    ).toBeVisible();
    const main = comparison
      .getByRole("listitem")
      .filter({ hasText: "radarr-main" });
    const west = comparison
      .getByRole("listitem")
      .filter({ hasText: "radarr-west" });
    await expect(main).toContainText("Déclarée par Radarr : 1080p");
    await expect(main).toContainText("Score de formats déclaré : -5");
    await expect(west).toContainText("Déclarée par Radarr : 2160p");
    await expect(west).toContainText("Score de formats déclaré : 99");
    await expect(main).toContainText(
      "Codec vidéo déclaré : x264 · Plage dynamique : non vérifié",
    );
    await expect(main).toContainText("Pistes audio non vérifiées");
    await expect(main).toContainText("Aucun sous-titre renseigné par Radarr");
    await expect(west).toContainText(
      "Sous-titres déclarés : eng · subrip · forcé, langue non vérifiée · hdmv_pgs_subtitle · malentendants",
    );
    await expect(west).toContainText(
      "Codec vidéo déclaré : x265 · Plage dynamique : HDR10",
    );
    await expect(west).toContainText(
      "Pistes audio déclarées : DTS-HD MA (5.1 canaux · fra), AAC (canaux non vérifiés · langue non vérifiée)",
    );
    const candidates = page.getByRole("region", {
      name: "Comparer avec des candidats fictifs",
    });
    const mainCandidates = candidates.getByRole("region", {
      name: "Les Balises du soir · radarr-main",
    });
    const westCandidates = candidates.getByRole("region", {
      name: "Les Balises du soir · radarr-west",
    });
    await expect(candidates.getByRole("status")).toContainText(
      "Observation complète",
    );
    await expect(mainCandidates).toContainText(
      "Fichier présent : Déclarée par Radarr : 1080p",
    );
    const rejected = mainCandidates
      .getByRole("listitem")
      .filter({ hasText: "rejeté dans la simulation" });
    const filter = candidates.getByLabel("Filtrer les candidats");
    await expect(filter).toHaveValue("compatible");
    await expect(candidates).toContainText(
      "Compatibles : 1 · Rejetés : 1 · Indéterminés : 1",
    );
    await expect(rejected).toHaveCount(0);
    await expect(westCandidates).toHaveCount(0);
    await filter.selectOption("rejected");
    await expect(rejected).toContainText("Résolution annoncée : 2160p");
    await expect(mainCandidates).toContainText(
      "Taille déclarée du fichier : 4 Gio",
    );
    await expect(rejected).toContainText(
      "Taille annoncée : 8 Gio · Écart avec le fichier : +4 Gio",
    );
    await expect(rejected).toContainText(
      "Score de formats inférieur au minimum",
    );
    await expect(
      mainCandidates.getByText("accepté dans la simulation", { exact: false }),
    ).toHaveCount(0);
    await filter.selectOption("unknown");
    await expect(westCandidates).toContainText("décision non renseignée");
    await expect(westCandidates).toContainText(
      "Taille du fichier non renseignée",
    );
    await expect(westCandidates).toContainText("Taille annoncée : 5 Gio");
    await expect(westCandidates).toContainText(
      "Langues signalées sur les pistes du fichier : fra",
    );
    await expect(westCandidates).toContainText(
      "Langues annoncées par le candidat fictif : fra, eng",
    );
    await expect(westCandidates).toContainText(
      "Codes signalés en commun : fra",
    );
    await expect(westCandidates).not.toContainText("Écart avec le fichier");
    await expect(mainCandidates).toHaveCount(0);
    await filter.selectOption("all");
    await expect(
      mainCandidates
        .getByRole("listitem")
        .filter({ hasText: "accepté dans la simulation" }),
    ).toContainText("Résolution annoncée : 1080p");
    await expect(
      mainCandidates
        .getByRole("listitem")
        .filter({ hasText: "accepté dans la simulation" }),
    ).toContainText("Taille annoncée : 3 Gio · Écart avec le fichier : -1 Gio");
    await expect(westCandidates).toContainText("décision non renseignée");
    const path = demo.url + "/api/v1/demo/library/missing-films";
    const web = await (await page.request.get(path)).json();
    expect(web.quality).toContainEqual(
      expect.objectContaining({
        source: "radarr-west",
        mediaInfo: {
          videoCodec: "x265",
          videoDynamicRangeType: "HDR10",
          audioStreams: [
            { codec: "DTS-HD MA", channels: 5.1, language: "fra" },
            { codec: "AAC", channels: null, language: null },
          ],
          subtitleStreams: [
            {
              language: "eng",
              format: "subrip",
              forced: true,
              hearingImpaired: false,
            },
            {
              language: null,
              format: "hdmv_pgs_subtitle",
              forced: null,
              hearingImpaired: true,
            },
          ],
        },
      }),
    );
    expect(JSON.stringify(web)).not.toContain("private-demo-track-title");
    expect(JSON.stringify(web)).not.toContain("private-demo-subtitle-title");
    expect(web.qualityComparisons).toEqual([
      {
        tmdbId: 900078,
        copies: [
          { source: "radarr-main", filmId: 38 },
          { source: "radarr-west", filmId: 78 },
        ],
      },
    ]);
    expect(web.candidateObservation).toMatchObject({
      status: "complete",
      sources: [
        { id: "radarr-main", status: "observed", count: 2 },
        { id: "radarr-west", status: "observed", count: 1 },
      ],
    });
    expect(web.candidateComparisons).toHaveLength(2);
    expect(web.candidateComparisons[0]).toMatchObject({
      source: "radarr-main",
      filmId: 38,
      provenance: "synthetic-release",
      presentSizeBytes: 4 * 1024 ** 3,
      candidates: [
        {
          resolution: 2160,
          advertisedSizeBytes: 8 * 1024 ** 3,
          sizeDeltaBytes: 4 * 1024 ** 3,
          customFormatScore: -40,
          decision: "rejected",
          reasons: ["minimum-score"],
        },
        {
          resolution: 1080,
          advertisedSizeBytes: 3 * 1024 ** 3,
          sizeDeltaBytes: -(1024 ** 3),
          customFormatScore: 25,
          decision: "approved",
          reasons: [],
        },
      ],
    });
    const mcp = await request.post(demo.mcpUrl, {
      headers: {
        Accept: accept,
        Authorization: "Bearer " + demo.fixtureMcpToken,
        "MCP-Protocol-Version": version,
      },
      data: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_demo_missing_films", arguments: {} },
      },
    });
    expect(mcp.status()).toBe(200);
    const body = await mcp.text();
    const contentType = mcp.headers()["content-type"];
    const payload = contentType?.startsWith("text/event-stream")
      ? body
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : body;
    expect(JSON.parse(payload).result.structuredContent).toEqual(web);
    const [mainGroup, westGroup] = web.candidateComparisons;
    expect(westGroup).toMatchObject({
      presentSizeBytes: null,
      candidates: [
        {
          advertisedSizeBytes: 5 * 1024 ** 3,
          sizeDeltaBytes: null,
          audioLanguages: {
            presentReported: ["fra"],
            candidateAdvertised: ["fra", "eng"],
            sharedReported: ["fra"],
          },
        },
      ],
    });
    const webReleaseUrl = demo.url + "/api/v1/demo/release-page";
    const snapshot = { source: "radarr-main", filmId: 38, pageSize: 1 };
    const getReleasePage = async (input) =>
      (await readCandidateTool(request, demo, input, "read_demo_release_page"))
        .structuredContent;
    const noSession = await request.post(webReleaseUrl, {
      headers: { Origin: demo.url, "Sec-Fetch-Site": "same-origin" },
      data: snapshot,
    });
    expect(noSession.status()).toBe(401);
    await filter.selectOption("all");
    const firstResponse = page.waitForResponse(webReleaseUrl);
    await mainCandidates
      .getByRole("button", { name: "Ouvrir les pages de la session fictive" })
      .click();
    const firstPage = await (await firstResponse).json();
    expect(firstPage).toMatchObject({
      page: 1,
      total: 2,
      hasNext: true,
      candidates: [mainGroup.candidates[0]],
    });
    await expect(
      mainCandidates.getByText("Page 1 · candidate-1", { exact: false }),
    ).toBeVisible();
    const secondResponse = page.waitForResponse(webReleaseUrl);
    await mainCandidates.getByRole("button", { name: "Page suivante" }).click();
    const secondPage = await (await secondResponse).json();
    await expect(
      mainCandidates.getByText("Page 2 · candidate-2", { exact: false }),
    ).toBeVisible();
    expect(secondPage).toEqual(
      await getReleasePage({
        ...snapshot,
        sessionId: firstPage.sessionId,
        page: 2,
      }),
    );
    expect(secondPage.candidates).toEqual([mainGroup.candidates[1]]);
    expect(
      await getReleasePage({
        ...snapshot,
        sessionId: firstPage.sessionId,
        page: 1,
        filmId: 78,
      }),
    ).toEqual({ status: "unavailable" });
    const westPage = await getReleasePage({
      source: "radarr-west",
      filmId: 78,
    });
    expect(westPage).toMatchObject({ status: "available", pageSize: 10 });
    const compatible = (await readCandidateTool(request, demo, {}))
      .structuredContent;
    expect(compatible).toEqual({
      filter: "compatible",
      counts: { compatible: 1, rejected: 1, unknown: 1 },
      groups: [{ ...mainGroup, candidates: [mainGroup.candidates[1]] }],
      observation: web.candidateObservation,
    });
    const rejects = (
      await readCandidateTool(request, demo, { filter: "rejected" })
    ).structuredContent;
    expect(rejects.groups).toEqual([
      { ...mainGroup, candidates: [mainGroup.candidates[0]] },
    ]);
    expect(rejects.counts).toEqual(compatible.counts);
    const westView = (
      await readCandidateTool(request, demo, {
        filter: "all",
        source: "radarr-west",
      })
    ).structuredContent;
    expect(westView.groups).toEqual([westGroup]);
    expect(westView.counts).toEqual({ compatible: 0, rejected: 0, unknown: 1 });
    const invalid = await readCandidateTool(request, demo, {
      filter: "rescore",
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.structuredContent).toBeUndefined();
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    await page
      .getByRole("button", { name: "Simuler la panne de démonstration" })
      .click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(path)).json()).qualityComparisons,
      )
      .toEqual([]);
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    await expect(comparison).toHaveCount(0);
    await expect(mainCandidates).toBeVisible();
    await expect(westCandidates).toHaveCount(0);
    await expect(candidates.getByRole("status")).toContainText(
      "Observation partielle",
    );
    await expect(
      candidates.getByRole("listitem").filter({ hasText: "radarr-west" }),
    ).toContainText("Source indisponible");
    const afterOutage = await (await page.request.get(path)).json();
    expect(afterOutage.candidateObservation).toMatchObject({
      status: "partial",
      sources: [
        { id: "radarr-main", status: "observed", count: 2 },
        { id: "radarr-west", status: "unavailable", count: null },
      ],
    });
    expect(
      afterOutage.candidateComparisons.map(({ source }) => source),
    ).toEqual(["radarr-main"]);
    expect(
      await getReleasePage({
        source: "radarr-west",
        filmId: 78,
        sessionId: westPage.sessionId,
      }),
    ).toEqual({ status: "unavailable" });
    const partial = (await readCandidateTool(request, demo, { filter: "all" }))
      .structuredContent;
    expect(partial.observation).toEqual(afterOutage.candidateObservation);
    expect(partial.counts).toEqual({ compatible: 1, rejected: 1, unknown: 0 });
    expect(partial.groups).toEqual(afterOutage.candidateComparisons);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("expired candidate observations suppress old rows in Web and MCP", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--expired-candidates"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    const panel = page.getByRole("region", {
      name: "Comparer avec des candidats fictifs",
    });
    await expect(panel.getByRole("status")).toContainText(
      "Observation périmée",
    );
    await expect(
      panel.getByText("Résolution annoncée", { exact: false }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Comparer les copies du même film" }),
    ).toBeVisible();
    const web = await (
      await page.request.get(demo.url + "/api/v1/demo/library/missing-films")
    ).json();
    expect(web.candidateComparisons).toEqual([]);
    expect(web.candidateObservation).toEqual({
      status: "expired",
      capturedAt: "2026-12-09T12:00:00.000Z",
      checkedAt: "2026-12-09T12:15:00.000Z",
      sources: [
        { id: "radarr-main", status: "expired", count: null },
        { id: "radarr-west", status: "expired", count: null },
      ],
    });
    const mcp = await request.post(demo.mcpUrl, {
      headers: {
        Accept: accept,
        Authorization: "Bearer " + demo.fixtureMcpToken,
        "MCP-Protocol-Version": version,
      },
      data: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_demo_missing_films", arguments: {} },
      },
    });
    expect(mcp.status()).toBe(200);
    const body = await mcp.text();
    const contentType = mcp.headers()["content-type"];
    const payload = contentType?.startsWith("text/event-stream")
      ? body
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : body;
    expect(JSON.parse(payload).result.structuredContent).toEqual(web);
    expect(payload).not.toContain("candidate-1");
    await expect(panel.getByLabel("Filtrer les candidats")).toHaveCount(0);
    const expiredView = (
      await readCandidateTool(request, demo, { filter: "all" })
    ).structuredContent;
    expect(expiredView).toEqual({
      filter: "all",
      counts: { compatible: 0, rejected: 0, unknown: 0 },
      groups: [],
      observation: web.candidateObservation,
    });
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("demonstrates exact, broader and unconfirmed Sonarr candidate scope without search", async ({
  page,
  request,
}) => {
  // Long sequential Web/MCP candidate and comparison journey; no assertion
  // is skipped or given an extended per-action wait.
  test.setTimeout(90_000);
  const child = spawn(process.execPath, [script, "--episode-candidates"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const path = demo.url + "/api/v1/demo/library/missing-episodes";
    expect((await request.get(path)).status()).toBe(401);
    const episodePageUrl = demo.url + "/api/v1/demo/episode-release-page";
    const episodeTool = "read_demo_episode_release_page";
    const reviewUrl = demo.url + "/api/v1/demo/episode-release-review";
    const reviewTool = "review_demo_episode_release";
    const simulationUrl = demo.url + "/api/v1/demo/episode-release-simulation";
    const receiptUrl = demo.url + "/api/v1/demo/episode-release-receipt";
    const receiptTool = "read_demo_episode_release_receipt";
    const followupUrl = demo.url + "/api/v1/demo/episode-release-followup";
    const followupTool = "read_demo_episode_release_followup";
    const batchUrl = demo.url + "/api/v1/demo/episode-release-batch";
    const batchTool = "review_demo_episode_release_batch";
    const batchPrepare = demo.url + "/api/v1/demo/episode-batch-prepare";
    const batchConfirm = demo.url + "/api/v1/demo/episode-batch-confirm";
    const batchReceipt = demo.url + "/api/v1/demo/episode-batch-receipt";
    const batchReceiptTool = "read_demo_episode_batch_receipt";

    const reviewInput = (target, page, index = 0) => ({
      ...target,
      sessionId: page.sessionId,
      candidateId: page.candidates[index].id,
      reviewRef: page.candidates[index].reviewRef,
    });

    const target = {
      source: "sonarr-main",
      seriesId: 23,
      season: 1,
      episode: 2,
    };
    expect(
      (
        await request.post(episodePageUrl, {
          headers: { Origin: demo.url },
          data: target,
        })
      ).status(),
    ).toBe(401);
    async function readMcp(
      token = demo.fixtureMcpToken,
      name = "list_demo_missing_episodes",
      args = {},
    ) {
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: accept,
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": version,
        },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      const contentType = response.headers()["content-type"];
      const payload = contentType?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      return JSON.parse(payload).result.structuredContent;
    }
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByText("Ouvrir les épisodes manquants").click();
    await page
      .getByRole("checkbox", { name: "Inclure les copies non éligibles" })
      .check();
    const panel = page.getByRole("region", {
      name: "Périmètre des candidats Sonarr fictifs",
    });
    await expect(panel).toBeVisible();
    await expect(
      panel.getByRole("listitem").filter({ hasText: "Épisode unique" }),
    ).toContainText("Correspond à l’épisode visé uniquement");
    await expect(
      panel.getByRole("listitem").filter({ hasText: "Plusieurs épisodes" }),
    ).toContainText("Inclut l’épisode visé et couvre un périmètre plus large");
    const packs = panel
      .getByRole("listitem")
      .filter({ hasText: "Pack de saison" });
    await expect(packs).toHaveCount(2);
    await expect(
      packs.filter({ hasText: "Épisodes déclarés : 1, 2, 3" }),
    ).toContainText("Inclut l’épisode visé");
    await expect(
      packs.filter({ hasText: "Aucun numéro d’épisode renseigné" }),
    ).toContainText("Correspondance avec l’épisode visé non confirmée");
    const web = await (await page.request.get(path)).json();
    expect(web.candidateScopes).toHaveLength(1);
    expect(web.candidateScopes[0]).toMatchObject({
      source: "sonarr-main",
      seriesId: 23,
      season: 1,
      episode: 2,
      provenance: "synthetic-sonarr-release",
      candidates: [
        { kind: "single", match: "exact" },
        { kind: "multi", match: "broader" },
        { kind: "season-pack", match: "broader" },
        { kind: "season-pack", match: "unconfirmed", episodeNumbers: [] },
      ],
    });
    expect(await readMcp()).toEqual(web);
    const limited = await readMcp(demo.fixtureObserver.mcpToken);
    expect(limited.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
    expect(limited.candidateScopes).toEqual([]);
    const compare = panel.getByRole("region", {
      name: "Comparer les résultats fictifs de cet épisode",
    });
    const firstReply = page.waitForResponse(episodePageUrl);
    await compare
      .getByRole("button", { name: "Ouvrir la comparaison de cet épisode" })
      .click();
    const first = await (await firstReply).json();
    expect(first).toMatchObject({
      status: "available",
      tvdbId: 900023,
      filter: "compatible",
      total: 1,
      counts: { compatible: 1, rejected: 1, broader: 2, unconfirmed: 1 },
      candidates: [{ id: "candidate-1", match: "exact", decision: "approved" }],
    });
    await expect(compare.getByRole("listitem")).toHaveCount(1);
    const initialReview = reviewInput(target, first);
    expect(
      (
        await request.post(reviewUrl, {
          headers: { Origin: demo.url },
          data: initialReview,
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(reviewUrl, {
          headers: { Origin: "https://example.invalid" },
          data: initialReview,
        })
      ).status(),
    ).toBe(403);
    const initialRecap = page.waitForResponse(reviewUrl);
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-1" })
      .click();
    const reviewed = await (await initialRecap).json();
    expect(reviewed).toMatchObject({
      status: "review",
      candidateId: "candidate-1",
      scope: "exact-episode",
      effect: "none",
      nativeQueue: "not-checked",
      fixtureQueue: "observed-clear",
      potentialReplacement: false,
    });
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual(reviewed);
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, {
        ...initialReview,
        candidateId: "candidate-2",
      }),
    ).toEqual({ status: "unavailable" });
    const recap = compare.getByRole("region", {
      name: "Récapitulatif du résultat fictif",
    });
    await expect(
      recap.getByText(
        "candidate-1 : compatible dans la simulation pour S01E02 seul.",
      ),
    ).toBeVisible();
    await expect(recap.getByText(/rien n’a été lancé/iu)).toBeVisible();
    await expect(recap.getByText(/aucun transfert observé/iu)).toBeVisible();
    await expect(
      recap.getByText(
        /2026-12-13 au 2026-12-14.*aucun événement pour ce résultat exact/iu,
      ),
    ).toBeVisible();
    async function historyMode(mode) {
      const confirmed = once(child, "message");
      child.send("fixture-episode-review-history-" + mode);
      expect((await confirmed)[0]).toBe(
        "fixture-episode-review-history-changed",
      );
    }
    async function reviewThroughBoth() {
      const pending = page.waitForResponse(reviewUrl);
      await compare
        .getByRole("button", { name: "Vérifier le résultat candidate-1" })
        .click();
      const result = await (await pending).json();
      expect(
        await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
      ).toEqual(result);
      return result;
    }
    for (const [mode, reason, message] of [
      [
        "requested",
        "fixture-history-requested",
        "Cela ne prouve pas qu’un fichier est présent",
      ],
      ["imported", "fixture-history-imported", "Un import est déjà observé"],
      [
        "incomplete",
        "fixture-history-unavailable",
        "indisponible ou incomplet",
      ],
      [
        "unavailable",
        "fixture-history-unavailable",
        "indisponible ou incomplet",
      ],
    ]) {
      await historyMode(mode);
      expect(await reviewThroughBoth()).toEqual({ status: "blocked", reason });
      await expect(recap.getByRole("alert")).toContainText(message);
      await expect(recap.getByRole("checkbox")).toHaveCount(0);
    }
    await historyMode("failed");
    expect(await reviewThroughBoth()).toMatchObject({
      status: "review",
      nativeHistory: "not-checked",
      fixtureHistory: { state: "failed" },
    });
    await expect(recap.getByText(/un échec est observé/iu)).toBeVisible();
    // A history change after review cannot create a fresh fictional receipt.
    await historyMode("requested");
    const refusal = page.waitForResponse(simulationUrl);
    await recap.getByRole("checkbox").check();
    await recap
      .getByRole("button", { name: "Confirmer la simulation" })
      .click();
    const refused = await refusal;
    const refusedId = refused.request().postDataJSON().requestId;
    expect(await refused.json()).toEqual({
      status: "blocked",
      reason: "fixture-history-requested",
    });
    await expect(recap.getByRole("alert")).toContainText(
      "Une demande de transfert existe déjà",
    );
    expect(
      await readMcp(demo.fixtureMcpToken, receiptTool, {
        ...target,
        requestId: refusedId,
      }),
    ).toEqual({
      status: "unavailable",
    });
    await historyMode("normal");
    async function queueMode(mode) {
      const confirmed = once(child, "message");
      child.send("fixture-episode-review-queue-" + mode);
      expect((await confirmed)[0]).toBe("fixture-episode-review-queue-changed");
    }
    await queueMode("active-main");
    const activeReply = page.waitForResponse(reviewUrl);
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-1" })
      .click();
    const active = await (await activeReply).json();
    expect(active).toEqual({
      status: "blocked",
      reason: "fixture-transfer-active",
    });
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual(active);
    await expect(recap.getByRole("alert")).toContainText(
      "un transfert est déjà observé",
    );

    await queueMode("incomplete");
    const partialReply = page.waitForResponse(reviewUrl);
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-1" })
      .click();
    const partial = await (await partialReply).json();
    expect(partial).toEqual({
      status: "blocked",
      reason: "fixture-queue-unavailable",
    });
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual(partial);
    await expect(recap.getByRole("alert")).toContainText(
      "file de recette ne peut pas être vérifiée",
    );

    await queueMode("unavailable");
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual({
      status: "blocked",
      reason: "fixture-queue-unavailable",
    });
    await queueMode("active-east");
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual(reviewed);
    await queueMode("normal");

    // The response is lost after the server created the fictional receipt.
    // The browser looks it up with exactly the original request ID instead
    // of sending a second request with a new ID.
    let firstCommand;
    let concealedReceipt;
    await page.route(
      simulationUrl,
      async (route) => {
        firstCommand = route.request().postDataJSON();
        const completed = await route.fetch();
        concealedReceipt = await completed.json();
        await route.abort();
      },
      { times: 1 },
    );
    const run = recap.getByRole("button", { name: "Confirmer la simulation" });
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-1" })
      .click();
    await expect(run).toBeDisabled();
    await recap
      .getByRole("checkbox", {
        name: "Confirmer uniquement la simulation, sans téléchargement",
      })
      .check();
    await run.click();
    await expect(recap.getByRole("alert")).toContainText("Réponse non reçue");
    expect(concealedReceipt).toMatchObject({
      status: "simulated",
      requestId: firstCommand.requestId,
      candidateId: "candidate-1",
      mode: "fixture-only",
      effect: "none",
    });
    const loadedReceipt = page.waitForResponse(receiptUrl);
    await recap.getByRole("button", { name: "Retrouver le reçu" }).click();
    const restoredReceipt = await (await loadedReceipt).json();
    expect(restoredReceipt).toEqual(concealedReceipt);
    await expect(
      recap.getByText("Reçu fictif, rien n’a été envoyé à Sonarr :", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      recap.getByText(concealedReceipt.receiptId, { exact: true }),
    ).toBeVisible();
    await historyMode("imported");
    const lookupReceipt = { ...target, requestId: firstCommand.requestId };
    expect(
      await readMcp(demo.fixtureMcpToken, receiptTool, lookupReceipt),
    ).toEqual(concealedReceipt);
    expect(
      await readMcp(demo.fixtureObserver.mcpToken, receiptTool, lookupReceipt),
    ).toEqual({ status: "unavailable" });
    expect(
      (
        await request.post(followupUrl, {
          headers: { Origin: demo.url },
          data: lookupReceipt,
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(followupUrl, {
          headers: { Origin: "https://example.invalid" },
          data: lookupReceipt,
        })
      ).status(),
    ).toBe(403);
    const followup = recap.getByRole("region", {
      name: "Suivi du scénario de recette",
    });
    async function readFollowup(mode, milestones, file, timeline = "observed") {
      const confirmed = once(child, "message");
      child.send({
        type: "fixture-episode-followup",
        receiptId: concealedReceipt.receiptId,
        mode,
      });
      expect((await confirmed)[0]).toBe("fixture-episode-followup-changed");
      const reply = page.waitForResponse(followupUrl);
      await followup
        .getByRole("button", { name: "Consulter le suivi de recette" })
        .click();
      const result = await (await reply).json();
      expect(result).toMatchObject({
        ...concealedReceipt,
        status: "followup",
        observation: { timeline, milestones, file },
      });
      expect(
        await readMcp(demo.fixtureMcpToken, followupTool, lookupReceipt),
      ).toEqual(result);
    }
    const observed = [];
    for (const stage of [
      "accepted",
      "queued",
      "transferring",
      "transfer-completed",
      "imported",
    ]) {
      observed.push(stage);
      await readFollowup(stage, observed, "not-observed");
    }
    await expect(
      followup.getByText(
        "Fichier de recette : aucune preuve pour cette tentative.",
      ),
    ).toBeVisible();
    await expect(
      followup.locator("dl > div").filter({ hasText: "Import observé" }),
    ).toContainText("Observé");
    await readFollowup("file", observed, "verified");
    await expect(
      followup.getByText("Fichier de recette : preuve distincte vérifiée."),
    ).toBeVisible();
    await readFollowup("file-only", [], "verified");
    await readFollowup("failed", ["accepted", "failed"], "not-observed");
    await expect(
      followup.locator("dl > div").filter({ hasText: "Échec observé" }),
    ).toContainText("Observé");
    await readFollowup("other-result", [], "not-observed");
    await readFollowup("conflict", [], "unknown", "conflict");
    await expect(followup.getByRole("alert")).toContainText("se contredisent");
    await readFollowup("partial", [], "unknown", "unknown");
    await expect(followup.getByRole("alert")).toContainText(
      "ne peuvent pas être vérifiées",
    );
    await readFollowup("unavailable", [], "unknown", "unknown");
    expect(
      await readMcp(demo.fixtureObserver.mcpToken, followupTool, lookupReceipt),
    ).toEqual({ status: "unavailable" });
    expect(
      await readMcp(demo.fixtureMcpToken, followupTool, {
        ...lookupReceipt,
        episode: 3,
      }),
    ).toEqual({ status: "unavailable" });

    const noDuplicate = await page.request.post(simulationUrl, {
      headers: { Origin: demo.url },
      data: firstCommand,
    });
    expect(await noDuplicate.json()).toEqual(concealedReceipt);
    expect(
      (
        await page.request.post(simulationUrl, {
          headers: { Origin: demo.url },
          data: { ...firstCommand, confirmed: false },
        })
      ).status(),
    ).toBe(400);

    await historyMode("normal");
    const allReply = page.waitForResponse(episodePageUrl);
    await compare.getByRole("button", { name: "Tous les résultats" }).click();
    const all = await (await allReply).json();
    const input = {
      ...target,
      sessionId: all.sessionId,
      filter: "all",
      page: 1,
      pageSize: 2,
    };
    expect(await readMcp(demo.fixtureMcpToken, episodeTool, input)).toEqual(
      all,
    );
    await expect(compare.getByText("Score déclaré : -10")).toBeVisible();
    await expect(
      compare.getByRole("listitem").filter({ hasText: "candidate-2" }),
    ).toContainText("rejeté");
    const rejectedReply = page.waitForResponse(reviewUrl);
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-2" })
      .click();
    const rejected = await (await rejectedReply).json();
    expect(rejected).toEqual({ status: "blocked", reason: "rejected" });
    expect(
      await readMcp(
        demo.fixtureMcpToken,
        reviewTool,
        reviewInput(target, all, 1),
      ),
    ).toEqual(rejected);
    await expect(recap.getByRole("alert")).toContainText("résultat rejeté");
    const pageTwo = page.waitForResponse(episodePageUrl);
    await compare.getByRole("button", { name: "Page suivante" }).click();
    const second = await (await pageTwo).json();
    expect(
      await readMcp(demo.fixtureMcpToken, episodeTool, { ...input, page: 2 }),
    ).toEqual(second);
    await expect(
      compare.getByRole("listitem").filter({ hasText: "candidate-3" }),
    ).toContainText("Pack de saison");
    await expect(
      compare.getByRole("listitem").filter({ hasText: "candidate-4" }),
    ).toContainText("non confirmée");

    const packReply = page.waitForResponse(reviewUrl);
    await compare
      .getByRole("button", { name: "Vérifier le résultat candidate-3" })
      .click();
    const pack = await (await packReply).json();
    expect(pack).toEqual({ status: "blocked", reason: "scope-broader" });
    expect(
      await readMcp(
        demo.fixtureMcpToken,
        reviewTool,
        reviewInput(target, second),
      ),
    ).toEqual(pack);
    await expect(recap.getByRole("alert")).toContainText(
      "plus que l’épisode visé",
    );

    const base = await page.request.get(
      demo.url + "/api/v1/demo/instance-drafts",
    );
    const { csrf } = await base.json();
    async function grant(allow) {
      const response = await page.request.post(
        demo.url + "/api/v1/demo/observer-access",
        {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: target.source, expected: !allow, allow },
        },
      );
      expect(response.status()).toBe(204);
    }
    const observer = demo.fixtureObserver.mcpToken;
    expect(await readMcp(observer, episodeTool, target)).toEqual({
      status: "unavailable",
    });
    await grant(true);
    expect(await readMcp(observer, reviewTool, initialReview)).toEqual({
      status: "unavailable",
    });

    expect(await readMcp(observer, episodeTool, input)).toEqual({
      status: "unavailable",
    });
    const observerPage = await readMcp(observer, episodeTool, target);
    expect(observerPage).toMatchObject({ status: "available", total: 1 });
    await grant(false);
    expect(
      await readMcp(observer, batchTool, {
        choices: [reviewInput(target, observerPage)],
      }),
    ).toMatchObject({
      allReady: false,
      rows: [{ index: 0, status: "unavailable" }],
    });
    expect(
      await readMcp(observer, reviewTool, reviewInput(target, observerPage)),
    ).toEqual({
      status: "unavailable",
    });
    expect(
      await readMcp(observer, episodeTool, {
        ...target,
        sessionId: observerPage.sessionId,
      }),
    ).toEqual({ status: "unavailable" });
    expect(
      await readMcp(demo.fixtureMcpToken, episodeTool, {
        ...input,
        episode: 3,
      }),
    ).toEqual({ status: "unavailable" });
    const expired = once(child, "message");
    child.send("expire-fixture-episode-releases");
    expect((await expired)[0]).toBe("fixture-episode-releases-expired");
    expect(
      await readMcp(demo.fixtureMcpToken, followupTool, lookupReceipt),
    ).toEqual({ status: "unavailable" });
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, initialReview),
    ).toEqual({ status: "expired" });

    expect(await readMcp(demo.fixtureMcpToken, episodeTool, input)).toEqual({
      status: "expired",
    });
    await compare.getByRole("button", { name: "Page précédente" }).click();
    await expect(compare.getByRole("alert")).toContainText("Session expirée");
    const freshReply = page.waitForResponse(episodePageUrl);
    await compare
      .getByRole("button", { name: "Ouvrir la comparaison de cet épisode" })
      .click();
    const fresh = await (await freshReply).json();
    expect(fresh).toMatchObject({ status: "available" });
    expect(fresh.sessionId).not.toBe(all.sessionId);
    const mainPick = reviewInput(target, fresh);
    expect(
      await readMcp(demo.fixtureMcpToken, batchTool, {
        choices: [initialReview],
      }),
    ).toMatchObject({
      allReady: false,
      rows: [{ index: 0, status: "expired" }],
    });
    await compare
      .getByRole("button", {
        name: "Inclure candidate-1 dans la vérification groupée",
      })
      .click();

    await page
      .getByRole("button", {
        name: /^Voir les saisons de Les Archives de l’Est/,
      })
      .click();
    await page
      .getByRole("button", { name: "Choisir des épisodes précis" })
      .click();
    const fileScope = page.getByRole("region", {
      name: "Comparaison du fichier de S01E06",
    });
    const presentReply = page.waitForResponse(episodePageUrl);
    await fileScope
      .getByRole("button", { name: "Comparer le fichier de S01E06" })
      .click();
    const present = await (await presentReply).json();
    const fileTarget = {
      source: "sonarr-east",
      seriesId: 21,
      season: 1,
      episode: 6,
      pageSize: 2,
    };
    expect(present).toMatchObject({
      status: "available",
      tvdbId: 900092,
      existingFile: {
        resolution: 1080,
        sizeBytes: 3 * 1024 ** 3,
        customFormatScore: 25,
        cutoff: "at-or-above",
      },
      candidates: [
        {
          id: "candidate-2",
          differences: { resolutionDelta: 0, sizeDeltaBytes: 0, scoreDelta: 5 },
        },
      ],
    });
    expect(
      await readMcp(demo.fixtureMcpToken, episodeTool, {
        ...fileTarget,
        sessionId: present.sessionId,
      }),
    ).toEqual(present);
    await expect(fileScope.getByText("Seuil du profil atteint")).toBeVisible();
    await expect(fileScope.getByText("Écart de score : +5")).toBeVisible();
    const presentReview = reviewInput(
      { source: "sonarr-east", seriesId: 21, season: 1, episode: 6 },
      present,
    );
    const withFileReply = page.waitForResponse(reviewUrl);
    await fileScope
      .getByRole("button", { name: "Vérifier le résultat candidate-2" })
      .click();
    const presentRecap = await (await withFileReply).json();
    expect(presentRecap).toMatchObject({
      status: "review",
      effect: "none",
      potentialReplacement: true,
    });
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, presentReview),
    ).toEqual(presentRecap);
    await expect(
      fileScope.getByText(/pourrait remplacer le fichier présent/u),
    ).toBeVisible();
    await historyMode("imported");
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, presentReview),
    ).toEqual(presentRecap);
    await historyMode("normal");
    await fileScope
      .getByRole("button", {
        name: "Inclure candidate-2 dans la vérification groupée",
      })
      .click();
    const batch = page.getByRole("region", {
      name: "Vérification groupée des résultats fictifs",
    });
    async function readBatch(choices) {
      const waiting = page.waitForResponse(batchUrl);
      await batch
        .getByRole("button", { name: "Vérifier la sélection groupée" })
        .click();
      const reply = await waiting;
      expect(reply.request().postDataJSON()).toEqual({ choices });
      const result = await reply.json();
      expect(
        await readMcp(demo.fixtureMcpToken, batchTool, { choices }),
      ).toEqual(result);
      return result;
    }
    const picks = [mainPick, presentReview];
    expect(
      (
        await request.post(batchUrl, {
          headers: { Origin: demo.url },
          data: { choices: picks },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(batchUrl, {
          headers: { Origin: "https://example.invalid" },
          data: { choices: picks },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(batchUrl, {
          headers: { Origin: demo.url },
          data: { choices: [{ ...mainPick, confirmed: true }] },
        })
      ).status(),
    ).toBe(400);
    async function holdBatchSource(source) {
      const confirmed = once(child, "message");
      child.send({ type: "fixture-consultation-hold", source });
      expect((await confirmed)[0]).toBe("fixture-consultation-hold-changed");
    }
    await holdBatchSource("sonarr-main");
    const occupied = once(child, "message");
    const single = readMcp(demo.fixtureMcpToken, reviewTool, mainPick);
    expect((await occupied)[0]).toBe("fixture-consultation-held");
    const reached = once(child, "message");
    const partialGroupReply = page.waitForResponse(batchUrl);
    const checkBatch = batch.getByRole("button", {
      name: "Vérifier la sélection groupée",
    });
    await checkBatch.click();
    expect((await reached)[0]).toBe("fixture-consultation-held");
    expect(
      await readMcp(demo.fixtureMcpToken, batchTool, { choices: picks }),
    ).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "limited", reason: "account-limit" },
        { index: 1, status: "limited", reason: "account-limit" },
      ],
    });
    await holdBatchSource(null);
    expect(await single).toMatchObject({ status: "review" });
    expect(await (await partialGroupReply).json()).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "ready" },
        { index: 1, status: "limited", reason: "account-limit" },
      ],
    });
    await expect(batch.getByRole("listitem").nth(1)).toContainText(
      "Limite de consultations atteinte",
    );
    await expect(
      batch.getByRole("button", { name: /Préparer la simulation/u }),
    ).toHaveCount(0);

    await holdBatchSource("sonarr-main");
    const cancelling = once(child, "message");
    await checkBatch.click();
    expect((await cancelling)[0]).toBe("fixture-consultation-held");
    await batch
      .getByRole("button", { name: "Annuler la consultation" })
      .click();
    await expect(checkBatch).toBeEnabled();
    await holdBatchSource(null);
    expect(await readBatch(picks)).toEqual({
      status: "batch",
      mode: "fixture-only",
      effect: "none",
      allReady: true,
      rows: [
        { index: 0, status: "ready", potentialReplacement: false },
        { index: 1, status: "ready", potentialReplacement: true },
      ],
    });
    await expect(batch.getByRole("status")).toContainText(
      "Tous les choix sont prêts",
    );
    await expect(batch.getByRole("button", { name: /Confirmer/u })).toHaveCount(
      0,
    );
    const simulation = batch.getByRole("group", {
      name: "Simulation groupée de recette",
    });
    const prepareGroup = simulation.getByRole("button", {
      name: "Préparer la simulation du groupe",
    });
    const confirmGroup = simulation.getByRole("button", {
      name: "Confirmer la simulation du groupe",
    });
    for (const url of [batchPrepare, batchConfirm, batchReceipt]) {
      expect(
        (
          await request.post(url, { headers: { Origin: demo.url }, data: {} })
        ).status(),
      ).toBe(401);
      expect(
        (
          await page.request.post(url, {
            headers: { Origin: "https://example.invalid" },
            data: {},
          })
        ).status(),
      ).toBe(403);
    }
    expect(
      await readMcp(demo.fixtureMcpToken, batchReceiptTool, {
        requestId: "10203040-5060-4080-90a0-010203040506",
      }),
    ).toEqual({ status: "unavailable" });
    // The preview has no authorization token. Preparation revalidates the
    // same ordered pair, and an explicit checkbox still gates confirmation.
    const preparations = page.waitForResponse(batchPrepare);
    await prepareGroup.click();
    expect(await (await preparations).json()).toMatchObject({
      status: "prepared",
      count: 2,
    });
    await expect(confirmGroup).toBeDisabled();
    await simulation.getByRole("checkbox").check();
    await historyMode("unavailable-main");
    const batchRefusal = page.waitForResponse(batchConfirm);
    await confirmGroup.click();
    const deniedBatch = await batchRefusal;
    const deniedCommand = deniedBatch.request().postDataJSON();
    expect(deniedCommand.choices).toEqual(picks);
    expect(await deniedBatch.json()).toEqual({ status: "blocked" });
    expect(
      await readMcp(demo.fixtureMcpToken, batchReceiptTool, {
        requestId: deniedCommand.requestId,
      }),
    ).toEqual({ status: "unavailable" });
    await expect(simulation.getByRole("alert")).toContainText(
      "n’a pas pu être confirmé",
    );
    await historyMode("normal");
    const invalidated = await page.request.post(batchConfirm, {
      headers: { Origin: demo.url },
      data: deniedCommand,
    });
    expect(await invalidated.json()).toEqual({ status: "unavailable" });
    const preparedAgain = page.waitForResponse(batchPrepare);
    await prepareGroup.click();
    expect(await (await preparedAgain).json()).toMatchObject({
      status: "prepared",
      count: 2,
    });
    await simulation.getByRole("checkbox").check();
    let confirmedBatch;
    let lostBatchReceipt;
    await page.route(
      batchConfirm,
      async (route) => {
        confirmedBatch = route.request().postDataJSON();
        lostBatchReceipt = await (await route.fetch()).json();
        await route.abort();
      },
      { times: 1 },
    );
    await confirmGroup.click();
    await expect(simulation.getByRole("alert")).toContainText(
      "Réponse non reçue",
    );
    expect(lostBatchReceipt).toMatchObject({
      status: "simulated",
      mode: "fixture-only",
      effect: "none",
      count: 2,
    });
    const fetched = page.waitForResponse(batchReceipt);
    await simulation.getByRole("button", { name: "Retrouver le reçu" }).click();
    expect(await (await fetched).json()).toEqual(lostBatchReceipt);
    await expect(
      simulation.getByText(lostBatchReceipt.receiptId, { exact: true }),
    ).toBeVisible();
    expect(
      await readMcp(demo.fixtureMcpToken, batchReceiptTool, {
        requestId: confirmedBatch.requestId,
      }),
    ).toEqual(lostBatchReceipt);
    expect(
      await readMcp(demo.fixtureObserver.mcpToken, batchReceiptTool, {
        requestId: confirmedBatch.requestId,
      }),
    ).toEqual({ status: "unavailable" });
    const batchFollowupUrl = demo.url + "/api/v1/demo/episode-batch-followup";
    const batchFollowupTool = "read_demo_episode_batch_followup";
    const groupReceipt = { requestId: confirmedBatch.requestId };
    expect(
      (
        await request.post(batchFollowupUrl, {
          headers: { Origin: demo.url },
          data: groupReceipt,
        })
      ).status(),
    ).toBe(401);
    expect(
      await readMcp(
        demo.fixtureObserver.mcpToken,
        batchFollowupTool,
        groupReceipt,
      ),
    ).toEqual({ status: "unavailable" });
    async function readGroupFollowup(modes) {
      const changed = once(child, "message");
      child.send({
        type: "fixture-episode-batch-followup",
        receiptId: lostBatchReceipt.receiptId,
        modes,
      });
      expect((await changed)[0]).toBe("fixture-episode-batch-followup-changed");
      const received = page.waitForResponse(batchFollowupUrl);
      await simulation
        .getByRole("button", { name: "Consulter le suivi du lot" })
        .click();
      const response = await received;
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      expect(response.request().postDataJSON()).toEqual(groupReceipt);
      const data = await response.json();
      expect(data).toMatchObject({
        status: "followup",
        receiptId: lostBatchReceipt.receiptId,
        requestId: confirmedBatch.requestId,
        effect: "none",
        count: 2,
      });
      expect(
        await readMcp(demo.fixtureMcpToken, batchFollowupTool, groupReceipt),
      ).toEqual(data);
      expect(JSON.stringify(data)).not.toMatch(
        /nativeEpisodeId|candidateId|downloadUrl|fileId/u,
      );
      return data.rows;
    }
    const group = simulation.getByRole("region", {
      name: "Suivi de recette du lot",
    });
    const firstProof = group.getByRole("listitem").nth(0);
    const secondProof = group.getByRole("listitem").nth(1);
    expect(await readGroupFollowup(["imported", "file"])).toMatchObject([
      {
        index: 0,
        observation: {
          timeline: "observed",
          milestones: expect.arrayContaining(["imported"]),
          file: "not-observed",
          queue: "empty",
        },
      },
      {
        index: 1,
        observation: { timeline: "observed", file: "verified", queue: "empty" },
      },
    ]);
    await expect(firstProof).toContainText(
      "aucune preuve pour cette tentative",
    );
    await expect(secondProof).toContainText("preuve distincte vérifiée");
    await expect(firstProof).toContainText(
      "File de recette : vide au moment de la lecture.",
    );
    await expect(secondProof).toContainText(
      "File de recette : vide au moment de la lecture.",
    );
    expect(await readGroupFollowup(["queued", "partial-queue"])).toMatchObject([
      { index: 0, observation: { queue: "observed", file: "not-observed" } },
      { index: 1, observation: { queue: "unknown" } },
    ]);
    await expect(firstProof).toContainText(
      "File de recette : demande retrouvée.",
    );
    await expect(secondProof).toContainText(
      "File de recette : état non vérifié.",
    );
    await expect(secondProof).not.toContainText(
      "File de recette : demande retrouvée.",
    );
    expect(
      await readGroupFollowup(["unavailable", "other-result"]),
    ).toMatchObject([
      {
        index: 0,
        observation: {
          timeline: "unknown",
          milestones: [],
          file: "unknown",
          queue: "unknown",
        },
      },
      {
        index: 1,
        observation: {
          timeline: "observed",
          milestones: [],
          file: "not-observed",
          queue: "other-request",
        },
      },
    ]);
    await expect(firstProof).toContainText("preuve indisponible");
    await expect(secondProof).not.toContainText("preuve distincte vérifiée");
    await expect(firstProof).toContainText(
      "File de recette : état non vérifié.",
    );
    await expect(secondProof).toContainText(
      "File de recette : seules d’autres demandes sont visibles.",
    );
    const retry = await page.request.post(batchConfirm, {
      headers: { Origin: demo.url },
      data: confirmedBatch,
    });
    expect(await retry.json()).toEqual(lostBatchReceipt);
    const conflict = await page.request.post(batchConfirm, {
      headers: { Origin: demo.url },
      data: {
        ...confirmedBatch,
        choices: [...confirmedBatch.choices].reverse(),
      },
    });
    expect(await conflict.json()).toEqual({ status: "conflict" });
    expect(
      (
        await page.request.post(batchConfirm, {
          headers: { Origin: demo.url },
          data: { ...confirmedBatch, confirmed: false },
        })
      ).status(),
    ).toBe(400);
    await historyMode("unavailable-main");
    expect(await readBatch(picks)).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "blocked", reason: "fixture-history-unavailable" },
        { index: 1, status: "ready" },
      ],
    });
    await expect(batch.getByRole("status")).toContainText(
      "Certains choix ne sont pas prêts",
    );
    await historyMode("normal");
    expect(
      await readMcp(demo.fixtureMcpToken, batchTool, {
        choices: [mainPick, mainPick, presentReview],
      }),
    ).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "duplicate" },
        { index: 1, status: "duplicate" },
        { index: 2, status: "ready" },
      ],
    });
    const mainRejected = reviewInput(target, fresh, 1);
    expect(
      await readMcp(demo.fixtureMcpToken, batchTool, {
        choices: [mainRejected, presentReview],
      }),
    ).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "blocked", reason: "rejected" },
        { index: 1, status: "ready" },
      ],
    });
    await batch.getByRole("button", { name: "Retirer le choix 1" }).click();
    await expect(batch.getByRole("listitem")).toHaveCount(1);
    expect(await readBatch([presentReview])).toMatchObject({
      allReady: true,
      rows: [{ index: 0, status: "ready" }],
    });
    await queueMode("active-east");
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, presentReview),
    ).toEqual({
      status: "blocked",
      reason: "fixture-transfer-active",
    });
    await queueMode("active-main");
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, presentReview),
    ).toEqual(presentRecap);
    await queueMode("normal");

    const allFile = page.waitForResponse(episodePageUrl);
    await fileScope.getByRole("button", { name: "Tous les résultats" }).click();
    const allPresent = await (await allFile).json();
    expect(allPresent.candidates[0]).toMatchObject({
      id: "candidate-1",
      decision: "rejected",
      differences: {
        resolutionDelta: 1080,
        sizeDeltaBytes: 1024 ** 3,
        scoreDelta: -20,
      },
    });
    await expect(fileScope.getByText("Écart de taille : +1 Gio")).toBeVisible();
    const fileSecond = page.waitForResponse(episodePageUrl);
    await fileScope.getByRole("button", { name: "Page suivante" }).click();
    const packsPresent = await (await fileSecond).json();
    expect(packsPresent.candidates[0]).not.toHaveProperty("differences");
    await expect(
      fileScope.getByRole("listitem").filter({ hasText: "candidate-3" }),
    ).toContainText("Pas de comparaison chiffrée");
    const unknownFile = page.getByRole("region", {
      name: "Comparaison du fichier de S01E09",
    });
    await unknownFile
      .getByRole("button", { name: "Comparer le fichier de S01E09" })
      .click();
    await expect(
      unknownFile.getByText("En dessous du seuil du profil"),
    ).toBeVisible();
    await expect(
      unknownFile.getByText("Écart de taille inconnu"),
    ).toBeVisible();
    const replaced = once(child, "message");
    child.send("replace-fixture-episode-file");
    expect((await replaced)[0]).toBe("fixture-episode-file-replaced");
    expect(await readBatch([presentReview])).toMatchObject({
      allReady: false,
      rows: [{ index: 0, status: "unavailable" }],
    });
    await expect(batch.getByRole("listitem")).not.toContainText("sonarr-east");
    await expect(batch.getByRole("listitem")).toContainText(
      "Choix non consultable",
    );
    expect(
      await readMcp(demo.fixtureMcpToken, reviewTool, presentReview),
    ).toEqual({ status: "unavailable" });

    expect(
      await readMcp(demo.fixtureMcpToken, episodeTool, {
        ...fileTarget,
        filter: "all",
        page: 1,
        sessionId: allPresent.sessionId,
      }),
    ).toEqual({ status: "unavailable" });
    await fileScope.getByRole("button", { name: "Page précédente" }).click();
    await expect(fileScope.getByRole("alert")).toContainText(
      "Comparaison indisponible",
    );

    await page.getByRole("button", { name: "Instances", exact: true }).click();
    await page
      .getByRole("button", { name: "Simuler la panne de démonstration" })
      .click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(path)).json()).candidateScopes,
      )
      .toEqual([]);
    await page.getByRole("button", { name: "Séries", exact: true }).click();
    await page.getByText("Ouvrir les épisodes manquants").click();
    await page
      .getByRole("checkbox", { name: "Inclure les copies non éligibles" })
      .check();
    await expect(
      page.getByRole("list", { name: "Statut des séries par source" }),
    ).toContainText("Liste d’épisodes indisponible");
    await expect(panel).toHaveCount(0);
    expect((await readMcp()).candidateScopes).toEqual([]);
    expect(
      await readMcp(demo.fixtureMcpToken, episodeTool, {
        ...input,
        sessionId: fresh.sessionId,
      }),
    ).toEqual({ status: "unavailable" });
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("walkthrough connects library, missing episodes and paged film candidates in one local session", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--walkthrough"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const observer = {
      ...demo,
      fixtureMcpToken: demo.fixtureObserver.mcpToken,
    };
    const mcp = async (name, args = {}, account = demo) =>
      (await readCandidateTool(request, account, args, name)).structuredContent;
    async function web(path) {
      const result = await page.request.get(demo.url + path);
      expect(result.status()).toBe(200);
      return result.json();
    }

    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page
      .getByRole("combobox", { name: "Source", exact: true })
      .selectOption("sonarr-main");
    await expect(
      page.getByRole("row").filter({ hasText: "Après la brume" }),
    ).toContainText("sonarr-main");
    const libraryPath = "/api/v1/demo/library";
    expect(await mcp("list_demo_library_sources")).toEqual(
      await web(libraryPath),
    );

    const episodesPath = libraryPath + "/missing-episodes";
    await page
      .getByRole("button", {
        name: "Voir les épisodes manquants : Après la brume · sonarr-main · #23",
        exact: true,
      })
      .click();
    const episodeCandidates = page.getByRole("region", {
      name: "Périmètre des candidats Sonarr fictifs",
    });
    await expect(
      episodeCandidates
        .getByRole("listitem")
        .filter({ hasText: "Épisodes déclarés : 1, 2, 3" }),
    ).toContainText("Inclut l’épisode visé");
    const episodes = await web(episodesPath);
    expect(await mcp("list_demo_missing_episodes")).toEqual(episodes);
    expect(episodes.candidateScopes).toMatchObject([
      { source: "sonarr-main", seriesId: 23, season: 1, episode: 2 },
    ]);
    expect(await mcp("list_demo_missing_episodes", {}, observer)).toMatchObject(
      {
        sources: [{ id: "sonarr-east" }],
        candidateScopes: [],
      },
    );

    await page.getByRole("button", { name: "Films", exact: true }).click();
    await page.getByText("Ouvrir les films manquants").click();
    const filmsPath = libraryPath + "/missing-films";
    const filmView = page.getByRole("region", {
      name: "Comparer avec des candidats fictifs",
    });
    await filmView.getByLabel("Filtrer les candidats").selectOption("all");
    const copy = filmView.getByRole("region", {
      name: "Les Balises du soir · radarr-main",
    });
    const readFilmPage = "read_demo_release_page";
    const mainScope = { source: "radarr-main", filmId: 38 };
    const nearbySource = { source: "radarr-west", filmId: 78 };
    const openPage = copy.getByRole("button", {
      name: "Ouvrir les pages de la session fictive",
    });
    async function holdSource(source) {
      const confirmed = once(child, "message");
      child.send({ type: "fixture-consultation-hold", source });
      expect((await confirmed)[0]).toBe("fixture-consultation-hold-changed");
    }
    function heldMcp(id, signal, argumentsForRead = mainScope) {
      return globalThis
        .fetch(demo.mcpUrl, {
          signal,
          method: "POST",
          headers: {
            Accept: accept,
            Authorization: "Bearer " + demo.fixtureMcpToken,
            "Content-Type": "application/json",
            "MCP-Protocol-Version": version,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id,
            method: "tools/call",
            params: { name: readFilmPage, arguments: argumentsForRead },
          }),
        })
        .then(async (reply) => {
          expect(reply.ok).toBe(true);
          await reply.text();
          return "done";
        })
        .catch((error) => {
          if (!signal.aborted) throw error;
          return "cancelled";
        });
    }
    await holdSource("radarr-main");
    const firstAbort = new globalThis.AbortController();
    const secondAbort = new globalThis.AbortController();
    const firstHeld = once(child, "message");
    const firstRead = heldMcp(7001, firstAbort.signal, {
      ...mainScope,
      pageSize: 1,
    });
    expect((await firstHeld)[0]).toBe("fixture-consultation-held");
    const secondHeld = once(child, "message");
    const secondRead = heldMcp(7002, secondAbort.signal, {
      ...mainScope,
      pageSize: 9,
    });
    expect((await secondHeld)[0]).toBe("fixture-consultation-held");
    const webJoined = once(child, "message");
    await openPage.click();
    expect((await webJoined)[0]).toBe("fixture-consultation-joined");
    expect(await mcp(readFilmPage, nearbySource)).toEqual({
      status: "limited",
      reason: "account-limit",
    });
    await copy.getByRole("button", { name: "Annuler la consultation" }).click();
    await expect(copy.getByRole("alert")).toContainText("Consultation annulée");
    expect(await mcp(readFilmPage, nearbySource)).toEqual({
      status: "limited",
      reason: "account-limit",
    });
    firstAbort.abort();
    expect(await firstRead).toBe("cancelled");
    await expect
      .poll(() => mcp(readFilmPage, nearbySource))
      .toMatchObject({ status: "available" });
    const webHeld = once(child, "message");
    await openPage.click();
    expect((await webHeld)[0]).toBe("fixture-consultation-held");
    await copy.getByRole("button", { name: "Annuler la consultation" }).click();
    await expect(copy.getByRole("alert")).toContainText("Consultation annulée");
    await expect
      .poll(() => mcp(readFilmPage, nearbySource))
      .toMatchObject({ status: "available" });
    await holdSource(null);
    expect(await secondRead).toBe("done");

    const firstResponse = page.waitForResponse(
      demo.url + "/api/v1/demo/release-page",
    );
    await copy
      .getByRole("button", { name: "Ouvrir les pages de la session fictive" })
      .click();
    const first = await (await firstResponse).json();
    await expect(
      copy.getByText("Page 1 · candidate-1", { exact: false }),
    ).toBeVisible();
    const reviewButton = copy.getByRole("button", {
      name: "Vérifier ce résultat fictif",
    });
    await expect(reviewButton).toHaveCount(0);
    expect(first.reviewRefs).toBeUndefined();
    await copy.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      copy.getByText("Page 2 · candidate-2", { exact: false }),
    ).toBeVisible();
    const films = await web(filmsPath);
    expect(await mcp("list_demo_missing_films")).toEqual(films);
    const payload = {
      source: "radarr-main",
      filmId: 38,
      sessionId: first.sessionId,
      page: 2,
      pageSize: 1,
    };
    expect(await mcp("read_demo_release_page", payload)).toMatchObject({
      status: "available",
      candidates: [{ id: "candidate-2", decision: "approved" }],
    });

    const second = await mcp("read_demo_release_page", payload);
    expect(second.reviewRefs).toEqual([
      { id: "candidate-2", reviewRef: expect.any(String) },
    ]);
    const exact = {
      source: payload.source,
      filmId: payload.filmId,
      sessionId: first.sessionId,
      reviewRef: second.reviewRefs[0].reviewRef,
    };
    const tool = "review_demo_film_release";
    const reviewUrl = demo.url + "/api/v1/demo/film-release-review";
    expect(
      (
        await request.post(reviewUrl, {
          headers: { Origin: demo.url, "Sec-Fetch-Site": "same-origin" },
          data: exact,
        })
      ).status(),
    ).toBe(401);
    async function setFilmMode(mode) {
      const confirmed = once(child, "message");
      child.send({ type: "fixture-film-review", mode });
      expect((await confirmed)[0]).toBe("fixture-film-review-changed");
    }
    async function reviewThroughBoth() {
      const pending = page.waitForResponse(reviewUrl);
      await reviewButton.click();
      const result = await (await pending).json();
      expect(result).toEqual(await mcp(tool, exact));
      return result;
    }
    expect(await reviewThroughBoth()).toEqual({
      status: "reviewed",
      source: "radarr-main",
      filmId: 38,
      tmdbId: 900078,
      candidateId: "candidate-2",
      fileObserved: true,
      evidence: "clear",
      provenance: "synthetic-release",
    });
    await expect(copy.getByText(/aucun transfert lancé/u)).toBeVisible();
    for (const [mode, evidence] of [
      ["active-west", "clear"],
      ["active-main", "active-transfer"],
      ["queue-incomplete", "queue-unavailable"],
      ["queue-unavailable", "queue-unavailable"],
      ["requested", "requested"],
      ["imported", "imported"],
      ["failed", "failed"],
      ["history-incomplete", "history-unavailable"],
      ["history-unavailable", "history-unavailable"],
    ]) {
      await setFilmMode(mode);
      expect(await reviewThroughBoth()).toMatchObject({
        evidence,
        fileObserved: true,
      });
    }
    await setFilmMode("normal");
    expect(await mcp(tool, { ...exact, reviewRef: "a".repeat(32) })).toEqual({
      status: "unavailable",
    });
    expect(
      await mcp(tool, { ...exact, source: "radarr-west", filmId: 78 }),
    ).toEqual({ status: "unavailable" });

    const prepareUrl = demo.url + "/api/v1/demo/film-release-prepare";
    const confirmUrl = demo.url + "/api/v1/demo/film-release-confirm";
    const receiptUrl = demo.url + "/api/v1/demo/film-release-receipt";
    const receiptTool = "read_demo_film_release_receipt";
    const simulation = copy.getByRole("region", {
      name: "Simulation de film Radarr",
    });
    const csrfHeaders = { Origin: demo.url, "Sec-Fetch-Site": "same-origin" };
    async function filmCall(url, data) {
      const result = await page.request.post(url, {
        headers: csrfHeaders,
        data,
      });
      expect(result.status()).toBe(200);
      return result.json();
    }
    const before = "9a7cb441-1795-486d-9ec6-f7d63aa14a79";
    expect(await mcp(receiptTool, { requestId: before })).toEqual({
      status: "unavailable",
    });
    const blockedPlan = await filmCall(prepareUrl, exact);
    expect(blockedPlan.status).toBe("prepared");
    await setFilmMode("history-incomplete");
    const blocked = await filmCall(confirmUrl, {
      ...exact,
      confirmationRef: blockedPlan.confirmationRef,
      requestId: before,
      confirmed: true,
    });
    expect(blocked).toEqual({ status: "blocked" });
    expect(await mcp(receiptTool, { requestId: before })).toEqual({
      status: "unavailable",
    });
    await setFilmMode("normal");
    await reviewThroughBoth();
    await simulation
      .getByRole("button", { name: "Préparer la simulation du film" })
      .click();
    await expect(
      simulation.getByText(/sans lancer de transfert ni modifier Radarr/u),
    ).toBeVisible();

    // The local handler records a receipt, but the browser never receives its response.
    let command;
    let committed;
    await page.route(
      confirmUrl,
      async (route) => {
        command = route.request().postDataJSON();
        const response = await route.fetch();
        committed = await response.json();
        await route.abort("connectionreset");
      },
      { times: 1 },
    );
    await simulation
      .getByRole("button", { name: "Confirmer la simulation du film" })
      .click();
    await expect(simulation.getByRole("alert")).toContainText(
      "Réponse ou reçu indisponible",
    );
    expect(committed).toMatchObject({
      status: "simulated",
      mode: "fixture-only",
      effect: "none",
      filmId: 38,
      candidateId: "candidate-2",
    });
    const receiptRead = { requestId: command.requestId };
    expect(await mcp(receiptTool, receiptRead)).toEqual(committed);
    expect(await mcp(receiptTool, receiptRead, observer)).toEqual({
      status: "unavailable",
    });
    const recovering = page.waitForResponse(receiptUrl);
    await simulation
      .getByRole("button", { name: "Retrouver le reçu de simulation" })
      .click();
    expect(await (await recovering).json()).toEqual(committed);
    await expect(simulation.getByRole("status")).toContainText(
      committed.receiptId,
    );
    const followupUrl = demo.url + "/api/v1/demo/film-release-followup";
    const followupTool = "read_demo_film_release_followup";
    expect(
      (
        await request.post(followupUrl, {
          headers: csrfHeaders,
          data: receiptRead,
        })
      ).status(),
    ).toBe(401);
    expect(await mcp(followupTool, { requestId: before })).toEqual({
      status: "unavailable",
    });
    expect(await mcp(followupTool, receiptRead, observer)).toEqual({
      status: "unavailable",
    });
    const queueLabels = {
      observed: "File de recette : demande retrouvée.",
      empty: "File de recette : vide au moment de la lecture.",
      "other-request":
        "File de recette : seules d’autres demandes sont visibles.",
      unknown: "File de recette : état non vérifié.",
    };
    for (const [mode, timeline, milestones, file, label] of [
      [
        "queued",
        "observed",
        ["queued"],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
      [
        "imported",
        "observed",
        ["imported"],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
      [
        "verified",
        "observed",
        ["imported"],
        "verified",
        "Fichier de recette : preuve distincte vérifiée.",
      ],
      [
        "conflict",
        "conflict",
        [],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
      [
        "other-queue",
        "observed",
        ["accepted"],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
      [
        "partial-queue",
        "observed",
        ["accepted"],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
      [
        "unavailable",
        "unknown",
        [],
        "unknown",
        "Fichier de recette : preuve indisponible.",
      ],
    ]) {
      const changed = once(child, "message");
      child.send({ type: "fixture-film-followup", mode });
      expect((await changed)[0]).toBe("fixture-film-followup-changed");
      const loaded = page.waitForResponse(followupUrl);
      await simulation
        .getByRole("button", { name: "Consulter le suivi de recette" })
        .click();
      const response = await loaded;
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      const followup = await response.json();
      const queue =
        {
          queued: "observed",
          "other-queue": "other-request",
          "partial-queue": "unknown",
          unavailable: "unknown",
        }[mode] ?? "empty";
      expect(followup).toMatchObject({
        status: "followup",
        receiptId: committed.receiptId,
        requestId: command.requestId,
        effect: "none",
        observation: { timeline, milestones, file, queue },
      });
      expect(await mcp(followupTool, receiptRead)).toEqual(followup);
      expect(JSON.stringify(followup)).not.toMatch(
        /fileId|https?:|downloadUrl/iu,
      );
      await expect(simulation.getByText(label, { exact: true })).toBeVisible();
      await expect(
        simulation.getByText(queueLabels[queue], { exact: true }),
      ).toBeVisible();
      if (mode === "conflict")
        await expect(
          simulation.getByText(/preuves de recette se contredisent/u),
        ).toBeVisible();
    }
    expect(await filmCall(confirmUrl, command)).toEqual(committed);
    expect(
      await filmCall(confirmUrl, { ...command, reviewRef: "c".repeat(32) }),
    ).toEqual({ status: "conflict" });

    // Same visible film is not the same account. Read rights can be granted
    // and removed in this isolated demo without touching a real instance.
    const draftApi = "/api/v1/demo/instance-drafts";
    const accessUrl = demo.url + "/api/v1/demo/observer-access";
    const { csrf } = await web(draftApi);
    async function setObserverAccess(allow) {
      const reply = await page.request.post(accessUrl, {
        headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
        data: { sourceId: "radarr-main", expected: !allow, allow },
      });
      expect(reply.status()).toBe(204);
    }
    await setObserverAccess(true);
    expect(await mcp("read_demo_release_page", payload, observer)).toEqual({
      status: "unavailable",
    });
    const observerScope = { source: "radarr-main", filmId: 38 };
    const ownPage = await mcp(
      "read_demo_release_page",
      observerScope,
      observer,
    );
    expect(ownPage).toMatchObject({ status: "available", total: 2 });
    expect(await mcp(tool, exact, observer)).toEqual({ status: "unavailable" });
    const observerReview = {
      ...observerScope,
      sessionId: ownPage.sessionId,
      reviewRef: ownPage.reviewRefs[0].reviewRef,
    };
    expect(await mcp(tool, observerReview, observer)).toMatchObject({
      status: "reviewed",
    });
    await setObserverAccess(false);
    expect(await mcp(tool, observerReview, observer)).toEqual({
      status: "unavailable",
    });
    await setFilmMode("replace-file");
    expect(await reviewThroughBoth()).toEqual({ status: "unavailable" });
    await expect(copy.getByRole("alert")).toContainText(
      "Résultat expiré, modifié ou indisponible.",
    );
    expect(
      await mcp(
        "read_demo_release_page",
        { ...observerScope, sessionId: ownPage.sessionId },
        observer,
      ),
    ).toEqual({ status: "unavailable" });

    const westScope = { source: "radarr-west", filmId: 78 };
    const west = await mcp("read_demo_release_page", westScope);
    expect(west).toMatchObject({ status: "available" });
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    await page
      .getByRole("button", { name: "Simuler la panne de démonstration" })
      .click();
    await expect
      .poll(async () => (await web(episodesPath)).candidateScopes)
      .toEqual([]);
    expect(await mcp("list_demo_missing_episodes")).toEqual(
      await web(episodesPath),
    );
    const degradedFilms = await web(filmsPath);
    expect(degradedFilms.candidateObservation.status).toBe("partial");
    expect(await mcp("list_demo_missing_films")).toEqual(degradedFilms);
    expect(
      await mcp("read_demo_release_page", {
        ...westScope,
        sessionId: west.sessionId,
      }),
    ).toEqual({ status: "unavailable" });
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("series shortcut keeps the exact source and series across Web and MCP", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--observer"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const code = () =>
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim();
    async function login(target, account) {
      await target.goto(demo.url);
      await target.getByLabel("Adresse e-mail").fill(account.email);
      await target.getByLabel("Mot de passe").fill(account.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByLabel("Code de vérification").fill(code());
      await target.getByRole("button", { name: "Continuer" }).click();
      await target
        .getByRole("searchbox", { name: "Filtrer les titres" })
        .fill("Latitude Zéro");
    }
    const observer = {
      ...demo,
      fixtureMcpToken: demo.fixtureObserver.mcpToken,
    };
    const sourceMain = { source: "sonarr-main", seriesId: 21 };
    const sourceEast = { source: "sonarr-east", seriesId: 44 };
    const shortcut = (target, { source, seriesId }) =>
      target.getByRole("button", {
        name:
          "Voir les épisodes manquants : Latitude Zéro · " +
          source +
          " · #" +
          seriesId,
        exact: true,
      });
    const section = (target) =>
      target.locator("details").filter({
        has: target.getByText("Ouvrir les épisodes manquants", { exact: true }),
      });
    const table = (target) =>
      section(target).getByRole("table", {
        name: "Épisodes manquants par source",
      });
    const search = (scope, account = demo) =>
      readCandidateTool(
        request,
        account,
        { kind: "episode", ...scope },
        "search_demo_missing_media",
      );

    await login(page, demo);
    await shortcut(page, sourceMain).focus();
    await shortcut(page, sourceMain).press("Enter");
    await expect(section(page).locator("summary")).toBeFocused();
    const filters = section(page).getByRole("group", {
      name: "Filtres des manquants",
    });
    await expect(
      filters.getByRole("combobox", { name: "Source", exact: true }),
    ).toHaveValue("sonarr-main");
    await expect(
      filters.getByRole("combobox", { name: "Série", exact: true }),
    ).toHaveValue("21");
    await expect(
      section(page).getByText("Aucune copie dans cette sélection."),
    ).toBeVisible();
    expect((await search(sourceMain)).structuredContent.rows).toEqual([]);

    await shortcut(page, sourceEast).click();
    await expect(
      filters.getByRole("combobox", { name: "Source", exact: true }),
    ).toHaveValue("sonarr-east");
    await expect(
      filters.getByRole("combobox", { name: "Série", exact: true }),
    ).toHaveValue("44");
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
    await expect(table(page)).toContainText("Latitude Zéro · S01E01");
    await expect(table(page)).toContainText("Non surveillé");
    await expect(section(page)).not.toContainText("Les Archives de l’Est");
    await expect(section(page)).not.toContainText("sonarr-main");
    const east = (await search(sourceEast)).structuredContent.rows;
    expect(east).toMatchObject([
      {
        source: "sonarr-east",
        mediaId: 44,
        season: 1,
        episode: 1,
        state: "unmonitored",
      },
    ]);

    await section(page)
      .getByRole("button", { name: "Retirer le filtre de la série" })
      .click();
    await expect(
      filters.getByRole("combobox", { name: "Source", exact: true }),
    ).toHaveValue("");
    await expect(
      filters.getByRole("combobox", { name: "Source", exact: true }),
    ).toBeEnabled();

    observerContext = await browser.newContext();
    const observerPage = await observerContext.newPage();
    await login(observerPage, demo.fixtureObserver);
    await shortcut(observerPage, sourceEast).click();
    await expect(table(observerPage).locator("tbody tr")).toHaveCount(1);
    await expect(shortcut(observerPage, sourceMain)).toHaveCount(0);
    expect((await search(sourceEast, observer)).structuredContent.rows).toEqual(
      east,
    );
    expect((await search(sourceMain, observer)).structuredContent.rows).toEqual(
      [],
    );

    const draftApi = demo.url + "/api/v1/demo/instance-drafts";
    const accessUrl = demo.url + "/api/v1/demo/observer-access";
    const { csrf } = await (await page.request.get(draftApi)).json();
    const revoke = await page.request.post(accessUrl, {
      headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
      data: { sourceId: "sonarr-east", expected: true, allow: false },
    });
    expect(revoke.status()).toBe(204);
    // The old row is still on screen. Clicking it again must re-read rights
    // and must not reopen an unrestricted catalogue in its place.
    await shortcut(observerPage, sourceEast).click();
    await expect(section(observerPage).getByRole("alert")).toHaveText(
      "La série sélectionnée n’est plus accessible ou ses épisodes ne sont pas disponibles.",
    );
    await expect(table(observerPage)).toHaveCount(0);
    await expect(section(observerPage).getByRole("group")).toHaveCount(0);
    expect((await search(sourceEast, observer)).structuredContent.rows).toEqual(
      [],
    );
  } finally {
    if (observerContext) await observerContext.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("the local agenda separates dates and files with the same Web and MCP scopes", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--calendar"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const calendar = demo.url + "/api/v1/demo/library/calendar";
    expect((await request.get(calendar)).status()).toBe(401);

    async function login(target, user) {
      await target.goto(demo.url);
      await target.getByLabel("Adresse e-mail").fill(user.email);
      await target.getByLabel("Mot de passe").fill(user.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByLabel("Code de vérification").fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByRole("button", { name: "Agenda", exact: true }).click();
      return target.getByRole("region", { name: "Diffusions et sorties" });
    }
    const mcp = (args, account = demo) =>
      readCandidateTool(request, account, args, "get_demo_calendar");
    const statistics = (args, account = demo) =>
      readCandidateTool(request, account, args, "get_demo_calendar_statistics");
    const recap = (agenda) =>
      agenda.getByRole("region", { name: "Récapitulatif de la sélection" });
    const panel = await login(page, demo);
    await expect(
      panel.getByRole("status").filter({ hasText: "sonarr-offline" }),
    ).toBeVisible();
    await expect(panel).toContainText("Latitude Zéro · S01E01 · Diffusion");
    await expect(panel).toContainText(
      "sonarr-main · #21 · Fichier déclaré présent",
    );
    await expect(
      panel.getByRole("heading", { name: "Date inconnue", exact: true }),
    ).toBeVisible();

    const raw = await (await page.request.get(calendar)).json();
    expect((await mcp({ includeUnmonitored: true })).structuredContent).toEqual(
      raw,
    );
    expect(raw.events).toContainEqual(
      expect.objectContaining({
        kind: "broadcast",
        date: "2026-12-09",
        copies: [
          expect.objectContaining({
            source: "sonarr-east",
            mediaId: 44,
            hasFile: false,
          }),
          expect.objectContaining({
            source: "sonarr-main",
            mediaId: 21,
            hasFile: true,
          }),
        ],
      }),
    );
    const recapPanel = recap(panel);
    await expect(recapPanel).toContainText(
      "Lecture partielle : seuls les événements observés sont comptés.",
    );
    const initialStats = (await statistics({ includeUnmonitored: true }))
      .structuredContent;
    expect(initialStats).toMatchObject({
      coverage: "partial",
      totals: {
        events: raw.events.length,
        copies: raw.events.reduce((sum, event) => sum + event.copies.length, 0),
        upcomingEvents: raw.events.filter(
          ({ date }) => date !== null && date > raw.asOf,
        ).length,
        unknownDateEvents: raw.events.filter(({ date }) => date === null)
          .length,
        changedEvents: 0,
      },
    });
    expect(initialStats.totals.copies).toBeGreaterThan(
      initialStats.totals.events,
    );
    const sourceFilter = panel.getByRole("combobox", {
      name: "Source",
      exact: true,
    });
    await sourceFilter.selectOption("sonarr-offline");
    await expect(recapPanel).toContainText(
      "Sources indisponibles : aucun total calculable.",
    );
    await expect(recapPanel).not.toContainText("Événements regroupés");
    expect(
      (await statistics({ source: "sonarr-offline" })).structuredContent,
    ).toEqual({
      asOf: raw.asOf,
      coverage: "unavailable",
      totals: null,
      sources: [
        {
          id: "sonarr-offline",
          kind: "sonarr",
          status: "unavailable",
          counts: null,
        },
      ],
    });
    await sourceFilter.selectOption("");
    const emptyStats = (
      await statistics({ source: "sonarr-east", from: "2027-01-01" })
    ).structuredContent;
    expect(emptyStats).toMatchObject({
      coverage: "complete",
      totals: { events: 0, copies: 0, unknownDateEvents: 0 },
    });
    expect((await statistics({ offset: 1 })).isError).toBe(true);
    expect((await mcp({ from: "2026-12-11", to: "2026-12-10" })).isError).toBe(
      true,
    );
    const milestones = panel.getByRole("combobox", {
      name: "Étape de diffusion",
    });
    await milestones.selectOption("season");
    await expect(panel).toContainText("Les Archives de l’Est · S03E02");
    await expect(panel).toContainText("Date passée");
    await expect(panel).toContainText("Finale de saison signalée");
    await expect(panel).toContainText("Fichiers manquants dans la saison");
    await expect(panel).not.toContainText(
      "Saison complète en fichiers d’après la source",
    );
    expect(
      (await mcp({ milestone: "season" })).structuredContent.events,
    ).toMatchObject([
      {
        date: "2026-11-10",
        season: 3,
        episode: 2,
        copies: [
          {
            source: "sonarr-east",
            finaleType: "season",
            seasonFiles: "missing",
            hasFile: false,
          },
        ],
      },
    ]);
    expect(
      (await mcp({ milestone: "season", source: "sonarr-main" }))
        .structuredContent.events,
    ).toEqual([]);
    await milestones.selectOption("series");
    await expect(panel).toContainText("Les Archives de l’Est · S04E02");
    await expect(panel).toContainText(
      "Saison complète en fichiers d’après la source",
    );
    expect(
      (await mcp({ milestone: "series" })).structuredContent.events,
    ).toMatchObject([
      {
        date: "2026-12-09",
        season: 4,
        episode: 2,
        copies: [
          {
            source: "sonarr-east",
            finaleType: "series",
            seasonFiles: "complete",
            hasFile: true,
          },
        ],
      },
    ]);
    await milestones.selectOption("premiere");
    await expect(panel).toContainText("Première de saison (épisode 1)");
    const premiereRows = (
      await mcp({ milestone: "premiere", includeUnmonitored: true })
    ).structuredContent.events;
    expect(premiereRows.length).toBeGreaterThan(0);
    expect(
      premiereRows.every(({ season, episode }) => season > 0 && episode === 1),
    ).toBe(true);
    await milestones.selectOption("");
    const midnight = panel.locator('time[datetime="2026-11-30T00:15:00.000Z"]');
    await expect(midnight).toContainText("30 novembre 2026");
    await expect(midnight).toContainText("01:15");
    await expect(panel.locator('h3 time[datetime="2026-11-29"]')).toHaveText(
      "29 novembre 2026",
    );
    const zone = panel.getByRole("combobox", { name: "Fuseau des heures" });
    await zone.selectOption("America/Los_Angeles");
    await expect(midnight).toContainText("29 novembre 2026");
    await expect(midnight).toContainText("16:15");
    await expect(panel.locator('h3 time[datetime="2026-11-29"]')).toHaveText(
      "29 novembre 2026",
    );
    await zone.selectOption("UTC");
    await expect(midnight).toContainText("00:15");
    await expect(panel).toContainText("Heure non fournie");
    const originalDay = await mcp({
      source: "sonarr-east",
      from: "2026-11-29",
      to: "2026-11-29",
    });
    expect(originalDay.structuredContent.events).toMatchObject([
      {
        kind: "broadcast",
        date: "2026-11-29",
        copies: [
          {
            announcedOn: "2026-11-29",
            broadcastAt: "2026-11-30T00:15:00.000Z",
          },
        ],
      },
    ]);
    const nextDay = await mcp({
      source: "sonarr-east",
      from: "2026-11-30",
      to: "2026-11-30",
    });
    expect(nextDay.structuredContent.events).toEqual([]);

    const previousPeriod = panel.getByRole("button", {
      name: "Période précédente",
    });
    const nextPeriod = panel.getByRole("button", { name: "Période suivante" });
    const resetPeriod = panel.getByRole("button", {
      name: "Revenir à la période du scénario",
    });
    const period = panel.getByRole("group", { name: "Période de l’agenda" });
    const from = panel.getByLabel("Du", { exact: true });
    const to = panel.getByLabel("Au", { exact: true });
    await period
      .getByRole("button", { name: "Aujourd’hui", exact: true })
      .click();
    await expect(from).toHaveValue("2026-12-09");
    await expect(to).toHaveValue("2026-12-09");
    await expect(
      panel.getByRole("heading", { name: "Date inconnue", exact: true }),
    ).toHaveCount(0);
    await period.getByRole("button", { name: "Demain", exact: true }).click();
    await expect(from).toHaveValue("2026-12-10");
    await previousPeriod.click();
    await expect(from).toHaveValue("2026-12-09");
    await period.getByRole("button", { name: "Semaine", exact: true }).click();
    await expect(from).toHaveValue("2026-12-07");
    await expect(to).toHaveValue("2026-12-13");
    await nextPeriod.click();
    await expect(from).toHaveValue("2026-12-14");
    await expect(to).toHaveValue("2026-12-20");
    await resetPeriod.click();
    await expect(from).toHaveValue("2026-12-07");
    await expect(resetPeriod).toBeDisabled();
    await period.getByRole("button", { name: "Mois", exact: true }).click();
    await expect(from).toHaveValue("2026-12-01");
    await expect(to).toHaveValue("2026-12-31");
    await nextPeriod.click();
    await expect(from).toHaveValue("2027-01-01");
    await expect(to).toHaveValue("2027-01-31");
    await previousPeriod.click();
    await expect(from).toHaveValue("2026-12-01");

    const sameWeek = await mcp({ period: "week", includeUnmonitored: true });
    const explicitWeek = await mcp({
      from: "2026-12-07",
      to: "2026-12-13",
      includeUnmonitored: true,
    });
    expect(sameWeek.structuredContent).toEqual(explicitWeek.structuredContent);
    expect(sameWeek.structuredContent.events.length).toBeGreaterThan(0);
    for (const invalid of [
      { period: "month", from: "2026-12-01" },
      { offset: 1 },
      { period: "week", offset: 121 },
    ])
      expect((await mcp(invalid)).isError).toBe(true);
    const january = await mcp({ period: "month", offset: 1 });
    expect(january.structuredContent).toEqual(
      (await mcp({ from: "2027-01-01", to: "2027-01-31" })).structuredContent,
    );
    await period
      .getByRole("button", { name: "Toutes les dates", exact: true })
      .click();
    await expect(
      panel.getByRole("heading", { name: "Date inconnue", exact: true }),
    ).toBeVisible();
    await period
      .getByRole("button", { name: "Personnalisée", exact: true })
      .click();
    await expect(
      panel.getByText(
        "Renseigne au moins une des deux dates pour filtrer l’agenda.",
      ),
    ).toBeVisible();
    await panel.getByLabel("Du", { exact: true }).fill("2026-12-09");
    await panel.getByLabel("Au", { exact: true }).fill("2026-12-09");
    await panel
      .getByRole("combobox", { name: "Type d’événement" })
      .selectOption("digital");
    await expect(panel.locator('h3 time[datetime="2026-12-09"]')).toHaveText(
      "9 décembre 2026",
    );
    await expect(panel).toContainText("Un ciel de papier · Numérique");
    await expect(panel).not.toContainText("Latitude Zéro");
    await expect(
      panel.getByRole("heading", { name: "Date inconnue", exact: true }),
    ).toHaveCount(0);
    const digital = await mcp({
      kind: "digital",
      from: "2026-12-09",
      to: "2026-12-09",
    });
    const filteredStats = (
      await statistics({
        kind: "digital",
        from: "2026-12-09",
        to: "2026-12-09",
      })
    ).structuredContent;
    expect(filteredStats).toMatchObject({
      coverage: "complete",
      totals: { events: 1, copies: 1, upcomingEvents: 0 },
    });
    await expect(
      recapPanel
        .locator("dl > div")
        .filter({ hasText: "Événements regroupés" })
        .locator("dd"),
    ).toHaveText("1");
    await expect(
      recapPanel
        .locator("dl > div")
        .filter({ hasText: "Copies par source" })
        .locator("dd"),
    ).toHaveText("1");
    expect(digital.structuredContent.events).toMatchObject([
      {
        kind: "digital",
        date: "2026-12-09",
        copies: [
          {
            source: "radarr-main",
            title: "Un ciel de papier",
            hasFile: false,
            broadcastAt: null,
          },
        ],
      },
    ]);

    const exportButton = (agenda) =>
      agenda.getByRole("button", {
        name: "Exporter la sélection (.ics)",
        exact: true,
      });
    const filteredDownload = page.waitForEvent("download");
    const freshRead = page.waitForResponse(calendar);
    await exportButton(panel).click();
    expect((await freshRead).status()).toBe(200);
    const downloaded = await filteredDownload;
    expect(downloaded.suggestedFilename()).toBe("arrpilot-agenda-demo.ics");
    const file = (
      await readDownloadedFile(await downloaded.path(), "utf8")
    ).replaceAll("\r\n ", "");
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(file).toContain("DTSTART;VALUE=DATE:20261209\r\n");
    expect(file).toContain(
      "SUMMARY:Un ciel de papier · Numérique · radarr-main",
    );
    expect(file).not.toMatch(/Latitude Zéro|http|ATTENDEE:/u);
    await expect(
      panel.getByText(
        "Téléchargement du fichier .ics lancé. Aucun calendrier n’a été modifié.",
      ),
    ).toBeVisible();

    await panel
      .getByRole("combobox", { name: "Type d’événement" })
      .selectOption("");
    await period
      .getByRole("button", { name: "Toutes les dates", exact: true })
      .click();
    const seriesChoice = (agenda) =>
      agenda.getByRole("combobox", { name: "Série", exact: true });
    await seriesChoice(panel).selectOption("sonarr-east:21");
    const scopedSeries = { source: "sonarr-east", seriesId: 21 };
    const exactSeries = (await mcp(scopedSeries)).structuredContent;
    expect(exactSeries.events.length).toBeGreaterThan(0);
    expect(
      exactSeries.events
        .flatMap(({ copies }) => copies)
        .every(
          (copy) =>
            copy.source === "sonarr-east" &&
            copy.mediaId === 21 &&
            copy.title === "Les Archives de l’Est",
        ),
    ).toBe(true);
    const sameNumber = (await mcp({ ...scopedSeries, source: "sonarr-main" }))
      .structuredContent;
    expect(sameNumber.events.flatMap(({ copies }) => copies)).toContainEqual(
      expect.objectContaining({
        source: "sonarr-main",
        mediaId: 21,
        title: "Latitude Zéro",
      }),
    );
    expect(
      (await statistics(scopedSeries)).structuredContent.totals.events,
    ).toBe(exactSeries.events.length);
    await expect(
      recapPanel
        .locator("dl > div")
        .filter({ hasText: "Événements regroupés" })
        .locator("dd"),
    ).toHaveText(String(exactSeries.events.length));
    const seriesDownload = page.waitForEvent("download");
    await exportButton(panel).click();
    const seriesFile = (
      await readDownloadedFile(await (await seriesDownload).path(), "utf8")
    ).replaceAll("\r\n ", "");
    expect(seriesFile).toContain("Les Archives de l’Est");
    expect(seriesFile).not.toMatch(/sonarr-main|Latitude Zéro|radarr/u);
    for (const bad of [
      { seriesId: 21 },
      { ...scopedSeries, kind: "digital" },
      { ...scopedSeries, seriesId: 0 },
    ])
      expect((await mcp(bad))?.structuredContent).toBeUndefined();
    await seriesChoice(panel).selectOption("");

    const seriesShortcut = (target, title, source) =>
      target.getByRole("button", {
        name: "Voir dans l’Agenda : " + title + " · " + source + " · #21",
        exact: true,
      });
    const targetSeries = [
      { source: "sonarr-east", title: "Les Archives de l’Est" },
      { source: "sonarr-main", title: "Latitude Zéro" },
    ];
    for (const { source, title } of targetSeries) {
      await page.getByRole("button", { name: "Séries", exact: true }).click();
      await page
        .getByRole("searchbox", { name: "Filtrer les titres" })
        .fill(title);
      const readOnArrival = page.waitForResponse(calendar);
      const beforeShortcut = page.url();
      await seriesShortcut(page, title, source).click();
      expect((await readOnArrival).status()).toBe(200);
      await expect(seriesChoice(panel)).toHaveValue(source + ":21");
      const scoped = (await mcp({ source, seriesId: 21 })).structuredContent;
      await expect(
        recapPanel
          .locator("dl > div")
          .filter({ hasText: "Événements regroupés" })
          .locator("dd"),
      ).toHaveText(String(scoped.events.length));
      expect(
        scoped.events.flatMap(({ copies }) => copies).map((copy) => copy.title),
      ).toEqual(scoped.events.map(() => title));
      expect(page.url()).toBe(beforeShortcut);
    }
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    await expect(seriesChoice(panel)).toHaveValue("");

    observerContext = await browser.newContext({
      timezoneId: "America/Los_Angeles",
    });
    const observerPage = await observerContext.newPage();
    const observer = {
      ...demo,
      fixtureMcpToken: demo.fixtureObserver.mcpToken,
    };
    const observerPanel = await login(observerPage, demo.fixtureObserver);
    await expect(observerPanel).toContainText("Les Archives de l’Est");
    await expect(
      observerPanel.locator('h3 time[datetime="2026-12-09"]'),
    ).toHaveText("9 décembre 2026");
    await expect(observerPanel).not.toContainText("Un ciel de papier");
    await expect(
      observerPanel.getByText("Latitude Zéro", { exact: false }),
    ).toHaveCount(0);
    await observerPanel
      .getByRole("checkbox", { name: "Inclure les contenus non surveillés" })
      .check();
    await expect(observerPanel).toContainText("Latitude Zéro · S01E01");
    const observed = await (await observerPage.request.get(calendar)).json();
    expect(
      (await mcp({ includeUnmonitored: true }, observer)).structuredContent,
    ).toEqual(observed);
    expect(observed.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
    const masked = (await mcp({ source: "radarr-main" }, observer))
      .structuredContent;
    expect(masked).toEqual(
      (await mcp({ source: "unknown" }, observer)).structuredContent,
    );

    const feedsPath = calendar + "-feeds";
    const feedPath = calendar + "-feed.ics";
    const getFeed = (secret, url = feedPath) =>
      request.get(url, {
        headers: { Authorization: "Bearer " + secret },
        maxRedirects: 0,
      });
    const feedsPanel = observerPanel.getByRole("region", {
      name: "Flux iCal de démo",
    });
    const openFeeds = () =>
      feedsPanel.getByRole("button", { name: "Gérer les flux iCal" }).click();
    await openFeeds();
    await expect(feedsPanel.getByText("Aucun flux accessible.")).toBeVisible();
    const availableSources = feedsPanel.getByRole("combobox", {
      name: "Source",
    });
    await expect(availableSources.getByRole("option")).toHaveCount(1);
    await expect(availableSources).toHaveValue("sonarr-east");
    await feedsPanel
      .getByRole("combobox", { name: "Horizon (jours)" })
      .selectOption("90");
    await feedsPanel
      .getByRole("spinbutton", { name: "Validité (jours)" })
      .fill("2");
    await feedsPanel.getByRole("button", { name: "Créer le flux" }).click();
    const receipt = feedsPanel.getByRole("group", { name: "Flux créé" });
    await expect(receipt).toBeVisible();
    const secretCode = receipt.locator("code");
    const localSecret = await secretCode.textContent();
    expect(typeof localSecret === "string" && localSecret.length === 43).toBe(
      true,
    );
    await receipt
      .getByRole("button", { name: "Vérifier la lecture locale" })
      .click();
    await expect(receipt).toContainText(
      "Lecture locale confirmée. Aucun fichier téléchargé.",
    );
    expect((await getFeed(localSecret)).status()).toBe(200);
    await feedsPanel
      .getByRole("button", { name: "Fermer la gestion des flux iCal" })
      .click();
    await expect(receipt).toHaveCount(0);
    await openFeeds();
    const manageRow = feedsPanel
      .getByRole("listitem")
      .filter({ hasText: "sonarr-east" });
    await expect(manageRow).toContainText("Horizon (jours): 90");
    expect((await feedsPanel.textContent()).includes(localSecret)).toBe(false);
    expect(observerPage.url().includes(localSecret)).toBe(false);
    expect(
      await observerPage.evaluate(
        (secret) =>
          [globalThis.localStorage, globalThis.sessionStorage].some((store) =>
            Object.values(store).some((value) => value.includes(secret)),
          ),
        localSecret,
      ),
    ).toBe(false);
    await observerPage
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await expect(feedsPanel).toHaveCount(0);
    await observerPage
      .getByRole("button", { name: "Agenda", exact: true })
      .click();
    await openFeeds();
    await expect(manageRow).toBeVisible();
    const beforeRotation = (
      await (await observerPage.request.get(feedsPath)).json()
    ).feeds[0];
    const rotateButton = manageRow.getByRole("button", {
      name: /^Remplacer le secret du flux /u,
    });
    const rotationConfirmation = manageRow.getByRole("group", {
      name: "Confirmer le remplacement du secret",
    });
    await rotateButton.click();
    await expect(rotationConfirmation).toContainText(
      "L’ancien secret cessera de fonctionner immédiatement.",
    );
    await rotationConfirmation
      .getByRole("button", { name: "Annuler le remplacement" })
      .click();
    expect((await getFeed(localSecret)).status()).toBe(200);
    await rotateButton.click();
    await rotationConfirmation
      .getByRole("button", { name: "Remplacer le secret", exact: true })
      .click();
    const rotatedReceipt = feedsPanel.getByRole("group", {
      name: "Secret remplacé",
    });
    await expect(rotatedReceipt).toBeVisible();
    const replacementSecret = await rotatedReceipt
      .locator("code")
      .textContent();
    expect(
      typeof replacementSecret === "string" &&
        replacementSecret.length === 43 &&
        replacementSecret !== localSecret,
    ).toBe(true);
    expect((await getFeed(localSecret)).status()).toBe(404);
    await rotatedReceipt
      .getByRole("button", { name: "Vérifier la lecture locale" })
      .click();
    await expect(rotatedReceipt).toContainText("Lecture locale confirmée.");
    const rotatedListing = await (
      await observerPage.request.get(feedsPath)
    ).json();
    expect(rotatedListing.feeds).toEqual([beforeRotation]);
    expect(JSON.stringify(rotatedListing).includes(replacementSecret)).toBe(
      false,
    );
    await rotatedReceipt
      .getByRole("button", { name: "Masquer le secret" })
      .click();
    expect((await feedsPanel.textContent()).includes(replacementSecret)).toBe(
      false,
    );
    await manageRow
      .getByRole("button", { name: /^Révoquer le flux /u })
      .click();
    await expect(feedsPanel.getByText("Flux révoqué.")).toBeVisible();
    await expect(feedsPanel.getByText("Aucun flux accessible.")).toBeVisible();
    expect((await getFeed(localSecret)).status()).toBe(404);
    expect((await getFeed(replacementSecret)).status()).toBe(404);
    await feedsPanel
      .getByRole("button", { name: "Fermer la gestion des flux iCal" })
      .click();
    // Navigating away intentionally clears the agenda filters as well.
    await observerPanel
      .getByRole("checkbox", { name: "Inclure les contenus non surveillés" })
      .check();

    const selection = {
      source: "sonarr-east",
      horizonDays: 30,
      lifetimeDays: 1,
    };
    const issue = { action: "issue", selection };
    expect((await request.get(feedsPath)).status()).toBe(401);
    expect((await page.request.get(feedPath)).status()).toBe(404);
    const adminFeeds = await (await page.request.get(feedsPath)).json();
    const observerFeeds = await (
      await observerPage.request.get(feedsPath)
    ).json();
    expect(adminFeeds.feeds).toEqual([]);
    expect(observerFeeds.feeds).toEqual([]);
    const adminHeaders = {
      Origin: demo.url,
      "X-ArrPilot-Csrf": adminFeeds.csrf,
    };
    const observerHeaders = {
      Origin: demo.url,
      "X-ArrPilot-Csrf": observerFeeds.csrf,
    };
    expect(
      (
        await observerPage.request.post(feedsPath, {
          headers: { Origin: demo.url },
          data: issue,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await observerPage.request.post(feedsPath, {
          headers: { "X-ArrPilot-Csrf": observerFeeds.csrf },
          data: issue,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await observerPage.request.post(feedsPath, {
          headers: adminHeaders,
          data: issue,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await observerPage.request.post(feedsPath, {
          headers: observerHeaders,
          data: {
            action: "issue",
            selection: { ...selection, source: "radarr-main" },
          },
        })
      ).status(),
    ).toBe(409);
    const created = await observerPage.request.post(feedsPath, {
      headers: observerHeaders,
      data: issue,
    });
    expect(created.status()).toBe(201);
    expect(created.headers()["cache-control"]).toBe("no-store");
    const {
      id: observerFeedId,
      secret: observerFeedSecret,
      expiresAt,
    } = await created.json();
    expect(
      typeof observerFeedSecret === "string" &&
        observerFeedSecret.length === 43,
    ).toBe(true);
    const managed = await observerPage.request.get(feedsPath);
    expect(managed.headers()["cache-control"]).toBe("no-store");
    expect(
      JSON.stringify(await managed.json()).includes(observerFeedSecret),
    ).toBe(false);
    expect((await managed.json()).feeds).toEqual([
      { id: observerFeedId, selection, expiresAt },
    ]);
    expect((await (await page.request.get(feedsPath)).json()).feeds).toEqual(
      [],
    );
    expect(
      (
        await page.request.post(feedsPath, {
          headers: adminHeaders,
          data: { action: "revoke", id: observerFeedId },
        })
      ).status(),
    ).toBe(404);
    const served = await getFeed(observerFeedSecret);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(served.headers()["cache-control"]).toBe("no-store");
    expect(served.headers()["referrer-policy"]).toBe("no-referrer");
    expect(served.headers()["set-cookie"]).toBeUndefined();
    const servedFile = (await served.text()).replaceAll("\r\n ", "");
    expect(servedFile.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(servedFile.includes(observerFeedSecret)).toBe(false);
    expect(servedFile).toContain("Les Archives de l’Est");
    expect(servedFile).not.toMatch(
      /sonarr-main|radarr-main|Un ciel de papier/u,
    );
    expect(
      (await getFeed(observerFeedSecret, feedPath + "?preview=1")).status(),
    ).toBe(404);

    const otherFeed = await page.request.post(feedsPath, {
      headers: adminHeaders,
      data: {
        action: "issue",
        selection: { ...selection, source: "radarr-main" },
      },
    });
    expect(otherFeed.status()).toBe(201);
    const { id: adminFeedId, secret: adminFeedSecret } = await otherFeed.json();
    expect((await getFeed(adminFeedSecret)).status()).toBe(200);
    expect(
      (
        await page.request.post(feedsPath, {
          headers: adminHeaders,
          data: { action: "revoke", id: adminFeedId },
        })
      ).status(),
    ).toBe(204);
    const revoked = await getFeed(adminFeedSecret);
    expect(revoked.status()).toBe(404);
    expect(await revoked.text()).toBe("");

    const observerDownload = observerPage.waitForEvent("download");
    await exportButton(observerPanel).click();
    const observerFile = (
      await readDownloadedFile(await (await observerDownload).path(), "utf8")
    ).replaceAll("\r\n ", "");
    expect(observerFile).toContain("DTSTART:20261130T001500Z\r\n");
    expect(observerFile).toContain("Les Archives de l’Est");
    expect(observerFile).not.toMatch(
      /sonarr-main|radarr-main|Un ciel de papier/u,
    );

    expect(JSON.stringify(await mcp({}, observer))).not.toContain(
      "previousSchedule",
    );
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const shiftButton = page.getByRole("button", {
      name: "Simuler un changement de diffusion",
    });
    await observerPage
      .getByRole("button", { name: "Instances", exact: true })
      .click();
    await expect(
      observerPage.getByRole("button", {
        name: "Simuler un changement de diffusion",
      }),
    ).toHaveCount(0);
    const health = demo.url + "/api/v1/demo/library/health";
    const shifted = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === health,
    );
    await shiftButton.click();
    expect((await shifted).status()).toBe(204);
    await observerPage
      .getByRole("button", { name: "Agenda", exact: true })
      .click();
    const change = observerPanel
      .getByText("Changement observé :", { exact: true })
      .locator("..");
    await expect(change).toHaveCount(1);
    await expect(change).toContainText("12 décembre 2026");
    await expect(change).toContainText("20:00");
    await expect(change).toContainText("13 décembre 2026");
    await expect(change).toContainText("21:30");
    const scopedChange = (
      await mcp({ from: "2026-12-13", to: "2026-12-13" }, observer)
    ).structuredContent;
    expect(scopedChange.events).toMatchObject([
      {
        date: "2026-12-13",
        season: 1,
        episode: 2,
        copies: [
          {
            source: "sonarr-east",
            mediaId: 21,
            broadcastAt: "2026-12-13T20:30:00.000Z",
            previousSchedule: {
              date: "2026-12-12",
              dateOrigin: "reported",
              broadcastAt: "2026-12-12T19:00:00.000Z",
            },
          },
        ],
      },
    ]);
    expect(
      (await mcp({ includeUnmonitored: true }, observer)).structuredContent,
    ).toEqual(await (await observerPage.request.get(calendar)).json());

    expect((await statistics({}, observer)).structuredContent).toMatchObject({
      coverage: "complete",
      totals: { changedEvents: 1, changedCopies: 1 },
      sources: [{ id: "sonarr-east", counts: { changedCopies: 1 } }],
    });
    await expect(
      recap(observerPanel)
        .locator("dl > div")
        .filter({ hasText: "Événements avec changement" })
        .locator("dd"),
    ).toHaveText("1");

    const fileAppearances = (agenda) =>
      agenda.getByRole("region", { name: "Fichiers nouvellement observés" });
    await expect(fileAppearances(observerPanel)).toHaveCount(0);
    expect((await mcp({})).structuredContent.newFiles).toBeUndefined();
    const simulateFiles = page.getByRole("button", {
      name: "Simuler l’apparition de fichiers",
    });
    const filesObserved = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === health,
    );
    await simulateFiles.click();
    expect((await filesObserved).status()).toBe(204);
    const allNew = (await mcp({ includeUnmonitored: true })).structuredContent;
    expect(allNew.newFiles).toEqual([
      {
        kind: "film",
        source: "radarr-west",
        mediaId: 71,
        title: "L’Écho des dunes",
        season: null,
        episode: null,
        nativeEpisodeId: null,
      },
      {
        kind: "episode",
        source: "sonarr-east",
        mediaId: 21,
        title: "Les Archives de l’Est",
        season: 1,
        episode: 4,
        nativeEpisodeId: 2100104,
      },
    ]);
    const digitalNew = (await mcp({ source: "radarr-west", kind: "digital" }))
      .structuredContent.newFiles;
    const theaterNew = (
      await mcp({ source: "radarr-west", kind: "theatrical" })
    ).structuredContent.newFiles;
    expect(digitalNew).toEqual(allNew.newFiles.slice(0, 1));
    expect(theaterNew).toEqual(digitalNew);
    expect(JSON.stringify(allNew)).not.toContain("previousSchedule");
    await observerPanel
      .getByRole("button", { name: "Relire l’agenda" })
      .click();
    const visibleFiles = fileAppearances(observerPanel);
    await expect(visibleFiles.getByRole("listitem")).toHaveCount(1);
    await expect(visibleFiles).toContainText("Les Archives de l’Est · S01E04");
    await expect(visibleFiles).not.toContainText("L’Écho des dunes");
    expect((await mcp({}, observer)).structuredContent.newFiles).toEqual(
      allNew.newFiles.slice(1),
    );

    await seriesChoice(observerPanel).selectOption("sonarr-east:21");
    expect(
      (await mcp(scopedSeries, observer)).structuredContent.events.length,
    ).toBeGreaterThan(0);
    const staleCatalogue = await observerContext.newPage();
    await staleCatalogue.goto(demo.url);
    await staleCatalogue
      .getByRole("searchbox", { name: "Filtrer les titres" })
      .fill("Les Archives de l’Est");
    const staleShortcut = seriesShortcut(
      staleCatalogue,
      "Les Archives de l’Est",
      "sonarr-east",
    );
    await expect(staleShortcut).toBeVisible();
    const draftApi = demo.url + "/api/v1/demo/instance-drafts";
    const { csrf } = await (await page.request.get(draftApi)).json();
    expect(
      (
        await page.request.post(demo.url + "/api/v1/demo/observer-access", {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: "sonarr-east", expected: true, allow: false },
        })
      ).status(),
    ).toBe(204);
    const staleRead = staleCatalogue.waitForResponse(calendar);
    await staleShortcut.click();
    expect((await staleRead).status()).toBe(200);
    const staleAgenda = staleCatalogue.getByRole("region", {
      name: "Diffusions et sorties",
    });
    await expect(seriesChoice(staleAgenda)).toHaveValue("sonarr-east:21");
    await expect(
      seriesChoice(staleAgenda).getByRole("option", {
        name: "Série indisponible dans cette vue",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(staleAgenda).not.toContainText("Les Archives de l’Est");
    await expect(exportButton(staleAgenda)).toBeDisabled();
    await staleCatalogue.close();
    const deniedAfterGrantChange = await getFeed(observerFeedSecret);
    expect(deniedAfterGrantChange.status()).toBe(404);
    expect(await deniedAfterGrantChange.text()).toBe("");
    expect(
      (await (await observerPage.request.get(feedsPath)).json()).feeds,
    ).toEqual([]);
    // The old authorized rows are still visible. Re-reading in the export
    // must stop them being reused after the administrator revokes access.
    let downloadsAfterRevocation = 0;
    observerPage.on("download", () => downloadsAfterRevocation++);
    const refreshed = observerPage.waitForResponse(calendar);
    await exportButton(observerPanel).click();
    expect((await refreshed).status()).toBe(200);
    await expect(
      observerPanel.getByText(
        "Aucun événement daté accessible à exporter avec cette sélection.",
      ),
    ).toBeVisible();
    expect(downloadsAfterRevocation).toBe(0);
    await observerPanel
      .getByRole("checkbox", { name: "Inclure les contenus non surveillés" })
      .check();
    await observerPanel
      .getByRole("button", { name: "Relire l’agenda" })
      .click();
    await expect(recap(observerPanel)).toContainText(
      "Aucune source sélectionnable pour ce périmètre.",
    );
    await expect(
      observerPanel.getByRole("checkbox", {
        name: "Inclure les contenus non surveillés",
      }),
    ).toBeChecked();
    await expect(recap(observerPanel)).not.toContainText(
      "Événements regroupés",
    );
    await expect(seriesChoice(observerPanel)).toHaveValue("sonarr-east:21");
    await expect(
      seriesChoice(observerPanel).getByRole("option", {
        name: "Série indisponible dans cette vue",
        exact: true,
      }),
    ).toHaveCount(1);
    expect((await mcp(scopedSeries, observer)).structuredContent).toEqual({
      asOf: "2026-12-09",
      sources: [],
      events: [],
    });

    expect((await statistics({}, observer)).structuredContent).toEqual({
      asOf: "2026-12-09",
      coverage: "no-sources",
      totals: null,
      sources: [],
    });
    expect((await mcp({}, observer)).structuredContent).toEqual({
      asOf: "2026-12-09",
      sources: [],
      events: [],
    });

    await expect(visibleFiles).toHaveCount(0);
    expect(
      (await mcp({}, observer)).structuredContent.newFiles,
    ).toBeUndefined();
    const repeatedFileCheck = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === health,
    );
    await simulateFiles.click();
    expect((await repeatedFileCheck).status()).toBe(204);
    expect((await mcp({})).structuredContent.newFiles).toBeUndefined();

    await expect(change).toHaveCount(0);
    const repeated = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === health,
    );
    await shiftButton.click();
    expect((await repeated).status()).toBe(204);
    expect(JSON.stringify(await mcp({}))).not.toContain("previousSchedule");
    expect(JSON.stringify(await mcp({}))).toContain("2026-12-13T20:30:00.000Z");

    await page
      .getByRole("button", { name: "Simuler la panne de démonstration" })
      .click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(calendar)).json()).sources.find(
            ({ id }) => id === "sonarr-main",
          )?.status,
      )
      .toBe("partial");
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    await expect(
      panel
        .getByRole("status")
        .filter({ hasText: "sonarr-main (lecture partielle)" }),
    ).toBeVisible();
  } finally {
    if (observerContext) await observerContext.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("the internal demo inbox shows only comparable and currently authorized observations", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--calendar"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const observer = {
      ...demo,
      fixtureMcpToken: demo.fixtureObserver.mcpToken,
    };
    const notifications = (args, account = demo) =>
      readCandidateTool(request, account, args, "get_demo_notifications");
    const preview = (args, account = demo) =>
      readCandidateTool(
        request,
        account,
        args,
        "preview_demo_notification_digest",
      );
    const history = (args, account = demo) =>
      readCandidateTool(request, account, args, "get_demo_comparison_history");
    const digestPanel = (target) =>
      panel(target).getByRole("region", { name: "Aperçu du récapitulatif" });
    const previewButton = (target) =>
      nav(target, "Prévisualiser le récapitulatif");
    async function login(target, user) {
      await target.goto(demo.url);
      await target.getByLabel("Adresse e-mail").fill(user.email);
      await target.getByLabel("Mot de passe").fill(user.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      await target.getByLabel("Code de vérification").fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await target.getByRole("button", { name: "Continuer" }).click();
    }
    const nav = (target, name) =>
      target.getByRole("button", { name, exact: true });
    const panel = (target) =>
      target.getByRole("region", { name: "Observations récentes" });
    const items = (target) =>
      panel(target)
        .getByRole("list", { name: "Changements observés" })
        .getByRole("listitem");
    await login(page, demo);
    await nav(page, "Notifications").click();
    await expect(panel(page)).toContainText(
      "En attente de deux relevés complets.",
    );
    expect((await notifications({})).structuredContent).toMatchObject({
      coverage: "pending",
      items: [],
    });

    await nav(page, "Instances").click();
    const health = demo.url + "/api/v1/demo/library/health";
    const post = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === health,
    );
    await nav(page, "Simuler un relevé avec changements").click();
    expect((await post).status()).toBe(204);
    await nav(page, "Notifications").click();
    await expect(panel(page)).toContainText("Comparaison partielle");
    await expect(items(page)).toHaveCount(3);
    const readPath = demo.url + "/api/v1/demo/library/observation-read-state";
    expect((await request.get(readPath)).status()).toBe(401);
    const adminMarks = await (await page.request.get(readPath)).json();
    expect(adminMarks.marks).toHaveLength(3);
    expect((await history({})).structuredContent).toEqual({
      history: adminMarks.history,
    });
    const initialRow = adminMarks.history[0];
    const east = initialRow.sources.find(({ id }) => id === "sonarr-east");
    expect(
      (await history({ source: "sonarr-east", limit: 1 })).structuredContent
        .history,
    ).toEqual([{ ...initialRow, sources: [east] }]);
    for (const invalid of [
      { limit: 0 },
      { limit: 6 },
      { limit: 1.5 },
      { source: "Sonarr Est" },
      { owner: "fixture-admin" },
    ])
      expect((await history(invalid))?.structuredContent).toBeUndefined();

    expect(adminMarks.marks.every(({ read }) => read === false)).toBe(true);
    await expect(panel(page)).toContainText("Non lues dans cette vue: 3");
    const comparison = (target) =>
      panel(target)
        .locator("details")
        .filter({ hasText: "Historique des comparaisons" });
    await comparison(page).locator("summary").click();
    await expect(comparison(page)).toContainText(
      "sonarr-east: Horaires modifiés : 1 · Fichiers apparus : 1",
    );
    await expect(comparison(page)).toContainText(
      "sonarr-offline: Comparaison impossible",
    );
    expect(adminMarks.history[0].sources).toContainEqual({
      id: "sonarr-east",
      counts: { changes: 1, files: 1 },
    });
    expect(JSON.stringify(adminMarks.history)).not.toContain(
      "Les Archives de l’Est",
    );
    const detailArea = (target) =>
      panel(target).getByRole("region", { name: "Détail de l’observation" });
    const agendaTarget = (target) =>
      target.getByRole("region", { name: "Annonce de l’Agenda" });
    const agendaJump = (target) =>
      detailArea(target).getByRole("button", {
        name: "Voir cette annonce dans l’Agenda",
      });
    const agendaUnavailable =
      "Cette annonce n’est plus disponible dans l’Agenda.";
    const detailsUnavailable =
      "Ce détail n’est plus disponible dans le dernier relevé.";
    const detailsButton = (target, rowKind) =>
      items(target)
        .filter({ hasText: rowKind })
        .getByRole("button", { name: "Voir le détail" });
    const checkedDetail = page.waitForResponse(
      (response) =>
        response.url() === readPath && response.request().method() === "GET",
    );
    await detailsButton(page, "Horaire modifié").click();
    expect((await checkedDetail).status()).toBe(200);
    await expect(detailArea(page)).toContainText("Annonce précédente");
    await expect(detailArea(page)).toContainText("Nouvelle annonce");
    await expect(detailArea(page)).toContainText("sonarr-east");
    await expect(detailArea(page)).toContainText("S01E02");
    await expect(
      detailArea(page).locator("time[datetime='2026-12-13']"),
    ).toBeVisible();
    await expect(panel(page)).toContainText("Non lues dans cette vue: 3");
    await expect(
      items(page)
        .filter({ hasText: "Horaire modifié" })
        .getByRole("button", { name: "Fermer le détail" }),
    ).toHaveAttribute("aria-expanded", "true");
    await items(page)
      .filter({ hasText: "Horaire modifié" })
      .getByRole("button", { name: "Fermer le détail" })
      .click();
    await expect(detailArea(page)).toHaveCount(0);
    await detailsButton(page, "Horaire modifié").click();
    const agendaRead = page.waitForResponse(
      (response) =>
        response.url() === readPath && response.request().method() === "GET",
    );
    await agendaJump(page).click();
    expect((await agendaRead).status()).toBe(200);
    await expect(agendaTarget(page)).toContainText("sonarr-east");
    await expect(agendaTarget(page)).toContainText("S01E02");
    await expect(agendaTarget(page)).not.toContainText("sonarr-main");
    await expect(
      agendaTarget(page).locator("time[datetime='2026-12-13']"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Exporter/ })).toHaveCount(0);
    await agendaTarget(page)
      .getByRole("button", { name: "Afficher tout l’Agenda" })
      .click();
    await expect(
      page.getByRole("region", { name: "Diffusions et sorties" }),
    ).toBeVisible();
    await nav(page, "Notifications").click();
    await expect(panel(page)).toContainText("Non lues dans cette vue: 3");
    const filterSource = panel(page).getByRole("combobox", { name: "Source" });
    const onlyUnread = panel(page).getByRole("checkbox", {
      name: "Non lues seulement",
    });
    await filterSource.selectOption("sonarr-east");
    await onlyUnread.check();
    await expect(items(page)).toHaveCount(2);
    await expect(panel(page)).toContainText("Non lues dans cette vue: 2");
    const batch = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url() === readPath,
    );
    await panel(page)
      .getByRole("button", {
        name: "Marquer les non-lues affichées (2)",
        exact: true,
      })
      .click();
    const marked = await batch;
    expect(marked.status()).toBe(204);
    expect(marked.request().postDataJSON().ids).toHaveLength(2);
    await expect(panel(page)).toContainText(
      "Toutes les observations de cette sélection sont lues.",
    );
    await expect(items(page)).toHaveCount(0);
    await filterSource.selectOption("");
    await expect(items(page)).toHaveCount(1);
    await expect(panel(page)).toContainText("Non lues dans cette vue: 1");
    await onlyUnread.uncheck();
    await expect(items(page)).toHaveCount(3);
    await expect(
      items(page)
        .filter({ hasText: "Horaire modifié" })
        .getByText("Lue", { exact: true }),
    ).toBeVisible();
    await expect(
      items(page).filter({ hasText: "L’Écho des dunes" }),
    ).toHaveCount(1);
    await expect(
      items(page).filter({ hasText: "Horaire modifié" }),
    ).toContainText("20:30");
    expect((await notifications({})).structuredContent.items).toMatchObject([
      { kind: "file-appeared", source: "radarr-west", mediaId: 71 },
      { kind: "file-appeared", source: "sonarr-east", episode: 4 },
      {
        kind: "schedule-changed",
        source: "sonarr-east",
        episode: 2,
        before: { date: "2026-12-12" },
        after: { date: "2026-12-13" },
      },
    ]);
    await previewButton(page).click();
    await expect(digestPanel(page)).toContainText("Total observé: 3");
    await expect(digestPanel(page)).toContainText(
      "Observations sans exemple affiché: 1",
    );
    await expect(
      digestPanel(page).getByRole("list", { name: "Exemples", exact: true }),
    ).toHaveCount(2);
    const allPreview = (await preview({})).structuredContent;
    expect(allPreview).toMatchObject({
      basis: "latest-comparable-pair",
      coverage: "partial",
      total: 3,
      omittedExamples: 1,
      groups: [
        {
          source: "sonarr-east",
          kind: "schedule-changed",
          count: 1,
          examples: [{ episode: 2 }],
        },
        {
          source: "radarr-west",
          kind: "file-appeared",
          count: 1,
          examples: [{ mediaId: 71 }],
        },
        {
          source: "sonarr-east",
          kind: "file-appeared",
          count: 1,
          examples: [],
        },
      ],
    });
    expect((await preview({ exampleLimit: 9 })).isError).toBe(true);
    const countsOnly = (await preview({ exampleLimit: 0 })).structuredContent;
    expect(countsOnly.total).toBe(3);
    expect(
      countsOnly.groups.every(({ examples }) => examples.length === 0),
    ).toBe(true);
    const source = panel(page).getByRole("combobox", { name: "Source" });
    await source.selectOption("sonarr-offline");
    await expect(panel(page)).toContainText("Comparaison indisponible");
    await expect(items(page)).toHaveCount(0);
    expect(
      (await notifications({ source: "sonarr-offline" })).structuredContent,
    ).toMatchObject({ coverage: "unavailable", items: [] });
    expect(
      (await preview({ source: "sonarr-offline" })).structuredContent,
    ).toMatchObject({ coverage: "unavailable", total: null, groups: [] });
    await source.selectOption("sonarr-east");
    const kind = panel(page).getByRole("combobox", {
      name: "Type d’observation",
    });
    await kind.selectOption("schedule-changed");
    await expect(items(page)).toHaveCount(1);
    await expect(items(page)).toContainText("Horaire modifié");
    expect(
      (await notifications({ source: "sonarr-east", kind: "schedule-changed" }))
        .structuredContent.items,
    ).toMatchObject([{ kind: "schedule-changed", source: "sonarr-east" }]);

    await expect(digestPanel(page)).toHaveCount(0);
    await previewButton(page).click();
    await expect(digestPanel(page)).toContainText("Total observé: 1");
    expect(
      (await preview({ source: "sonarr-east", kind: "schedule-changed" }))
        .structuredContent,
    ).toMatchObject({ coverage: "complete", total: 1, omittedExamples: 0 });
    observerContext = await browser.newContext();
    const limited = await observerContext.newPage();
    await login(limited, demo.fixtureObserver);
    await nav(limited, "Notifications").click();
    await expect(items(limited)).toHaveCount(2);
    await expect(panel(limited)).toContainText("Non lues dans cette vue: 2");
    const observerMarks = await (await limited.request.get(readPath)).json();
    const postMark = (id, csrfValue) =>
      limited.request.post(readPath, {
        headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrfValue },
        data: { id },
      });
    const observerId = observerMarks.marks[0].id;
    expect((await postMark(observerId, adminMarks.csrf)).status()).toBe(403);
    expect(
      (await postMark(adminMarks.marks[0].id, observerMarks.csrf)).status(),
    ).toBe(404);
    await items(limited)
      .first()
      .getByRole("button", { name: "Marquer comme lue" })
      .click();
    await expect(panel(limited)).toContainText("Non lues dans cette vue: 1");
    expect(
      (await notifications({ source: "radarr-west" }, observer))
        .structuredContent,
    ).toEqual({ coverage: "no-sources", sources: [], items: [] });
    await previewButton(limited).click();
    await expect(digestPanel(limited)).toContainText("Total observé: 2");
    await expect(digestPanel(limited)).not.toContainText("radarr-west");
    const preferencesPath = demo.url + "/api/v1/demo/library/digest-preference";
    expect((await request.get(preferencesPath)).status()).toBe(401);
    const preferences = limited.getByRole("region", {
      name: "Préférences du récapitulatif",
    });
    const openPreferences = () =>
      preferences
        .getByRole("button", { name: "Ouvrir les préférences", exact: true })
        .click();
    await openPreferences();
    const settingsSource = preferences.getByRole("combobox", {
      name: "Source",
    });
    await expect(settingsSource.getByRole("option")).toHaveCount(2);
    await settingsSource.selectOption("sonarr-east");
    await preferences
      .getByRole("combobox", { name: "Type d’observation" })
      .selectOption("schedule-changed");
    await preferences
      .getByRole("combobox", { name: "Fréquence souhaitée" })
      .selectOption("weekly");
    await preferences.getByLabel("Heure souhaitée").fill("07:45");
    await preferences
      .getByRole("combobox", { name: "Fuseau des heures" })
      .selectOption("UTC");
    await preferences
      .getByRole("button", { name: "Enregistrer les préférences" })
      .click();
    await expect(
      preferences.getByText("Préférences de démo enregistrées."),
    ).toBeVisible();
    const simulatedSlot = preferences.getByRole("group", {
      name: "Échéance simulée du récapitulatif",
    });
    await expect(simulatedSlot.locator("time")).toHaveCount(2);
    await expect(simulatedSlot.locator("time").last()).toHaveAttribute(
      "datetime",
      "2026-12-14T07:45:00.000Z",
    );
    const own = await (await limited.request.get(preferencesPath)).json();
    expect(own.preference).toEqual({
      source: "sonarr-east",
      kind: "schedule-changed",
      cadence: "weekly",
      time: "07:45",
      zone: "UTC",
    });
    expect(own.simulation).toEqual({
      referenceAt: "2026-12-10T13:15:00.000Z",
      nextAt: "2026-12-14T07:45:00.000Z",
    });
    const adminSettings = await (
      await page.request.get(preferencesPath)
    ).json();
    expect(adminSettings.preference).toBeNull();
    const simulateBody = {
      action: "simulate",
      at: own.simulation.nextAt,
      expected: own.preference,
    };
    const simulateRequest = (csrfValue) =>
      limited.request.post(preferencesPath, {
        headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrfValue },
        data: simulateBody,
      });
    expect(
      (await request.post(preferencesPath, { data: simulateBody })).status(),
    ).toBe(401);
    expect((await simulateRequest(adminSettings.csrf)).status()).toBe(403);
    const simulateButton = simulatedSlot.getByRole("button", {
      name: "Simuler l’échéance enregistrée",
    });
    await simulateButton.click();
    await expect(simulatedSlot.getByRole("status")).toHaveText(
      "Simulation terminée. Total observé : 1. Rien n’a été envoyé.",
    );
    expect(
      (
        await limited.request.post(preferencesPath, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": adminSettings.csrf },
          data: own.preference,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await limited.request.post(preferencesPath, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": own.csrf },
          data: { ...own.preference, source: "radarr-west" },
        })
      ).status(),
    ).toBe(403);
    await limited.reload();
    await nav(limited, "Notifications").click();
    await openPreferences();
    await expect(settingsSource).toHaveValue("sonarr-east");
    await expect(
      preferences.getByRole("combobox", { name: "Fréquence souhaitée" }),
    ).toHaveValue("weekly");
    await simulateButton.click();
    await expect(simulatedSlot.getByRole("status")).toHaveText(
      "Échéance déjà simulée pour ce compte.",
    );
    await preferences
      .getByRole("button", { name: "Prévisualiser la sélection enregistrée" })
      .click();
    await expect(digestPanel(limited)).toContainText("Total observé: 1");
    await expect(digestPanel(limited)).toContainText("Horaire modifié");
    await expect(digestPanel(limited)).not.toContainText(
      "Fichier nouvellement observé",
    );

    const beforeRevocation = await observerContext.newPage();
    await beforeRevocation.goto(demo.url);
    await nav(beforeRevocation, "Notifications").click();
    await detailsButton(beforeRevocation, "Horaire modifié").click();
    await expect(agendaJump(beforeRevocation)).toBeVisible();
    const { csrf } = await (
      await page.request.get(demo.url + "/api/v1/demo/instance-drafts")
    ).json();
    expect(
      (
        await page.request.post(demo.url + "/api/v1/demo/observer-access", {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: "sonarr-east", expected: true, allow: false },
        })
      ).status(),
    ).toBe(204);
    expect((await postMark(observerId, observerMarks.csrf)).status()).toBe(404);
    expect(
      (await (await limited.request.get(readPath)).json()).history,
    ).toEqual([]);
    expect((await history({}, observer)).structuredContent).toEqual({
      history: [],
    });
    expect(
      (await history({ source: "sonarr-east" }, observer)).structuredContent,
    ).toEqual(
      (await history({ source: "absent-source" }, observer)).structuredContent,
    );

    await agendaJump(beforeRevocation).click();
    await expect(agendaTarget(beforeRevocation)).toContainText(
      agendaUnavailable,
    );
    await expect(agendaTarget(beforeRevocation)).not.toContainText(
      "sonarr-east",
    );
    await beforeRevocation.close();
    await detailsButton(limited, "Horaire modifié").click();
    await expect(
      panel(limited).getByText(detailsUnavailable, { exact: true }),
    ).toBeVisible();
    await expect(detailArea(limited)).toHaveCount(0);
    await expect(items(limited)).toHaveCount(0);
    await simulateButton.click();
    await expect(simulatedSlot.getByRole("status")).toHaveText(
      "Simulation indisponible. Aucun récapitulatif produit.",
    );
    await preferences
      .getByRole("button", { name: "Fermer les préférences" })
      .click();
    await openPreferences();
    await expect(
      preferences.getByText("La source enregistrée n’est plus accessible.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      preferences.getByRole("button", {
        name: "Prévisualiser la sélection enregistrée",
      }),
    ).toBeDisabled();
    const afterLoss = await (await limited.request.get(preferencesPath)).json();
    expect(afterLoss).toMatchObject({
      sources: [],
      preference: null,
      selectionUnavailable: true,
    });
    expect(afterLoss.simulation).toBeNull();
    await expect(simulatedSlot).toHaveCount(0);
    expect(JSON.stringify(afterLoss)).not.toContain("sonarr-east");
    // The preview and list were already on screen before the rights change.
    const rechecked = limited.waitForResponse(readPath);
    await previewButton(limited).click();
    expect((await rechecked).status()).toBe(200);
    await expect(digestPanel(limited)).toContainText("Aucun total calculable.");
    await expect(digestPanel(limited)).not.toContainText(
      "Les Archives de l’Est",
    );
    expect((await preview({}, observer)).structuredContent).toEqual({
      basis: "latest-comparable-pair",
      coverage: "no-sources",
      sources: [],
      total: null,
      omittedExamples: 0,
      groups: [],
    });
    await expect(items(limited)).toHaveCount(0);
    await expect(panel(limited)).not.toContainText("Non lues dans cette vue");
    await expect(panel(limited)).toContainText(
      "Aucune source dans la sélection.",
    );
    expect((await notifications({}, observer)).structuredContent).toEqual({
      coverage: "no-sources",
      sources: [],
      items: [],
    });

    const stillOnList = await page.context().newPage();
    await stillOnList.goto(demo.url);
    await nav(stillOnList, "Notifications").click();
    await expect(detailsButton(stillOnList, "Horaire modifié")).toBeVisible();
    await detailsButton(page, "Horaire modifié").click();
    await expect(agendaJump(page)).toBeVisible();
    const healthState = await (await page.request.get(health)).json();
    expect(
      (
        await page.request.post(health, {
          headers: {
            Origin: demo.url,
            "X-ArrPilot-Csrf": healthState.refreshToken,
          },
          data: { scenario: "calendar-inbox" },
        })
      ).status(),
    ).toBe(204);
    await agendaJump(page).click();
    await expect(agendaTarget(page)).toContainText(agendaUnavailable);
    await expect(agendaTarget(page)).not.toContainText("sonarr-east");
    // The old row is still on screen after another request advances the pair.
    await detailsButton(stillOnList, "Horaire modifié").click();
    await expect(
      panel(stillOnList).getByText(detailsUnavailable, { exact: true }),
    ).toBeVisible();
    await expect(detailArea(stillOnList)).toHaveCount(0);
    await stillOnList.close();
    await nav(page, "Notifications").click();
    await panel(page)
      .getByRole("combobox", { name: "Source" })
      .selectOption("sonarr-east");
    await expect(panel(page)).toContainText(
      "Aucun changement observé dans la sélection.",
    );
    expect(
      (await notifications({ source: "sonarr-east" })).structuredContent,
    ).toMatchObject({ coverage: "complete", items: [] });
    await comparison(page).locator("summary").click();
    await expect(comparison(page)).toContainText(
      "sonarr-east: Aucun changement observé",
    );
    const changeGrant = () =>
      page.request.post(demo.url + "/api/v1/demo/observer-access", {
        headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
        data: { sourceId: "sonarr-east", expected: false, allow: true },
      });
    expect((await changeGrant()).status()).toBe(204);
    const freshHistory = async () =>
      (await (await limited.request.get(readPath)).json()).history;
    expect(await freshHistory()).toEqual([]);
    const capture = (scenario) =>
      page.request.post(health, {
        headers: {
          Origin: demo.url,
          "X-ArrPilot-Csrf": healthState.refreshToken,
        },
        data: { scenario },
      });
    expect((await capture("failure")).status()).toBe(204);
    expect(await freshHistory()).toEqual([]);
    const failedHistory = (await (await page.request.get(readPath)).json())
      .history;
    expect(failedHistory[0].sources).toContainEqual({
      id: "radarr-west",
      counts: null,
    });
    expect((await capture("restore")).status()).toBe(204);
    const afterTwo = await freshHistory();
    expect(afterTwo).toHaveLength(1);
    expect((await history({}, observer)).structuredContent).toEqual({
      history: afterTwo,
    });
    expect((await history({ limit: 1 })).structuredContent.history).toEqual(
      (await (await page.request.get(readPath)).json()).history.slice(0, 1),
    );

    expect(afterTwo[0].sources).toEqual([
      { id: "sonarr-east", counts: { changes: 0, files: 0 } },
    ]);
  } finally {
    if (observerContext) await observerContext.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("previews an explicit group monitoring change by source without changing any series", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--observer"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    const totp = page.getByLabel("Code de vérification");
    await expect(totp).toBeVisible();
    await totp.fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    const year = page.getByRole("textbox", { name: "Année de la série" });
    await year.fill("2022");
    for (const source of ["sonarr-main", "sonarr-east"]) {
      await page
        .getByRole("button", {
          name: new RegExp("Voir les saisons de Latitude Zéro.*" + source),
        })
        .click();
      await page
        .getByRole("button", { name: "Ajouter au suivi groupé" })
        .click();
    }
    const panel = page.getByRole("region", { name: "Aperçu du suivi groupé" });
    const target = panel.getByRole("combobox", { name: "Suivi demandé" });
    const preview = panel.getByRole("button", {
      name: "Prévisualiser le suivi groupé",
    });
    await expect(preview).toBeDisabled();
    await target.selectOption("enable");
    await preview.click();
    const east = panel.getByRole("article", { name: "sonarr-east" });
    const main = panel.getByRole("article", { name: "sonarr-main" });
    await expect(east).toContainText(
      "À modifier : 1 · Inchangées : 0 · Conflits : 0",
    );
    await expect(east).toContainText("Suivi observé : Non suivie");
    await expect(east).toContainText("Suivi simulé : Suivie");
    await expect(east).toContainText("Suivi effectif avant : 0");
    await expect(east).toContainText(
      "Suivi effectif simulé : 1 épisode(s) observé(s).",
    );
    await expect(main).toContainText("Déjà dans l’état voulu");
    await target.selectOption("disable");
    await expect(east).toHaveCount(0);
    await preview.click();
    await expect(main).toContainText("Suivi simulé : Non suivie");
    await expect(east).toContainText("Déjà dans l’état voulu");
    await panel.getByRole("button", { name: "Retirer la demande 1" }).click();
    await expect(main).toHaveCount(0);
    await expect(preview).toBeDisabled();
    await target.selectOption("enable");
    await preview.click();
    await expect(east).toContainText("Suivi observé : Non suivie");

    const names = { title: "Latitude Zéro", year: 2022 };
    const exactMain = {
      ...names,
      source: "sonarr-main",
      seriesId: 21,
      expectedMonitored: true,
    };
    const exactEast = {
      ...names,
      source: "sonarr-east",
      seriesId: 44,
      expectedMonitored: false,
    };
    const input = {
      items: [{ ...exactMain, expectedMonitored: false }, exactEast],
      targetMonitored: true,
    };
    const post = (data) =>
      page.request.post(
        demo.url + "/api/v1/demo/library/series-monitoring-batch-preview",
        {
          headers: { Origin: demo.url },
          data,
        },
      );
    const web = await post(input);
    expect(web.status()).toBe(200);
    expect(web.headers()["cache-control"]).toBe("no-store");
    const result = await web.json();
    expect(result).toEqual({
      rows: [
        {
          index: 0,
          state: "conflict",
          observedMonitored: true,
          simulatedMonitored: null,
          episodeCounts: {
            observed: 1,
            configured: 1,
            effectiveBefore: 1,
            effectiveAfter: null,
          },
        },
        {
          index: 1,
          state: "will-change",
          observedMonitored: false,
          simulatedMonitored: true,
          episodeCounts: {
            observed: 1,
            configured: 1,
            effectiveBefore: 0,
            effectiveAfter: 1,
          },
        },
      ],
    });
    const mcp = async (viewer) =>
      (
        await readCandidateTool(
          request,
          viewer,
          input,
          "preview_demo_series_monitoring_batch",
        )
      ).structuredContent;
    expect(await mcp(demo)).toEqual(result);
    expect(
      await mcp({ ...demo, fixtureMcpToken: demo.fixtureObserver.mcpToken }),
    ).toEqual({ rows: [{ index: 0, state: "unavailable" }, result.rows[1]] });
    expect(
      (await post({ ...input, items: [exactEast, exactEast] })).status(),
    ).toBe(400);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});

test("keeps films and series in one monitoring preview and rechecks access before showing effects", async ({
  page,
  browser,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--observer"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const signIn = async (viewer, account) => {
      await viewer.goto(demo.url);
      await viewer.getByLabel("Adresse e-mail").fill(account.email);
      await viewer.getByLabel("Mot de passe").fill(account.password);
      await viewer.getByRole("button", { name: "Continuer" }).click();
      const totp = viewer.getByLabel("Code de vérification");
      await expect(totp).toBeVisible();
      await totp.fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await viewer.getByRole("button", { name: "Continuer" }).click();
      await expect(viewer).toHaveURL(demo.url + "/");
    };
    await signIn(page, demo);
    await page.goto(demo.url + "/configuration/instances");
    const drafts = await page.request.get(
      demo.url + "/api/v1/demo/instance-drafts",
    );
    expect(drafts.status()).toBe(200);
    const { csrf } = await drafts.json();
    const updateRadarrAccess = async (allow) => {
      const result = await page.request.post(
        demo.url + "/api/v1/demo/observer-access",
        {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: "radarr-main", expected: !allow, allow },
        },
      );
      expect(result.status()).toBe(204);
    };
    await updateRadarrAccess(true);
    observerContext = await browser.newContext();
    const viewer = await observerContext.newPage();
    await signIn(viewer, demo.fixtureObserver);
    await viewer
      .getByRole("button", {
        name: /Voir les saisons de Latitude Zéro.*sonarr-east/,
      })
      .click();
    await viewer
      .getByRole("button", { name: "Ajouter au suivi groupé" })
      .click();
    await viewer.getByRole("button", { name: "Films", exact: true }).click();
    const filmRow = viewer
      .getByRole("row")
      .filter({ hasText: "L’Écho des dunes" })
      .filter({ hasText: "radarr-main" });
    await filmRow
      .getByRole("button", { name: "Ajouter au suivi groupé" })
      .click();
    await viewer.getByRole("button", { name: "Séries", exact: true }).click();
    const bin = viewer.getByRole("region", { name: "Aperçu du suivi groupé" });
    const target = bin.getByRole("combobox", { name: "Suivi demandé" });
    const submit = bin.getByRole("button", {
      name: "Prévisualiser le suivi groupé",
    });
    await expect(submit).toBeDisabled();
    await target.selectOption("disable");
    await submit.click();
    const series = bin.getByRole("article", {
      name: "sonarr-east",
      exact: true,
    });
    const films = bin.getByRole("article", {
      name: "radarr-main",
      exact: true,
    });
    await expect(series).toContainText("Déjà dans l’état voulu");
    await expect(series).toContainText(
      "Suivi effectif simulé : 0 épisode(s) observé(s).",
    );
    await expect(films).toContainText(
      "Fichier film présent, inchangé dans l’aperçu.",
    );
    await expect(films).toContainText("Suivi simulé : Non suivi");
    await expect(films).not.toContainText("Suivi effectif");

    const items = [
      {
        kind: "series",
        source: "sonarr-east",
        seriesId: 44,
        title: "Latitude Zéro",
        year: 2022,
        expectedMonitored: false,
      },
      {
        kind: "movie",
        source: "radarr-main",
        movieId: 31,
        title: "L’Écho des dunes",
        year: 2022,
        expectedMonitored: true,
      },
    ];
    const data = { items, targetMonitored: false };
    const snapshotUrl =
      demo.url + "/api/v1/demo/library/mixed-monitoring-batch-preview";
    const snapshot = async () => {
      const r = await viewer.request.post(snapshotUrl, {
        headers: { Origin: demo.url },
        data,
      });
      expect(r.status()).toBe(200);
      expect(r.headers()["cache-control"]).toBe("no-store");
      return r.json();
    };
    const mcp = async () =>
      (
        await readCandidateTool(
          request,
          { ...demo, fixtureMcpToken: demo.fixtureObserver.mcpToken },
          data,
          "preview_demo_mixed_monitoring_batch",
        )
      ).structuredContent;
    const before = await snapshot();
    expect(before.rows[1]).toEqual({
      index: 1,
      state: "will-change",
      observedMonitored: true,
      simulatedMonitored: false,
      episodeCounts: null,
      filmHasFile: true,
    });
    expect(await mcp()).toEqual(before);
    await updateRadarrAccess(false);
    await submit.click();
    await expect(films).toHaveCount(0);
    await expect(bin).toContainText("Récapitulatif indisponible.");
    await expect(bin).not.toContainText("L’Écho des dunes");
    const after = {
      rows: [before.rows[0], { index: 1, state: "unavailable" }],
    };
    expect(await snapshot()).toEqual(after);
    expect(await mcp()).toEqual(after);

    await series
      .getByRole("button", { name: "Retirer la source sonarr-east du lot" })
      .click();
    await expect(bin.getByRole("article")).toHaveCount(0);
    await expect(submit).toBeDisabled();
    await expect(
      bin.getByRole("button", { name: "Retirer la demande 1" }),
    ).toBeVisible();
    await expect(
      bin.getByRole("button", { name: "Retirer la demande 2" }),
    ).toHaveCount(0);
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});
