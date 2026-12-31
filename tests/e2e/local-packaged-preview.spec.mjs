import process from "node:process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { URL, domainToASCII } from "node:url";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

test("the packaged preview requires two factors and labels the fictional experience", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await expect(
      page.getByText("Prévisualisation locale :", { exact: false }),
    ).toHaveCount(0);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    await expect(
      page.getByText("Prévisualisation locale :", { exact: false }),
    ).toHaveCount(0);
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByRole("heading", { name: "Vue d’ensemble" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "les données affichées sont fictives" }),
    ).toBeVisible();
    await page.getByLabel("Langue", { exact: true }).selectOption("en");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "No Arr instance is connected" }),
    ).toBeVisible();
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

test("the private setup saves disabled drafts after two factors and never reveals keys", async ({
  page,
}) => {
  // This integrated journey exercises the complete two-factor setup, catalogue,
  // queues, history, simulation and replay paths. The 30s default was exceeded
  // near its final assertion under CI load; retain every assertion and the
  // normal per-expect deadline, give only this multi-flow case more wall time.
  test.setTimeout(60_000);
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const key = "fictitious-browser-setup-key";
    const draftsPath = demo.url + "/api/v1/demo/instance-drafts";
    expect((await page.request.get(draftsPath)).status()).toBe(401);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByLabel("Code de vérification")).toBeVisible();
    expect((await page.request.get(draftsPath)).status()).toBe(401);
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByText("Configuration locale privée :", { exact: false }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await expect(
      page.getByRole("heading", { name: "Configurer une instance" }),
    ).toBeVisible();
    const mcpAccount = page.getByRole("textbox", {
      name: "Identifiant de ton compte pour le MCP local",
    });
    await expect(mcpAccount).toBeVisible();
    await expect(mcpAccount).not.toBeEditable();
    await expect(mcpAccount).toHaveValue(demo.adminId);
    await page.getByLabel("Nom", { exact: true }).fill("Sonarr de recette");
    await page
      .getByLabel("Adresse de base (facultative)")
      .fill("https://source.example.invalid/");
    await page.getByLabel("Clé API (facultative)").fill(key);
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    await expect(
      page.getByText("Sonarr de recette", { exact: false }),
    ).toBeVisible();
    await expect(page.getByLabel("Clé API (facultative)")).toHaveValue("");
    await expect(
      page.getByText("Identifiant du brouillon :", { exact: false }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Sonarr de recette", { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Tester la connexion de démonstration",
      }),
    ).not.toBeVisible();
    expect(await page.content()).not.toContain(key);
    const starterRow = page
      .getByRole("listitem")
      .filter({ hasText: "Sonarr de recette" });
    let approvalStarterRequests = 0;
    const countWriteOrRead = (request) => {
      if (request.url().includes("/api/v1/demo/instance-drafts"))
        approvalStarterRequests++;
    };
    page.on("request", countWriteOrRead);
    await starterRow.getByText("Préparer l’approbation locale").click();
    const starter = starterRow.getByRole("textbox", {
      name: "Objet d’approbation à compléter : Sonarr de recette",
    });
    await expect(starter).toBeVisible();
    await expect(starter).not.toBeEditable();
    const starterData = JSON.parse(await starter.inputValue());
    expect(starterData).toEqual({
      draftId: await starterRow.locator("code").textContent(),
      baseUrl: "https://source.example.invalid/",
      address: "",
      keySha256: "",
    });
    expect(await starter.inputValue()).not.toContain(key);
    expect(approvalStarterRequests).toBe(0);
    page.off("request", countWriteOrRead);

    // The browser exercises the actual packaged setup UI. The real approved
    // HTTPS/OAuth path is exercised by arr-tls-channel.test.mjs separately.
    await expect(
      page.getByRole("button", { name: "Lire les profils et les dossiers" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Lot de titres de test" }),
    ).toHaveCount(0);
    await page.getByLabel("Nom", { exact: true }).fill("Radarr de recette");
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await page
      .getByLabel("Adresse de base (facultative)")
      .fill("https://film.example.invalid/");
    await page
      .getByLabel("Clé API (facultative)")
      .fill("fictitious-radarr-browser-key");
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    await expect(
      page.getByText("Radarr de recette", { exact: false }),
    ).toBeVisible();
    const draftRows = page.locator("#draft-rows > li");
    const seriesRow = draftRows.filter({ hasText: "Sonarr de recette" });
    const movieRow = draftRows.filter({ hasText: "Radarr de recette" });
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      const state = await response.json();
      await route.fulfill({
        response,
        json: { ...state, privateReadAvailable: true },
      });
    });
    let calls = 0;
    let exportReviews = 0;
    const mockObservation = "1797339815012." + "a".repeat(64);
    await page.route(
      "**/instance-drafts/private-export-check",
      async (route) => {
        exportReviews++;
        const sources = route.request().postDataJSON().sources;
        expect(sources).toHaveLength(exportReviews === 1 ? 1 : 2);
        expect(
          sources.every(({ observation }) => observation === mockObservation),
        ).toBe(true);
        await route.fulfill({ status: exportReviews < 4 ? 204 : 409 });
      },
    );
    let groupRead = false;
    const episodeSelection = "1797339815012." + "b".repeat(64);
    const episodeCalls = [];
    await page.route("**/instance-drafts/private-episodes", async (route) => {
      episodeCalls.push(route.request().postDataJSON());
      const withDetails = episodeCalls.at(-1).includeFileDetails === true;
      await route.fulfill({
        json: {
          state: "available",
          observedAt: Date.parse("2026-12-17T12:00:00Z"),
          ...(episodeCalls.at(-1).seasonChoice
            ? {
                seasonPreview: {
                  state: "observed",
                  rows: [{ seasonNumber: 1, total: 21, reported: 1 }],
                },
              }
            : {}),
          seasonCoverage: [
            {
              seasonNumber: 0,
              total: 1,
              reported: 0,
              noFileAired: 0,
              noFileFuture: 0,
              noFileDateUnknown: 0,
              unknown: 1,
            },
            {
              seasonNumber: 1,
              total: 21,
              reported: 1,
              noFileAired: 1,
              noFileFuture: 1,
              noFileDateUnknown: 18,
              unknown: 0,
            },
          ],
          episodes: [
            {
              seasonNumber: 0,
              episodeNumber: 1,
              title: "Bonus de recette",
              monitored: false,
              hasFile: null,
              availability: "unknown",
              airDate: null,
              airDateUtc: null,
            },
            ...Array.from({ length: 21 }, (_, i) => ({
              seasonNumber: 1,
              episodeNumber: i + 1,
              title: "Épisode de recette " + (i + 1),
              monitored: true,
              hasFile: i === 0,
              availability:
                ["reported", "noFileAired", "noFileFuture"][i] ??
                "noFileDateUnknown",
              ...(withDetails && i === 0
                ? {
                    declaredFile: {
                      sizeBytes: 345678901,
                      resolution: "1920x1080",
                      technical: {
                        videoCodec: "hevc",
                        dynamicRange: "hdr10",
                        audioTracks: [
                          { codec: "dts", language: "fra", channels: 5.1 },
                        ],
                        subtitleLanguages: ["fra"],
                      },
                      audioSummary: {
                        codec: "dts",
                        channels: 5.1,
                        streamCount: 2,
                        languages: ["fra", "eng"],
                      },
                      quality: {
                        qualityId: 5,
                        customFormatIds: [17],
                        customFormatScore: -5,
                      },
                    },
                  }
                : {}),
              airDate: "2026-01-02",
              airDateUtc:
                i === 1
                  ? "2026-01-02T08:00:00Z"
                  : i === 2
                    ? "2099-01-02T08:00:00Z"
                    : null,
            })),
          ],
        },
      });
    });
    let groupMode = "partial";
    const groupDrafts = [];
    let sonarrId;
    const checks = [];
    await page.route("**/instance-drafts/private-read", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      const { draftId, checkApproval } = route.request().postDataJSON();
      if (checkApproval === true) {
        checks.push(draftId);
        await route.fulfill({
          json: {
            state:
              checks.length === 1 || (groupRead && draftId === sonarrId)
                ? "not-approved"
                : "approval-matched",
          },
        });
        return;
      }
      calls++;
      if (groupRead) {
        groupDrafts.push(draftId);
        if (groupMode === "session" && draftId === sonarrId) {
          await route.fulfill({ status: 401 });
          return;
        }
        if (groupMode === "unavailable") {
          await route.fulfill({
            json: {
              state: "unavailable",
              reason:
                draftId === sonarrId
                  ? "credentials"
                  : "private-upstream-secret",
            },
          });
          return;
        }
        if (groupMode === "empty") {
          await route.fulfill({
            json:
              draftId === sonarrId
                ? {
                    state: "available",
                    kind: "sonarr",
                    observation: mockObservation,
                    library: { series: [] },
                  }
                : {
                    state: "available",
                    kind: "radarr",
                    library: { movies: [] },
                  },
          });
          return;
        }
        await route.fulfill({
          json:
            draftId === sonarrId
              ? groupMode === "partial"
                ? { state: "not-approved" }
                : {
                    state: "available",
                    kind: "sonarr",
                    observation: mockObservation,
                    episodeSelections: { 31: episodeSelection },
                    library: {
                      series: [
                        {
                          id: 31,
                          title: "Film du lot",
                          canonicalId: 31,
                          year: 2026,
                          monitored: false,
                          reportedEpisodeFiles: 3,
                        },
                        {
                          title: "La série du lot",
                          year: 2025,
                          monitored: true,
                        },
                        ...Array.from({ length: 510 }, (_, i) => ({
                          title:
                            i === 509
                              ? '	="ZZ Série du lot 509"'
                              : "ZZ Série du lot " + String(i).padStart(3, "0"),
                          year: 2026,
                          monitored: false,
                        })),
                      ],
                    },
                  }
              : {
                  state: "available",
                  kind: "radarr",
                  observation: mockObservation,
                  library: {
                    movies: [
                      {
                        title: "Film du lot",
                        canonicalId: 31,
                        year: 2026,
                        hasFile: false,
                        monitored: true,
                      },
                      {
                        title: "Film signalé",
                        year: 2026,
                        hasFile: true,
                        monitored: false,
                      },
                    ],
                  },
                },
        });
        return;
      }
      sonarrId = draftId;
      await route.fulfill({
        json:
          calls === 1
            ? {
                state: "available",
                kind: "sonarr",
                library: {
                  series: [
                    ...Array.from({ length: 20 }, (_, i) => ({
                      title: "Série " + i,
                      year: 2026,
                      monitored: i === 0,
                      ...(i === 0 ? { reportedEpisodeFiles: 2 } : {}),
                    })),
                    {
                      title: "L’Île perdue",
                      year: 2024,
                      monitored: true,
                      reportedEpisodeFiles: 0,
                    },
                  ],
                },
              }
            : { state: "unavailable", reason: "catalogue-unreadable" },
      });
    });
    await page.reload();
    const readSource = seriesRow.getByRole("button", {
      name: "Lire la source approuvée : Sonarr de recette",
    });
    await expect(readSource).toBeVisible();
    expect(calls).toBe(0);
    const pageRequests = [];
    let pageUnavailable = false;
    await page.route(
      "**/instance-drafts/private-radarr-page",
      async (route) => {
        const input = route.request().postDataJSON();
        expect(route.request().method()).toBe("POST");
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        pageRequests.push(input);
        if (pageUnavailable) return route.fulfill({ status: 404 });
        if (input.releaseWindow)
          return route.fulfill({
            json: {
              state: "observed",
              kind: "radarr",
              page: 1,
              totalMatches: 0,
              nextPage: null,
              rows: [],
              releaseCoverage: { considered: 3, outside: 2, missing: 1 },
            },
          });

        return route.fulfill({
          json: {
            state: "observed",
            kind: "radarr",
            page: input.page,
            totalMatches: 10_000,
            fileCounts: { reported: 800, none: 8_000, unknown: 1_200 },
            ...(input.includeStatistics
              ? {
                  statistics: {
                    source: input.source,
                    observedAt: "2026-12-28T12:00:00.000Z",
                    scope: "filtered-source-copies",
                    kind: "radarr",
                    titles: 10000,
                    runtime: {
                      basis: "source-declared-title-runtime-minutes",
                      buckets: [
                        "1-30",
                        "31-60",
                        "61-90",
                        "91-120",
                        "121-180",
                        "181-1440",
                      ].map((band) => ({
                        band,
                        count: band === "91-120" ? 4000 : 0,
                      })),
                      unknownTitles: 6000,
                    },
                    technical: {
                      basis:
                        "reported-movie-file-memberships-not-physical-or-track-counts",
                      ...Object.fromEntries(
                        [
                          ["videoCodecs", "hevc"],
                          ["dynamicRanges", "hdr10"],
                          ["audioCodecs", "dts"],
                          ["audioLanguages", "fra"],
                          ["subtitleLanguages", "fra"],
                        ].map(([key, value]) => [
                          key,
                          {
                            buckets: [{ value, count: 400 }],
                            taggedFiles: 400,
                            emptyFiles: 0,
                            unknownFiles: 400,
                            partialFiles: 0,
                            omittedMemberships: 0,
                          },
                        ]),
                      ),
                    },
                    quality: {
                      basis:
                        "source-local-reported-movie-file-quality-not-cross-profile",
                      qualityIds: {
                        buckets: [{ id: 5, count: 400 }],
                        taggedFiles: 400,
                        emptyFiles: 0,
                        unknownFiles: 400,
                        omittedMemberships: 0,
                      },
                      customFormatIds: {
                        buckets: [{ id: 17, count: 300 }],
                        taggedFiles: 300,
                        emptyFiles: 100,
                        unknownFiles: 400,
                        omittedMemberships: 0,
                      },
                      scoreSigns: {
                        negative: 100,
                        zero: 100,
                        positive: 200,
                        unknown: 400,
                      },
                    },
                    monitoring: { monitored: 7000, unmonitored: 3000 },
                    files: { reported: 800, none: 8000, unknown: 1200 },
                    genres: {
                      buckets: [
                        { genre: "drama", count: 400 },
                        { genre: "comedy", count: 300 },
                      ],
                      taggedTitles: 600,
                      emptyTitles: 400,
                      unknownTitles: 9000,
                      basis: "multiple-genre-memberships-closed-vocabulary",
                    },

                    years: {
                      buckets: [{ year: 2026, count: 9900 }],
                      unknown: 100,
                      omittedTitles: 0,
                    },
                    resolution: {
                      buckets: [480, 576, 720, 1080, 2160].map(
                        (resolution) => ({
                          resolution,
                          count: resolution === 2160 ? 500 : 0,
                        }),
                      ),
                      unknownReportedFiles: 300,
                    },
                    storage: {
                      knownReportedFiles: 600,
                      unknownReportedFiles: 200,
                      declaredBytes: "90071992547409930",
                      basis: "source-declared-not-physical-or-deduplicated",
                    },
                  },
                }
              : {}),
            nextPage: input.page === 500 ? null : input.page + 1,
            rows: Array.from({ length: 20 }, (_, i) => ({
              title: "Film paginé " + (20 * (input.page - 1) + i + 1),
              year: 2026,
              monitored: true,
              files: ["reported", "none", "unknown"][i % 3],
              ...(i === 0 ? { reportedResolution: 2160, nativeId: 8 } : {}),
            })),
          },
        });
      },
    );
    const radarrPage = movieRow.locator("details").filter({
      has: page.getByText("Parcourir le catalogue Radarr", { exact: true }),
    });
    await radarrPage
      .getByText("Parcourir le catalogue Radarr", { exact: true })
      .click();
    await expect(
      seriesRow.getByText("Parcourir le catalogue Radarr"),
    ).toHaveCount(0);
    await radarrPage
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(radarrPage.getByRole("listitem")).toHaveCount(20);
    await expect(
      radarrPage.getByText("Film paginé 1 (2026)", { exact: true }),
    ).toBeVisible();
    await radarrPage
      .getByRole("listitem")
      .first()
      .getByRole("button", { name: "Choisir ce média" })
      .click();
    const selectedEvidence = movieRow
      .locator("details")
      .filter({ has: page.getByText("Suivi d’un média", { exact: true }) });
    await expect(selectedEvidence.getByRole("spinbutton")).toHaveValue("8");
    await expect(selectedEvidence.getByRole("status")).toHaveText("");
    await selectedEvidence
      .getByText("Suivi d’un média", { exact: true })
      .click();
    const fileSummary = radarrPage.getByText(
      "Fichiers pour l’ensemble des résultats : signalés 800 · non signalés 8000 · état inconnu 1200",
      { exact: true },
    );
    await expect(fileSummary).toBeVisible();
    for (const [index, status] of [
      [0, "Fichier signalé par Radarr"],
      [1, "Aucun fichier signalé par Radarr"],
      [2, "État du fichier inconnu"],
    ]) {
      await expect(
        radarrPage
          .getByRole("listitem")
          .nth(index)
          .getByText(status, { exact: true }),
      ).toBeVisible();
    }
    await expect(
      radarrPage.getByText("Résolution déclarée : 2160p", { exact: true }),
    ).toHaveCount(1);
    await expect(
      radarrPage.getByText("Résolution inconnue", { exact: true }).first(),
    ).toBeVisible();
    await radarrPage.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      radarrPage.getByText("Film paginé 21 (2026)", { exact: true }),
    ).toBeVisible();
    await expect(radarrPage.getByRole("listitem")).toHaveCount(20);
    const targetPage = radarrPage.getByRole("spinbutton", {
      name: "Numéro de page",
    });
    const direct = radarrPage.getByRole("button", { name: "Aller à la page" });
    await expect(targetPage).toHaveAttribute("max", "500");
    await targetPage.fill("501");
    await direct.click();
    expect(pageRequests).toHaveLength(2);
    await targetPage.fill("500");
    await direct.click();
    await expect(radarrPage.getByText("Page 500 · 10000 films")).toBeVisible();
    await expect(
      radarrPage.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();
    await radarrPage.getByRole("spinbutton", { name: "Année" }).fill("2026");
    await radarrPage
      .getByRole("combobox", { name: "Suivi" })
      .selectOption("unmonitored");
    await radarrPage
      .getByRole("combobox", { name: "État du fichier" })
      .selectOption("unknown");
    await expect(targetPage).toBeDisabled();
    await expect(fileSummary).toHaveCount(0);
    await radarrPage
      .getByRole("searchbox", { name: "Titre ou identifiant TMDB" })
      .fill("tmdb:123");
    await expect(radarrPage.getByRole("listitem")).toHaveCount(0);
    pageUnavailable = true;
    await radarrPage
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(
      radarrPage.getByText("Catalogue indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(
      radarrPage.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();
    expect(pageRequests.map(({ page, title }) => [page, title])).toEqual([
      [1, undefined],
      [2, undefined],
      [500, undefined],
      [1, "tmdb:123"],
    ]);
    expect(pageRequests.at(-1)).toMatchObject({
      year: 2026,
      monitoring: "unmonitored",
      fileState: "unknown",
    });
    pageUnavailable = false;
    const searchRadarr = radarrPage.getByRole("button", {
      name: "Rechercher",
      exact: true,
    });
    const dateStart = radarrPage.getByLabel("Début de période");
    const dateEnd = radarrPage.getByLabel("Fin de période");
    await dateStart.fill("2026-12-31");
    await dateEnd.fill("2026-12-30");
    await searchRadarr.click();
    await expect(
      radarrPage.getByText(
        "Choisis une période chronologique de 1 à 366 jours.",
      ),
    ).toBeVisible();
    expect(pageRequests).toHaveLength(4);
    await dateEnd.fill("2027-01-01");
    await radarrPage.getByLabel("Résolution du fichier").selectOption("2160");
    await radarrPage.getByLabel("Type de sortie").selectOption("digitalOn");
    await searchRadarr.click();
    const coverage = radarrPage.getByText(
      "Pour cette période : 0 dans la période · 2 hors période · 1 sans date de sortie connue",
    );
    await expect(coverage).toBeVisible();
    expect(pageRequests.at(-1)).toMatchObject({
      page: 1,
      resolution: 2160,
      releaseWindow: {
        from: "2026-12-31",
        to: "2027-01-01",
        kind: "digitalOn",
      },
    });
    await dateEnd.fill("2027-01-02");
    await expect(coverage).toHaveCount(0);
    await dateStart.fill("");
    await dateEnd.fill("");
    await radarrPage.getByLabel("Type de sortie").selectOption("");
    await radarrPage.getByLabel("Résolution du fichier").selectOption("");
    await radarrPage.getByLabel("Suivi").selectOption("");
    await radarrPage.getByLabel("État du fichier").selectOption("");
    await radarrPage.getByRole("spinbutton", { name: "Année" }).fill("");
    await radarrPage
      .getByRole("searchbox", { name: "Titre ou identifiant TMDB" })
      .fill("");
    await radarrPage.getByLabel("Statistiques des résultats").check();
    await searchRadarr.click();
    const statistics = radarrPage.getByText("Statistiques de cette source", {
      exact: true,
    });
    await expect(statistics).toBeVisible();
    await expect(
      radarrPage.getByText("Genres (plusieurs par titre) :", { exact: false }),
    ).toContainText("drama : 400");
    await expect(
      radarrPage.getByText("Durée déclarée (minutes) :", { exact: false }),
    ).toContainText("91-120 : 4000");
    await expect(
      radarrPage.getByText("Codecs vidéo (fichiers avec déclaration", {
        exact: false,
      }),
    ).toContainText("hevc : 400");
    await expect(
      radarrPage.getByText("Langues audio (fichiers avec déclaration", {
        exact: false,
      }),
    ).toContainText("inconnus : 400");
    await expect(
      radarrPage.getByText("Qualités déclarées (ID local)", { exact: false }),
    ).toContainText("5 : 400");
    await expect(
      radarrPage.getByText("Formats personnalisés (ID local)", {
        exact: false,
      }),
    ).toContainText("17 : 300");
    await expect(
      radarrPage.getByText("Scores de formats déclarés", { exact: false }),
    ).toContainText("Non comparables entre profils");
    expect(pageRequests.at(-1)).toMatchObject({
      page: 1,
      includeStatistics: true,
    });
    await expect(
      radarrPage.getByText("Film(s) suivis : 7000 · non suivis : 3000", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      radarrPage.getByText("Taille déclarée (sous-total connu) :", {
        exact: false,
      }),
    ).toContainText("taille inconnue : 200");
    await expect(
      radarrPage.getByText("Ni occupation physique du disque", {
        exact: false,
      }),
    ).toBeVisible();
    await radarrPage
      .getByRole("searchbox", { name: "Titre ou identifiant TMDB" })
      .fill("autre");
    await expect(statistics).toBeHidden();

    await radarrPage
      .getByText("Parcourir le catalogue Radarr", { exact: true })
      .click();
    await page.unroute("**/instance-drafts/private-radarr-page");
    const queueStates = [
      "queued",
      "delayed",
      "downloading",
      "paused",
      "import-blocked",
      "import-pending",
      "importing",
      "import-reported",
      "transfer-reported-complete",
      "failure-pending",
      "failure",
      "ignored",
      "client-unavailable",
      "warning",
      "fallback",
      "unknown",
    ];
    const historyEvents = [
      "grab-recorded",
      "import-recorded",
      "failure-recorded",
      "ignored-recorded",
      "file-removal-recorded",
      "file-rename-recorded",
      "folder-import-recorded",
      "unknown",
    ];
    const summaryCounts = (keys, active) =>
      Object.fromEntries(keys.map((key) => [key, key === active ? 1 : 0]));
    const oneQueueSummary = (state, size, remaining) => ({
      scope: "current-page-entries-not-deduplicated",
      entries: 1,
      states: summaryCounts(queueStates, state),
      sizeKnownEntries: size === null ? 0 : 1,
      sizeBytes: size,
      remainingKnownEntries: remaining === null ? 0 : 1,
      remainingBytes: remaining,
    });
    const emptyQueueSummary = {
      scope: "current-page-entries-not-deduplicated",
      entries: 0,
      states: summaryCounts(queueStates, ""),
      sizeKnownEntries: 0,
      sizeBytes: null,
      remainingKnownEntries: 0,
      remainingBytes: null,
    };
    let queueReads = 0;
    await page.route("**/instance-drafts/private-queue", async (route) => {
      queueReads++;
      const input = route.request().postDataJSON();
      expect(input.page).toBe(1);
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      if (queueReads > 2) return route.fulfill({ status: 404 });
      if (queueReads === 2) {
        expect(input.filters).toEqual({
          nativeStatus: "paused",
          protocol: "torrent",
        });
        return route.fulfill({
          json: {
            state: "observed",
            kind: "radarr",
            page: 1,
            totalRecords: 0,
            nextPage: null,
            beyondPageLimit: false,
            observedAt: "2026-01-01T00:01:00.000Z",
            rows: [],
            pageSummary: emptyQueueSummary,
            appliedFilters: input.filters,
          },
        });
      }
      return route.fulfill({
        json: {
          state: "observed",
          kind: "radarr",
          page: 1,
          totalRecords: 1,
          nextPage: null,
          beyondPageLimit: false,
          observedAt: "2026-01-01T00:00:00.000Z",
          pageSummary: oneQueueSummary("downloading", 100, 50),
          rows: [
            {
              queueId: 3,
              label: "Transfert fictif",
              state: "downloading",
              progress: 50,
              sizeBytes: 100,
              remainingBytes: 50,
              telemetry: {
                nativeStatus: "downloading",
                nativeTrackedState: "downloading",
                attention: "warning",
                nativeMessageReported: true,
                protocol: "torrent",
                reportedResolution: 2160,
                addedAt: "2025-12-31T23:00:00.000Z",
                estimatedCompletionAt: "2026-01-01T01:00:00.000Z",
                estimateProvenance: "native",
              },
            },
          ],
        },
      });
    });
    const queuePanel = movieRow.locator("details").filter({
      has: page.getByText("File de téléchargement", { exact: true }),
    });
    await queuePanel
      .getByText("File de téléchargement", { exact: true })
      .click();
    expect(queueReads).toBe(0);
    await queuePanel.getByRole("button", { name: "Lire la file" }).click();
    await expect(queuePanel.getByText("Transfert fictif")).toBeVisible();
    await expect(queuePanel.getByText("50%", { exact: false })).toBeVisible();
    await expect(
      queuePanel.getByRole("status").locator("time"),
    ).toHaveAttribute("datetime", "2026-01-01T00:00:00.000Z");
    await expect(
      queuePanel.getByText("Restant : 50 octets", { exact: false }),
    ).toBeVisible();
    await expect(
      queuePanel.getByText("Fin estimée par Arr : ", { exact: false }),
    ).toBeVisible();
    await expect(
      queuePanel.getByText("Sur cette page uniquement : 1 entrée", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      queuePanel.getByText("Message disponible dans Arr", { exact: false }),
    ).toBeVisible();
    await page.route("**/instance-drafts/private-history", async (route) => {
      const input = route.request().postDataJSON();
      expect(input.relatedTo).toEqual({ page: 1, queueId: 3 });
      expect(input.filters).toBeUndefined();
      await route.fulfill({
        json: {
          state: "observed",
          kind: "radarr",
          page: 1,
          totalRecords: 1,
          nextPage: null,
          beyondPageLimit: false,
          observedAt: "2026-01-03T00:00:00.000Z",
          fileEvidence: "not-checked",
          receiptCorrelation: "not-established",
          relatedHistory: {
            anchor: input.relatedTo,
            media: { kind: "movie", movieId: 5 },
            identity: "same-source-native-transfer-and-media",
          },
          rows: [
            {
              eventId: 27,
              event: "grab-recorded",
              occurredAt: "2026-01-02T00:00:00.000Z",
              media: {
                kind: "movie",
                movieId: 5,
                title: "Historique du transfert fictif",
              },
              reportedResolution: 2160,
            },
          ],
        },
      });
    });
    await queuePanel
      .getByRole("button", { name: "Voir l’historique de ce transfert" })
      .click();
    const linkedHistory = movieRow.locator("details").filter({
      has: page.getByText("Historique des téléchargements", { exact: true }),
    });
    await expect(
      linkedHistory.getByText(
        "Même transfert déclaré (file, entrée n°3). Ni état final ni fichier prouvé.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      linkedHistory.getByText("Historique du transfert fictif", {
        exact: true,
      }),
    ).toBeVisible();
    await linkedHistory
      .getByText("Historique des téléchargements", { exact: true })
      .click();
    await page.unroute("**/instance-drafts/private-history");
    await queuePanel
      .getByRole("combobox", { name: "Statut natif" })
      .selectOption("paused");
    await queuePanel
      .getByRole("combobox", { name: "Protocole natif" })
      .selectOption("torrent");
    await expect(queuePanel.getByText("Transfert fictif")).toHaveCount(0);
    expect(queueReads).toBe(1);
    await queuePanel.getByRole("button", { name: "Lire la file" }).click();
    const queueStatus = queuePanel.getByRole("status");
    await expect(queueStatus).toHaveText(
      /^Aucun transfert signalé\. · .+ UTC · filtré par Arr$/,
    );
    await expect(queueStatus.locator("time")).toHaveAttribute(
      "datetime",
      "2026-01-01T00:01:00.000Z",
    );
    await expect(queuePanel.getByRole("listitem")).toHaveCount(0);
    await expect(
      queuePanel.getByText("Sur cette page uniquement : 0 entrées", {
        exact: false,
      }),
    ).toBeVisible();
    await queuePanel.getByRole("button", { name: "Lire la file" }).click();
    await expect(
      queuePanel.getByText("File indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(queuePanel.getByRole("listitem")).toHaveCount(0);
    await expect(
      queuePanel.getByText("Sur cette page uniquement", { exact: false }),
    ).toHaveCount(0);
    await queuePanel
      .getByText("File de téléchargement", { exact: true })
      .click();
    await page.unroute("**/instance-drafts/private-queue");
    let pairReads = 0;
    await page.route("**/instance-drafts/private-queue-pair", async (route) => {
      pairReads++;
      const input = route.request().postDataJSON();
      expect(input.firstSource).not.toBe(input.secondSource);
      expect(input.firstPage).toBe(1);
      expect(input.secondPage).toBe(1);
      expect(input.filters).toEqual({ nativeStatus: "queued" });
      const left = {
        state: "observed",
        kind: "sonarr",
        page: 1,
        totalRecords: 1,
        nextPage: null,
        beyondPageLimit: false,
        observedAt: "2026-01-01T00:00:00.000Z",
        pageSummary: oneQueueSummary("queued", null, null),
        appliedFilters: input.filters,
        rows: [
          {
            queueId: 1,
            label: "Transfert partagé",
            state: "queued",
            progress: null,
            sizeBytes: null,
            remainingBytes: null,
          },
        ],
      };
      const right = { ...left, kind: "radarr" };
      return route.fulfill({
        json:
          pairReads === 1
            ? {
                state: "observed",
                first: left,
                second: right,
                reportedEntries: 2,
                observedSources: 2,
                identity: "per-source-not-deduplicated",
              }
            : {
                state: "partial",
                first: left,
                second: { state: "unavailable" },
                reportedEntries: 1,
                observedSources: 1,
                identity: "per-source-not-deduplicated",
              },
      });
    });
    const pair = page.getByRole("region", {
      name: "Files de téléchargement sélectionnées",
    });
    const readQueues = pair.getByRole("button", {
      name: "Lire les deux files",
    });
    await expect(readQueues).toBeDisabled();
    await pair
      .getByRole("combobox", { name: "Première source" })
      .selectOption({ label: "Sonarr de recette (Sonarr)" });
    await pair
      .getByRole("combobox", { name: "Deuxième source" })
      .selectOption({ label: "Radarr de recette (Radarr)" });
    await pair
      .getByRole("combobox", { name: "Statut natif" })
      .selectOption("queued");
    expect(pairReads).toBe(0);
    await readQueues.click();
    await expect(
      pair.getByText(
        "2 / 2 sources lues · 2 entrées signalées (non dédupliquées).",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      pair.getByText("Transfert partagé", { exact: true }),
    ).toHaveCount(2);
    await readQueues.click();
    await expect(
      pair.getByText(
        "1 / 2 sources lues · 1 entrée signalée (non dédupliquée).",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      pair.getByText("Transfert partagé", { exact: true }),
    ).toHaveCount(1);
    await expect(
      pair.getByText("Sur cette page uniquement : 1 entrée", { exact: false }),
    ).toHaveCount(1);
    await pair
      .getByRole("combobox", { name: "Deuxième source" })
      .selectOption("");
    await expect(
      pair.getByText("Transfert partagé", { exact: true }),
    ).toHaveCount(0);
    await expect(readQueues).toBeDisabled();
    await page.unroute("**/instance-drafts/private-queue-pair");
    let historyReads = 0;
    await page.route("**/instance-drafts/private-history", async (route) => {
      const input = route.request().postDataJSON();
      if (!input.relatedTo) historyReads++;
      expect(input.page).toBe(1);
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      if (input.relatedTo) {
        expect(input.filters).toBeUndefined();
        expect(input.relatedTo).toEqual({
          page: 1,
          eventId: 1,
          filters: { event: "import-recorded" },
        });
      } else expect(input.filters).toEqual({ event: "import-recorded" });
      return route.fulfill({
        json: {
          state: "observed",
          kind: "radarr",
          page: 1,
          totalRecords: 2,
          nextPage: null,
          beyondPageLimit: false,
          observedAt: "2026-01-03T00:00:00.000Z",
          fileEvidence: "not-checked",
          receiptCorrelation: "not-established",
          appliedFilters: input.filters,
          ...(input.relatedTo
            ? {
                relatedHistory: {
                  anchor: input.relatedTo,
                  media: { kind: "movie", movieId: 5 },
                  identity: "same-source-native-transfer-and-media",
                },
              }
            : {}),
          pageSummary: {
            scope: "current-page-events",
            entries: 2,
            events: {
              ...summaryCounts(historyEvents, "import-recorded"),
              "import-recorded": 2,
            },
            datedEntries: 2,
            earliestOccurredAt: "2026-01-02T00:00:00.000Z",
            latestOccurredAt: "2026-01-02T00:02:00.000Z",
          },
          nativeEventGroups: {
            scope: "current-history-page",
            eligibleEvents: 2,
            identityKnownEvents: 2,
            singletonIdentityEvents: 0,
            groups: [
              {
                eventIds: [1, historyReads === 1 ? 2 : 99],
                evidence: ["import-recorded"],
                multipleReportedOutcomes: false,
                datedEvents: 2,
                earliestOccurredAt: "2026-01-02T00:00:00.000Z",
                latestOccurredAt: "2026-01-02T00:02:00.000Z",
                eventSpanSeconds: 120,
              },
            ],
          },
          rows: [
            {
              eventId: 1,
              event: "import-recorded",
              occurredAt: "2026-01-02T00:00:00.000Z",
              media: {
                kind: "movie",
                movieId: 5,
                title: "Film importé en recette",
              },
              reportedResolution: 2160,
            },
            {
              eventId: 2,
              event: "import-recorded",
              occurredAt: "2026-01-02T00:02:00.000Z",
              media: {
                kind: "movie",
                movieId: 5,
                title: "Film importé en recette (second événement)",
              },
              reportedResolution: 2160,
            },
          ],
        },
      });
    });
    const historyPanel = movieRow.locator("details").filter({
      has: page.getByText("Historique des téléchargements", { exact: true }),
    });
    await historyPanel
      .getByText("Historique des téléchargements", { exact: true })
      .click();
    await historyPanel
      .getByRole("combobox", { name: "Type d’événement natif" })
      .selectOption("import-recorded");
    expect(historyReads).toBe(0);
    const readHistory = historyPanel.getByRole("button", {
      name: "Lire l’historique",
    });
    await readHistory.click();
    await expect(
      historyPanel.getByText("Film importé en recette", { exact: true }),
    ).toBeVisible();
    await expect(historyPanel.getByRole("listitem").first()).toContainText(
      "Importation enregistrée",
    );
    await expect(historyPanel.locator("li time").first()).toHaveAttribute(
      "datetime",
      "2026-01-02T00:00:00.000Z",
    );
    await expect(
      historyPanel.getByText("Sur cette page uniquement : 2 événements", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      historyPanel.getByText(
        "Identités natives sur cette page : 2/2 événements éligibles · groupes liés : 1",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      historyPanel.getByText(
        "Événements liés : #1, #2 · Importation enregistrée · Écart entre événements : 120 s",
        { exact: true },
      ),
    ).toBeVisible();
    await historyPanel
      .getByRole("button", { name: "Voir les événements de ce transfert" })
      .first()
      .click();
    await expect(
      historyPanel.getByText(
        "Même transfert déclaré (événement n°1). Ni état final ni fichier prouvé.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      historyPanel.getByRole("button", {
        name: "Retour à l’historique général",
      }),
    ).toBeVisible();
    await expect(
      historyPanel.getByRole("button", {
        name: "Voir les événements de ce transfert",
      }),
    ).toHaveCount(0);
    await historyPanel
      .getByRole("button", { name: "Retour à l’historique général" })
      .click();
    await expect(
      historyPanel.getByText("Historique indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(historyPanel.getByRole("listitem")).toHaveCount(0);
    await expect(
      historyPanel.getByText("Événements liés :", { exact: false }),
    ).toHaveCount(0);
    await historyPanel
      .getByText("Historique des téléchargements", { exact: true })
      .click();
    await page.unroute("**/instance-drafts/private-history");
    let mediaReads = 0;
    await page.route(
      "**/instance-drafts/private-media-evidence",
      async (route) => {
        mediaReads++;
        const input = route.request().postDataJSON();
        expect(input).toMatchObject({
          kind: "radarr",
          nativeId: 8,
          queuePage: 1,
          historyPage: 1,
          queueFilters: { nativeStatus: "downloading" },
          historyFilters: { event: "ignored-recorded" },
        });
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        await route.fulfill({
          json: {
            state:
              mediaReads === 1 || mediaReads === 4 ? "partial" : "observed",
            source: input.source,
            media: {
              kind: "radarr",
              nativeId: 8,
              title: "Média précis de recette",
              fileState: "reported",
              episodeFileCount: null,
              observedAt: "2026-01-03T00:00:00.000Z",
            },
            queue:
              mediaReads === 4
                ? { state: "unavailable" }
                : {
                    state: "observed",
                    kind: "radarr",
                    page: 1,
                    nextPage: null,
                    totalRecords: mediaReads === 1 ? 0 : 1,
                    beyondPageLimit: false,
                    observedAt: "2026-01-03T00:00:00.000Z",
                    rows:
                      mediaReads === 1
                        ? []
                        : [
                            {
                              queueId: 31,
                              label: "Transfert exact de recette",
                              state: "downloading",
                              progress: 80,
                              sizeBytes: 100,
                              remainingBytes: 20,
                            },
                          ],
                    pageSummary:
                      mediaReads === 1
                        ? emptyQueueSummary
                        : oneQueueSummary("downloading", 100, 20),
                    appliedFilters: input.queueFilters,
                  },
            history:
              mediaReads === 1
                ? { state: "unavailable" }
                : {
                    state: "observed",
                    kind: "radarr",
                    page: 1,
                    nextPage: null,
                    totalRecords: mediaReads === 4 ? 2 : 1,
                    beyondPageLimit: false,
                    observedAt: "2026-01-03T00:00:00.000Z",
                    fileEvidence: "not-checked",
                    receiptCorrelation: "not-established",
                    appliedFilters: input.historyFilters,
                    ...(mediaReads === 4
                      ? {
                          nativeEventGroups: {
                            scope: "current-history-page",
                            eligibleEvents: 2,
                            identityKnownEvents: 2,
                            singletonIdentityEvents: 0,
                            groups: [
                              {
                                eventIds: [41, 42],
                                evidence: ["ignored-recorded"],
                                multipleReportedOutcomes: false,
                                datedEvents: 2,
                                earliestOccurredAt: "2026-01-02T00:00:00.000Z",
                                latestOccurredAt: "2026-01-02T00:01:00.000Z",
                                eventSpanSeconds: 60,
                              },
                            ],
                          },
                        }
                      : {}),
                    rows: [
                      {
                        eventId: 41,
                        event: "ignored-recorded",
                        occurredAt: "2026-01-02T00:00:00.000Z",
                        media: {
                          kind: "movie",
                          movieId: 8,
                          title: "Média précis de recette",
                        },
                        reportedResolution: null,
                      },
                      ...(mediaReads === 4
                        ? [
                            {
                              eventId: 42,
                              event: "ignored-recorded",
                              occurredAt: "2026-01-02T00:01:00.000Z",
                              media: {
                                kind: "movie",
                                movieId: 8,
                                title: "Média précis de recette",
                              },
                              reportedResolution: null,
                            },
                          ]
                        : []),
                    ],
                  },
            identity: "same-source-media-only",
            diskEvidence: "not-checked",
            transferCorrelation:
              mediaReads === 1 || mediaReads === 4
                ? "not-established"
                : "native-page-links",
            ...(mediaReads === 1 || mediaReads === 4
              ? {}
              : {
                  nativeTransferLinks: {
                    scope: "current-queue-and-history-pages",
                    linkableQueueEntries: 1,
                    linkableHistoryEvents: 1,
                    ambiguousQueueEntries: 0,
                    links: [
                      { queueId: 31, eventId: mediaReads === 2 ? 41 : 99 },
                    ],
                  },
                }),
          },
        });
      },
    );
    const evidencePanel = movieRow
      .locator("details")
      .filter({ has: page.getByText("Suivi d’un média", { exact: true }) });
    await evidencePanel.getByText("Suivi d’un média", { exact: true }).click();
    const mediaButton = evidencePanel.getByRole("button", {
      name: "Lire le suivi",
    });
    await evidencePanel.getByRole("spinbutton").fill("");
    await expect(mediaButton).toBeDisabled();
    await evidencePanel.getByRole("spinbutton").fill("8");
    await evidencePanel
      .getByRole("combobox", { name: "Statut natif" })
      .selectOption("downloading");
    await evidencePanel
      .getByRole("combobox", { name: "Type d’événement natif" })
      .selectOption("ignored-recorded");
    expect(mediaReads).toBe(0);
    await mediaButton.click();
    await expect(evidencePanel.getByRole("status")).toHaveText(
      "Observations partielles.",
    );
    await expect(
      evidencePanel.getByText("Média précis de recette", { exact: false }),
    ).toBeVisible();
    await expect(
      evidencePanel.getByText("Lecture indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(
      evidencePanel.getByText("Sur cette page uniquement : 0 entrées", {
        exact: false,
      }),
    ).toBeVisible();
    await mediaButton.click();
    await expect(evidencePanel.getByRole("status")).toHaveText(
      "Observations disponibles.",
    );
    await expect(
      evidencePanel.getByText(
        "Identité native concordante sur ces pages : file n°31 ↔ événement n°41",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      evidencePanel.getByRole("listitem").filter({ hasText: "File n°31" }),
    ).toBeVisible();
    await expect(
      evidencePanel.getByRole("listitem").filter({ hasText: "Événement n°41" }),
    ).toBeVisible();
    await mediaButton.click();
    await expect(evidencePanel.getByRole("status")).toHaveText(
      "Média indisponible.",
    );
    await expect(
      evidencePanel.getByText("Identité native concordante", { exact: false }),
    ).toHaveCount(0);
    await mediaButton.click();
    await expect(evidencePanel.getByRole("status")).toHaveText(
      "Observations partielles.",
    );
    await expect(
      evidencePanel.getByText(
        "Événements liés : #41, #42 · Téléchargement ignoré signalé · Écart entre événements : 60 s",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      evidencePanel.getByText("Lecture indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(
      evidencePanel.getByText("Identité native concordante sur ces pages", {
        exact: false,
      }),
    ).toHaveCount(0);
    await evidencePanel.getByRole("spinbutton").fill("9");
    await expect(
      evidencePanel.getByText("Événements liés :", { exact: false }),
    ).toHaveCount(0);
    await expect(
      evidencePanel.getByText("Média précis de recette", { exact: false }),
    ).toHaveCount(0);
    await evidencePanel.getByText("Suivi d’un média", { exact: true }).click();
    await page.unroute("**/instance-drafts/private-media-evidence");

    const destinationCalls = [];
    const profile = { id: 11, name: "Profil de test" };
    const folder = { id: 21, path: "/dossier-test" };
    const proof = "x".repeat(43);
    await page.route(
      "**/instance-drafts/private-destination",
      async (route) => {
        const input = route.request().postDataJSON();
        destinationCalls.push(input);
        const { source, kind, candidate, choice } = input;
        expect(route.request().method()).toBe("POST");
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        const base = { source, kind, candidate, mode: "read-only" };
        await route.fulfill({
          json:
            candidate.id === 401
              ? {
                  ...base,
                  state: "blocked",
                  registration: { state: "existing", nativeId: 31 },
                }
              : choice
                ? {
                    ...base,
                    state: "preview",
                    destination: {
                      state: "confirmed",
                      profile: { state: "confirmed", value: profile },
                      folder: { state: "confirmed", value: folder },
                    },
                  }
                : {
                    ...base,
                    state: "references",
                    proof,
                    references: {
                      profiles: { state: "available", rows: [profile] },
                      folders: { state: "available", rows: [folder] },
                    },
                  },
        });
      },
    );
    const destination = seriesRow
      .locator("details")
      .filter({ hasText: "Prévisualiser une destination par identifiant" });
    await destination
      .getByText("Prévisualiser une destination par identifiant", {
        exact: true,
      })
      .click();
    const idField = destination.getByRole("spinbutton", {
      name: "Identifiant TVDB",
    });
    const inspectDestination = destination.getByRole("button", {
      name: "Vérifier sur cette source",
    });
    await idField.fill("401");
    await inspectDestination.click();
    await expect(
      destination.getByText("Ce titre existe déjà sur cette source."),
    ).toBeVisible();
    await expect(destination.getByRole("combobox")).toHaveCount(0);
    await idField.fill("402");
    await inspectDestination.click();
    const see = destination.getByRole("button", {
      name: "Voir la destination",
    });
    await expect(see).toBeDisabled();
    await destination
      .getByRole("combobox", { name: "Profil", exact: true })
      .selectOption({ label: profile.name });
    await destination
      .getByRole("combobox", { name: "Dossier", exact: true })
      .selectOption({ label: folder.path });
    await see.click();
    await expect(
      destination.getByText(
        "Destination confirmée : Profil de test · /dossier-test. Aucun ajout effectué.",
      ),
    ).toBeVisible();
    expect(
      destinationCalls.map(({ candidate, choice }) => [candidate, choice]),
    ).toEqual([
      [{ service: "tvdb", id: 401 }, undefined],
      [{ service: "tvdb", id: 402 }, undefined],
      [
        { service: "tvdb", id: 402 },
        { proof, profile, folder },
      ],
    ]);
    await idField.fill("403");
    await expect(destination.getByText(/Destination confirmée/u)).toHaveCount(
      0,
    );
    await destination
      .getByText("Prévisualiser une destination par identifiant", {
        exact: true,
      })
      .click();
    const check = seriesRow.getByRole("button", {
      name: "Vérifier l’approbation locale : Sonarr de recette",
    });
    await check.click();
    await expect(
      seriesRow.getByText(
        "Aucune approbation locale ne correspond à ce brouillon.",
      ),
    ).toBeVisible();
    await check.click();
    await expect(
      seriesRow.getByText(
        "Approbation locale vérifiée. Cette vérification ne contacte pas la source.",
      ),
    ).toBeVisible();
    expect(checks).toHaveLength(2);
    expect(checks[0]).toBe(checks[1]);
    expect(calls).toBe(0);
    await readSource.click();
    const titlesRead = seriesRow.getByRole("region", {
      name: "Titres lus : Sonarr de recette",
    });
    await expect(
      titlesRead.getByText("Titres 1 à 20 sur 21 · Page 1 sur 2."),
    ).toBeVisible();
    await expect(titlesRead.getByText("L’Île perdue")).toHaveCount(0);
    await expect(
      titlesRead.getByText("Suivi · 2 fichiers d’épisodes signalés par Sonarr"),
    ).toBeVisible();
    await expect(
      titlesRead
        .getByText("Non suivi · Information sur les fichiers non fournie")
        .first(),
    ).toBeVisible();
    const previousPage = titlesRead.getByRole("button", {
      name: "Page précédente",
    });
    const nextPage = titlesRead.getByRole("button", { name: "Page suivante" });
    await expect(previousPage).toBeDisabled();
    await nextPage.click();
    await expect(
      titlesRead.getByText("Titres 21 à 21 sur 21 · Page 2 sur 2."),
    ).toBeVisible();
    await expect(titlesRead.getByText("L’Île perdue (2024)")).toBeVisible();
    await expect(nextPage).toBeDisabled();
    await previousPage.click();
    await expect(titlesRead.getByText("L’Île perdue")).toHaveCount(0);
    await nextPage.click();
    const yearFilter = titlesRead.getByRole("combobox", {
      name: "Année des titres lus",
    });
    await yearFilter.selectOption("2024");
    await expect(
      titlesRead.getByText("Titres 1 à 1 sur 1 · Page 1 sur 1."),
    ).toBeVisible();
    await expect(nextPage).toBeHidden();
    await yearFilter.selectOption("");
    const monitoring = titlesRead.getByRole("combobox", {
      name: "Suivi des titres lus",
    });
    const files = titlesRead.getByRole("combobox", {
      name: "Fichiers des titres lus",
    });
    await monitoring.selectOption("monitored");
    await expect(
      titlesRead.getByText("Titres 1 à 2 sur 2 · Page 1 sur 1."),
    ).toBeVisible();
    await files.selectOption("none");
    await expect(
      titlesRead.getByText(
        "Suivi · Aucun fichier d’épisode signalé par Sonarr",
      ),
    ).toBeVisible();
    await files.selectOption("unknown");
    await expect(
      titlesRead.getByText("Aucun titre correspondant dans cette lecture."),
    ).toBeVisible();
    await monitoring.selectOption("");
    await expect(
      titlesRead.getByText("Titres 1 à 19 sur 19 · Page 1 sur 1."),
    ).toBeVisible();
    await files.selectOption("");
    const titleFilter = titlesRead.getByRole("searchbox", {
      name: "Filtrer les titres lus",
    });
    await titleFilter.fill("ILE PERDUE");
    await expect(titlesRead.getByText("L’Île perdue (2024)")).toBeVisible();
    await expect(movieRow.getByText("L’Île perdue (2024)")).toHaveCount(0);
    await titleFilter.fill("pas de correspondance");
    await expect(
      titlesRead.getByText("Aucun titre correspondant dans cette lecture."),
    ).toBeVisible();
    expect(calls).toBe(1);
    await readSource.click();
    await expect(titlesRead).toHaveCount(0);
    await expect(
      seriesRow.getByText(
        "Le service a répondu, mais le catalogue n’a pas pu être lu.",
        { exact: false },
      ),
    ).toBeVisible();
    expect(calls).toBe(2);

    groupRead = true;
    const groupRegion = page.getByRole("region", {
      name: "Lecture groupée des sources privées",
    });
    const readBoth = groupRegion.getByRole("button", {
      name: "Lire les sources sélectionnées",
    });
    await expect(readBoth).toBeDisabled();
    await seriesRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Sonarr de recette",
        exact: true,
      })
      .check();
    await expect(readBoth).toBeDisabled();
    await movieRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Radarr de recette",
        exact: true,
      })
      .check();
    expect(calls).toBe(2);
    const checkBoth = groupRegion.getByRole("button", {
      name: "Vérifier les approbations sélectionnées",
    });
    await checkBoth.click();
    await expect(
      groupRegion.getByText(
        "1 / 2 approbations vérifiées. Aucune source contactée.",
      ),
    ).toBeVisible();
    expect(checks).toHaveLength(4);
    expect(new Set(checks.slice(2)).size).toBe(2);
    const firstReads = groupRegion.getByRole("group", {
      name: "Accès à la première lecture par source",
    });
    await expect(firstReads.getByRole("button")).toHaveCount(1);
    await firstReads
      .getByRole("button", { name: /Ouvrir la recherche Radarr/ })
      .click();
    await expect(
      movieRow.getByRole("button", { name: "Rechercher", exact: true }),
    ).toBeFocused();
    expect(calls).toBe(2);
    await expect(
      groupRegion.getByText("Lecture terminée.", { exact: false }),
    ).toHaveCount(0);
    await readBoth.click();
    await expect(
      groupRegion.getByText("approbations vérifiées", { exact: false }),
    ).toHaveCount(0);
    await expect(
      groupRegion.getByText("Lecture terminée.", { exact: false }),
    ).toBeVisible();
    await expect(
      seriesRow.getByText("Aucune approbation locale", { exact: false }),
    ).toBeVisible();
    await expect(movieRow.getByText("Film du lot (2026)")).toBeVisible();
    await expect(
      movieRow.getByText("Suivi · Aucun fichier signalé par Radarr"),
    ).toBeVisible();
    await expect(
      movieRow.getByText("Non suivi · Fichier signalé par Radarr"),
    ).toBeVisible();
    await movieRow
      .getByRole("combobox", { name: "Fichiers des titres lus" })
      .selectOption("reported");
    await expect(movieRow.getByText("Film du lot (2026)")).toHaveCount(0);
    await expect(movieRow.getByText("Film signalé (2026)")).toBeVisible();
    await expect(seriesRow.getByText("Film du lot (2026)")).toHaveCount(0);
    expect(groupDrafts).toHaveLength(2);
    expect(new Set(groupDrafts).size).toBe(2);
    expect(groupDrafts).toContain(sonarrId);
    expect(calls).toBe(4);
    const combined = groupRegion.getByRole("region", {
      name: "Bibliothèque des sources sélectionnées",
    });
    const overview = combined.getByRole("region", {
      name: "Bilan de la lecture filtrée",
    });
    await expect(
      overview.getByText(
        "1 / 2 sources lues · Bilan partiel, sources non lues exclues.",
      ),
    ).toBeVisible();
    const breakdown = groupRegion.getByRole("list", {
      name: "État des sources sélectionnées",
    });
    const retrySources = groupRegion.getByRole("button", {
      name: "Relancer les sources en échec",
    });
    await expect(retrySources).toBeHidden();
    await expect(
      groupRegion.getByText("Résultat partiel", { exact: false }),
    ).toBeVisible();
    await expect(
      breakdown.getByText(/Sonarr de recette.*Aucune approbation/u),
    ).toBeVisible();
    await expect(
      breakdown.getByText(/Radarr de recette.*2 résultat/u),
    ).toBeVisible();
    await expect(combined.getByText("Film du lot (2026)")).toBeVisible();
    await expect(
      combined.getByText(/Film · .*Radarr de recette/u).first(),
    ).toBeVisible();

    const getExport = async (label) => {
      const completed = page.waitForEvent("download");
      await combined.getByRole("button", { name: label }).click();
      const file = await completed;
      const path = await file.path();
      if (!path) throw new Error("Missing export file");
      return readFile(path, "utf8");
    };
    const partialFile = JSON.parse(
      await getExport("Exporter les résultats filtrés en JSON"),
    );
    expect(partialFile.partial).toBe(true);
    expect(partialFile.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "series", receivedAt: null }),
        expect.objectContaining({
          kind: "movie",
          receivedAt: expect.any(String),
        }),
      ]),
    );
    expect(partialFile.works).toHaveLength(2);
    expect(JSON.stringify(partialFile)).not.toContain(mockObservation);
    expect(calls).toBe(4);

    await movieRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Radarr de recette",
        exact: true,
      })
      .uncheck();
    await expect(combined).toHaveCount(0);
    await expect(breakdown.getByRole("listitem")).toHaveCount(0);
    await movieRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Radarr de recette",
        exact: true,
      })
      .check();
    expect(calls).toBe(4);
    groupMode = "complete";
    await readBoth.click();
    await expect(
      groupRegion.getByText("Lecture terminée. 2 / 2 sources lues."),
    ).toBeVisible();
    await expect(
      combined.getByText("Titres 1 à 20 sur 514 · Page 1 sur 26."),
    ).toBeVisible();
    await combined.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      combined.getByText("Titres 21 à 40 sur 514 · Page 2 sur 26."),
    ).toBeVisible();
    await expect(
      overview.getByText(/Exemplaires correspondants : 514\./u),
    ).toBeVisible();
    await expect(overview.getByText("2 / 2 sources lues.")).toBeVisible();
    const wholeCsv = await getExport("Exporter les résultats filtrés en CSV");
    expect(wholeCsv.split("\r\n")).toHaveLength(516);
    expect(wholeCsv).toContain("'\t=" + '""ZZ Série du lot 509""');
    expect(wholeCsv).not.toContain("film.example.invalid");
    expect(wholeCsv).not.toContain(mockObservation);
    expect(calls).toBe(6);
    const searchCombined = combined.getByRole("searchbox", {
      name: "Filtrer les titres lus",
    });
    const sourceFilter = combined.getByRole("combobox", {
      name: "Source des titres lus",
    });
    await searchCombined.fill("zz serie du lot 509");
    await expect(
      combined.getByText("ZZ Série du lot 509", { exact: false }),
    ).toBeVisible();
    await expect(combined.getByRole("listitem")).toHaveCount(1);
    await expect(
      overview.getByText(/Exemplaires correspondants : 1\./u),
    ).toBeVisible();
    await searchCombined.fill("aucun titre ne correspond à ceci");
    await expect(
      overview.getByText(
        /Titres uniques identifiés : 0.*Exemplaires correspondants : 0\./u,
      ),
    ).toBeVisible();
    await searchCombined.fill("TMDB:31");
    await expect(combined.getByText("Film du lot (2026)")).toHaveCount(1);
    await expect(
      combined.getByText(/Film · .*Radarr de recette/u),
    ).toBeVisible();
    await expect(
      combined.getByText(/Série · .*Sonarr de recette/u),
    ).toHaveCount(0);
    await searchCombined.fill("tvdb:31");
    await expect(combined.getByText("Film du lot (2026)")).toHaveCount(1);
    await expect(
      combined.getByText(/Série · .*Sonarr de recette/u),
    ).toBeVisible();
    await searchCombined.fill("tmdb:031");
    await expect(combined.getByText(/Identifiant incorrect/u)).toBeVisible();
    await expect(combined.getByRole("listitem")).toHaveCount(0);
    expect(calls).toBe(6);
    await searchCombined.fill("film du lot");
    await expect(combined.getByText("Film du lot (2026)")).toHaveCount(2);
    const episodeButton = combined.locator(
      'button[aria-label^="Lire les saisons et épisodes : Film du lot"]',
    );
    const episodeSheet = episodeButton.locator("xpath=ancestor::details[1]");
    await episodeSheet.locator(":scope > summary").click();
    expect(episodeCalls).toHaveLength(0);
    await episodeButton.click();
    await expect(
      episodeSheet.getByText("Épisode 1 : Bonus de recette"),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Date de diffusion inconnue · Non suivi · Information fichier inconnue/u,
      ),
    ).toBeVisible();
    expect(episodeCalls).toEqual([
      { draftId: sonarrId, seriesId: 31, selection: episodeSelection },
    ]);
    const diagnosisToggle = episodeSheet.getByRole("checkbox", {
      name: "Afficher le diagnostic rapide des épisodes",
    });
    await diagnosisToggle.check();
    const seasonDiagnosticTitle = episodeSheet.getByText(
      "Diagnostic par saison observée",
      { exact: true },
    );
    await seasonDiagnosticTitle.click();
    await expect(
      episodeSheet.getByText(
        /Épisodes spéciaux : 1 épisode\(s\) observé\(s\).*0 actif, 1 inactif, 0 inconnu.*État fichier inconnu : 1.*Diagnostic partiel/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Saison 1 : 21 épisode\(s\) observé\(s\).*21 actif, 0 inactif, 0 inconnu.*Date annoncée passée sans fichier signalé : 1 suivi\(s\), 0 non suivi\(s\), 0 au suivi inconnu/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /indépendamment des filtres et de la page.*complétude/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/Diagnostic partiel.*Pas de preuve/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Surveillance de l’épisode déclarée inactive.*déclaré.*Vérifier le choix/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/État du fichier inconnu.*inconnu/u),
    ).toBeVisible();
    expect(episodeCalls).toHaveLength(1);
    await diagnosisToggle.uncheck();
    await expect(seasonDiagnosticTitle).not.toBeVisible();
    await expect(
      episodeSheet.getByText(/Diagnostic partiel.*Pas de preuve/u),
    ).toHaveCount(0);

    await episodeSheet
      .locator("summary")
      .getByText("Disponibilité par saison")
      .click();
    await expect(
      episodeSheet.getByText(
        /0\/1 avec fichier signalé.*État fichier inconnu : 1/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /1\/21 avec fichier signalé.*Sans fichier, diffusion inconnue : 18/u,
      ),
    ).toBeVisible();
    await episodeSheet
      .getByRole("button", { name: "Saison 1", exact: true })
      .click();
    await expect(
      episodeSheet.getByRole("combobox", { name: "Saison à consulter" }),
    ).toHaveValue("1");
    await expect(
      episodeSheet.getByText(/Épisodes 1 à 20 sur 21/u),
    ).toBeVisible();
    await episodeSheet
      .getByRole("button", { name: "Épisodes suivants" })
      .click();
    await expect(
      episodeSheet.getByText("Épisode 21 : Épisode de recette 21"),
    ).toBeVisible();
    const episodeAvailability = episodeSheet.getByRole("combobox", {
      name: "Disponibilité des épisodes",
    });
    await expect(
      episodeSheet.getByRole("button", {
        name: /Épisodes spéciaux : Voir les épisodes diffusés sans fichier/u,
      }),
    ).toHaveCount(0);
    await episodeSheet
      .getByRole("button", {
        name: "Saison 1 : Voir les épisodes diffusés sans fichier (1)",
      })
      .click();
    await expect(episodeAvailability).toHaveValue("noFileAired");
    await expect(episodeAvailability).toBeFocused();
    expect(episodeCalls).toHaveLength(1);
    await expect(episodeSheet.getByText(/Épisodes 1 à 1 sur 1/u)).toBeVisible();
    await expect(
      episodeSheet.getByText("Épisode 2 : Épisode de recette 2"),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText("Épisode 3 : Épisode de recette 3"),
    ).toHaveCount(0);
    await diagnosisToggle.check();
    await expect(
      episodeSheet.getByText(
        /Avertissement · Aucun fichier signalé par Sonarr.*Vérifier l’épisode/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Date et heure annoncées passées \(diffusion non prouvée\).*dérivé/u,
      ),
    ).toBeVisible();
    await episodeAvailability.selectOption("noFileFuture");
    await expect(
      episodeSheet.getByText("Épisode 3 : Épisode de recette 3"),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/Information · Aucun fichier signalé par Sonarr/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/Date et heure annoncées à venir.*dérivé/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Avertissement · Aucun fichier signalé par Sonarr/u,
      ),
    ).toHaveCount(0);
    expect(episodeCalls).toHaveLength(1);
    await diagnosisToggle.uncheck();

    await episodeAvailability.selectOption("unknown");
    await expect(
      episodeSheet.getByText(
        "Aucun épisode ne correspond à ce filtre dans cette saison.",
      ),
    ).toBeVisible();
    await episodeSheet
      .getByRole("combobox", { name: "Saison à consulter" })
      .selectOption("0");
    await expect(
      episodeSheet.getByText("Épisode 1 : Bonus de recette"),
    ).toBeVisible();
    expect(episodeCalls).toHaveLength(1);
    expect(await episodeSheet.innerHTML()).not.toContain(episodeSelection);
    await expect(episodeSheet.getByText(/Vidéo : hevc/u)).toHaveCount(0);
    await expect(
      episodeSheet.getByText("Filtrer les fichiers déclarés des épisodes", {
        exact: true,
      }),
    ).not.toBeVisible();
    const detailsToggle = episodeSheet.getByRole("checkbox", {
      name: "Inclure les caractéristiques déclarées du fichier",
    });
    await detailsToggle.check();
    expect(episodeCalls).toHaveLength(1);
    await episodeButton.click();
    await episodeSheet
      .getByRole("combobox", { name: "Saison à consulter" })
      .selectOption("1");
    await expect(
      episodeSheet.getByText(/1920 × 1080.*345\s678\s901 octets/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Vidéo : hevc.*HDR : hdr10.*Audio : dts \/ fra \/ 5.1.*Qualité locale : 5.*Formats locaux : 17.*Score déclaré : -5/u,
      ),
    ).toBeVisible();

    await episodeSheet
      .getByText("Filtrer les fichiers déclarés des épisodes", { exact: true })
      .click();
    await episodeSheet
      .getByRole("combobox", { name: "Codec vidéo épisode" })
      .selectOption("hevc");
    await episodeSheet
      .getByRole("combobox", { name: "Codec audio épisode" })
      .selectOption("dts");
    await episodeSheet
      .getByRole("combobox", { name: "Langue audio épisode" })
      .selectOption("fra");
    await expect(
      episodeSheet.getByText(/1 correspondance\(s\) sur 21 épisodes/u),
    ).toBeVisible();
    await episodeSheet
      .getByRole("combobox", { name: "Codec vidéo épisode" })
      .selectOption("h264");
    await expect(
      episodeSheet.getByText(/0 correspondance\(s\) sur 21 épisodes/u),
    ).toBeVisible();
    await expect(episodeSheet.getByText(/Vidéo : hevc/u)).toHaveCount(0);
    await episodeSheet
      .getByRole("button", { name: "Réinitialiser les filtres fichier" })
      .click();
    await expect(episodeSheet.getByText(/Vidéo : hevc/u)).toBeVisible();

    await episodeSheet
      .getByRole("combobox", { name: "Codec audio global déclaré" })
      .selectOption("dts");
    await episodeSheet
      .getByRole("combobox", { name: "Langue audio globale déclarée" })
      .selectOption("eng");
    await expect(
      episodeSheet.getByText(/1 correspondance\(s\) sur 21 épisodes/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(
        /Audio global \(sans association par piste\) : dts \/ 5.1 \/ 2 flux \/ fra, eng/u,
      ),
    ).toBeVisible();
    await episodeSheet
      .getByRole("button", { name: "Réinitialiser les filtres fichier" })
      .click();

    await episodeSheet
      .getByText("Statistiques des épisodes filtrés", { exact: true })
      .click();
    await expect(
      episodeSheet.getByText(
        /1\/21 épisodes avec fichier signalé, 1 déclarations exactes/u,
      ),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/hevc: 1 · Inconnus : 0/u),
    ).toBeVisible();
    await expect(
      episodeSheet.getByText(/eng: 1 · fra: 1 · Inconnus : 0/u),
    ).toBeVisible();
    await expect(episodeSheet.getByText(/dts: 1 · Inconnus : 0/u)).toHaveCount(
      2,
    );
    expect(episodeCalls).toEqual([
      { draftId: sonarrId, seriesId: 31, selection: episodeSelection },
      {
        draftId: sonarrId,
        seriesId: 31,
        selection: episodeSelection,
        includeFileDetails: true,
      },
    ]);

    await episodeSheet
      .getByText("Prévisualiser les saisons", { exact: true })
      .click();
    await episodeSheet
      .getByRole("combobox", { name: "Périmètre" })
      .selectOption("latest");
    await episodeSheet
      .getByRole("spinbutton", { name: "Nombre de saisons" })
      .fill("1");
    await episodeSheet.getByRole("button", { name: "Voir l’aperçu" }).click();
    await expect(
      episodeSheet.getByText("Saison 1 : 1/21 avec fichier signalé", {
        exact: true,
      }),
    ).toBeVisible();
    expect(episodeCalls.at(-1)).toEqual({
      draftId: sonarrId,
      seriesId: 31,
      selection: episodeSelection,
      seasonChoice: { mode: "latest", count: 1, includeSpecials: false },
    });

    await episodeSheet.locator(":scope > summary").click();
    await expect(
      episodeSheet.getByText("Épisode 21 : Épisode de recette 21"),
    ).toHaveCount(0);
    const typeFilter = combined.getByRole("combobox", {
      name: "Type de titre",
    });
    await typeFilter.selectOption("radarr");
    await expect(combined.getByText("Film du lot (2026)")).toHaveCount(1);
    await expect(
      combined.getByText(/Film · .*Radarr de recette/u),
    ).toBeVisible();
    await typeFilter.selectOption("");

    await sourceFilter.selectOption({
      label: await sourceFilter
        .locator("option")
        .filter({ hasText: "Sonarr de recette" })
        .textContent(),
    });
    await expect(combined.getByText("Film du lot (2026)")).toHaveCount(1);
    await expect(
      combined.getByText(
        "Non suivi · 3 fichiers d’épisodes signalés par Sonarr",
      ),
    ).toBeVisible();
    await expect(
      combined.getByText(/Série · .*Sonarr de recette/u),
    ).toBeVisible();
    expect(calls).toBe(6);
    const filtered = JSON.parse(
      await getExport("Exporter les résultats filtrés en JSON"),
    );
    expect(filtered.works).toMatchObject([
      {
        kind: "series",
        title: "Film du lot",
        copies: [{ sourceSlot: expect.any(Number), episodeFiles: 3 }],
      },
    ]);
    expect(filtered.works).toHaveLength(1);
    expect(exportReviews).toBe(3);
    await expect(
      combined.getByRole("button", {
        name: "Exporter les résultats filtrés en JSON",
      }),
    ).toBeEnabled();

    let deniedDownloads = 0;
    const countDownload = () => deniedDownloads++;
    page.on("download", countDownload);
    await combined
      .getByRole("button", { name: "Exporter les résultats filtrés en JSON" })
      .click();
    await expect(
      groupRegion.getByText(
        "La lecture n’a pas pu être vérifiée pour l’export.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(combined).toHaveCount(0);
    page.off("download", countDownload);
    expect(deniedDownloads).toBe(0);
    expect(calls).toBe(6);

    groupMode = "empty";
    await readBoth.click();
    await expect(
      groupRegion.getByText("Tous les catalogues lus sont vides.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(overview.getByText("2 / 2 sources lues.")).toBeVisible();
    await expect(
      overview.getByText(
        /Titres uniques identifiés : 0.*Exemplaires correspondants : 0\./u,
      ),
    ).toBeVisible();
    await expect(combined.getByRole("listitem")).toHaveCount(0);
    await expect(
      combined.getByRole("button", {
        name: "Exporter les résultats filtrés en CSV",
      }),
    ).toBeDisabled();
    expect(calls).toBe(8);

    groupMode = "unavailable";
    await readBoth.click();
    await expect(
      groupRegion.getByText("Aucune source n’a pu être lue.", { exact: false }),
    ).toBeVisible();
    await expect(combined).toHaveCount(0);
    expect(calls).toBe(10);
    await expect(
      breakdown.getByText(
        "Lecture refusée. Vérifie la clé API du brouillon et son approbation locale.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      breakdown.getByText("Aucun ancien catalogue affiché.", { exact: false }),
    ).toBeVisible();
    await expect(
      breakdown.getByText("private-upstream-secret", { exact: false }),
    ).toHaveCount(0);

    groupMode = "session";
    await readBoth.click();
    await expect(
      groupRegion.getByText("Session non vérifiée.", { exact: false }),
    ).toBeVisible();
    await expect(combined).toHaveCount(0);
    await expect(movieRow.getByText("Film du lot (2026)")).toHaveCount(0);
    await expect(breakdown.getByRole("listitem")).toHaveCount(0);
    await expect(readBoth).toBeDisabled();
    await expect(readSource).toBeDisabled();
    expect(calls).toBe(12);

    await page.unroute("**/api/v1/demo/instance-drafts");
    await page.unroute("**/instance-drafts/private-read");
    const secondSonarr = "arr-16109fc1-0dd8-4451-b5af-6a83633d520e";
    const secondRadarr = "arr-e480fb2b-6ccc-4e42-9a9d-b46e5500da7c";
    const unselectedDraft = "arr-f480fb2b-6ccc-4e42-9a9d-b46e5500da7c";
    let showGroupLimit = true;
    const draftApi = "**/api/v1/demo/instance-drafts";
    await page.route(draftApi, async (route) => {
      const current = await route.fetch();
      const state = await current.json();
      await route.fulfill({
        response: current,
        json: {
          ...state,
          items: [
            ...state.items,
            {
              id: secondSonarr,
              name: "Autre instance séries",
              kind: "sonarr",
              hasApiKey: true,
              baseUrl: "https://second.example.invalid/",
            },
            {
              id: secondRadarr,
              name: "Autre instance films",
              kind: "radarr",
              hasApiKey: true,
              baseUrl: "https://second-film.example.invalid/",
            },
            ...(showGroupLimit
              ? [
                  {
                    id: unselectedDraft,
                    name: "Source hors sélection",
                    kind: "radarr",
                    hasApiKey: true,
                    baseUrl: "https://unselected.example.invalid/",
                  },
                ]
              : []),
          ],
          privateReadAvailable: true,
          privateAdditionAvailable: true,
          disposableTitleDiscoveryAvailable: true,
          seriesBatchRehearsalAvailable: true,
          filmRehearsalAvailable: true,
        },
      });
    });
    let requests = 0;
    const catalogCopy = {
      nativeId: 71,
      canonicalId: 702,
      provider: "tvdb",
      title: "Série du catalogue",
      year: 2026,
      seasons: [0, 3],
    };
    const testTitle = {
      service: "tvdb",
      id: 912,
      title: "Les Balises",
      originalTitle: "The Beacons",
      year: 2026,
      seasons: [0, 3],
    };
    const testMovie = {
      ...testTitle,
      id: 913,
      service: "tmdb",
      title: "Balises, le film",
      originalTitle: null,
      seasons: null,
    };
    let readyForSimulation = false;
    const rehearsalIds = [];
    const titleBatchRequestIds = [];
    let changedCollectionDestination = true;
    let collectionWritingEnabled = false;
    let rehearsalFilms = [];
    let rehearsedSeries = [];
    let committedSeriesCommand;
    let destinationAvailable = false;
    const targetSearchId = "7821512c-38e0-4224-9cb6-9ec248db2334";
    let titleSearchVariant = "normal";
    let singleFilmCommand;
    let singleFilmRows = [];
    let committedMovieCollection;
    const batchSeriesAttempts = [];
    const intendedSeries = {
      tvdbId: 912,
      title: "Les Balises",
      year: 2026,
      profile: { id: 5, name: "Profil local" },
      folder: { id: 8, path: "/test-series" },
      selection: "exact",
      seasons: [0, 3],
      futureSeasons: false,
      monitored: true,
      initialSearch: false,
    };
    const targetSeries = {
      ...intendedSeries,
      profile: { id: 21, name: "Profil autre instance" },
      folder: { id: 32, path: "/autre-instance-test" },
    };
    await page.route(draftApi + "/private-addition", async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      const body = route.request().postDataJSON();
      if (body.kind === "seriesRehearsalRead") {
        expect(body.input.kind).toBe("sonarr");
        await route.fulfill({
          json: { state: "series-catalogue", rows: rehearsedSeries },
        });
        return;
      }
      if (body.kind === "filmRehearsal") {
        if (body.input.stage === "read") {
          await route.fulfill({
            json: { state: "film-catalogue", rows: singleFilmRows },
          });
          return;
        }
        expect(body.input.selection.selected).toEqual(testMovie);
        expect(body.input.selection.intent.kind).toBe("radarr");
        const row = {
          tmdbId: testMovie.id,
          title: testMovie.title,
          year: testMovie.year,
          collectionId: null,
          profile: body.input.selection.profile,
          folder: body.input.selection.folder,
          monitored: true,
          initialSearch: false,
        };
        if (body.input.stage === "review") {
          await route.fulfill({
            json: { state: "film-review", row, proof: "a".repeat(64) },
          });
          return;
        }
        expect(body.input.confirmed).toBe(true);
        if (!singleFilmCommand) {
          singleFilmCommand = body.input;
          singleFilmRows = [row];
          await route.abort("connectionreset");
          return;
        }
        expect(body.input).toEqual(singleFilmCommand);
        await route.fulfill({ json: { state: "film-recorded", row } });
        return;
      }
      if (body.kind === "seriesBatchRehearsal") {
        expect(
          body.input.items.map(({ selection }) => [
            selection.source,
            selection.searchId,
            selection.selected.id,
            selection.intent.seasons,
          ]),
        ).toEqual([
          [
            secondSonarr,
            targetSearchId,
            912,
            { mode: "exact", numbers: [3, 0] },
          ],
        ]);
        if (body.input.stage === "review") {
          await route.fulfill({
            json: {
              mode: "series-batch-rehearsal",
              items: [
                {
                  ordinal: 1,
                  state: "outcome",
                  report: {
                    state: "series-review",
                    row: targetSeries,
                    proof: "9".repeat(64),
                  },
                },
              ],
            },
          });
          return;
        }
        expect(body.input.items[0]).toMatchObject({
          stage: "record",
          confirmed: true,
          proof: "9".repeat(64),
        });
        batchSeriesAttempts.push(body.input);
        if (batchSeriesAttempts.length === 1) {
          await route.abort("connectionreset");
          return;
        }
        expect(body.input).toEqual(batchSeriesAttempts[0]);
        await route.fulfill({
          json: {
            mode: "series-batch-rehearsal",
            items: [
              {
                ordinal: 1,
                state: "outcome",
                report: { state: "series-recorded", row: targetSeries },
              },
            ],
          },
        });
        return;
      }
      if (body.kind === "seriesRehearsal") {
        expect(body.input.selection.selected).toEqual(testTitle);
        expect(body.input.selection.intent.seasons).toEqual({
          mode: "exact",
          numbers: [3, 0],
        });
        if (body.input.stage === "review") {
          await route.fulfill({
            json: {
              state: "series-review",
              row: intendedSeries,
              proof: "8".repeat(64),
            },
          });
          return;
        }
        expect(body.input).toMatchObject({
          stage: "record",
          confirmed: true,
          proof: "8".repeat(64),
        });
        if (committedSeriesCommand === undefined) {
          rehearsedSeries = [intendedSeries];
          committedSeriesCommand = body.input;
          await route.abort("connectionreset");
          return;
        }
        expect(body.input).toEqual(committedSeriesCommand);
        await route.fulfill({
          json: { state: "series-recorded", row: intendedSeries },
        });
        return;
      }
      requests++;
      if (body.kind === "titleDestination") {
        const profile = { id: 21, name: "Profil autre instance" };
        const folder = { id: 32, path: "/autre-instance-test" };
        expect(body.input.target).toBe(secondSonarr);
        expect(body.input.selected).toEqual(testTitle);
        expect(body.input.intent).toEqual({
          kind: "sonarr",
          mode: "manual-later",
          seasons: { mode: "exact", numbers: [3, 0] },
          futureSeasons: false,
        });
        expect(body.input.searchId).toBe(
          "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
        );
        const identity = {
          source: body.input.source,
          kind: body.input.kind,
          target: secondSonarr,
          mode: "preview-only",
        };
        if (body.input.prepareBatch === true) {
          expect(body.input.choice).toEqual({
            proof: "a".repeat(43),
            profile,
            folder,
          });
          await route.fulfill({
            json: destinationAvailable
              ? {
                  ...identity,
                  state: "batch-choice",
                  selection: {
                    source: secondSonarr,
                    kind: "sonarr",
                    query: body.input.query,
                    selected: testTitle,
                    searchId: targetSearchId,
                    intent: body.input.intent,
                    profile,
                    folder,
                  },
                }
              : {
                  source: body.input.source,
                  kind: body.input.kind,
                  state: "target-changed",
                },
          });
          return;
        }
        if (body.input.choice === undefined) {
          await route.fulfill({
            json: {
              ...identity,
              state: "references",
              proof: "a".repeat(43),
              references: {
                source: secondSonarr,
                kind: "sonarr",
                profiles: { state: "available", rows: [profile] },
                folders: { state: "available", rows: [folder] },
              },
            },
          });
        } else {
          expect(body.input.choice).toEqual({
            proof: "a".repeat(43),
            profile,
            folder,
          });
          await route.fulfill({
            json: {
              ...identity,
              state: "preview",
              intent: {
                state: "described",
                kind: "sonarr",
                numbers: [0, 3],
                futureSeasons: false,
                intent: {
                  mode: "manual-later",
                  monitored: true,
                  initialSearch: false,
                },
              },
              destination: {
                source: secondSonarr,
                kind: "sonarr",
                state: "confirmed",
                profile: { state: "confirmed", value: profile },
                folder: { state: "confirmed", value: folder },
              },
            },
          });
        }
        return;
      }
      if (body.kind === "titlePresence") {
        expect(body.input.kind).toBe("sonarr");
        expect(body.input.selected).toEqual(testTitle);
        expect(body.input.targets).toEqual([body.input.source, secondSonarr]);
        await route.fulfill({
          json: {
            source: body.input.source,
            kind: body.input.kind,
            state: "compared",
            mode: "fixture-only",
            items: [
              {
                source: body.input.source,
                presence: {
                  state: "existing",
                  nativeId: 71,
                  fileObserved: false,
                },
              },
              { source: secondSonarr, presence: { state: "not-observed" } },
            ],
          },
        });
        return;
      }
      if (
        body.kind === "movieCollection" ||
        body.kind === "movieCollectionRecord"
      ) {
        expect(body.input).toMatchObject({
          kind: "radarr",
          selected: testMovie,
          target: body.input.source,
          query: { title: "Balises", year: 2026 },
        });
        const revision = "a".repeat(64);
        const members = [
          {
            tmdbId: 913,
            title: testMovie.title,
            year: 2026,
            availability: "released",
            presence: { state: "existing", nativeId: 87 },
          },
          {
            tmdbId: 921,
            title: "Les Balises, la suite",
            year: null,
            availability: "released",
            presence: { state: "not-observed" },
          },
          {
            tmdbId: 922,
            title: "Les Balises, le retour",
            year: null,
            availability: "future",
            presence: { state: "indeterminate" },
          },
        ];
        if (body.input.selection) {
          expect(body.input.selection).toEqual({ revision, ids: [921] });
          const proof = "Z".repeat(43);
          const profile = { id: 56, name: "HD collection" };
          const folder = { id: 89, path: "/recette-collections" };
          const destination = {
            source: body.input.target,
            kind: "radarr",
            state: "confirmed",
            profile: { state: "confirmed", value: profile },
            folder: { state: "confirmed", value: folder },
          };
          const base = {
            mode: "preview-only",
            collectionId: 41,
            selected: [{ ...members[1], preparation: "eligible" }],
          };
          const operation = body.input.preparation;
          if (operation.stage === "references") {
            expect(operation).toEqual({ stage: "references" });
            await route.fulfill({
              json: {
                ...base,
                state: "destination-references",
                references: {
                  source: body.input.target,
                  kind: "radarr",
                  profiles: { state: "available", rows: [profile] },
                  folders: { state: "available", rows: [folder] },
                },
              },
            });
          } else if (operation.stage === "review") {
            expect(operation).toEqual({ stage: "review", profile, folder });
            await route.fulfill({
              json: {
                ...base,
                state: "destination-review",
                destination,
                proof,
              },
            });
          } else if (body.kind === "movieCollectionRecord") {
            expect(collectionWritingEnabled).toBe(true);
            expect(operation).toEqual({
              stage: "record",
              profile,
              folder,
              proof,
              confirmed: true,
            });
            rehearsalFilms = [
              {
                tmdbId: 921,
                title: members[1].title,
                year: null,
                collectionId: 41,
                profile,
                folder,
              },
            ];
            if (committedMovieCollection === undefined) {
              committedMovieCollection = body.input;
              await route.abort("connectionreset");
              return;
            }
            expect(body.input).toEqual(committedMovieCollection);
            await route.fulfill({
              json: {
                ...base,
                state: "collection-recorded",
                mode: "rehearsal-catalogue",
                destination,
                selected: [{ ...members[1], preparation: "simulated" }],
                rehearsal: rehearsalFilms,
              },
            });
          } else {
            expect(operation).toEqual({
              stage: "simulate",
              profile,
              folder,
              proof,
              confirmed: true,
            });
            if (changedCollectionDestination) {
              changedCollectionDestination = false;
              await route.fulfill({ json: { state: "review-stale" } });
            } else {
              await route.fulfill({
                json: {
                  ...base,
                  state: "collection-simulated",
                  mode: "simulation-only",
                  destination,
                  selected: [{ ...members[1], preparation: "simulated" }],
                },
              });
            }
          }
        } else {
          await route.fulfill({
            json: {
              state: "collection-observed",
              mode: "fixture-only",
              revision,
              ...(collectionWritingEnabled
                ? { rehearsal: rehearsalFilms }
                : {}),
              collection: {
                tmdbId: 41,
                title: "Saga des Balises",
                completeness: "partial",
                members,
              },
            },
          });
        }
        return;
      }
      if (body.kind === "titleDetail") {
        const film = body.input.kind === "radarr";
        expect(body.input).toEqual({
          source: expect.any(String),
          kind: film ? "radarr" : "sonarr",
          searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
          query: { title: "Balises", year: 2026 },
          selected: film ? testMovie : testTitle,
        });
        await route.fulfill({
          json: {
            state: "selected",
            mode: "fixture-only",
            candidate: film ? testMovie : testTitle,
            details: film
              ? {
                  synopsis: null,
                  genres: [],
                  status: "released",
                  runtimeMinutes: 92,
                }
              : {
                  synopsis: '<img src="https://example.invalid/balise">',
                  genres: ["Drame"],
                  status: "continuing",
                  runtimeMinutes: 42,
                },
          },
        });
        return;
      }
      if (body.kind === "titlePage") {
        expect(body.input.searchId).toBe(
          "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
        );
        await route.fulfill({
          json: {
            state: "observed",
            searchId: body.input.searchId,
            page: body.input.page,
            pages: 2,
            pageSize: 10,
            total: 11,
            candidates: [
              body.input.page === 1
                ? testTitle
                : { ...testTitle, id: 914, title: "Autres Balises" },
            ],
            conflicting: 0,
          },
        });
        return;
      }
      if (body.kind === "titleSearch") {
        expect(body.input.title).toBe("Balises");
        expect(body.input.year).toBe(2026);
        if (titleSearchVariant === "unavailable") {
          await route.fulfill({ json: { state: "unavailable" } });
          return;
        }
        if (titleSearchVariant === "empty") {
          await route.fulfill({
            json: {
              state: "observed",
              searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
              page: 1,
              pages: 1,
              pageSize: 10,
              total: 0,
              candidates: [],
              conflicting: 0,
              truncated: false,
            },
          });
          return;
        }
        await route.fulfill({
          json: {
            state: "observed",
            searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
            page: 1,
            pages: body.input.kind === "sonarr" ? 2 : 1,
            pageSize: 10,
            total: body.input.kind === "sonarr" ? 11 : 1,
            candidates: [body.input.kind === "radarr" ? testMovie : testTitle],
            conflicting: 0,
            truncated: false,
          },
        });
        return;
      }
      if (body.kind === "rehearseTitleBatch") {
        expect(body.input.confirmed).toBe(true);
        expect(body.input.observed.items[1].state).toBe("unavailable");
        expect(
          body.input.choice.items.map(({ selected }) => selected.id),
        ).toEqual([912, 913]);
        expect(body.input.requestId).toMatch(/^[a-f0-9-]{36}$/u);
        titleBatchRequestIds.push(body.input.requestId);
        await route.fulfill({
          json: {
            mode: "simulation-only",
            state: "simulated",
            receipt: "15109fc1-0dd8-4451-b5af-6a83633d520e",
            repeated: titleBatchRequestIds.length > 1,
            items: [
              { ordinal: 1, state: "simulated" },
              { ordinal: 2, state: "unavailable" },
            ],
          },
        });
        return;
      }
      if (body.kind === "titleBatch") {
        expect(
          body.input.items.map(({ kind, selected, profile, folder }) => [
            kind,
            selected.id,
            profile.name,
            folder.path,
          ]),
        ).toEqual([
          ["sonarr", 912, "Profil autre instance", "/autre-instance-test"],
          ["radarr", 913, "Profil films", "/test-films"],
        ]);
        await route.fulfill({
          json: {
            mode: "preview-only",
            items: [
              {
                ordinal: 1,
                state: "preview",
                report: {
                  registration: { state: "not-observed" },
                  intent: {
                    kind: "sonarr",
                    state: "described",
                    numbers: [0, 3],
                    futureSeasons: false,
                    intent: {
                      mode: "manual-later",
                      monitored: true,
                      initialSearch: false,
                    },
                  },
                  destination: {
                    state: "confirmed",
                    profile: { state: "confirmed" },
                    folder: { state: "confirmed" },
                  },
                },
              },
              { ordinal: 2, state: "unavailable" },
            ],
          },
        });
        return;
      }
      if (body.kind === "titlePreview") {
        if (body.input.kind === "radarr") {
          expect(body.input.selected).toEqual(testMovie);
          await route.fulfill({
            json: {
              state: "selected",
              candidate: testMovie,
              registration: { state: "not-observed" },
              intent: {
                state: "described",
                kind: "radarr",
                intent: {
                  mode: "manual-later",
                  monitored: true,
                  initialSearch: false,
                },
              },
              destination: {
                profile: { state: "confirmed" },
                folder: { state: "confirmed" },
              },
            },
          });
          return;
        }

        expect(body.input.searchId).toBe(
          "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
        );
        expect(body.input.selected).toEqual(testTitle);
        expect(body.input.query).toEqual({ title: "Balises", year: 2026 });
        expect(body.input.intent).toMatchObject({
          kind: "sonarr",
          mode: "manual-later",
          seasons: { mode: "exact", numbers: [3, 0] },
        });
        await route.fulfill({
          json: {
            state: "selected",
            candidate: testTitle,
            mode: "preview-only",
            registration: { state: "not-observed" },
            intent: {
              state: "described",
              kind: "sonarr",
              numbers: [0, 3],
              futureSeasons: false,
              intent: {
                mode: "manual-later",
                monitored: true,
                initialSearch: false,
              },
            },
            destination: {
              profile: { state: "confirmed" },
              folder: { state: "confirmed" },
            },
          },
        });
        return;
      }
      if (body.kind === "catalogueSearch") {
        const { title } = body.input;
        await route.fulfill({
          json:
            title === "Panne"
              ? { state: "unavailable" }
              : {
                  state: "observed",
                  rows: title === "Absent" ? [] : [catalogCopy],
                  truncated: false,
                  unidentified: 0,
                },
        });
        return;
      }
      if (body.kind === "cataloguePreview") {
        expect(body.input.selected).toEqual(catalogCopy);
        expect(body.input.profile.name).toBe("Profil local");
        await route.fulfill({
          json: {
            state: "present",
            copy: catalogCopy,
            mode: "read-only",
            destination: {
              profile: { state: "confirmed" },
              folder: { state: "confirmed" },
            },
          },
        });
        return;
      }
      if (body.kind === "simulate") {
        expect(body.input.confirmed).toBe(true);
        expect(body.input.requestId).toMatch(/^[a-f0-9-]{36}$/u);
        expect(body.input.observed.destination.state).toBe("confirmed");
        rehearsalIds.push(body.input.requestId);
        await route.fulfill({
          json: {
            state: "simulated",
            mode: "simulation-only",
            receipt: "15109fc1-0dd8-4451-b5af-6a83633d520e",
            repeated: rehearsalIds.length > 1,
          },
        });
        return;
      }
      expect(body.input.source).toMatch(/^arr-/);
      if (body.kind === "references") {
        await route.fulfill({
          json: {
            ...body.input,
            profiles: {
              state: "available",
              rows: [
                {
                  id: 5,
                  name:
                    body.input.kind === "radarr"
                      ? "Profil films"
                      : "Profil local",
                },
              ],
            },
            folders: {
              state: "available",
              rows: [
                {
                  id: 8,
                  path:
                    body.input.kind === "radarr"
                      ? "/test-films"
                      : "/test-series",
                },
              ],
            },
          },
        });
      } else {
        expect(body).toMatchObject({
          kind: "addition",
          input: {
            profile: { id: 5, name: "Profil local" },
            folder: { id: 8, path: "/test-series" },
            candidate: { service: "tvdb", id: 402 },
          },
        });
        await route.fulfill({
          json: {
            mode: "preview-only",
            registration: { state: "not-observed" },
            destination: {
              state: readyForSimulation ? "confirmed" : "needs-review",
              profile: { state: readyForSimulation ? "confirmed" : "changed" },
              folder: { state: "confirmed" },
            },
            ...(readyForSimulation
              ? {
                  intent: {
                    kind: "sonarr",
                    state: "described",
                    numbers: [],
                    futureSeasons: false,
                    intent: {
                      mode: "unmonitored",
                      monitored: false,
                      initialSearch: false,
                    },
                  },
                }
              : {}),
          },
        });
      }
    });
    await page.reload();
    const otherSeriesRow = draftRows.filter({
      hasText: "Autre instance séries",
    });
    const calendarRequests = [];
    let calendarReply = {
      state: "available",
      rows: [
        {
          seriesTitle: "Série de calendrier",
          episodeTitle: "Épisode de janvier",
          seasonNumber: 1,
          episodeNumber: 2,
          airDateUtc: "2027-01-03T20:00:00.000Z",
        },
      ],
    };
    await page.route(
      "**/instance-drafts/private-sonarr-calendar",
      async (route) => {
        calendarRequests.push(route.request().postDataJSON());
        await route.fulfill({ json: calendarReply });
      },
    );
    const calendar = seriesRow
      .locator("details")
      .filter({ has: page.getByText("Agenda Sonarr", { exact: true }) });
    await expect(
      movieRow.getByText("Agenda Sonarr", { exact: true }),
    ).toHaveCount(0);
    await calendar.getByText("Agenda Sonarr", { exact: true }).click();
    await calendar.getByLabel("Début (UTC)").fill("2027-01-02");
    await calendar.getByLabel("Fin (UTC)").fill("2027-02-02");
    const calendarButton = calendar.getByRole("button", {
      name: "Lire l’agenda",
    });
    await calendarButton.click();
    await expect(calendar.getByRole("status")).toHaveText(
      "Choisis une période chronologique de 1 à 31 jours.",
    );
    expect(calendarRequests).toEqual([]);
    await calendar.getByLabel("Fin (UTC)").fill("2027-01-04");
    expect(calendarRequests).toEqual([]);
    await calendarButton.click();
    await expect(calendar.locator("li")).toContainText("Épisode de janvier");
    await expect(
      calendar.locator('time[datetime="2027-01-03T20:00:00.000Z"]'),
    ).toContainText("20:00 UTC");
    expect(calendarRequests).toEqual([
      {
        draftId: sonarrId,
        window: {
          from: "2027-01-02",
          to: "2027-01-04",
          includeUnmonitored: false,
        },
      },
    ]);
    await calendar
      .getByLabel("Inclure les épisodes ou séries non surveillés")
      .check();
    await expect(calendar.locator("li")).toHaveCount(0);
    expect(calendarRequests).toHaveLength(1);
    calendarReply = { state: "available", rows: [] };
    await calendarButton.click();
    await expect(calendar.getByRole("status")).toHaveText(
      "Aucun épisode signalé sur cette période.",
    );
    expect(calendarRequests[1].window.includeUnmonitored).toBe(true);
    calendarReply = { state: "draft-changed" };
    await calendarButton.click();
    await expect(calendar.getByRole("status")).toHaveText(
      "L’approbation ou la session n’est plus disponible.",
    );
    await expect(calendar.locator("li")).toHaveCount(0);
    expect(calendarRequests).toHaveLength(3);
    await calendar.getByText("Agenda Sonarr", { exact: true }).click();

    const mixedCalls = [];
    let mixedReply = {
      state: "partial",
      sources: { sonarr: "unavailable", radarr: "observed" },
      page: 1,
      totalMatches: 1,
      nextPage: null,
      rows: [
        {
          kind: "movie-release",
          title: "Sortie de janvier",
          releaseKind: "digitalOn",
          day: "2027-01-03",
          year: 2027,
          monitored: true,
          hasFile: false,
        },
      ],
    };
    await page.route(
      "**/instance-drafts/private-mixed-agenda",
      async (route) => {
        mixedCalls.push(route.request().postDataJSON());
        await route.fulfill({ json: mixedReply });
      },
    );
    const mixedExports = [];
    await page.route(
      "**/instance-drafts/private-mixed-agenda-export",
      async (route) => {
        mixedExports.push(route.request().postDataJSON());
        await route.fulfill({
          contentType: "text/calendar; charset=utf-8",
          body: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
        });
      },
    );
    const mixed = page.locator('details[aria-label="Agenda Sonarr et Radarr"]');
    await mixed.getByText("Agenda Sonarr et Radarr", { exact: true }).click();
    await expect(mixed.getByLabel("Sonarr", { exact: true })).toHaveValue("");
    await expect(mixed.getByLabel("Radarr", { exact: true })).toHaveValue("");
    await mixed.getByLabel("Sonarr", { exact: true }).selectOption(sonarrId);
    await mixed
      .getByLabel("Radarr", { exact: true })
      .selectOption(secondRadarr);
    await page.clock.setFixedTime(new Date("2026-12-31T23:59:30Z"));
    await mixed
      .getByRole("button", { name: "31 jours, aujourd’hui inclus" })
      .click();
    await expect(mixed.getByLabel("Début (UTC)")).toHaveValue("2026-12-31");
    await expect(mixed.getByLabel("Fin (UTC)")).toHaveValue("2027-01-30");
    await mixed.getByRole("button", { name: "Demain", exact: true }).click();
    await expect(mixed.getByLabel("Début (UTC)")).toHaveValue("2027-01-01");
    await expect(mixed.getByLabel("Fin (UTC)")).toHaveValue("2027-01-01");
    expect(mixedCalls).toEqual([]);
    await page.clock.setFixedTime(new Date());
    await mixed.getByLabel("Début (UTC)").fill("2027-01-02");
    await mixed.getByLabel("Fin (UTC)").fill("2027-01-04");
    expect(mixedCalls).toEqual([]);
    const readMixed = mixed.getByRole("button", {
      name: "Lire l’agenda commun",
    });
    await readMixed.click();
    await expect(mixed.getByRole("status")).toContainText(
      "Résultat partiel. Source indisponible : Sonarr.",
    );
    await expect(mixed.locator("li")).toContainText("Sortie de janvier");
    await expect(mixed.locator("li")).toContainText("Aucun fichier signalé");
    const saveIcs = mixed.getByRole("button", {
      name: "Exporter la période (.ics)",
    });
    await expect(saveIcs).toBeDisabled();
    await expect(mixed.locator("time")).toHaveAttribute(
      "datetime",
      "2027-01-03",
    );
    expect(mixedCalls).toEqual([
      {
        sonarrSource: sonarrId,
        radarrSource: secondRadarr,
        page: 1,
        window: {
          from: "2027-01-02",
          to: "2027-01-04",
          includeUnmonitored: false,
        },
      },
    ]);
    await mixed.getByLabel("Fin (UTC)").fill("2027-01-05");
    await mixed.getByLabel("État du fichier").selectOption("unknown");
    await mixed.getByLabel("Type d’événement").selectOption("digitalOn");
    await expect(mixed.locator("li")).toHaveCount(0);
    expect(mixedCalls).toHaveLength(1);
    mixedReply = {
      state: "observed",
      sources: { sonarr: "observed", radarr: "observed" },
      page: 1,
      totalMatches: 0,
      nextPage: null,
      rows: [],
    };
    await readMixed.click();
    await expect(mixed.getByRole("status")).toHaveText(
      "Aucun événement signalé sur cette période.",
    );
    expect(mixedCalls[1]).toMatchObject({
      fileState: "unknown",
      eventKind: "digitalOn",
    });
    await expect(saveIcs).toBeEnabled();
    const downloaded = page.waitForEvent("download");
    await saveIcs.click();
    expect((await downloaded).suggestedFilename()).toBe("arrpilot-agenda.ics");
    expect(mixedExports).toEqual([mixedCalls[1]]);
    await mixed.getByLabel("État du fichier").selectOption("none");
    expect(mixedCalls).toHaveLength(2);
    await mixed.getByText("Agenda Sonarr et Radarr", { exact: true }).click();

    const combinedDraftReads = [];
    let batchMode = "normal";
    let heldReads;
    await page.route("**/instance-drafts/private-read", async (route) => {
      const { draftId } = route.request().postDataJSON();
      expect(draftId).not.toBe(unselectedDraft);
      combinedDraftReads.push(draftId);
      if (heldReads) await heldReads;
      if (batchMode === "partial" && draftId === secondSonarr) {
        await route.fulfill({
          json: { state: "unavailable", reason: "catalogue-too-large" },
        });
        return;
      }
      if (batchMode === "expired") {
        await route.fulfill({ status: 401 });
        return;
      }
      if (draftId !== sonarrId && draftId !== secondSonarr) {
        const is4k = draftId === secondRadarr;
        await route.fulfill({
          json: {
            state: "available",
            kind: "radarr",
            library: {
              movies: [
                {
                  id: 8,
                  canonicalId: 99,
                  title: "L’Atelier",
                  year: 2026,
                  hasFile: true,
                  monitored: true,
                  reportedResolution: is4k ? 2160 : 1080,
                  reportedFileBytes: is4k ? 5 * 1073741824 : 2 * 1073741824,
                  releaseDates: is4k
                    ? { digitalOn: "2026-03-08" }
                    : { theatricalOn: "2026-01-10", physicalOn: "2026-02-10" },
                },
                ...(is4k
                  ? []
                  : [
                      {
                        id: 9,
                        canonicalId: 100,
                        title: "Fichier sans résolution",
                        year: 2026,
                        hasFile: true,
                        monitored: true,
                      },
                      {
                        id: 10,
                        canonicalId: 101,
                        title: "Film attendu",
                        year: 2026,
                        hasFile: false,
                        monitored: false,
                        reportedResolution: 2160,
                      },
                    ]),
              ],
            },
          },
        });
        return;
      }
      const alternate = draftId === secondSonarr;
      const exemplar = {
        year: 2026,
        monitored: !alternate,
        reportedEpisodeFiles: alternate ? 0 : 3,
      };
      await route.fulfill({
        json: {
          state: "available",
          kind: "sonarr",
          library: {
            series: [
              {
                ...exemplar,
                id: 8,
                canonicalId: 91,
                imdbId: "tt1234567",
                title: alternate ? "Balises, autre nom" : "Balises",
              },
              {
                ...exemplar,
                id: 9,
                canonicalId: alternate ? 93 : 92,
                title: "Homonyme",
                reportedEpisodeFiles: alternate ? 0 : undefined,
              },
              {
                ...exemplar,
                id: 10,
                canonicalId: 94,
                imdbId: alternate ? "tt2345678" : "tt3456789",
                title: "Identités contradictoires",
              },
              {
                ...exemplar,
                id: 11,
                title: "Identité absente",
                reportedEpisodeFiles: alternate ? 0 : undefined,
              },
            ],
          },
        },
      });
    });
    await seriesRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Sonarr de recette",
      })
      .check();
    await otherSeriesRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Autre instance séries",
      })
      .check();
    await readBoth.click();
    await expect(
      combined.getByText(
        "Titres 1 à 7 sur 7 · Page 1 sur 1. 8 exemplaires correspondants.",
      ),
    ).toBeVisible();
    await expect(
      overview.getByText(
        "Titres uniques identifiés : 3 · Identités non confirmées : 4 · Films : 0 · Séries : 7 · Exemplaires correspondants : 8.",
      ),
    ).toBeVisible();
    await expect(
      overview.getByText(
        "Exemplaires avec fichier signalé : 2 · Aucun fichier signalé : 4 · Information non fournie : 2.",
      ),
    ).toBeVisible();
    await expect(
      overview.getByText(
        "Titres identifiés : fichier signalé sur au moins un exemplaire filtré : 1 · Aucun fichier signalé sur les exemplaires filtrés : 1 · Information insuffisante : 1.",
      ),
    ).toBeVisible();
    await expect(
      combined.getByText("Homonyme (2026)", { exact: true }),
    ).toHaveCount(2);
    await expect(
      combined.getByText("Identité absente (2026)", { exact: true }),
    ).toHaveCount(2);
    await expect(
      combined.getByText("Identités contradictoires (2026)", { exact: true }),
    ).toHaveCount(2);
    const workFiles = combined.getByRole("combobox", {
      name: "Fichiers par titre identifié",
    });
    await workFiles.selectOption("unknown");
    await expect(
      combined.getByText("Homonyme (2026)", { exact: true }),
    ).toHaveCount(1);
    await expect(
      combined.getByText("Identité absente (2026)", { exact: true }),
    ).toHaveCount(0);
    await expect(
      combined.getByText("Balises (2026)", { exact: true }),
    ).toHaveCount(0);
    expect(combinedDraftReads).toHaveLength(2);
    await workFiles.selectOption("none");
    await expect(
      combined.getByText("Homonyme (2026)", { exact: true }),
    ).toHaveCount(1);
    await expect(
      combined.getByText("Balises (2026)", { exact: true }),
    ).toHaveCount(0);
    await workFiles.selectOption("");
    const seriesSheet = combined.locator(
      'summary[aria-label^="Fiche de Balises (2026)"]',
    );
    await seriesSheet.focus();
    await seriesSheet.press("Enter");
    const versions = combined.locator("details[open]");
    await expect(versions.getByText(/TVDB 91 · 2 sur 2/u)).toBeVisible();
    await expect(versions.locator("time[datetime]")).toHaveCount(2);
    await expect(versions.getByText("Balises, autre nom (2026)")).toBeVisible();
    await expect(versions.getByText(/Sonarr de recette/u)).toBeVisible();
    await expect(versions.getByText(/Autre instance séries/u)).toBeVisible();
    await expect(
      versions.getByText("Suivi · 3 fichiers d’épisodes signalés par Sonarr"),
    ).toBeVisible();
    await expect(
      versions.getByText(
        "Non suivi · Aucun fichier d’épisode signalé par Sonarr",
      ),
    ).toBeVisible();
    await combined
      .getByRole("combobox", { name: "Fichiers des titres lus" })
      .selectOption("none");
    await expect(combined.getByText("Balises, autre nom (2026)")).toBeVisible();
    await expect(
      combined.getByText("2 exemplaires", { exact: true }),
    ).toHaveCount(0);
    const observedCopies = combined.getByRole("combobox", {
      name: "Exemplaires observés",
    });
    await observedCopies.selectOption("multiple");
    // Filtering for the copy without files does not turn a known duplicate
    // into an identity with just one observed exemplar.
    await expect(
      combined.getByText("Titres 1 à 1 sur 1 · Page 1 sur 1."),
    ).toBeVisible();
    await expect(combined.getByText("Balises, autre nom (2026)")).toBeVisible();
    await expect(
      overview.getByText(
        "Titres identifiés : fichier signalé sur au moins un exemplaire filtré : 0 · Aucun fichier signalé sur les exemplaires filtrés : 1 · Information insuffisante : 0.",
      ),
    ).toBeVisible();
    await combined
      .locator('summary[aria-label^="Fiche de Balises, autre nom"]')
      .click();
    await expect(
      combined.locator("details[open]").getByText(/TVDB 91 · 1 sur 2/u),
    ).toBeVisible();
    await expect(combined.locator("details[open] time")).toHaveCount(1);
    await observedCopies.selectOption("unresolved");
    await expect(
      combined.getByText("Identité absente (2026)", { exact: true }),
    ).toBeVisible();
    await expect(
      combined.getByText("Identités contradictoires (2026)", { exact: true }),
    ).toBeVisible();
    await expect(combined.getByText("Balises, autre nom (2026)")).toHaveCount(
      0,
    );
    await combined
      .locator('summary[aria-label^="Fiche de Identités contradictoires"]')
      .first()
      .click();
    await expect(
      combined.locator("details[open]").getByText(/Identité non confirmée/u),
    ).toBeVisible();
    await expect(
      combined.locator("details[open]").getByText(/TVDB 94/u),
    ).toHaveCount(0);
    await observedCopies.selectOption("single");
    await expect(
      combined.getByText("Homonyme (2026)", { exact: true }),
    ).toBeVisible();
    await expect(
      combined.getByText("Identité absente (2026)", { exact: true }),
    ).toHaveCount(0);
    expect(combinedDraftReads).toHaveLength(2);
    expect(new Set(combinedDraftReads)).toEqual(
      new Set([sonarrId, secondSonarr]),
    );
    await otherSeriesRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Autre instance séries",
      })
      .uncheck();
    await expect(combined).toHaveCount(0);
    await seriesRow
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Sonarr de recette",
      })
      .uncheck();
    const otherMovieSelection = draftRows
      .filter({ hasText: "Autre instance films" })
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Autre instance films",
      });
    const mainMovieSelection = movieRow.getByRole("checkbox", {
      name: "Sélectionner pour la lecture groupée : Radarr de recette",
    });
    await mainMovieSelection.check();
    await otherMovieSelection.check();
    await readBoth.click();
    await combined.getByText("2 exemplaires", { exact: true }).click();
    const comparedFilms = combined.locator("details[open]");
    await expect(
      comparedFilms.getByText(/1080p déclaré · 2 Gio/),
    ).toBeVisible();
    await expect(
      comparedFilms.getByText(/2160p déclaré · 5 Gio/),
    ).toBeVisible();
    await expect(comparedFilms.getByText(/TMDB 99 · 2 sur 2/u)).toBeVisible();
    await expect(
      comparedFilms.getByText(
        "Dates de sortie déclarées : Cinéma 10/01/2026 · Disque 10/02/2026",
      ),
    ).toBeVisible();
    await expect(
      comparedFilms.getByText(
        "Dates de sortie déclarées : Numérique 08/03/2026",
      ),
    ).toBeVisible();
    await expect(
      comparedFilms.locator('time[datetime="2026-03-08"]'),
    ).toHaveText("08/03/2026");
    await expect(comparedFilms.locator("time[datetime]")).toHaveCount(5);
    await expect(
      combined.getByText("Dates de sortie non renseignées").first(),
    ).toBeVisible();
    await combined.getByText("Filtrer les sorties Radarr par période").click();
    await combined.getByLabel("Sorties du").fill("2026-03-08");
    await expect(
      combined.getByText(
        "Indique deux dates dans l’ordre, sur 366 jours maximum.",
      ),
    ).toBeVisible();
    await expect(
      combined.getByText(/Exemplaires Radarr considérés/),
    ).toHaveCount(0);
    await combined.getByLabel("Sorties au").fill("2026-03-08");
    await expect(
      combined.getByText(
        "Exemplaires Radarr considérés : 4 · Dans la période : 1 · Hors période : 1 · Date non renseignée pour ce filtre : 2.",
      ),
    ).toBeVisible();
    await expect(
      combined.getByText("Numérique 08/03/2026", { exact: false }),
    ).toBeVisible();
    await expect(combined.getByText(/1080p déclaré/)).toHaveCount(0);
    await expect(combined.getByText("Film attendu (2026)")).toHaveCount(0);
    await combined.getByLabel("Type de sortie").selectOption("physicalOn");
    await expect(
      combined.getByText("Aucune sortie correspondante dans cette lecture."),
    ).toBeVisible();
    await expect(
      combined.getByText(
        "Exemplaires Radarr considérés : 4 · Dans la période : 0 · Hors période : 1 · Date non renseignée pour ce filtre : 3.",
      ),
    ).toBeVisible();
    await combined.getByRole("button", { name: "Effacer la période" }).click();
    await expect(
      combined.getByText(/Exemplaires Radarr considérés/),
    ).toHaveCount(0);
    await expect(
      combined.getByText("2 exemplaires", { exact: true }),
    ).toBeVisible();
    expect(combinedDraftReads).toHaveLength(4);
    const resolution = combined.getByRole("combobox", {
      name: "Résolution du fichier Radarr",
    });
    await resolution.selectOption("2160");
    await expect(combined.getByText(/2160p déclaré · 5 Gio/)).toBeVisible();
    await expect(combined.getByText(/1080p déclaré/)).toHaveCount(0);
    await expect(combined.getByText("Film attendu (2026)")).toHaveCount(0);
    await resolution.selectOption("unknown");
    await expect(
      combined.getByText("Fichier sans résolution (2026)"),
    ).toBeVisible();
    await expect(combined.getByText("L’Atelier (2026)")).toHaveCount(0);
    expect(combinedDraftReads).toHaveLength(4);
    const mainSeriesSelection = seriesRow.getByRole("checkbox", {
      name: "Sélectionner pour la lecture groupée : Sonarr de recette",
    });
    const otherSeriesSelection = otherSeriesRow.getByRole("checkbox", {
      name: "Sélectionner pour la lecture groupée : Autre instance séries",
    });
    const excluded = draftRows
      .filter({ hasText: "Source hors sélection" })
      .getByRole("checkbox", {
        name: "Sélectionner pour la lecture groupée : Source hors sélection",
      });
    await mainSeriesSelection.check();
    await expect(
      groupRegion.getByText("3 / 4 sources sélectionnées."),
    ).toBeVisible();
    await readBoth.click();
    await expect(
      groupRegion.getByText("Lecture terminée. 3 / 3 sources lues."),
    ).toBeVisible();
    await expect(combined.getByText("L’Atelier (2026)")).toBeVisible();
    await expect(combined.getByText("Balises (2026)")).toBeVisible();
    expect(combinedDraftReads.slice(4)).toHaveLength(3);

    await otherSeriesSelection.check();
    await expect(
      groupRegion.getByText("4 / 4 sources sélectionnées."),
    ).toBeVisible();
    await expect(excluded).toBeDisabled();
    await page.clock.install();
    batchMode = "partial";
    let releaseReads;
    heldReads = new Promise((resolve) => {
      releaseReads = resolve;
    });
    await readBoth.click();
    try {
      await expect.poll(() => combinedDraftReads.length).toBe(9);
      await expect(combined).toHaveCount(0);
      await expect(mainSeriesSelection).toBeDisabled();
      await expect(
        groupRegion.getByText("Lecture de 4 sources en cours…"),
      ).toBeVisible();
      expect(combinedDraftReads).toHaveLength(9);
    } finally {
      heldReads = undefined;
      releaseReads();
    }
    await expect(
      groupRegion.getByText(
        "Lecture terminée. Résultat partiel : 3 / 4 sources lues.",
      ),
    ).toBeVisible();
    await expect(
      overview.getByText(
        "3 / 4 sources lues · Bilan partiel, sources non lues exclues.",
      ),
    ).toBeVisible();
    await expect(breakdown.getByRole("listitem")).toHaveCount(4);
    await expect(
      breakdown.getByText(
        /Autre instance séries.*Catalogue trop volumineux.*512 titres et 1 Mio/u,
      ),
    ).toBeVisible();
    await expect(
      otherSeriesRow.getByText("Balises, autre nom (2026)"),
    ).toHaveCount(0);
    await expect(combined.getByText("L’Atelier (2026)")).toBeVisible();
    await expect(combined.getByText("Balises (2026)")).toBeVisible();
    expect(new Set(combinedDraftReads.slice(7)).size).toBe(4);
    expect(combinedDraftReads).toHaveLength(11);
    await expect(breakdown.locator("time")).toHaveCount(3);
    await combined
      .locator('summary[aria-label^="Fiche de Balises (2026)"]')
      .click();
    await expect(
      combined.locator("details[open]").getByText(/Lecture partielle/u),
    ).toBeVisible();
    await expect(combined.locator("details[open] time")).toHaveCount(1);
    const previousFilmTime = breakdown
      .getByRole("listitem")
      .filter({
        hasText: /Radarr de recette/u,
      })
      .locator("time");
    const filmTime = await previousFilmTime.getAttribute("datetime");
    expect(filmTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    batchMode = "normal";
    await retrySources.click();
    await expect(
      groupRegion.getByText("Lecture terminée. 4 / 4 sources lues."),
    ).toBeVisible();
    await expect(breakdown.locator("time")).toHaveCount(4);
    await expect(previousFilmTime).toHaveAttribute("datetime", filmTime);
    await expect(combined.getByText("L’Atelier (2026)")).toBeVisible();
    await expect(
      combined.getByText("2 exemplaires", { exact: true }),
    ).toHaveCount(2);
    expect(combinedDraftReads.slice(11)).toEqual([secondSonarr]);
    await expect(retrySources).toBeHidden();

    // Retry must not extend the lifetime of the earlier observations.
    await page.clock.fastForward(301_000);
    await expect(
      groupRegion.getByText(/La lecture groupée a expiré/u),
    ).toBeVisible();
    await expect(combined).toHaveCount(0);
    await expect(breakdown.locator("time")).toHaveCount(0);
    await expect(
      otherSeriesRow.getByText("Balises, autre nom (2026)"),
    ).toHaveCount(0);
    await expect(retrySources).toBeHidden();
    expect(combinedDraftReads).toHaveLength(12);

    batchMode = "partial";
    await readBoth.click();
    await expect(
      groupRegion.getByText(
        "Lecture terminée. Résultat partiel : 3 / 4 sources lues.",
      ),
    ).toBeVisible();
    await expect(retrySources).toBeVisible();
    batchMode = "expired";
    await retrySources.click();
    await expect(
      groupRegion.getByText("Session non vérifiée.", { exact: false }),
    ).toBeVisible();
    await expect(combined).toHaveCount(0);
    await expect(breakdown.getByRole("listitem")).toHaveCount(0);
    await expect(readBoth).toBeDisabled();
    expect(combinedDraftReads.slice(16)).toEqual([secondSonarr]);
    expect(combinedDraftReads).toHaveLength(17);
    await page.unroute("**/instance-drafts/private-read");
    showGroupLimit = false;
    await page.reload();
    await seriesRow
      .getByRole("button", { name: "Lire les profils et les dossiers" })
      .click();
    await page
      .getByRole("combobox", { name: "Profils de qualité" })
      .selectOption({ label: "Profil local" });
    await page
      .getByRole("combobox", { name: "Dossiers racines" })
      .selectOption({ label: "/test-series" });
    await page
      .getByRole("combobox", { name: "Film ou série de test" })
      .selectOption({ label: "Série fictive (2026) · TVDB 402" });
    await page.getByRole("button", { name: "Prévisualiser l’ajout" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Référence modifiée depuis la lecture." }),
    ).toBeVisible();
    await expect(
      page.getByText("Aperçu de test uniquement, aucun réglage enregistré."),
    ).toBeVisible();
    expect(requests).toBe(2);
    const rehearse = page.getByRole("button", {
      name: "Simuler cette demande",
    });
    await expect(rehearse).toHaveCount(0);
    readyForSimulation = true;
    await page
      .getByRole("combobox", { name: "Mode de surveillance (facultatif)" })
      .first()
      .selectOption("unmonitored");
    await page.getByRole("button", { name: "Prévisualiser l’ajout" }).click();
    await expect(rehearse).toBeVisible();
    expect(rehearsalIds).toHaveLength(0);
    await rehearse.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Simulation enregistrée." }),
    ).toBeVisible();
    await rehearse.click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Même simulation retrouvée." }),
    ).toBeVisible();
    expect(rehearsalIds).toHaveLength(2);
    expect(new Set(rehearsalIds).size).toBe(1);
    await page
      .getByRole("combobox", { name: "Film ou série de test" })
      .selectOption("0");
    await expect(rehearse).toHaveCount(0);
    const catalogue = page.getByRole("region", {
      name: "Rechercher une copie dans le catalogue",
    });
    const text = catalogue.getByRole("searchbox", {
      name: "Titre ou identifiant",
    });
    const submit = catalogue.getByRole("button", {
      name: "Rechercher la copie",
    });
    await text.fill("Absent");
    await submit.click();
    await expect(
      catalogue.getByText("Aucune copie ne correspond à la recherche."),
    ).toBeVisible();
    await text.fill("Panne");
    await submit.click();
    await expect(catalogue.getByText("Catalogue indisponible.")).toBeVisible();
    await expect(catalogue.getByText(/tvdb:123 pour Sonarr/u)).toBeVisible();
    const identityRequest = page.waitForRequest((request) => {
      if (
        request.method() !== "POST" ||
        !request.url().endsWith("/private-addition")
      )
        return false;
      const body = request.postDataJSON();
      return (
        body?.kind === "catalogueSearch" && body.input?.title === "tvdb:702"
      );
    });
    await text.fill("tvdb:702");
    await submit.click();
    await identityRequest;
    await catalogue
      .getByRole("combobox", { name: "Copie trouvée" })
      .selectOption({
        label: "Série du catalogue (2026) · TVDB 702 · #71",
      });
    await catalogue
      .getByRole("button", { name: "Vérifier cette copie" })
      .click();
    await expect(
      catalogue.getByText("Saisons observées : 0, 3", { exact: false }),
    ).toBeVisible();
    const discovery = seriesRow.getByRole("region", {
      name: "Rechercher un nouveau titre de test",
    });
    await discovery
      .getByRole("searchbox", { name: "Titre de test à rechercher" })
      .fill("Balises");
    await discovery
      .getByRole("spinbutton", { name: "Année (facultative)" })
      .fill("2026");
    await discovery
      .getByRole("button", { name: "Chercher le titre de test" })
      .click();
    await discovery
      .getByRole("combobox", { name: "Titre de test trouvé" })
      .selectOption({ label: "Les Balises (2026) · TVDB 912" });
    await discovery
      .getByRole("button", { name: "Voir la fiche du titre" })
      .click();
    const searchAgain = discovery.getByRole("button", {
      name: "Chercher le titre de test",
    });
    const detailAgain = discovery.getByRole("button", {
      name: "Voir la fiche du titre",
    });
    titleSearchVariant = "unavailable";
    await searchAgain.click();
    await expect(
      discovery.getByText(
        "Source de métadonnées de test indisponible. Relance la recherche pour réessayer.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(detailAgain).toBeHidden();
    await expect(
      discovery.getByRole("option", { name: /TVDB 912/u }),
    ).toHaveCount(0);
    titleSearchVariant = "empty";
    await searchAgain.click();
    await expect(
      discovery.getByText("Aucun titre de test ne correspond.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(detailAgain).toBeHidden();
    titleSearchVariant = "normal";
    await searchAgain.click();
    await discovery
      .getByRole("combobox", { name: "Titre de test trouvé" })
      .selectOption({ label: "Les Balises (2026) · TVDB 912" });
    await discovery
      .getByRole("combobox", { name: "Mode de surveillance (facultatif)" })
      .selectOption("manual-later");
    await discovery
      .getByRole("combobox", { name: "Saisons à inclure" })
      .selectOption("exact");
    await discovery
      .getByRole("textbox", {
        name: "Numéros de saisons, séparés par des virgules",
      })
      .fill("3, 0");
    await detailAgain.click();
    const sheet = discovery.getByRole("region", { name: "Fiche de test" });
    await expect(sheet.getByText("The Beacons")).toBeVisible();
    await expect(sheet.getByText("42 min")).toBeVisible();
    await expect(sheet.getByText("0, 3", { exact: true })).toBeVisible();
    await expect(sheet.getByText(/<img src=/u)).toBeVisible();
    await expect(sheet.locator("img")).toHaveCount(0);
    await expect(
      sheet.getByRole("checkbox", { name: "Sonarr de recette" }),
    ).toBeChecked();
    await expect(
      sheet.getByRole("checkbox", { name: "Radarr de recette" }),
    ).toHaveCount(0);
    await sheet
      .getByRole("checkbox", { name: "Autre instance séries" })
      .check();
    await sheet
      .getByRole("button", { name: "Vérifier la présence par source" })
      .click();
    const presence = sheet.getByRole("region", {
      name: "Présence par source de test",
    });
    await expect(
      presence.getByText(
        "Sonarr de recette : Déjà enregistré · aucun fichier observé",
      ),
    ).toBeVisible();
    await expect(
      presence.getByText("Autre instance séries : Non enregistré"),
    ).toBeVisible();
    await presence
      .getByRole("button", { name: "Préparer sur Autre instance séries" })
      .click();
    const preparation = sheet.getByRole("region", {
      name: "Préparation sur une autre source",
    });
    const newProfile = preparation.getByRole("combobox", {
      name: "Profils de qualité",
    });
    const newFolder = preparation.getByRole("combobox", {
      name: "Dossiers racines",
    });
    await expect(newProfile).toHaveValue("");
    await expect(newFolder).toHaveValue("");
    const checkDestination = preparation.getByRole("button", {
      name: "Vérifier cette destination",
    });
    await expect(checkDestination).toBeDisabled();
    await newProfile.selectOption({ label: "Profil autre instance" });
    await newFolder.selectOption({ label: "/autre-instance-test" });
    await checkDestination.click();
    await expect(
      preparation.getByText(
        /Profil et dossier confirmés.*Saisons retenues : S00, S03\./u,
      ),
    ).toBeVisible();
    const queueTarget = preparation.getByRole("button", {
      name: "Ajouter cette destination au lot de test",
    });
    const destinationBatch = page.getByRole("region", {
      name: "Lot de titres de test",
    });
    await queueTarget.click();
    await expect(
      preparation.getByText("La destination a changé. Relance la préparation."),
    ).toBeVisible();
    await expect(
      destinationBatch.getByRole("button", { name: "Retirer la ligne 1" }),
    ).toHaveCount(0);
    destinationAvailable = true;
    await checkDestination.click();
    await queueTarget.click();
    await expect(
      destinationBatch.getByText(
        /TVDB 912 · Autre instance séries.*Profil autre instance/u,
      ),
    ).toBeVisible();
    await discovery.getByRole("button", { name: "Page suivante" }).click();
    await expect(discovery.getByText("Page 2/2")).toBeVisible();
    await expect(sheet).toBeEmpty();
    await expect(
      discovery.getByRole("option", {
        name: "Autres Balises (2026) · TVDB 914",
      }),
    ).toHaveCount(1);
    await discovery.getByRole("button", { name: "Page précédente" }).click();
    await expect(discovery.getByText("Page 1/2")).toBeVisible();
    await discovery
      .getByRole("combobox", { name: "Titre de test trouvé" })
      .selectOption({ label: "Les Balises (2026) · TVDB 912" });

    await discovery
      .getByRole("combobox", { name: "Mode de surveillance (facultatif)" })
      .selectOption("manual-later");
    await discovery
      .getByRole("combobox", { name: "Saisons à inclure" })
      .selectOption("exact");
    await discovery
      .getByRole("textbox", {
        name: "Numéros de saisons, séparés par des virgules",
      })
      .fill("3, 0");
    await discovery
      .getByRole("button", { name: "Prévisualiser ce titre" })
      .click();
    await expect(
      discovery.getByText("Aperçu de test uniquement. Rien n’a été ajouté.", {
        exact: false,
      }),
    ).toBeVisible();
    const seriesCatalogue = discovery.getByRole("region", {
      name: "Catalogue de séries de recette",
    });
    await expect(
      seriesCatalogue.getByText("Aucune série enregistrée en recette."),
    ).toBeVisible();
    await discovery
      .getByRole("button", { name: "Vérifier l’inscription en recette" })
      .click();
    await expect(
      discovery.getByText(/Saisons précises observées : 0, 3/u),
    ).toBeVisible();
    const recordSeries = discovery.getByRole("button", {
      name: "Inscrire la série en recette",
    });
    await expect(recordSeries).toBeDisabled();
    await discovery
      .getByRole("checkbox", { name: "Confirmer cette inscription de recette" })
      .check();
    await recordSeries.click();
    await expect(
      page.getByText("Pas de réponse confirmée.", { exact: false }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Vérifier cette inscription" })
      .click();
    await expect(
      discovery.getByText(
        "Série inscrite en recette. Sonarr n’a pas été modifié.",
      ),
    ).toBeVisible();
    await expect(
      seriesCatalogue.getByText(
        /Les Balises.*Profil local.*\/test-series.*observées : 0, 3/u,
      ),
    ).toBeVisible();
    await seriesCatalogue
      .getByRole("button", { name: "Relire les séries de recette" })
      .click();
    await expect(seriesCatalogue.getByRole("listitem")).toHaveCount(1);
    await movieRow
      .getByRole("button", { name: "Lire les profils et les dossiers" })
      .click();
    await movieRow
      .getByRole("combobox", { name: "Profils de qualité" })
      .selectOption({ label: "Profil films" });
    await movieRow
      .getByRole("combobox", { name: "Dossiers racines" })
      .selectOption({ label: "/test-films" });
    const movieDiscovery = movieRow.getByRole("region", {
      name: "Rechercher un nouveau titre de test",
    });
    await movieDiscovery
      .getByRole("searchbox", { name: "Titre de test à rechercher" })
      .fill("Balises");
    await movieDiscovery
      .getByRole("spinbutton", { name: "Année (facultative)" })
      .fill("2026");
    await movieDiscovery
      .getByRole("button", { name: "Chercher le titre de test" })
      .click();
    await movieDiscovery
      .getByRole("combobox", { name: "Titre de test trouvé" })
      .selectOption({ label: "Balises, le film (2026) · TMDB 913" });
    await movieDiscovery
      .getByRole("combobox", { name: "Mode de surveillance (facultatif)" })
      .selectOption("manual-later");
    await movieDiscovery
      .getByRole("button", { name: "Prévisualiser ce titre" })
      .click();
    await movieDiscovery
      .getByRole("button", {
        name: "Vérifier l’inscription du film en recette",
      })
      .click();
    const saveFilm = movieDiscovery.getByRole("button", {
      name: "Inscrire le film en recette",
    });
    await expect(saveFilm).toBeDisabled();
    await movieDiscovery
      .getByRole("checkbox", {
        name: "Confirmer l’inscription de ce film en recette",
      })
      .check();
    await saveFilm.click();
    await expect(
      movieDiscovery.getByText(/Pas de réponse confirmée pour le film/u),
    ).toBeVisible();
    await movieDiscovery
      .getByRole("button", { name: "Vérifier cette inscription de film" })
      .click();
    await expect(
      movieDiscovery.getByText(
        "Film inscrit en recette. Radarr n’a pas été modifié.",
      ),
    ).toBeVisible();
    await expect(
      movieDiscovery
        .getByRole("region", { name: "Catalogue de films seuls de recette" })
        .getByRole("listitem"),
    ).toHaveCount(1);
    await movieDiscovery
      .getByRole("button", { name: "Voir la fiche du titre" })
      .click();
    const movieSheet = movieDiscovery.getByRole("region", {
      name: "Fiche de test",
    });
    await expect(movieSheet.getByText("92 min")).toBeVisible();
    await expect(movieSheet.getByText("Non renseigné")).toHaveCount(2);
    await expect(movieSheet.getByText("Aucun genre indiqué")).toBeVisible();
    await movieSheet
      .getByRole("button", { name: "Consulter la collection" })
      .click();
    const collection = movieSheet.getByRole("group", {
      name: "Collection de films",
    });
    await expect(
      collection.getByRole("heading", { name: "Saga des Balises" }),
    ).toBeVisible();
    await expect(
      collection.getByText("Métadonnées de collection incomplètes", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      collection.getByText("à venir", { exact: false }),
    ).toBeVisible();
    const collectionPreview = collection.getByRole("button", {
      name: "Prévisualiser la sélection",
    });
    await expect(collectionPreview).toBeDisabled();
    await collection
      .getByRole("button", { name: "Sélectionner tous les films connus" })
      .click();
    await expect(
      collection.getByRole("checkbox", { checked: true }),
    ).toHaveCount(3);
    await collection
      .getByRole("button", { name: "Vider la sélection" })
      .click();
    await expect(collectionPreview).toBeDisabled();
    await collection
      .getByRole("checkbox", { name: /Les Balises, la suite/u })
      .check();
    await collectionPreview.click();
    await expect(
      collection.getByText("Les Balises, la suite : peut être préparé"),
    ).toBeVisible();
    await expect(
      collection.getByText("Aucun film ajouté et aucune surveillance activée."),
    ).toBeVisible();
    const checkCollectionDestination = collection.getByRole("button", {
      name: "Vérifier la destination du lot",
    });
    await expect(checkCollectionDestination).toBeDisabled();
    await collection
      .getByRole("combobox", { name: "Profil qualité du lot" })
      .selectOption({ label: "HD collection" });
    await expect(checkCollectionDestination).toBeDisabled();
    await collection
      .getByRole("combobox", { name: "Dossier racine du lot" })
      .selectOption({ label: "/recette-collections" });
    await checkCollectionDestination.click();
    const simulateCollection = collection.getByRole("button", {
      name: "Simuler la préparation",
    });
    const confirmCollection = collection.getByRole("checkbox", {
      name: "Je confirme la simulation de ce lot",
    });
    await expect(simulateCollection).toBeDisabled();
    await confirmCollection.check();
    await simulateCollection.click();
    await expect(
      collection.getByText("Le lot ou sa destination a changé.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(simulateCollection).toHaveCount(0);
    await checkCollectionDestination.click();
    await expect(simulateCollection).toBeDisabled();
    await confirmCollection.check();
    await simulateCollection.click();
    await expect(
      collection.getByText("Les Balises, la suite : préparation simulée"),
    ).toBeVisible();
    await expect(
      collection.getByText("Simulation terminée. Aucun film n’a été ajouté."),
    ).toBeVisible();

    collectionWritingEnabled = true;
    const reopenCollection = collection.getByRole("button", {
      name: "Consulter la collection",
    });
    await reopenCollection.click();
    const rehearsalCatalogue = collection.getByRole("region", {
      name: "Catalogue de recette",
    });
    await expect(rehearsalCatalogue).toContainText(
      "Aucun film de cette collection enregistré en recette.",
    );
    await collection
      .getByRole("checkbox", { name: /Les Balises, la suite/u })
      .check();
    await collectionPreview.click();
    await collection
      .getByRole("combobox", { name: "Profil qualité du lot" })
      .selectOption({ label: "HD collection" });
    await collection
      .getByRole("combobox", { name: "Dossier racine du lot" })
      .selectOption({ label: "/recette-collections" });
    await checkCollectionDestination.click();
    const record = collection.getByRole("button", {
      name: "Inscrire dans le catalogue de recette",
    });
    await expect(record).toBeDisabled();
    await collection
      .getByRole("checkbox", {
        name: "Je confirme ce lot pour le catalogue de recette uniquement",
      })
      .check();
    await record.click();
    await expect(
      collection.getByText(/Pas de réponse confirmée/u),
    ).toBeVisible();
    await collection
      .getByRole("button", { name: "Vérifier cette inscription de collection" })
      .click();
    await expect(
      collection.getByText(
        "Catalogue de recette mis à jour. Aucun film ajouté dans Radarr.",
      ),
    ).toBeVisible();
    await expect(rehearsalCatalogue).toContainText(
      "Les Balises, la suite · HD collection · /recette-collections",
    );
    await reopenCollection.click();
    await expect(rehearsalCatalogue).toContainText(
      "Les Balises, la suite · HD collection · /recette-collections",
    );

    await movieDiscovery
      .getByRole("button", { name: "Ajouter ce titre au lot" })
      .click();
    const batch = page.getByRole("region", { name: "Lot de titres de test" });
    await expect(
      batch.getByText("TMDB 913 · Profil films · /test-films", {
        exact: false,
      }),
    ).toBeVisible();
    await batch
      .getByRole("button", { name: "Prévisualiser les titres du lot" })
      .click();
    await expect(
      batch.getByText("2. Source ou lecture indisponible."),
    ).toBeVisible();
    await expect(
      batch.getByText(/TVDB 912.+Profils de qualité :/u),
    ).toBeVisible();
    expect(titleBatchRequestIds).toHaveLength(0);
    const rehearseBatch = batch.getByRole("button", {
      name: "Confirmer la simulation du lot",
    });
    await rehearseBatch.click();
    await expect(
      batch.getByText("Simulation du lot enregistrée.", { exact: false }),
    ).toBeVisible();
    await expect(batch.getByText("1. Simulé, sans ajout.")).toBeVisible();
    await rehearseBatch.click();
    await expect(
      batch.getByText("Même reçu de simulation retrouvé.", { exact: false }),
    ).toBeVisible();
    expect(titleBatchRequestIds).toHaveLength(2);
    expect(new Set(titleBatchRequestIds).size).toBe(1);
    await batch
      .getByRole("button", { name: "Vérifier le lot de séries de recette" })
      .click();
    const recordSeriesBatch = batch.getByRole("button", {
      name: "Inscrire le lot en recette",
    });
    await expect(batch.getByText(/Vérifiée · TVDB 912/u)).toBeVisible();
    await expect(recordSeriesBatch).toBeDisabled();
    await batch
      .getByRole("checkbox", {
        name: "Confirmer l’inscription des séries vérifiées uniquement",
      })
      .check();
    await recordSeriesBatch.click();
    await expect(
      batch.getByText(/Pas de réponse confirmée pour tout le lot/u),
    ).toBeVisible();
    await batch
      .getByRole("button", { name: "Vérifier le résultat du même lot" })
      .click();
    await expect(
      batch.getByText(/Inscrite en recette · TVDB 912/u),
    ).toBeVisible();
    expect(batchSeriesAttempts).toHaveLength(2);
    await batch.getByRole("button", { name: "Retirer la ligne 2" }).click();
    await expect(rehearseBatch).toHaveCount(0);
    await expect(
      batch.getByText("2. Source ou lecture indisponible."),
    ).toHaveCount(0);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

for (const scope of [
  "library",
  "read",
  "write",
  "supervision",
  "series-addition",
]) {
  const seriesAdd = scope === "series-addition",
    supervisionRead = scope === "supervision",
    preferencesRead = scope === "read" || scope === "write",
    preferencesWrite = scope === "write";
  test(
    "the private catalogue requires two factors and source-specific consent" +
      (seriesAdd
        ? " including independent series addition scope"
        : supervisionRead
          ? " including global supervision scope"
          : preferencesWrite
            ? " including personal write scope"
            : preferencesRead
              ? " including personal scope"
              : ""),
    async ({ page }) => {
      const child = spawn(
        process.execPath,
        [
          "apps/server/test/local-preview-browser-fixture.mjs",
          seriesAdd
            ? "private-series-addition-consent"
            : supervisionRead
              ? "private-supervision-consent"
              : preferencesWrite
                ? "private-preference-write-consent"
                : preferencesRead
                  ? "private-preference-consent"
                  : "private-consent",
        ],
        { stdio: ["ignore", "pipe", "ignore"] },
      );
      const reader = createInterface({ input: child.stdout });
      try {
        const ready = await reader[Symbol.asyncIterator]().next();
        expect(ready.done).toBe(false);
        const demo = JSON.parse(ready.value);
        const path = "/api/v1/local-mcp/consent/" + demo.handle;
        const ipv4 = demo.url.replace("localhost", "127.0.0.1");
        expect(new URL(demo.url).hostname).toBe("localhost");
        expect((await page.request.get(ipv4 + path)).status()).toBe(403);
        expect((await page.request.get(demo.url + path)).status()).toBe(401);
        await page.goto(demo.url + "/login#oauth-consent=" + demo.handle);
        await page.getByLabel("Adresse e-mail").fill(demo.email);
        await page.getByLabel("Mot de passe").fill(demo.password);
        await page.getByRole("button", { name: "Continuer" }).click();
        await expect(page.getByText("browser-private-client")).toHaveCount(0);
        await page.getByLabel("Code de vérification").fill(demo.code);
        await page.getByRole("button", { name: "Continuer" }).click();
        await expect(page.getByText("browser-private-client")).toBeVisible();
        const cookies = await page.context().cookies(demo.url);
        expect(cookies.some((row) => row.name === "arrpilot-dev-session")).toBe(
          true,
        );
        const callbackCookies = await page
          .context()
          .cookies("http://127.0.0.1:46113/return");
        expect(
          callbackCookies.some((row) => row.name === "arrpilot-dev-session"),
        ).toBe(false);
        await expect(
          page.getByText(
            seriesAdd
              ? "Le client MCP peut demander l’inscription Sonarr d’une série explicitement non surveillée"
              : supervisionRead
                ? "Cette autorisation distincte donne accès aux agrégats de supervision globale ArrPilot"
                : preferencesWrite
                  ? "Aucun téléchargement ni changement dans Arr."
                  : "Aucune modification ni aucun téléchargement.",
            {
              exact: false,
            },
          ),
        ).toBeVisible();
        const [first, second] = demo.sources.map((id) =>
          page.getByRole("checkbox", { name: id }),
        );
        if (seriesAdd) await expect(first).toHaveCount(0);
        else await expect(first).not.toBeChecked();
        await expect(second).not.toBeChecked();
        const approval = page.getByRole("button", { name: "Autoriser" });
        await expect(approval).toBeDisabled();
        await second.check();
        const personal = page.getByRole("checkbox", {
          name: /Autoriser aussi la lecture de mes préférences personnelles/u,
        });
        if (preferencesRead) {
          await expect(personal).not.toBeChecked();
          await expect(approval).toBeDisabled();
          await personal.check();
          if (preferencesWrite) await expect(approval).toBeDisabled();
          else await expect(approval).toBeEnabled();
        } else await expect(personal).toHaveCount(0);
        const write = page.getByRole("checkbox", {
          name: /Autoriser aussi la modification de mes préférences personnelles/u,
        });
        if (preferencesWrite) {
          await expect(write).not.toBeChecked();
          await write.check();
          await expect(approval).toBeEnabled();
        } else await expect(write).toHaveCount(0);
        const supervision = page.getByRole("checkbox", {
          name: /Autoriser la consultation de la supervision globale ArrPilot/u,
        });
        if (supervisionRead) {
          await expect(supervision).not.toBeChecked();
          await expect(approval).toBeDisabled();
          await supervision.check();
          await expect(approval).toBeEnabled();
        } else await expect(supervision).toHaveCount(0);
        if (seriesAdd) {
          const metadata = page.getByRole("checkbox", {
            name: /J’autorise la recherche de métadonnées et les prévisualisations/u,
          });
          const series = page.getByRole("checkbox", {
            name: /J’autorise uniquement les ajouts confirmés de séries non surveillées/u,
          });
          await expect(metadata).not.toBeChecked();
          await expect(series).not.toBeChecked();
          await expect(approval).toBeDisabled();
          await metadata.check();
          await expect(approval).toBeDisabled();
          await series.check();
          await expect(approval).toBeEnabled();
          await expect(
            page.getByRole("checkbox", {
              name: /J’autorise les ajouts de films/u,
            }),
          ).toHaveCount(0);
        }
        const posted = page.waitForResponse(
          (res) =>
            new URL(res.url()).pathname === path &&
            res.request().method() === "POST",
        );
        await approval.click();
        const response = await posted;
        expect(response.status()).toBe(204);
        expect(response.request().postDataJSON()).toEqual({
          kind: "approve",
          sources: [demo.sources[1]],
          ...(preferencesRead ? { preferencesRead: true } : {}),
          ...(preferencesWrite ? { preferencesWrite: true } : {}),
          ...(supervisionRead ? { supervisionRead: true } : {}),
          ...(seriesAdd ? { mediaSearch: true, seriesAdd: true } : {}),
        });
        await expect(
          page.getByText("Autorisation enregistrée.", { exact: false }),
        ).toBeVisible();
        expect((await page.request.get(demo.url + path)).status()).toBe(404);
      } finally {
        reader.close();
        if (child.exitCode === null && child.signalCode === null) {
          const stopped = once(child, "exit");
          child.kill("SIGTERM");
          expect((await stopped)[0]).toBe(0);
        }
      }
    },
  );
}

test("private wanted lists distinguish missing, cutoff and unavailable native reads", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByLabel("Nom", { exact: true })
      .fill("Radarr manquants de recette");
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await page
      .getByLabel("Adresse de base (facultative)")
      .fill("https://film.example.invalid/");
    await page
      .getByLabel("Clé API (facultative)")
      .fill("fictitious-wanted-key");
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    const sourceRow = page
      .locator("#draft-rows > li")
      .filter({ hasText: "Radarr manquants de recette" });
    await expect(sourceRow).toBeVisible();
    const saved = await page.request.get(
      demo.url + "/api/v1/demo/instance-drafts",
    );
    expect(saved.status()).toBe(200);
    const savedList = await saved.json();
    const wantedSource = savedList.items.find(
      (item) => item.name === "Radarr manquants de recette",
    ).id;
    expect(wantedSource).toMatch(/^arr-/);
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), privateReadAvailable: true },
      });
    });
    await page.reload();
    let wantedReads = 0;
    await page.route("**/instance-drafts/private-wanted", async (route) => {
      wantedReads++;
      const input = route.request().postDataJSON();
      expect(input.page).toBe(1);
      expect(input.source).toBe(wantedSource);
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      if (wantedReads === 3) return route.fulfill({ status: 404 });
      const cutoff = wantedReads === 2;
      const triage = wantedReads === 4 || wantedReads >= 6,
        totals = wantedReads === 5 || wantedReads === 6,
        preview = wantedReads >= 6;
      const planning = wantedReads >= 7,
        linked = wantedReads < 8;
      const planRef = "cbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1c";
      expect(input.targetedSearch).toEqual(
        !planning
          ? undefined
          : wantedReads === 9
            ? { stage: "confirm", preparationRef: planRef }
            : { stage: "prepare" },
      );
      const selected = { kind: "film", movieId: 5, tmdbId: 401 };
      expect(input.selection).toEqual(preview ? [selected] : undefined);
      expect(input.triage).toBe(triage ? true : undefined);
      expect(input.sourceTotals).toBe(totals ? true : undefined);
      expect(input.mode).toBe(cutoff ? "cutoff" : "missing");
      expect(input.monitored).toBe(!cutoff);
      return route.fulfill({
        json: {
          state: "observed",
          kind: "radarr",
          page: 1,
          mode: input.mode,
          monitored: input.monitored,
          totalRecords: 1,
          nextPage: null,
          beyondPageLimit: false,
          observedAt: "2026-12-23T00:00:00Z",
          transferEvidence: triage ? "first-queue-page-checked" : "not-checked",
          ...(triage
            ? {
                triage: {
                  scope: "wanted-page-and-first-queue-page",
                  queueObservedAt: "2026-12-23T00:00:01Z",
                  queueTotalRecords: linked ? 1 : 0,
                  queueRowsObserved: linked ? 1 : 0,
                  rows: [
                    {
                      nativeId: 5,
                      eligibility: "eligible-metadata",
                      queueRelation: linked
                        ? "reported-exact"
                        : "not-observed-first-page",
                      daysSinceAir: null,
                    },
                  ],
                  eligibilityCounts: {
                    unmonitored: 0,
                    "quality-upgrade": 0,
                    special: 0,
                    future: 0,
                    "not-available": 0,
                    unknown: 0,
                    "eligible-metadata": 1,
                  },
                  queueCounts: {
                    "reported-exact": linked ? 1 : 0,
                    "reported-series-only": 0,
                    "not-observed-first-page": linked ? 0 : 1,
                    unavailable: 0,
                  },
                },
              }
            : {}),
          ...(totals
            ? {
                sourceSummary: {
                  scope: "source-native-list-counts",
                  state: "partial",
                  buckets: [
                    {
                      mode: "missing",
                      monitored: true,
                      totalRecords: 1,
                      observedAt: "2026-12-23T00:00:00Z",
                    },
                    {
                      mode: "missing",
                      monitored: false,
                      totalRecords: 0,
                      observedAt: "2026-12-23T00:00:01Z",
                    },
                    {
                      mode: "cutoff",
                      monitored: true,
                      totalRecords: 3,
                      observedAt: "2026-12-23T00:00:02Z",
                    },
                    {
                      mode: "cutoff",
                      monitored: false,
                      totalRecords: null,
                      observedAt: null,
                    },
                  ],
                },
              }
            : {}),
          ...(preview
            ? {
                selectionPreview: {
                  scope: "explicit-selection-on-current-wanted-page",
                  execution: "not-authorized",
                  items: [
                    {
                      state: "reviewed",
                      target: selected,
                      eligibility: "eligible-metadata",
                      queueRelation: linked
                        ? "reported-exact"
                        : "not-observed-first-page",
                      declaredFile: "absent",
                    },
                  ],
                },
              }
            : {}),
          ...(planning
            ? {
                targetedSearchPlan: {
                  scope: "explicit-targeted-search-review",
                  operation: "targeted-search",
                  nativeCommand: "MoviesSearch",
                  queueCoverage: "complete-identities",
                  items: [
                    {
                      target: selected,
                      qualityProfileId: 9,
                      lastSearchAt: null,
                      localConflict: "none-observed",
                      personalExclusion: "not-checked",
                      reasons: linked ? ["queue-link"] : [],
                    },
                  ],
                  execution: "not-authorized",
                  globalConflicts: "not-checked",
                  personalExclusions: "not-checked",
                  state: linked
                    ? "blocked"
                    : wantedReads === 9
                      ? "confirmed-preview"
                      : "prepared",
                  ...(!linked
                    ? {
                        preparationRef: planRef,
                        expiresAt: new Date(Date.now() + 300000).toISOString(),
                      }
                    : {}),
                },
              }
            : {}),
          diskEvidence: "not-checked",
          actionability: "not-established",
          rows: [
            {
              media: {
                kind: "movie",
                movieId: 5,
                tmdbId: 401,
                title: "Film fictif sur liste native",
                qualityProfileId: 9,
                availability: "reported-available",
                digitalReleaseAt: null,
                physicalReleaseAt: null,
              },
              monitored: input.monitored,
              declaredFile: cutoff ? "present" : "absent",
              evidence: cutoff ? "native-cutoff-unmet" : "native-missing",
              lastSearchAt: null,
            },
          ],
          summary: {
            scope: "current-page-only",
            entries: 1,
            monitored: cutoff ? 0 : 1,
            unmonitored: cutoff ? 1 : 0,
            futureEpisodes: 0,
            specials: 0,
            availabilityUnknown: 0,
          },
        },
      });
    });
    const wantedPanel = sourceRow.locator("details").filter({
      has: page.getByText("Manquants et qualité cible", { exact: true }),
    });
    await wantedPanel
      .getByText("Manquants et qualité cible", { exact: true })
      .click();
    expect(wantedReads).toBe(0);
    await wantedPanel.getByRole("button", { name: "Lire la liste" }).click();
    await expect(
      wantedPanel.getByText("Fichier déclaré absent", { exact: false }),
    ).toBeVisible();
    await page.route(
      "**/instance-drafts/private-quality-profiles",
      async (route) => {
        const input = route.request().postDataJSON();
        if (input.target)
          expect(input).toEqual({
            source: wantedSource,
            target: { kind: "film", movieId: 5, tmdbId: 401 },
          });
        else if (input.profileId === undefined)
          expect(input).toEqual({ source: wantedSource });
        else expect(input).toEqual({ source: wantedSource, profileId: 9 });
        const p = {
          id: 9,
          name: "Profil qualité fictif",
          upgradeAllowed: true,
          cutoffId: 1001,
        };
        await route.fulfill({
          json: {
            state: "observed",
            kind: "radarr",
            observedAt: "2026-12-23T00:00:00Z",
            profiles: [p],
            provenance: "source-native-profile-order",
            compliance: input.target ? "declared-file-axes" : "not-evaluated",
            ...(input.target
              ? {
                  diagnosis: {
                    basis: "exact-stable-assignment-native-file-and-profile",
                    findings:
                      wantedReads === 1
                        ? [
                            {
                              code: "declared-file-missing",
                              certainty: "reported",
                              severity: "warning",
                              evidence: "file",
                              recommendation: "review-file-in-arr",
                            },
                          ]
                        : [
                            {
                              code: "format-target-effective-below",
                              certainty: "derived",
                              severity: "warning",
                              evidence: "format-axis",
                              recommendation: "review-profile-in-arr",
                            },
                          ],
                    limitations: [
                      "no-search-download-or-write",
                      "no-physical-file-or-causal-proof",
                      "no-candidate-compatibility-or-upgrade-eligibility",
                    ],
                  },
                  assessment: {
                    source: wantedSource,
                    target: { kind: "film", movieId: 5, tmdbId: 401 },
                    profileId: 9,
                    monitored: wantedReads === 1,
                    file:
                      wantedReads === 1
                        ? { state: "none" }
                        : {
                            state: "observed",
                            file: {
                              fileId: 71,
                              qualityName: "HD 1080p",
                              customFormatScore: 12,
                            },
                          },
                    axes:
                      wantedReads === 1
                        ? {
                            qualityAllowed: "unknown",
                            configuredQualityCutoff: "unknown",
                            effectiveQualityCutoff: "unknown",
                            minimumFormatScore: "unknown",
                            configuredFormatTarget: "unknown",
                            effectiveFormatTarget: "unknown",
                          }
                        : {
                            qualityAllowed: "allowed",
                            configuredQualityCutoff: "met",
                            effectiveQualityCutoff: "met",
                            minimumFormatScore: "met",
                            configuredFormatTarget: "below",
                            effectiveFormatTarget: "below",
                          },
                    diskEvidence: "not-checked",
                    actionability: "not-established",
                  },
                }
              : {}),
            selected:
              input.profileId === undefined && !input.target
                ? { state: "not-requested" }
                : {
                    state: "observed",
                    profile: {
                      ...p,
                      cutoff: {
                        kind: "group",
                        id: 1001,
                        name: "Groupe 1080p",
                        allowed: true,
                      },
                      orderedItems: [
                        {
                          kind: "quality",
                          quality: { id: 0, name: "Inconnu", allowed: false },
                        },
                        {
                          kind: "group",
                          id: 1001,
                          name: "Groupe 1080p",
                          allowed: true,
                          qualities: [
                            { id: 3, name: "HD 1080p", allowed: true },
                          ],
                        },
                      ],
                      formatScores: [
                        { id: 4, name: "Format fictif", score: 12 },
                      ],
                      minFormatScore: 0,
                      cutoffFormatScore: 100,
                      minUpgradeFormatScore: 1,
                    },
                  },
          },
        });
      },
    );
    await wantedPanel
      .getByRole("button", { name: "Voir le profil de qualité" })
      .click();
    const profilePanel = sourceRow.locator("details").filter({
      has: page.getByText("Profils de qualité natifs", { exact: true }),
    });
    await expect(
      profilePanel.getByText("Cible native : Groupe 1080p (#1001)", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      profilePanel.getByRole("list", { name: "Ordre natif" }),
    ).toContainText("HD 1080p");
    await expect(
      profilePanel.getByRole("list", { name: "Formats personnalisés" }),
    ).toContainText("Format fictif : 12");
    await wantedPanel
      .getByRole("button", { name: "Analyser la qualité" })
      .click();
    await expect(
      profilePanel.getByText("Analyse du fichier déclaré", { exact: true }),
    ).toBeVisible();
    await expect(
      profilePanel.getByText("Aucun fichier déclaré", { exact: true }),
    ).toBeVisible();
    await expect(
      profilePanel.getByRole("list", {
        name: "Constats du diagnostic qualité",
      }),
    ).toContainText("Absence de fichier déclaré · Fait remonté");
    await expect(
      profilePanel.getByText("Cible qualité effective : Indéterminé", {
        exact: true,
      }),
    ).toBeVisible();
    await profilePanel
      .getByRole("button", { name: "Lire les profils" })
      .click();
    await expect(
      profilePanel.getByRole("combobox", { name: "Profil" }),
    ).toContainText("Profil qualité fictif");
    await expect(
      profilePanel.getByRole("list", { name: "Ordre natif" }),
    ).toHaveCount(0);
    await profilePanel
      .getByRole("combobox", { name: "Profil" })
      .selectOption("9");
    await profilePanel.getByRole("button", { name: "Lire le détail" }).click();
    await expect(
      profilePanel.getByRole("list", { name: "Ordre natif" }),
    ).toContainText("HD 1080p");
    await profilePanel
      .getByText("Profils de qualité natifs", { exact: true })
      .click();

    await wantedPanel
      .getByRole("combobox", { name: "Liste native" })
      .selectOption("cutoff");
    await wantedPanel
      .getByRole("combobox", { name: "Surveillance" })
      .selectOption("false");
    await expect(wantedPanel.getByRole("listitem")).toHaveCount(0);
    await wantedPanel.getByRole("button", { name: "Lire la liste" }).click();
    await expect(
      wantedPanel.getByText("Qualité cible non atteinte selon Arr", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      wantedPanel.getByText("Fichier déclaré absent", { exact: false }),
    ).toHaveCount(0);
    await wantedPanel
      .getByRole("button", { name: "Analyser la qualité" })
      .click();
    await expect(
      profilePanel.getByText("Film n°5 · Non surveillé", { exact: true }),
    ).toBeVisible();
    await expect(
      profilePanel.getByText(
        "Fichier déclaré n°71 · Qualité : HD 1080p · Score : 12",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      profilePanel.getByText("Score cible configuré : Sous la cible", {
        exact: true,
      }),
    ).toBeVisible();
    await page.unroute("**/instance-drafts/private-quality-profiles");

    await wantedPanel.getByRole("button", { name: "Lire la liste" }).click();
    await expect(
      wantedPanel.getByText("Liste indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(wantedPanel.getByRole("listitem")).toHaveCount(0);
    await wantedPanel
      .getByRole("combobox", { name: "Liste native" })
      .selectOption("missing");
    await wantedPanel
      .getByRole("combobox", { name: "Surveillance" })
      .selectOption("true");
    const triage = wantedPanel.getByRole("checkbox", {
      name: "Analyser aussi la première page de la file",
    });
    await expect(triage).not.toBeChecked();
    await triage.check();
    expect(wantedReads).toBe(3);
    await wantedPanel.getByRole("button", { name: "Lire la liste" }).click();
    await expect(
      wantedPanel.getByText("Entrée exacte signalée dans la file", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      wantedPanel.getByText(/1 candidats selon métadonnées · 1 liens exacts/u),
    ).toBeVisible();
    const filter = wantedPanel.getByRole("combobox", {
      name: "Filtre de triage",
    });
    await filter.selectOption("candidate-unlinked");
    await expect(wantedPanel.getByRole("listitem")).toHaveCount(0);
    await filter.selectOption("other");
    await expect(wantedPanel.getByRole("listitem")).toHaveCount(0);
    await filter.selectOption("queue");
    await expect(wantedPanel.getByRole("listitem")).toHaveCount(1);
    expect(wantedReads).toBe(4);
    await triage.uncheck();
    const totals = wantedPanel.getByRole("checkbox", {
      name: "Synthèse des quatre listes de cette source",
    });
    await expect(totals).not.toBeChecked();
    await totals.check();
    expect(wantedReads).toBe(4);
    await wantedPanel.getByRole("button", { name: "Lire la liste" }).click();
    await expect(
      wantedPanel.getByText(
        /Manquants \(surveillés\) : 1 · Manquants \(non surveillés\) : 0 · Qualité cible \(surveillés\) : 3 · Qualité cible \(non surveillés\) : indisponible/u,
      ),
    ).toBeVisible();
    expect(wantedReads).toBe(5);
    const prepare = wantedPanel.getByRole("button", {
      name: "Préparer la sélection (lecture seule)",
    });
    await expect(prepare).toBeDisabled();
    await wantedPanel
      .getByRole("checkbox", {
        name: "Sélectionner Film fictif sur liste native",
      })
      .check();
    await expect(prepare).toBeEnabled();
    expect(wantedReads).toBe(5);
    await prepare.click();
    const reviewed = wantedPanel.getByRole("region", {
      name: "Préparation des manquants",
    });
    await expect(
      reviewed.getByText(/aucune recherche ou autre commande autorisée/u),
    ).toBeVisible();
    await expect(
      reviewed.getByText(
        /Film fictif sur liste native.*Entrée exacte signalée dans la file/u,
      ),
    ).toBeVisible();
    expect(wantedReads).toBe(6);
    const plan = wantedPanel.getByRole("button", {
      name: "Préparer une recherche ciblée (sans lancement)",
    });
    const choose = () =>
      wantedPanel
        .getByRole("checkbox", {
          name: "Sélectionner Film fictif sur liste native",
        })
        .check();
    await choose();
    await plan.click();
    await expect(reviewed.getByText(/Plan bloqué/)).toBeVisible();
    await expect(reviewed.getByText(/lien de file détecté/)).toBeVisible();
    const confirm = reviewed.getByRole("button", {
      name: "Confirmer cette préparation (sans lancer)",
    });
    await expect(confirm).toHaveCount(0);
    expect(wantedReads).toBe(7);
    await choose();
    await plan.click();
    await expect(
      reviewed.getByText(/Prêt pour confirmer uniquement/),
    ).toBeVisible();
    expect(wantedReads).toBe(8);
    await confirm.click();
    await expect(
      reviewed.getByText(/Plan réobservé et confirmé, aucune commande envoyée/),
    ).toBeVisible();
    expect(wantedReads).toBe(9);
    await expect(confirm).toHaveCount(0);
    await wantedPanel
      .getByText("Manquants et qualité cible", { exact: true })
      .click();
    await page.unroute("**/instance-drafts/private-wanted");
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("private queue comparison is explicit, baseline scoped and malformed evidence does not hide a fresh read", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByLabel("Nom", { exact: true })
      .fill("Radarr comparaison de recette");
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await page
      .getByLabel("Adresse de base (facultative)")
      .fill("https://film.example.invalid/");
    await page
      .getByLabel("Clé API (facultative)")
      .fill("fictitious-radarr-comparison-key");
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    const sourceRow = page
      .locator("#draft-rows > li")
      .filter({ hasText: "Radarr comparaison de recette" });
    await expect(sourceRow).toBeVisible();
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), privateReadAvailable: true },
      });
    });
    let comparisonReads = 0;
    const reference =
      "qobs1." + "a".repeat(16) + "." + "b".repeat(20) + "." + "c".repeat(22);
    await page.route("**/instance-drafts/private-queue", async (route) => {
      const input = route.request().postDataJSON();
      if (input.comparison !== undefined) {
        comparisonReads++;
        expect(input.page).toBe(1);
        expect(input.filters).toBeUndefined();
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        const capture = comparisonReads === 1;
        expect(input.comparison).toEqual(
          capture ? {} : { baseline: reference },
        );
        const active = (queueId, label, remainingBytes) => ({
          queueId,
          label,
          state: "downloading",
          progress: 100 - remainingBytes,
          sizeBytes: 100,
          remainingBytes,
          telemetry: {
            nativeStatus: "downloading",
            nativeTrackedState: "downloading",
            attention: "ok",
            nativeMessageReported: false,
            protocol: "torrent",
            reportedResolution: 2160,
            addedAt: "2025-12-31T23:00:00.000Z",
            estimatedCompletionAt: null,
            estimateProvenance: "unknown",
          },
        });
        return route.fulfill({
          json: {
            state: "observed",
            kind: "radarr",
            page: 1,
            totalRecords: 2,
            nextPage: null,
            beyondPageLimit: false,
            observedAt: capture
              ? "2026-01-01T00:00:00.000Z"
              : "2026-01-01T02:00:00.000Z",
            rows: [
              active(31, "Transfert suivi A", 80),
              active(32, "Transfert suivi B", capture ? 90 : 60),
            ],
            comparison: {
              scope: "two-observed-queue-pages",
              state: capture ? "baseline-captured" : "compared",
              observationRef: reference,
              stagnationThresholdSeconds: 7200,
              baselineObservedAt: capture ? null : "2026-01-01T00:00:00.000Z",
              intervalMilliseconds: capture ? null : 7200000,
              rows: capture
                ? []
                : [
                    {
                      queueId: comparisonReads === 2 ? 31 : 99,
                      state: "possible-stagnation",
                      bytesMoved: 0,
                      averageBytesPerSecond: null,
                      estimatedRemainingSeconds: null,
                    },
                    {
                      queueId: 32,
                      state: "progress-observed",
                      bytesMoved: 30,
                      averageBytesPerSecond: null,
                      estimatedRemainingSeconds: 14400,
                    },
                  ],
            },
          },
        });
      }

      return route.fulfill({ status: 404 });
    });
    await page.reload();
    const queuePanel = sourceRow.locator("details").filter({
      has: page.getByText("File de téléchargement", { exact: true }),
    });
    await queuePanel
      .getByText("File de téléchargement", { exact: true })
      .click();
    expect(comparisonReads).toBe(0);
    const captureQueue = queuePanel.getByRole("button", {
      name: "Prendre une référence",
      exact: true,
    });
    const compareQueue = queuePanel.getByRole("button", {
      name: "Comparer avec la référence",
      exact: true,
    });
    await expect(compareQueue).toBeDisabled();
    await page.clock.install();
    await captureQueue.click();
    await expect(
      queuePanel.getByText(
        "Référence prise, aucune comparaison pour l’instant.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(compareQueue).toBeEnabled();
    await page.clock.fastForward(60_001);
    await expect(queuePanel.getByRole("listitem")).toHaveCount(0);
    await expect(compareQueue).toBeEnabled();
    await compareQueue.click();
    await expect(
      queuePanel.getByText(
        "Risque de stagnation : aucun progrès net aux deux observations séparées d’au moins 2 h",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      queuePanel.getByText(
        "Progression nette observée : 30 octets · Restant estimé au même débit : 14400 s",
        { exact: true },
      ),
    ).toBeVisible();
    expect(await queuePanel.innerText()).not.toContain(reference);
    await compareQueue.click();
    await expect(
      queuePanel.getByText(
        "Référence indisponible ou invalide ; lecture fraîche affichée.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      queuePanel.getByText("Transfert suivi A", { exact: false }),
    ).toBeVisible();
    await expect(
      queuePanel.getByText("Risque de stagnation", { exact: false }),
    ).toHaveCount(0);
    await expect(compareQueue).toBeDisabled();
    expect(comparisonReads).toBe(3);

    await queuePanel
      .getByRole("combobox", { name: "Statut natif" })
      .selectOption("paused");
    await expect(compareQueue).toBeDisabled();
    expect(comparisonReads).toBe(3);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("private interactive release search is explicit and pages reuse the scoped observation", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByLabel("Nom", { exact: true })
      .fill("Radarr recherche de recette");
    await page.getByLabel("Type", { exact: true }).selectOption("radarr");
    await page
      .getByLabel("Adresse de base (facultative)")
      .fill("https://film.example.invalid/");
    await page
      .getByLabel("Clé API (facultative)")
      .fill("fictitious-radarr-release-key");
    await page
      .getByRole("button", { name: "Enregistrer le brouillon" })
      .click();
    const sourceRow = page
      .locator("#draft-rows > li")
      .filter({ hasText: "Radarr recherche de recette" });
    await expect(sourceRow).toBeVisible();
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), privateReadAvailable: true },
      });
    });

    const sessionId = "9a242fea-2770-4b79-9caf-503971b45ce0";
    let searches = 0,
      cached = 0;
    await page.route(
      "**/instance-drafts/private-release-search",
      async (route) => {
        const input = route.request().postDataJSON();
        expect(input.target).toEqual({ kind: "film", movieId: 8 });
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        if (input.sessionId === undefined) {
          searches++;
          expect(input.filter).toBe("compatible");
        } else {
          cached++;
          expect(input.sessionId).toBe(sessionId);
        }
        const row = (rank, decision, title) => ({
          rank,
          scope: "film",
          decision,
          title,
          indexer: "Fixture",
          protocol: "torrent",
          ageDays: 2,
          qualityName: "HDTV",
          reportedResolution: rank === 1 ? 1080 : 720,
          customFormatNames: ["Example"],
          qualityId: 5,
          sizeBytes: rank === 1 ? 1024 : 512,
          customFormatScore: rank === 1 ? 4 : -3,
          rejectionCount: decision === "approved" ? 0 : 1,
          mappedEpisodeNumbers: null,
          fullSeason: null,
        });
        const visible =
          input.filter === "compatible"
            ? [row(1, "approved", "Compatible fixture")]
            : input.filter === "rejected"
              ? [row(2, "rejected", "Rejected fixture")]
              : [
                  row(1, "approved", "Compatible fixture"),
                  row(2, "rejected", "Rejected fixture"),
                ];
        return route.fulfill({
          json: {
            status: "observed",
            source: input.source,
            target: {
              kind: "film",
              movieId: cached === 8 ? 9 : 8,
              tmdbId: 401,
            },
            sessionId,
            observedAt: "2026-01-01T00:00:00Z",
            feedHealth: "unverified",
            filter: input.filter,
            page: 1,
            pageSize: 10,
            nextPage: null,
            total: visible.length,
            compatible: 1,
            rejected: 1,
            packs: 0,
            observedRows: 2,
            omitted: 0,
            truncated: false,
            nativeRows: 2,
            rows: visible,
            ...(input.filter === "rejected"
              ? {
                  rejectionSummary: {
                    basis: "bounded-observation-not-indexer-health",
                    rejectedCandidates: 1,
                    temporaryCandidates: 0,
                    reasonCountUnknownCandidates: 0,
                    noReasonReportedCandidates: 0,
                    unexposedReasonEntries: 0,
                    known: [
                      { reason: "Release is blocklisted", candidates: 1 },
                    ],
                  },
                }
              : {}),
            ...(input.prepareRank !== undefined
              ? {
                  preparation: {
                    status: "revalidated",
                    rank: input.prepareRank,
                    candidate: row(1, "approved", "Compatible fixture"),
                    currentRank: 2,
                    observedAt: "2026-01-01T00:02:00Z",
                    preparationRef: "a1b2c3d4-e5f6-4a12-8b34-c5d6e7f8a9b0",
                    expiresAt: "2026-01-01T00:07:00Z",
                    duplicateCheck: "not-proven",
                    execution: "not-authorized",
                  },
                }
              : {}),
            ...(input.confirmPreparationRef !== undefined
              ? {
                  confirmation: {
                    status: "blocked-matching-evidence",
                    preparationRef: input.confirmPreparationRef,
                    receiptId: "a1b2c3d4-e5f6-4a12-8b34-c5d6e7f8a9b1",
                    rank: 1,
                    currentRank: 2,
                    candidate: row(1, "approved", "Compatible fixture"),
                    preparedAt: "2026-01-01T00:02:00Z",
                    confirmedAt: "2026-01-01T00:03:00Z",
                    decision: "earlier-observation",
                    execution: "not-authorized",
                    command: "not-sent",
                    duplicateEvidence: {
                      scope: "first-queue-and-history-pages",
                      nativeFilter: "movie",
                      result: "matching-evidence",
                      queue: {
                        state: "observed",
                        observedAt: "2026-01-01T00:03:00Z",
                        examined: 1,
                        totalRecords: 1,
                        more: false,
                        matches: [{ rowId: 5, basis: "torrent-hash" }],
                      },
                      history: { state: "unavailable" },
                    },
                  },
                }
              : {}),
            ...(input.compareFileRank !== undefined
              ? {
                  fileComparison: {
                    status: "observed",
                    rank: input.compareFileRank,
                    candidate: row(1, "approved", "Compatible fixture"),
                    file: {
                      fileId: 71,
                      sizeBytes: 512,
                      qualityId: 4,
                      qualityName: "720p",
                      qualitySource: null,
                      reportedResolution: 720,
                      customFormatScore: -3,
                      customFormatNames: null,
                      languageNames: null,
                      mediaResolution: "1280x720",
                    },
                    observedAt: "2026-01-01T00:01:00Z",
                    difference: {
                      sizeBytes: 512,
                      customFormatScore: 7,
                      resolution: 360,
                      languagesOnlyInCandidate: null,
                      languagesOnlyInFile: null,
                    },
                  },
                }
              : {}),

            ...(input.compareRanks
              ? {
                  comparison: {
                    status: "observed",
                    ranks: input.compareRanks,
                    first: row(1, "approved", "Compatible fixture"),
                    second: row(2, "rejected", "Rejected fixture"),
                    difference: {
                      sizeBytes: -512,
                      customFormatScore: -7,
                      resolution: -360,
                    },
                  },
                }
              : {}),
          },
        });
      },
    );
    await page.reload();
    const panel = sourceRow.locator("details").filter({
      has: page.getByText("Recherche interactive de releases", {
        exact: true,
      }),
    });
    await panel
      .getByText("Recherche interactive de releases", { exact: true })
      .click();
    const button = panel.getByRole("button", {
      name: "Rechercher les releases",
    });
    await expect(button).toBeDisabled();
    await panel.getByLabel("Identifiant natif du film").fill("8");
    expect(searches).toBe(0);
    await button.click();
    await expect(
      panel.getByText("Compatible fixture", { exact: false }),
    ).toBeVisible();
    await expect(
      panel.getByText("Rejected fixture", { exact: false }),
    ).toHaveCount(0);
    expect(searches).toBe(1);
    await panel.getByLabel("Résultats affichés").selectOption("all");
    await expect(
      panel.getByText("Rejected fixture", { exact: false }),
    ).toBeVisible();
    expect(cached).toBe(1);
    const compare = panel.getByRole("button", { name: "Comparer les rangs" });
    await expect(compare).toBeDisabled();
    await panel.getByLabel("Premier rang natif").fill("1");
    await panel.getByLabel("Second rang natif").fill("2");
    await compare.click();
    await expect(
      panel.getByText(
        "Second moins premier : taille (octets) -512 · score -7 · résolution (p) -360",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      panel.locator("section").getByText("Rejected fixture", { exact: false }),
    ).toBeVisible();
    expect(cached).toBe(2);
    expect(searches).toBe(1);
    const fileCompare = panel.getByRole("button", {
      name: "Comparer au fichier actuel",
    });
    await expect(fileCompare).toBeDisabled();
    await panel.getByLabel("Rang à comparer au fichier").fill("1");
    await fileCompare.click();
    await expect(
      panel.getByText(
        "Release moins fichier : taille (octets) +512 · score +7 · résolution qualité (p) +360",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      panel.getByText("Résolution du média signalée : 1280x720", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      panel.getByText(
        "Une amélioration native peut remplacer le fichier existant.",
        { exact: false },
      ),
    ).toBeVisible();
    expect(cached).toBe(3);
    expect(searches).toBe(1);
    const prepare = panel.getByRole("button", {
      name: "Rechercher à nouveau et préparer",
    });
    await expect(prepare).toBeDisabled();
    await panel.getByLabel("Rang à préparer").fill("1");
    await expect(prepare).toBeEnabled();
    expect(cached).toBe(3);
    await prepare.click();
    await expect(
      panel.getByText(
        "Identité exacte retrouvée lors de la nouvelle recherche : rang 2",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      panel.getByText(
        "Doublon non vérifié. Aucune exécution autorisée ni commande envoyée.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(cached).toBe(4);
    expect(searches).toBe(1);
    const confirm = panel.getByRole("button", {
      name: "Confirmer cette sélection (sans télécharger)",
    });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(
      panel.getByText("Sélection bloquée : indice de doublon natif.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      panel.getByText(
        "File (première page) : 1/1 lignes, correspondances : 1",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      panel.getByText("Historique (première page) : indisponible", {
        exact: true,
      }),
    ).toBeVisible();
    expect(cached).toBe(5);
    await confirm.click();
    await expect(
      panel.getByText(
        "Reçu de session : a1b2c3d4-e5f6-4a12-8b34-c5d6e7f8a9b1",
        {
          exact: false,
        },
      ),
    ).toBeVisible();
    expect(cached).toBe(6);
    await panel.getByLabel("Résultats affichés").selectOption("rejected");
    await expect(
      panel.getByText(
        /Motifs sur toute l’observation limitée.*Release sur liste de blocage : 1.*le résumé ne relance aucune recherche/u,
      ),
    ).toBeVisible();
    expect(cached).toBe(7);
    expect(searches).toBe(1);
    await panel.getByLabel("Résultats affichés").selectOption("compatible");
    await expect(panel.getByRole("status")).toContainText(
      "Observation indisponible",
    );
    await expect(panel.getByRole("listitem")).toHaveCount(0);
    expect(searches).toBe(1);
    expect(cached).toBe(8);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

// Five independent browser journeys, all using the same synthetic transport
// fixture. The activation journey proves real UI admission; later journeys
// start with an explicitly pre-activated fixture, not with a repeated setup.
async function exerciseActiveSourceUi(page, phase) {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    if (phase === "activation-supervision") {
      const accountSecurity = page.getByRole("region", {
        name: "Sécurité de mon compte",
      });
      await expect(
        accountSecurity.getByText(
          "Aucun événement enregistré dans cette période.",
        ),
      ).toBeVisible();
      const securityResponse = await page.request.get(
        demo.url + "/api/v1/private/account-security",
      );
      expect(securityResponse.status()).toBe(200);
      expect(await securityResponse.json()).toEqual({
        count: 0,
        truncated: false,
        items: [],
      });
      // Synthetic projection for the rendered state only; the true transaction
      // and scope are verified by the SQLite and auth-storage suites.
      await page.route("**/api/v1/private/account-security", (route) =>
        route.fulfill({
          json: {
            count: 1,
            truncated: false,
            items: [
              {
                id: "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1d",
                code: "mfa-enrolled",
                observedAtMs: Date.now(),
              },
            ],
          },
        }),
      );
      await accountSecurity.getByRole("button", { name: "Actualiser" }).click();
      await expect(
        accountSecurity.getByText("Second facteur activé"),
      ).toBeVisible();
      await page.unroute("**/api/v1/private/account-security");
    }
    const id = "arr-00000000-0000-0000-0000-000000000001";
    let active = phase !== "activation-supervision",
      writeEnabled = false,
      batchMode = false,
      gateReviewed = phase !== "activation-supervision",
      savedScheduledDraft = false,
      savedSchedulerRule = null,
      savedMaintenance = null,
      backupVerified = false;
    const scheduledProof = "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1d";
    const scheduledId = "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1e";
    const planRef = "cbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1c";
    const batchRef = "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1c";
    const selectedTarget = {
      kind: "episode",
      seriesId: 2,
      episodeId: 3,
      seasonNumber: 1,
      episodeNumber: 3,
    };
    const secondTarget = {
      ...selectedTarget,
      episodeId: 4,
      episodeNumber: 4,
    };
    const listId = "11111111-1111-4111-8111-111111111111";
    let personalList = null,
      listItems = [];
    const listActions = [];
    const watchTarget = {
      kind: "episode",
      canonicalId: 42,
      seasonNumber: 1,
      episodeNumber: 1,
    };
    let watchEntry = {
      target: watchTarget,
      status: "unknown",
      version: 0,
      updatedAtMs: null,
    };
    const watchActions = [];
    const goalActions = [];
    let goal = null;
    let goalSchedule = null;
    let goalNoticePref = { mode: "none", version: 0 },
      goalNoticeRead = null;
    const goalNoticeId = "55555555-5555-4555-8555-555555555555";
    const goalId = "44444444-4444-4444-8444-444444444444";
    const actions = [];
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: {
          ...body,
          activeConnectionsAvailable: true,
          items: active
            ? []
            : [
                {
                  id,
                  kind: "sonarr",
                  name: "Source active de recette",
                  state: "draft",
                  baseUrl: "https://arr.fixture.invalid/",
                  hasApiKey: true,
                },
              ],
        },
      });
    });
    await page.route(
      "**/api/v1/local/active-arr-connections",
      async (route) => {
        const input = route.request().postDataJSON();
        actions.push(input.action);
        if (input.action === "system-mcp-statistics")
          return route.fulfill({
            json: {
              state: "system-mcp-statistics",
              result: {
                basis: "executed-tool-callbacks-only",
                days: input.days,
                summary: { calls: 2, errors: 1, latencyMeanMs: 20 },
                tools: [{ key: "get_instance_health", calls: 2, errors: 1 }],
                actors: [],
                clients: [],
              },
            },
          });
        if (input.action === "system-health")
          return route.fulfill({
            json: {
              state: "system-health",
              result: {
                database: { journalMode: "wal", allocatedBytes: 1048576 },
                process: { uptimeSeconds: 180, rssBytes: 16777216 },
                sources: { enabled: 1, unknown: 1 },
                activeAlerts: 0,
                runtime: {
                  scheduler: null,
                  collector: null,
                  mcpAvailable: false,
                  backupStatus: backupVerified ? "verified" : "unknown",
                  ...(backupVerified
                    ? {
                        backup: {
                          enabled: true,
                          state: "verified",
                          archiveEvidence: "verified",
                          lastSuccessAtMs: 1800000000000,
                          lastAttemptAtMs: 1800000000000,
                          attemptsToday: 1,
                          overdue: false,
                        },
                      }
                    : {}),
                },
              },
            },
          });
        if (input.action === "source-incidents") {
          const acknowledged = actions.includes("acknowledge-incident");
          return route.fulfill({
            json: {
              state: "source-incidents",
              result: {
                source: id,
                days: input.days,
                observedAtMs: 1800000000000,
                fromMs: 1800000000000 - input.days * 86400000,
                total: 2,
                truncated: false,
                incidents: [
                  {
                    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
                    code: "source-incident",
                    severity: "critical",
                    openedAtMs: 1799999940000,
                    lastSeenMs: 1800000000000,
                    acknowledgedAtMs: acknowledged ? 1800000000000 : null,
                    closedAtMs: null,
                    resolution: null,
                    status: acknowledged ? "acknowledged" : "open",
                    stale: false,
                  },
                  {
                    id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee",
                    code: "download-queue-blocked",
                    severity: "warning",
                    openedAtMs: 1799999700000,
                    lastSeenMs: 1799999760000,
                    lastObservedCount: 2,
                    acknowledgedAtMs: null,
                    closedAtMs: 1799999820000,
                    resolution: "condition-not-observed",
                    status: "condition-ended",
                    stale: false,
                  },
                ],
                groups: [
                  {
                    code: "source-incident",
                    episodes: 1,
                    open: 1,
                    acknowledgedOpen: acknowledged ? 1 : 0,
                  },
                  {
                    code: "download-queue-blocked",
                    episodes: 1,
                    open: 0,
                    acknowledgedOpen: 0,
                  },
                ],
                basis: "retained-alert-episodes-current-activation",
              },
            },
          });
        }
        if (input.action === "acknowledge-incident") {
          expect(input).toEqual({
            action: "acknowledge-incident",
            draftId: id,
            incidentId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
            confirmedByUser: true,
          });
          return route.fulfill({ json: { state: "incident-acknowledged" } });
        }
        if (input.action === "source-diagnostics") {
          expect(input).toEqual({
            action: "source-diagnostics",
            draftId: id,
          });
          return route.fulfill({
            json: {
              state: "source-diagnostics",
              result: {
                source: id,
                evidenceState: "partial",
                basis: "stored-observations-only",
                findings: [
                  {
                    code: "possible-stagnation",
                    severity: "warning",
                    certainty: "possible",
                    observedAtMs: 1800000000000,
                    count: 1,
                    thresholdMinutes: 120,
                    recommendation: "check-arr-queue",
                  },
                ],
                limitations: [
                  "no-direct-indexer-or-client-query",
                  "no-disk-or-causal-proof",
                  "no-search-download-or-write",
                ],
              },
            },
          });
        }
        if (input.action.startsWith("quality-goal-")) {
          goalActions.push(input.action);
          const q = input.query;
          if (input.action === "quality-goal-headers") {
            expect(q).toEqual({ page: 1 });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "headers",
                  page: 1,
                  total: goal ? 1 : 0,
                  canEdit: true,
                  headers: goal
                    ? [
                        {
                          id: goal.id,
                          criterion: goal.criterion,
                          dueOn: goal.dueOn,
                          status: goal.status,
                          version: goal.version,
                        },
                      ]
                    : [],
                },
              },
            });
          }
          if (input.action === "quality-goal-list") {
            expect(q).toEqual({ sources: [id], page: 1 });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "listed",
                  page: 1,
                  total: goal ? 1 : 0,
                  canEdit: true,
                  goals: goal ? [goal] : [],
                },
              },
            });
          }
          if (input.action === "quality-goal-notice-preference") {
            expect(q).toEqual({ goalId, sources: [id] });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "preference",
                  goalId,
                  preference: goalNoticePref,
                },
              },
            });
          }
          if (input.action === "quality-goal-set-notice-preference") {
            expect(q).toEqual({
              goalId,
              sources: [id],
              expectedVersion: 0,
              mode: "internal",
              confirmedByUser: true,
            });
            goalNoticePref = { mode: "internal", version: 1 };
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "preference",
                  goalId,
                  preference: goalNoticePref,
                },
              },
            });
          }
          if (input.action === "quality-goal-notices") {
            expect(q).toEqual({ sources: null, page: 1, unreadOnly: false });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "notices",
                  page: 1,
                  total: 1,
                  unread: goalNoticeRead === null ? 1 : 0,
                  notices: [
                    {
                      id: goalNoticeId,
                      goalId,
                      definitionVersion: 1,
                      code: "profile-changed",
                      observedAtMs: Date.now() - 1000,
                      readAtMs: goalNoticeRead,
                    },
                  ],
                },
              },
            });
          }
          if (input.action === "quality-goal-mark-notice") {
            expect(q).toEqual({ id: goalNoticeId, sources: null });
            goalNoticeRead = Date.now();
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "marked",
                  id: goalNoticeId,
                  readAtMs: goalNoticeRead,
                },
              },
            });
          }
          if (input.action === "quality-goal-schedule") {
            expect(q).toEqual({ goalId, sources: [id] });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "schedule",
                  goalId,
                  runnerAvailable: true,
                  schedule: goalSchedule,
                },
              },
            });
          }
          if (input.action === "quality-goal-configure-schedule") {
            expect(q).toEqual({
              goalId,
              sources: [id],
              expectedDefinitionVersion: 1,
              expectedScheduleVersion: goalSchedule?.version ?? 0,
              mode: goalSchedule ? "off" : "daily",
              confirmedByUser: true,
            });
            goalSchedule = {
              definitionVersion: 1,
              version: (goalSchedule?.version ?? 0) + 1,
              intervalDays: 1,
              status: q.mode === "off" ? "disabled" : "enabled",
              reason: q.mode === "off" ? "disabled" : "configured",
              nextDueAtMs: q.mode === "off" ? null : Date.now() + 86400000,
            };
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "configured",
                  goalId,
                  runnerAvailable: true,
                  schedule: goalSchedule,
                },
              },
            });
          }
          if (input.action === "quality-goal-preview-group") {
            expect(q).toEqual({
              kind: "sonarr-series",
              source: id,
              seriesId: 2,
              tvdbId: 401,
            });
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: {
                  state: "observed",
                  reference: q,
                  targets: [{ source: id, target: selectedTarget }],
                  knownCount: 1,
                },
              },
            });
          }
          if (input.action === "quality-goal-create") {
            expect(q).toEqual({
              criterion: "configured-quality-cutoff",
              dueOn: null,
              targets: [{ source: id, target: selectedTarget }],
              confirmedByUser: true,
              ...(q.group
                ? {
                    group: {
                      kind: "sonarr-series",
                      source: id,
                      seriesId: 2,
                      tvdbId: 401,
                    },
                  }
                : {}),
            });
            goal = {
              id: goalId,
              status: "active",
              canEdit: true,
              version: 1,
              createdAt: "2026-12-28T10:00:00Z",
              updatedAt: "2026-12-28T10:00:00Z",
              criterion: q.criterion,
              dueOn: null,
              targets: q.targets,
              progress: null,
              ...(q.group
                ? {
                    group: {
                      reference: q.group,
                      state: "reviewed",
                      checkedAtMs: 1798435200000,
                    },
                  }
                : {}),
              recommendation: "evaluate",
              basis: "exact-selected-targets-native-declarations",
              diskEvidence: "not-checked",
              actionability: "not-established",
            };
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: { state: "created", goalId, version: 1 },
              },
            });
          }
          if (input.action === "quality-goal-refresh") {
            expect(q).toEqual({
              goalId,
              sources: [id],
              expectedVersion: 1,
              confirmedByUser: true,
            });
            goal = {
              ...goal,
              recommendation: goal.group
                ? "review-membership"
                : "inspect-unmet",
              ...(goal.group
                ? {
                    group: {
                      ...goal.group,
                      state: "review-required",
                      checkedAtMs: 1798435200001,
                    },
                  }
                : {}),
              progress: {
                evaluatedAt: "2026-12-28T10:01:00Z",
                total: 1,
                met: 0,
                notMet: 1,
                unknown: 0,
                profileChanged: 0,
              },
            };
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: { state: "visible", goal },
              },
            });
          }
          if (input.action === "quality-goal-manage") {
            expect(q).toEqual({
              goalId,
              sources: [id],
              expectedVersion: 1,
              confirmedByUser: true,
              action: "delete",
            });
            goal = null;
            return route.fulfill({
              json: {
                state: "quality-goal",
                result: { state: "deleted", id: goalId, version: 1 },
              },
            });
          }
          throw Error("unexpected quality goal action");
        }
        if (
          ["watch-read", "watch-save", "watch-series"].includes(input.action)
        ) {
          watchActions.push(input.action);
          expect(input.draftId).toBe(id);
          if (input.action === "watch-read") {
            expect(input.target).toEqual(watchTarget);
            return route.fulfill({
              json: {
                state: "watch-read",
                result: {
                  state: "visible",
                  entry: watchEntry,
                  canEdit: true,
                },
              },
            });
          }
          if (input.action === "watch-save") {
            expect(input).toEqual({
              action: "watch-save",
              draftId: id,
              target: watchTarget,
              status: "watched",
              expectedVersion: 0,
              confirmedByUser: true,
            });
            watchEntry = {
              target: watchTarget,
              status: "watched",
              version: 1,
              updatedAtMs: 1800000000000,
            };
            return route.fulfill({
              json: {
                state: "watch-save",
                result: { state: "saved", entry: watchEntry, canEdit: true },
              },
            });
          }
          if (input.episodeFilter) {
            expect(input).toEqual({
              action: "watch-series",
              draftId: id,
              canonicalId: 42,
              includeSpecials: false,
              page: 1,
              episodeFilter: {
                seasonNumber: 1,
                episodeNumber: 2,
                fileState: "reported",
              },
            });
            const exact = {
              seasonNumber: 1,
              episodeNumber: 2,
              title: "Second épisode",
              fileState: "reported",
              status: "unknown",
              declared: false,
            };
            return route.fulfill({
              json: {
                state: "watch-series",
                result: {
                  source: id,
                  canonicalId: 42,
                  includeSpecials: false,
                  page: 1,
                  episodeFilter: input.episodeFilter,
                  fileCoverage: { reported: 1, none: 0, unknown: 0 },
                  basis:
                    "observed-source-episode-catalogue-independent-declarations",
                  observedAt: "2026-12-28T15:00:00Z",
                  total: 1,
                  nextPage: null,
                  coverage: {
                    watched: 0,
                    unknown: 1,
                    toWatch: 0,
                    inProgress: 0,
                    abandoned: 0,
                    rewatch: 0,
                    explicit: 0,
                  },
                  seriesStatus: "unknown",
                  next: exact,
                  rows: [exact],
                },
              },
            });
          }
          expect(input).toEqual({
            action: "watch-series",
            draftId: id,
            canonicalId: 42,
            includeSpecials: false,
            page: 1,
          });
          return route.fulfill({
            json: {
              state: "watch-series",
              result: {
                source: id,
                canonicalId: 42,
                includeSpecials: false,
                page: 1,
                basis:
                  "observed-source-episode-catalogue-independent-declarations",
                observedAt: "2026-12-28T15:00:00Z",
                total: 2,
                nextPage: null,
                coverage: {
                  watched: 1,
                  unknown: 1,
                  toWatch: 0,
                  inProgress: 0,
                  abandoned: 0,
                  rewatch: 0,
                  explicit: 1,
                },
                seriesStatus: "unknown",
                next: {
                  seasonNumber: 1,
                  episodeNumber: 2,
                  title: "Second épisode",
                  fileState: "reported",
                  status: "unknown",
                  declared: false,
                },
                rows: [
                  {
                    seasonNumber: 1,
                    episodeNumber: 1,
                    title: "Premier épisode",
                    fileState: "none",
                    status: "watched",
                    declared: true,
                  },
                  {
                    seasonNumber: 1,
                    episodeNumber: 2,
                    title: "Second épisode",
                    fileState: "reported",
                    status: "unknown",
                    declared: false,
                  },
                ],
              },
            },
          });
        }
        if (input.action === "lists-presence") {
          expect(input).toEqual({
            action: "lists-presence",
            draftId: id,
            listId,
            page: 1,
          });
          return route.fulfill({
            json: {
              state: "lists-presence",
              result: {
                source: id,
                listId,
                page: 1,
                version: 2,
                kind: "sonarr",
                observedAt: "2026-12-28T12:00:00Z",
                basis: "single-approved-source-catalogue-not-file-proof",
                rows: [
                  {
                    kind: "film",
                    canonicalId: 123,
                    position: 1,
                    state: "other-kind",
                  },
                ],
              },
            },
          });
        }
        if (input.action === "lists-read" || input.action === "lists-save") {
          expect(input.draftId).toBe(id);
          const op = input.operation;
          listActions.push(op.action);
          if (input.action === "lists-read") {
            if (op.action === "list")
              return route.fulfill({
                json: {
                  state: "lists-read",
                  result: {
                    state: "listed",
                    page: 1,
                    total: personalList ? 1 : 0,
                    nextPage: null,
                    lists: personalList ? [personalList] : [],
                    canCreate: true,
                  },
                },
              });
            expect(op.listId).toBe(listId);
            return route.fulfill({
              json: {
                state: "lists-read",
                result: {
                  state: "visible",
                  list: personalList,
                  page: 1,
                  total: listItems.length,
                  nextPage: null,
                  items: listItems,
                  recipients: [],
                },
              },
            });
          }
          expect(input.confirmedByUser).toBe(true);
          if (op.action === "create") {
            expect(op).toEqual({
              action: "create",
              name: "Ma liste",
              kind: "favorites",
            });
            personalList = {
              id: listId,
              name: op.name,
              kind: op.kind,
              version: 1,
              createdAtMs: 1800000000000,
              updatedAtMs: 1800000000000,
              owned: true,
              canEdit: true,
              itemCount: 0,
              shared: false,
            };
          } else if (op.action === "add-item") {
            expect(op).toEqual({
              action: "add-item",
              listId,
              expectedVersion: 1,
              reference: { kind: "film", canonicalId: 123 },
              title: "Film test",
            });
            listItems = [
              {
                ...op.reference,
                title: op.title,
                position: 1,
                addedAtMs: 1800000000000,
              },
            ];
            personalList = { ...personalList, version: 2, itemCount: 1 };
          } else if (op.action === "delete") {
            expect(op).toEqual({
              action: "delete",
              listId,
              expectedVersion: 2,
            });
            personalList = null;
            listItems = [];
            return route.fulfill({
              json: {
                state: "lists-save",
                result: { state: "deleted", listId },
              },
            });
          } else throw Error("Unexpected list operation");
          return route.fulfill({
            json: {
              state: "lists-save",
              result: { state: "saved", list: personalList },
            },
          });
        }
        if (input.action === "taste-read") {
          expect(input.draftId).toBe(id);
          return route.fulfill({
            json: {
              state: "taste-read",
              result: {
                state: "visible",
                source: id,
                preference: {
                  likedGenres: [],
                  excludedGenres: [],
                  minimumRatingTenths: null,
                  endedSeriesOnly: false,
                  version: 0,
                  updatedAtMs: null,
                },
                canEdit: true,
                effect: "own-account-local-only",
              },
            },
          });
        }
        if (input.action === "taste-save") {
          expect(input).toMatchObject({
            draftId: id,
            expectedVersion: 0,
            confirmedByUser: true,
            preference: {
              likedGenres: ["drama"],
              excludedGenres: ["horror"],
              minimumRatingTenths: 75,
              endedSeriesOnly: true,
            },
          });
          return route.fulfill({
            json: {
              state: "taste-save",
              result: {
                state: "saved",
                source: id,
                preference: {
                  ...input.preference,
                  version: 1,
                  updatedAtMs: 1800000000000,
                },
                canEdit: true,
                effect: "own-account-local-only",
              },
            },
          });
        }
        if (input.action === "taste-candidates") {
          expect(input).toMatchObject({
            draftId: id,
            fileState: "reported",
            page: 1,
          });
          return route.fulfill({
            json: {
              state: "taste-candidates",
              result: {
                source: id,
                kind: "sonarr",
                scope: "observed-source-copies-only",
                observedAt: "2026-12-28T12:00:00.000Z",
                preferenceVersion: 1,
                fileState: "reported",
                page: 1,
                total: 1,
                nextPage: null,
                coverage: {
                  observed: 2,
                  excludedFileState: 0,
                  excludedGenre: 1,
                  unknownGenre: 0,
                  belowRating: 0,
                  unknownRating: 0,
                  notEnded: 0,
                  unknownSeriesStatus: 0,
                },
                rows: [
                  {
                    kind: "sonarr",
                    title: "Série terminée fictive",
                    year: 2026,
                    canonicalId: 42,
                    fileState: "reported",
                    genreKeys: ["drama"],
                    matchedLikedGenres: ["drama"],
                    rating: { provider: "sonarr-reported", tenths: 82 },
                    endedSeries: true,
                  },
                ],
              },
            },
          });
        }
        if (input.action === "library-recently-added") {
          expect(input.source).toBe(id);
          expect(input.page).toBe(1);
          expect(input.days).toBe(7);
          return route.fulfill({
            json: {
              state: "library-recently-added",
              result: {
                source: id,
                kind: "sonarr",
                basis: "native-catalogue-registration-dates",
                scope: "single-source-observed-copies",
                observedAt: "2026-12-28T12:00:00.000Z",
                since: "2026-12-21T12:00:00.000Z",
                days: 7,
                page: 1,
                observedCopies: 4,
                total: 1,
                unknownDates: 1,
                futureDates: 1,
                olderDates: 1,
                nextPage: null,
                rows: [
                  {
                    nativeId: 42,
                    title: "Série ajoutée récemment",
                    canonicalId: 42,
                    addedAt: "2026-12-27T12:00:00.000Z",
                  },
                ],
              },
            },
          });
        }
        if (
          input.action === "review" &&
          input.review === "history" &&
          input.query?.filters?.event === "folder-import-recorded"
        ) {
          expect(input.draftId).toBe(id);
          expect(input.query.source).toBe(id);
          return route.fulfill({
            json: {
              state: "review",
              result: {
                state: "observed",
                kind: "sonarr",
                page: 1,
                totalRecords: 1,
                nextPage: null,
                observedAt: "2026-12-28T12:00:00.000Z",
                fileEvidence: "not-checked",
                receiptCorrelation: "not-established",
                appliedFilters: { event: "folder-import-recorded" },
                rows: [
                  {
                    eventId: 7,
                    event: "folder-import-recorded",
                    occurredAt: "2026-12-27T12:00:00.000Z",
                    media: {
                      kind: "episode",
                      seriesTitle: "Dossier importé",
                      episodeTitle: null,
                    },
                  },
                ],
              },
            },
          });
        }
        if (input.action === "library-statistics") {
          expect(input.draftId).toBe(id);
          return route.fulfill({
            json: {
              state: "library-statistics",
              result: {
                source: id,
                observedAt: "2026-12-28T12:00:00.000Z",
                scope: "filtered-source-copies",
                kind: "sonarr",
                titles: 4,
                runtime: {
                  basis: "source-declared-title-runtime-minutes",
                  buckets: [
                    "1-30",
                    "31-60",
                    "61-90",
                    "91-120",
                    "121-180",
                    "181-1440",
                  ].map((band) => ({
                    band,
                    count: band === "31-60" ? 3 : 0,
                  })),
                  unknownTitles: 1,
                },
                seriesStructure: {
                  basis:
                    "source-declared-series-structure-not-unique-or-physical",
                  seasonDeclarations: {
                    knownSeries: 3,
                    unknownSeries: 1,
                    declaredCount: "9",
                    seriesWithSpecials: 1,
                  },
                  episodeDeclarations: {
                    knownSeries: 3,
                    unknownSeries: 1,
                    declaredCount: "250",
                  },
                  declaredCoverage: {
                    equal: 1,
                    below: 1,
                    empty: 1,
                    unknown: 1,
                  },
                },
                monitoring: { monitored: 3, unmonitored: 1 },
                files: { reported: 2, none: 1, unknown: 1 },
                genres: {
                  buckets: [
                    { genre: "drama", count: 2 },
                    { genre: "comedy", count: 1 },
                  ],
                  taggedTitles: 2,
                  emptyTitles: 1,
                  unknownTitles: 1,
                  basis: "multiple-genre-memberships-closed-vocabulary",
                },
                seriesStorage: {
                  knownSeries: 3,
                  unknownSeries: 1,
                  declaredBytes: "90071992547409930",
                  basis: "source-declared-not-physical-or-deduplicated",
                },
                episodeFiles: {
                  knownSeries: 3,
                  unknownSeries: 1,
                  declaredCount: "123",
                  basis:
                    "source-reported-series-file-count-not-episode-completeness",
                },
              },
            },
          });
        }
        if (input.action === "library-growth") {
          expect(input.draftId).toBe(id);
          const throughDayMs = Date.parse("2026-12-28T00:00:00Z");
          const fromDayMs = Date.parse(
            input.months === 1
              ? "2026-11-28T00:00:00Z"
              : "2026-09-28T00:00:00Z",
          );
          const expectedDays = (throughDayMs - fromDayMs) / 86400000 + 1;
          const all = Array.from({ length: 21 }, (_, i) => ({
            dayStartMs: throughDayMs - i * 86400000,
            capturedAtMs: throughDayMs - i * 86400000 + 1000,
            kind: "sonarr",
            titles: 4,
            monitored: 3,
            reported: 2,
            noFile: 1,
            unknownFile: 1,
            metricKnown: 3,
            metricUnknown: 1,
            declaredTotal: "123",
            metric: "declared-episode-files",
          }));
          return route.fulfill({
            json: {
              state: "library-growth",
              result: {
                source:
                  input.months === 1
                    ? "arr-00000000-0000-0000-0000-000000000099"
                    : id,
                scope: "current-activation-source-copies",
                observedAtMs: throughDayMs + 2000,
                months: input.months,
                fromDayMs,
                throughDayMs,
                expectedDays,
                recordedDays: 21,
                missingDays: expectedDays - 21,
                page: input.page,
                total: 21,
                nextPage: input.page === 1 ? 2 : null,
                rows: all.slice((input.page - 1) * 20, input.page * 20),
              },
            },
          });
        }
        if (input.action === "download-observations") {
          expect(input.draftId).toBe(id);
          const observedAtMs = 1800000000000,
            toMs = observedAtMs;
          const q = {
            total: input.days === 7 ? 25 : 30,
            rows: 25,
            waiting: 10,
            downloading: 8,
            paused: 2,
            importing: 1,
            blocked: 1,
            failed: 1,
            other: 2,
            sizeKnown: 20,
            sizeBytes: 1000,
            remainingKnown: 10,
            remainingBytes: 500,
            ...(input.days === 7
              ? {
                  stagnation: {
                    thresholdMinutes: 120,
                    eligible: 3,
                    possible: 1,
                  },
                }
              : {}),
          };
          const h = {
            total: 2,
            rows: 2,
            grabs: 1,
            imports: 1,
            failures: 0,
            other: 0,
            dated: 2,
          };
          const latest = {
            observedAtMs: toMs - 60000,
            state: "observed",
            queue: q,
            history: h,
          };
          return route.fulfill({
            json: {
              state: "download-observations",
              result: {
                source: id,
                observedAtMs,
                days: input.days,
                intervalMs: 60000,
                fromMs: toMs - input.days * 86400000,
                toMs,
                expectedSlots: input.days * 1440,
                recordedSlots: 1,
                maintenanceSlots: 0,
                missingSlots: input.days * 1440 - 1,
                queue: {
                  complete: input.days === 7 ? 1 : 0,
                  partial: input.days === 7 ? 0 : 1,
                  unavailable: 0,
                  peakReportedTotal: q.total,
                  peakDownloadingInPage: 8,
                },
                history: { complete: 1, partial: 0, unavailable: 0 },
                latest,
                latestStale: false,
                recent: [latest],
                basis: "sampled-page-counts-not-transfer-totals",
              },
            },
          });
        }
        if (input.action === "health-history") {
          expect(input.draftId).toBe(id);
          return route.fulfill({
            json: {
              state: "health-history",
              result: {
                source: id,
                days: input.days,
                ...(input.days === 30
                  ? {
                      windowBasis: "utc-calendar-days",
                      quantilePrecisionMs: 100,
                    }
                  : {}),
                statistics: {
                  coverageRatio: 0,
                  availableRatio: null,
                  latency: input.days === 30 ? { p95Ms: 350 } : null,
                },
                latest: null,
                incidents: [],
                incidentsTruncated: false,
                notifications: {
                  source: id,
                  observedAtMs: 1800000000000,
                  unread: 1,
                  page: 1,
                  nextPage: null,
                  preferences: {
                    health: "individual",
                    version: "individual",
                    downloadEvents: [],
                  },
                  items: [
                    {
                      id: "f4f3d87c-72d8-4e8d-a572-af977ead97c1",
                      source: id,
                      category: "version",
                      code: "version-update",
                      transition: "available",
                      severity: "info",
                      observedAtMs: 1800000000000,
                      candidateVersion: "4.0.21.1",
                      readAtMs: null,
                    },
                  ],
                },
                dailyDigest: { count: 1 },
                weeklyDigest: { count: 1 },
                versions: {
                  kind: "sonarr",
                  activationVersion: "4.0.20.3014",
                  observed: {
                    version: "4.0.20.3014",
                    branch: "main",
                    observedAtMs: 1800000000000,
                    stale: false,
                  },
                  activationCompatibility: "matches-activation",
                  update: {
                    state: "available",
                    checkedAtMs: 1800000000000,
                    checkedVersion: "4.0.20.3014",
                    checkedBranch: "main",
                    candidateVersion: "4.0.21.1",
                    stale: false,
                  },
                  history: [
                    {
                      version: "4.0.20.3014",
                      branch: "main",
                      observedAtMs: 1800000000000,
                    },
                  ],
                  historyTruncated: false,
                  referenceVersion: "4.0.20.3014",
                  referenceState: "pinned-read-reference",
                  configuredBranchFamily: "stable",
                  officialReleasesUrl:
                    "https://github.com/Sonarr/Sonarr/releases",
                },
                trend: {
                  page: input.trendPage,
                  total: input.days,
                  nextPage:
                    input.days === 365 && input.trendPage === 1 ? 2 : null,
                  granularity: input.days === 1 ? "hour" : "day",
                  buckets: [
                    {
                      fromMs: 1800000000000,
                      coverageRatio: 0,
                      availableRatio: null,
                    },
                  ],
                },
              },
            },
          });
        }
        if (input.action === "command-gate")
          return route.fulfill({
            json: {
              state: "command-gate",
              review: {
                state: gateReviewed ? "migration-reviewed" : "migration-review",
                canConfirmEmptyMigration: !gateReviewed,
                reviewedAt: gateReviewed ? "2026-12-23T00:00:00Z" : null,
              },
            },
          });
        if (input.action === "command-gate-prepare") {
          expect(gateReviewed).toBe(false);
          return route.fulfill({
            json: {
              state: "command-gate-preview",
              proof: planRef,
              expiresInMs: 120000,
              effect: "release-empty-migration-hold-only",
            },
          });
        }
        if (input.action === "command-gate-confirm") {
          expect(input.proof).toBe(planRef);
          gateReviewed = true;
          return route.fulfill({
            json: {
              state: "command-gate-reviewed",
              review: {
                state: "migration-reviewed",
                canConfirmEmptyMigration: false,
                reviewedAt: "2026-12-23T00:00:00Z",
              },
            },
          });
        }
        if (input.action === "activate") {
          expect(input.proof).toBe("fixture-proof");
          active = true;
        }
        if (input.action === "disable") active = false;
        if (input.action === "targeted-access-prepare")
          return route.fulfill({
            json: {
              state: "targeted-access-preview",
              enable: input.enable,
              proof: planRef,
              expiresInMs: 120000,
              effect: input.enable
                ? "allow-explicit-targeted-search-only"
                : "revoke-targeted-search-no-transfer-cancellation",
            },
          });
        if (input.action === "targeted-access-confirm") {
          expect(input.proof).toBe(planRef);
          writeEnabled = input.enable;
          return route.fulfill({
            json: { state: "targeted-access-changed", enabled: writeEnabled },
          });
        }
        if (input.action === "command-reconcile") {
          expect(writeEnabled).toBe(true);
          expect(input).toEqual({
            action: "command-reconcile",
            draftId: id,
            operationId: "12345678-1234-4234-8234-123456789abc",
          });
          return route.fulfill({
            json: {
              state: "reconciled",
              receipt: {
                sourceId: id,
                operationId: input.operationId,
                reconciliation: { status: "completed" },
              },
            },
          });
        }
        if (input.action === "scheduled-draft-prepare") {
          expect(writeEnabled).toBe(true);
          expect(input).toEqual({
            action: "scheduled-draft-prepare",
            draftId: id,
            mode: "missing",
            selection: [{ target: selectedTarget, priority: 50 }],
            intervalDays: 1,
            perRun: 10,
            perDay: 50,
            cooldownDays: 1,
          });
          return route.fulfill({
            json: {
              state: "scheduled-draft-preview",
              proof: scheduledProof,
              expiresInMs: 120000,
              effect: "save-disabled-draft-only",
              execution: "not-attempted",
              nextRunMs: Date.now() + 86400000,
              mode: "missing",
              items: [{ target: selectedTarget, priority: 50, profileId: 7 }],
            },
          });
        }
        if (input.action === "scheduled-draft-save") {
          expect(input).toEqual({
            action: "scheduled-draft-save",
            draftId: id,
            proof: scheduledProof,
          });
          savedScheduledDraft = true;
          return route.fulfill({
            json: {
              state: "scheduled-draft-saved",
              ruleId: scheduledId,
              status: "draft",
              execution: "not-attempted",
            },
          });
        }
        if (input.action === "scheduled-draft-list")
          return route.fulfill({
            json: {
              state: "scheduled-drafts",
              rules: savedScheduledDraft
                ? [
                    {
                      id: scheduledId,
                      createdAtMs: Date.now(),
                      visibility: "current",
                    },
                  ]
                : [],
            },
          });
        if (input.action === "scheduled-maintenance-list")
          return route.fulfill({
            json: {
              state: "scheduled-maintenance-windows",
              windows: savedMaintenance ? [savedMaintenance] : [],
            },
          });
        if (input.action === "scheduled-maintenance-create") {
          expect(input.repeatMs).toBe(0);
          expect(input.durationMs).toBe(3600000);
          savedMaintenance = {
            id: "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c21",
            startsAtMs: input.startsAtMs,
            durationMs: input.durationMs,
            repeatMs: input.repeatMs,
            endsAtMs: input.endsAtMs,
            cancelledAtMs: null,
            active: false,
          };
          return route.fulfill({
            json: {
              state: "scheduled-maintenance-created",
              windowId: savedMaintenance.id,
            },
          });
        }
        if (input.action === "scheduled-maintenance-cancel") {
          expect(input.windowId).toBe(savedMaintenance.id);
          savedMaintenance = {
            ...savedMaintenance,
            cancelledAtMs: Date.now(),
          };
          return route.fulfill({
            json: {
              state: "scheduled-maintenance-cancelled",
              windowId: input.windowId,
            },
          });
        }
        if (input.action === "scheduled-rule-list")
          return route.fulfill({
            json: {
              state: "scheduled-rules",
              available: true,
              rules: savedSchedulerRule ? [savedSchedulerRule] : [],
            },
          });
        if (input.action === "scheduled-rule-prepare") {
          expect(input.ruleId).toBe(scheduledId);
          return route.fulfill({
            json: {
              state: "scheduled-rule-preview",
              proof: "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1f",
              effect: "separate-durable-scheduler-consent",
              draftId: scheduledId,
              sourceId: id,
              expiresInMs: 120000,
              nextRunMs: Date.now() + 86400000,
              perRun: 10,
              perDay: 50,
              cooldownMs: 86400000,
              items: [{ target: selectedTarget, priority: 50, profileId: 7 }],
            },
          });
        }
        if (input.action === "scheduled-rule-confirm") {
          expect(input.ruleId).toBe(scheduledId);
          expect(input.proof).toBe("bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1f");
          savedSchedulerRule = {
            ruleId: "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c20",
            draftId: scheduledId,
            status: "enabled",
            nextRunMs: Date.now() + 86400000,
          };
          return route.fulfill({
            json: {
              state: "scheduled-rule-enabled",
              rule: savedSchedulerRule,
            },
          });
        }
        if (input.action === "scheduled-rule-cancel") {
          expect(input.ruleId).toBe(savedSchedulerRule.ruleId);
          savedSchedulerRule = {
            ...savedSchedulerRule,
            status: "cancelled",
            nextRunMs: null,
          };
          return route.fulfill({
            json: { state: "scheduled-rule-cancelled", ruleId: input.ruleId },
          });
        }
        if (input.action === "scheduled-draft-read") {
          expect(input.ruleId).toBe(scheduledId);
          return route.fulfill({
            json: {
              state: "scheduled-draft",
              draft: {
                id: scheduledId,
                status: "draft",
                mode: "missing",
                nextRunMs: Date.now() + 86400000,
                intervalMs: 86400000,
                perRun: 10,
                perDay: 50,
                cooldownMs: 86400000,
                targets: [{ target: selectedTarget, priority: 50 }],
                execution: "not-attempted",
              },
            },
          });
        }
        if (input.action === "scheduled-draft-cancel") {
          expect(input.ruleId).toBe(scheduledId);
          savedScheduledDraft = false;
          return route.fulfill({
            json: {
              state: "scheduled-draft-cancelled",
              ruleId: scheduledId,
              execution: "not-attempted",
            },
          });
        }
        if (input.action === "targeted-batch-execute") {
          expect(batchMode && writeEnabled).toBe(true);
          expect(input.query).toEqual({
            source: id,
            mode: "missing",
            monitored: true,
            page: 1,
            triage: true,
            selection: [selectedTarget, secondTarget],
            targetedSearch: { stage: "confirm", preparationRef: batchRef },
          });
          return route.fulfill({
            json: {
              state: "batch-result",
              source: id,
              batchRef,
              transfer: "not-checked",
              file: "not-checked",
              entries: [
                {
                  target: selectedTarget,
                  operationId: "11111111-1111-4111-8111-111111111111",
                  outcome: "accepted",
                  nativeCommandId: 72,
                },
                {
                  target: secondTarget,
                  operationId: "22222222-2222-4222-8222-222222222222",
                  outcome: "not-attempted",
                },
              ],
            },
          });
        }
        if (input.action === "targeted-search-execute") {
          expect(writeEnabled).toBe(true);
          expect(input.query).toEqual({
            source: id,
            mode: "missing",
            monitored: true,
            page: 1,
            triage: true,
            selection: [selectedTarget],
            targetedSearch: { stage: "confirm", preparationRef: planRef },
          });
          return route.fulfill({
            json: {
              state: "journal-result",
              result: {
                state: "recorded",
                receipt: { state: "accepted", nativeCommandId: 71 },
              },
            },
          });
        }
        const counts = {
          total: 1,
          dispatchAdmitted: 1,
          states: {
            reserved: 0,
            dispatching: 0,
            accepted: 1,
            rejected: 0,
            "outcome-unknown": 0,
            "cancelled-before-dispatch": 0,
          },
          sourceBindings: { unknown: 0, changed: 0, "current-activation": 1 },
        };
        const response =
          input.action === "list"
            ? {
                state: "listed",
                items: active
                  ? [
                      {
                        id,
                        kind: "sonarr",
                        name: "Source active de recette",
                        version: "4.0.0.1",
                        webhook: {
                          state: "observed",
                          category: "transfer",
                          observedAt: "2026-12-24T05:30:00.000Z",
                          api: "reachable",
                          queue: "partial-first-page",
                          history: "complete-first-page",
                          targetFile: "reported",
                          causal: "not-established",
                        },

                        state: writeEnabled
                          ? "active-targeted-search"
                          : "active-read-only",
                      },
                    ]
                  : [],
              }
            : input.action === "test"
              ? {
                  state: "tested",
                  kind: "Sonarr",
                  version: "4.0.0.1",
                  profiles: 1,
                  folders: 1,
                  proof: "fixture-proof",
                }
              : input.action === "read"
                ? {
                    state: "available",
                    kind: "sonarr",
                    library: { series: [{ title: "Série de recette" }] },
                  }
                : input.action === "journal"
                  ? {
                      state: "journal",
                      receipts: [
                        {
                          createdAt: "2026-12-22T00:00:00.000Z",
                          target: {
                            kind: "episode",
                            seriesId: 2,
                            seasonNumber: 1,
                            episodeNumber: 3,
                          },
                          state: "accepted",
                          operation: "targeted-search",
                          channel: "mcp",
                          operationId: "12345678-1234-4234-8234-123456789abc",
                          nativeCommandId: 9,
                          sourceBinding: "current-activation",
                          events: [
                            {
                              observedAt: "2026-12-22T00:00:00.000Z",
                              state: "accepted",
                              origin: "adapter",
                              reason: "adapter-accepted",
                            },
                          ],
                        },
                      ],
                      next: null,
                      ...(input.summaryDays
                        ? {
                            summary: {
                              scope: "owned-source-intents-created-in-window",
                              operation: input.operation ?? "all",
                              days: input.summaryDays,
                              from: "2026-11-22T00:00:00.000Z",
                              through: "2026-12-22T00:00:00.000Z",
                              grouping: "day",
                              ...counts,
                              buckets: [{ period: "2026-12-22", ...counts }],
                              transfer: "not-checked",
                              file: "not-checked",
                            },
                          }
                        : {}),
                    }
                  : input.action === "command-status"
                    ? {
                        state: "observed",
                        status: "completed",
                        observedAt: "2026-12-22T00:00:00.000Z",
                        transfer: "not-checked",
                        file: "not-checked",
                      }
                    : { state: active ? "activated" : "disabled" };
        await route.fulfill({ json: response });
      },
    );
    const reviews = [];
    let fallbackReads = 0;
    await page.route(
      "**/api/v1/demo/instance-drafts/private-*",
      async (route) => {
        fallbackReads++;
        await route.fulfill({ status: 404 });
      },
    );
    await page.route("**/api/v1/local/active-arr-review", async (route) => {
      const q = route.request().postDataJSON();
      reviews.push(q.review);
      expect(active).toBe(true);
      expect(q.action).toBe("review");
      expect(q.draftId).toBe(id);
      expect(q.query.source).toBe(id);
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      if (q.review === "media-diagnostics") {
        expect(q.query).toEqual({ source: id, kind: "sonarr", nativeId: 2 });
        return route.fulfill({
          json: {
            source: id,
            kind: "sonarr",
            nativeId: 2,
            evidenceState: "partial",
            basis: "exact-media-first-unfiltered-pages",
            findings: [
              {
                code: "monitoring-off",
                certainty: "reported",
                severity: "warning",
                observedAt: "2026-12-28T07:20:00Z",
                recommendation: "check-monitoring",
                evidence: "media",
              },
            ],
            limitations: [
              "series-not-episode-completeness",
              "profile-id-not-profile-compatibility",
              "no-search-download-write-or-disk-proof",
              "no-causal-proof-or-transfer-total",
            ],
          },
        });
      }
      if (q.review === "wanted") {
        const planning = !!q.query.targetedSearch;
        const fixtureTargets = batchMode
          ? [selectedTarget, secondTarget]
          : [selectedTarget];
        expect(q.query).toEqual({
          source: id,
          mode: "missing",
          monitored: true,
          page: 1,
          ...(planning
            ? {
                triage: true,
                selection: fixtureTargets,
                targetedSearch: q.query.targetedSearch,
              }
            : {}),
        });
        if (planning) expect(writeEnabled).toBe(true);
        const json = {
          state: "observed",
          kind: "sonarr",
          mode: "missing",
          monitored: true,
          page: 1,
          totalRecords: 1,
          nextPage: null,
          beyondPageLimit: false,
          observedAt: "2026-12-23T00:00:00Z",
          transferEvidence: planning
            ? "first-queue-page-checked"
            : "not-checked",
          ...(planning
            ? {
                triage: {
                  scope: "wanted-page-and-first-queue-page",
                  queueObservedAt: "2026-12-23T00:00:01Z",
                  queueTotalRecords: 0,
                  queueRowsObserved: 0,
                  rows: [
                    {
                      nativeId: 3,
                      eligibility: "eligible-metadata",
                      queueRelation: "not-observed-first-page",
                      daysSinceAir: 1,
                    },
                  ],
                  eligibilityCounts: {
                    unmonitored: 0,
                    "quality-upgrade": 0,
                    special: 0,
                    future: 0,
                    "not-available": 0,
                    unknown: 0,
                    "eligible-metadata": 1,
                  },
                  queueCounts: {
                    "reported-exact": 0,
                    "reported-series-only": 0,
                    "not-observed-first-page": 1,
                    unavailable: 0,
                  },
                },
                selectionPreview: {
                  scope: "explicit-selection-on-current-wanted-page",
                  execution: "not-authorized",
                  items: [
                    {
                      state: "reviewed",
                      target: selectedTarget,
                      eligibility: "eligible-metadata",
                      queueRelation: "not-observed-first-page",
                      declaredFile: "absent",
                    },
                  ],
                },
                targetedSearchPlan: {
                  scope: "explicit-targeted-search-review",
                  operation: "targeted-search",
                  nativeCommand: "EpisodeSearch",
                  queueCoverage: "complete-identities",
                  items: [
                    {
                      target: selectedTarget,
                      qualityProfileId: 9,
                      lastSearchAt: null,
                      localConflict: "none-observed",
                      personalExclusion: "none",
                      reasons: [],
                    },
                  ],
                  execution: "not-authorized",
                  globalConflicts: "not-checked",
                  personalExclusions: "owner-observed",
                  state:
                    q.query.targetedSearch.stage === "prepare"
                      ? "prepared"
                      : "confirmed-preview",
                  preparationRef: planRef,
                  expiresAt: new Date(Date.now() + 300000).toISOString(),
                },
              }
            : {}),
          diskEvidence: "not-checked",
          actionability: "not-established",
          personalPreferences: {
            state: "observed",
            entries: [
              {
                target: {
                  kind: "episode",
                  seriesId: 2,
                  episodeId: 3,
                  seasonNumber: 1,
                  episodeNumber: 3,
                },
                priority: "normal",
                exclusion: "none",
                effectiveExclusion: "none",
                expired: false,
              },
            ],
          },
          rows: [
            {
              media: {
                kind: "episode",
                seriesId: 2,
                episodeId: 3,
                seriesTitle: "Série de recette",
                episodeTitle: "Épisode actif",
                seasonNumber: 1,
                episodeNumber: 3,
                episodeMonitored: true,
                seriesMonitored: true,
                airAt: "2026-12-22T00:00:00Z",
                airing: "aired",
                qualityProfileId: 9,
              },
              monitored: true,
              declaredFile: "absent",
              evidence: "native-missing",
              lastSearchAt: null,
            },
          ],
          summary: {
            scope: "current-page-only",
            entries: 1,
            monitored: 1,
            unmonitored: 0,
            futureEpisodes: 0,
            specials: 0,
            availabilityUnknown: 0,
          },
        };
        if (batchMode) {
          json.totalRecords = 2;
          json.summary.entries = json.summary.monitored = 2;
          const row = json.rows[0];
          json.rows.push({
            ...row,
            media: {
              ...row.media,
              episodeId: 4,
              episodeNumber: 4,
              episodeTitle: "Épisode suivant",
            },
          });
          json.personalPreferences.entries.push({
            ...json.personalPreferences.entries[0],
            target: secondTarget,
          });
          if (planning) {
            json.triage.rows.push({ ...json.triage.rows[0], nativeId: 4 });
            json.triage.eligibilityCounts["eligible-metadata"] = 2;
            json.triage.queueCounts["not-observed-first-page"] = 2;
            json.selectionPreview.items.push({
              ...json.selectionPreview.items[0],
              target: secondTarget,
            });
            json.targetedSearchPlan.items.push({
              ...json.targetedSearchPlan.items[0],
              target: secondTarget,
            });
            json.targetedSearchPlan.preparationRef = batchRef;
          }
        }
        return route.fulfill({ json });
      }
      if (q.review === "quality") {
        expect(q.query).toEqual({
          source: id,
          target: {
            kind: "episode",
            seriesId: 2,
            episodeId: 3,
            seasonNumber: 1,
            episodeNumber: 3,
          },
        });
        const profile = {
          id: 9,
          name: "Profil actif",
          cutoffId: 5,
          upgradeAllowed: true,
        };
        return route.fulfill({
          json: {
            state: "observed",
            kind: "sonarr",
            observedAt: "2026-12-23T00:00:00Z",
            profiles: [profile],
            provenance: "source-native-profile-order",
            compliance: "declared-file-axes",
            selected: {
              state: "observed",
              profile: {
                ...profile,
                cutoff: { kind: "quality", id: 5, name: "HD", allowed: true },
                orderedItems: [
                  {
                    kind: "quality",
                    quality: { id: 5, name: "HD", allowed: true },
                  },
                ],
                formatScores: [],
                minFormatScore: 0,
                cutoffFormatScore: 10,
                minUpgradeFormatScore: 1,
              },
            },
            assessment: {
              source: id,
              target: q.query.target,
              profileId: 9,
              monitored: true,
              file: { state: "none" },
              axes: {
                qualityAllowed: "unknown",
                configuredQualityCutoff: "unknown",
                effectiveQualityCutoff: "unknown",
                minimumFormatScore: "unknown",
                configuredFormatTarget: "unknown",
                effectiveFormatTarget: "unknown",
              },
              diskEvidence: "not-checked",
              actionability: "not-established",
            },
          },
        });
      }
      return route.fulfill({ status: 404 });
    });
    const preferenceRequests = [];
    await page.route(
      "**/api/v1/local/personal-media-preference",
      async (route) => {
        const q = route.request().postDataJSON();
        preferenceRequests.push(q.action);
        expect(active).toBe(true);
        expect(q.source).toBe(id);
        expect(q.target).toEqual({
          kind: "episode",
          seriesId: 2,
          episodeId: 3,
          seasonNumber: 1,
          episodeNumber: 3,
        });
        expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
        if (q.action === "preference-read")
          return route.fulfill({
            json: {
              state: "visible",
              source: id,
              target: q.target,
              canEdit: true,
              effect: "personal-local-only",
              preference: {
                priority: "normal",
                exclusion: "none",
                untilMs: null,
                reason: null,
                version: 0,
                updatedAtMs: null,
                effectiveExclusion: "none",
                expired: false,
              },
            },
          });
        if (q.expectedVersion === 1)
          return route.fulfill({ json: { state: "conflict" } });
        expect(q.action).toBe("preference-save");
        expect(q.expectedVersion).toBe(0);
        expect(q.preference).toEqual({
          priority: "high",
          exclusion: "ignored",
          untilMs: null,
          reason: "Motif de recette",
        });
        return route.fulfill({
          json: {
            state: "saved",
            source: id,
            target: q.target,
            canEdit: true,
            effect: "personal-local-only",
            preference: {
              ...q.preference,
              version: 1,
              updatedAtMs: Date.now(),
              effectiveExclusion: "ignored",
              expired: false,
            },
          },
        });
      },
    );
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const testButton = page.getByRole("button", {
      name: "Tester pour activer en lecture seule",
    });
    const confirm = page.getByRole("button", {
      name: "Confirmer l’activation (lecture seule)",
    });
    if (phase !== "activation-supervision") {
      await expect(
        page.getByText("Active (lecture seule)", { exact: false }),
      ).toBeVisible();
      await expect(testButton).toBeHidden();
    }
    if (phase === "activation-supervision") {
      await page
        .getByRole("button", { name: "Vérifier le verrou de commande" })
        .click();
      await expect(page.getByText(/Journal de migration vide/u)).toBeVisible();
      const gateConfirm = page.getByRole("button", {
        name: "Confirmer la levée du verrou de migration",
      });
      await expect(gateConfirm).toBeHidden();
      await page
        .getByRole("button", { name: "Préparer la revue de migration vide" })
        .click();
      await expect(gateConfirm).toBeVisible();
      expect(actions).not.toContain("command-gate-confirm");
      await gateConfirm.click();
      await expect(
        page.getByText(
          "Revue de migration enregistrée. Aucun lancement effectué.",
        ),
      ).toBeVisible();
      await expect(testButton).toBeVisible();
      await expect(confirm).toBeHidden();
      await testButton.click();
      await expect(confirm).toBeVisible();
      expect(actions).not.toContain("activate");
      await confirm.click();
      await expect(
        page.getByText("Active (lecture seule)", { exact: false }),
      ).toBeVisible();
      await expect(testButton).toBeHidden();
      await expect(
        page.getByText(
          /Dernière vérification API déclenchée par webhook : Transfert.*File : Page partielle.*Aucun lien causal ni présence sur disque établis/u,
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Lire le catalogue actif" })
        .click();
      await expect(
        page.getByText("Lecture vérifiée : 1 médias. Série de recette"),
      ).toBeVisible();
      await page.getByRole("button", { name: "Consulter la santé" }).click();
      await expect(
        page.getByText(
          /Inconnue \(pas de mesure récente\).*Couverture 0 %.*Disponibilité observée hors maintenance Inconnue/u,
        ),
      ).toBeVisible();
      await page.getByLabel("Période de supervision").selectOption("7");
      await page.getByRole("button", { name: "Consulter la santé" }).click();
      await expect(
        page.getByText(
          /Les périodes non observées ne sont pas comptées comme disponibles/u,
        ),
      ).toBeVisible();
      await page.getByLabel("Période de supervision").selectOption("30");
      await page.getByRole("button", { name: "Consulter la santé" }).click();
      await expect(page.getByText(/Latence p95 ≈ 350 ms/u)).toBeVisible();
      await expect(page.getByLabel("Versions et mises à jour")).toContainText(
        "Version observée: 4.0.20.3014",
      );
      await expect(page.getByLabel("Versions et mises à jour")).toContainText(
        "Mise à jour signalée 4.0.21.1",
      );
      await expect(
        page.getByRole("link", { name: "Versions officielles" }),
      ).toHaveAttribute("href", "https://github.com/Sonarr/Sonarr/releases");
      await expect(page.getByLabel("Notifications internes")).toContainText(
        "1 notifications non lues",
      );
      await expect(page.getByLabel("Notifications internes")).toContainText(
        "Mise à jour signalée",
      );
      await page
        .getByText("Notifications de téléchargement par canal", {
          exact: true,
        })
        .click();
      for (const channel of ["Interne", "SMTP", "WEBHOOK"])
        await expect(
          page.getByLabel("Notifications téléchargement " + channel, {
            exact: true,
          }),
        ).toHaveValue("none");
      expect(actions).not.toContain("download-notification-preference");

      await expect(
        page
          .getByLabel("Notifications internes")
          .getByRole("button", { name: "Marquer lu" }),
      ).toBeVisible();

      await page.getByLabel("Période de supervision").selectOption("365");
      await page.getByRole("button", { name: "Consulter la santé" }).click();
      await expect(
        page.getByRole("button", { name: "Périodes précédentes" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Périodes précédentes" }).click();
      await expect(
        page.getByRole("button", { name: "Périodes plus récentes" }),
      ).toBeVisible();
      await expect(page.getByLabel("Historique de supervision")).toContainText(
        "Couverture 0 %",
      );
      await page
        .getByRole("button", { name: "Consulter l’état du système" })
        .click();
      await expect(
        page.getByText(
          /Processus actif depuis 3 min.*SQLite WAL.*Sources actives 1/u,
        ),
      ).toBeVisible();
      await expect(page.getByText(/Sauvegarde : état inconnu/u)).toBeVisible();
      backupVerified = true;
      await page
        .getByRole("button", { name: "Consulter l’état du système" })
        .click();
      await expect(
        page.getByText(
          /Sauvegarde : Archive vérifiée.*Dernière vérification réussie/u,
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Consulter les statistiques MCP" })
        .click();
      await expect(
        page.getByText(/2 outils exécutés.*1 erreurs.*Latence moyenne 20 ms/u),
      ).toBeVisible();
      await expect(
        page.getByText(/Outils · get_instance_health : 2 appels/u),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Consulter les observations" })
        .click();
      await expect(
        page.getByText(
          /Créneaux observés : 1\/1440.*File partielle : 1.*pas de total de transferts ni preuve d’importation/u,
        ),
      ).toBeVisible();
      await expect(
        page.getByText(
          /File : Page partielle 25\/30.*Téléchargements : 8.*Imports signalés sur la page : 1/u,
        ),
      ).toBeVisible();
      await page.getByLabel("Période de téléchargement").selectOption("7");
      await page
        .getByRole("button", { name: "Consulter les observations" })
        .click();
      await expect(
        page.getByText(/Créneaux observés : 1\/10080/u),
      ).toBeVisible();
      await expect(
        page.getByText(
          /Stagnation possible \(observations rapprochées\) : 1\/3.*Seuil : 120 min/u,
        ),
      ).toBeVisible();
    } else if (phase === "library-personal") {
      const activeStats = page.getByRole("region", {
        name: "Statistiques de la bibliothèque",
      });
      await activeStats
        .getByRole("button", {
          name: "Consulter les statistiques de bibliothèque",
        })
        .click();
      await expect(
        activeStats.getByText("Octets déclarés connus : 90071992547409930", {
          exact: false,
        }),
      ).toContainText("couverture : 3/4");
      await expect(
        activeStats.getByText("Genres (plusieurs par titre) :", {
          exact: false,
        }),
      ).toContainText("drama : 2");
      await expect(
        activeStats.getByText("Fichiers épisodes déclarés connus : 123", {
          exact: false,
        }),
      ).toBeVisible();
      await expect(
        activeStats.getByText("Saisons déclarées (sous-total par exemplaire)", {
          exact: false,
        }),
      ).toContainText("9 · séries renseignées : 3/4");
      await expect(
        activeStats.getByText("Épisodes déclarés (sous-total par exemplaire)", {
          exact: false,
        }),
      ).toContainText("250");
      await expect(
        activeStats.getByText("Comparaison des comptes déclarés", {
          exact: false,
        }),
      ).toContainText("Ne prouve pas la complétude physique");
      const recentAdded = activeStats.getByRole("region", {
        name: "Ajouts récents",
      });
      await recentAdded
        .getByRole("button", { name: "Consulter", exact: true })
        .click();
      await expect(recentAdded.getByRole("status")).toContainText(
        "Dates inconnues : 1",
      );
      await expect(
        recentAdded.getByText("Série ajoutée récemment", { exact: false }),
      ).toBeVisible();
      const recentImported = activeStats.getByRole("region", {
        name: "Imports récents",
      });
      await recentImported
        .getByLabel("Type d’événement")
        .selectOption("folder-import-recorded");
      await recentImported
        .getByRole("button", { name: "Consulter", exact: true })
        .click();
      await expect(recentImported.getByRole("status")).toContainText(
        "Fichiers non vérifiés",
      );
      await expect(
        recentImported.getByText("Dossier importé", { exact: false }),
      ).toBeVisible();
      const taste = page.getByRole("region", {
        name: "Préférences et recommandations",
      });
      await taste.getByRole("button", { name: "Lire mes préférences" }).click();
      await expect(taste.getByRole("status").first()).toHaveText(
        "Préférences personnelles lues.",
      );
      await taste.getByLabel("Genres aimés").selectOption(["drama"]);
      await taste.getByLabel("Genres exclus").selectOption(["horror"]);
      await taste.getByLabel("Note minimale sur 10 (facultative)").fill("7.5");
      await taste.getByLabel("Séries terminées uniquement").check();
      await taste
        .getByRole("button", { name: "Enregistrer mes préférences" })
        .click();
      await expect(taste.getByRole("status").first()).toContainText(
        "Aucun changement dans Arr",
      );
      await taste
        .getByRole("button", { name: "Proposer des candidats locaux" })
        .click();
      await expect(
        taste.getByText("1 candidats locaux / 2", { exact: false }),
      ).toBeVisible();
      await expect(taste.getByRole("listitem").first()).toContainText(
        "Série terminée fictive (2026) · Fichier déclaré",
      );
      await expect(taste.getByRole("listitem").first()).toContainText(
        "Note déclarée : 8.2/10",
      );
      const lists = page.getByRole("region", { name: "Listes personnelles" });
      await lists.getByRole("button", { name: "Lire mes listes" }).click();
      await expect(lists.getByRole("status").first()).toHaveText(
        "0 listes accessibles",
      );
      await lists.getByLabel("Nom de la liste").fill("Ma liste");
      page.once("dialog", (dialog) => dialog.accept());
      await lists.getByRole("button", { name: "Créer la liste" }).click();
      await expect(
        lists.getByRole("heading", { name: "Ma liste · Version 1" }),
      ).toBeVisible();
      await lists.getByLabel("Identifiant externe (TMDB / TVDB)").fill("123");
      await lists.getByLabel("Titre facultatif").fill("Film test");
      page.once("dialog", (dialog) => dialog.accept());
      await lists.getByRole("button", { name: "Ajouter la référence" }).click();
      await expect(lists.getByText("1. Film test · TMDB 123")).toBeVisible();
      await lists
        .getByRole("button", { name: "Vérifier cette page dans la source" })
        .click();
      await expect(
        lists.getByText("TMDB 123 · Autre type de source"),
      ).toBeVisible();
      const listDownload = page.waitForEvent("download");
      await lists
        .getByRole("button", { name: "Exporter cette page JSON" })
        .click();
      expect((await listDownload).suggestedFilename()).toBe(
        "arrpilot-list-page-1.json",
      );
      page.once("dialog", (dialog) => dialog.dismiss());
      await lists
        .getByRole("button", { name: "Supprimer cette liste" })
        .click();
      await expect(lists.getByText("1. Film test · TMDB 123")).toBeVisible();
      page.once("dialog", (dialog) => dialog.accept());
      await lists
        .getByRole("button", { name: "Supprimer cette liste" })
        .click();
      await expect(lists.getByRole("status").first()).toHaveText(
        "0 listes accessibles",
      );
      await expect(lists.getByText("1. Film test · TMDB 123")).toHaveCount(0);
      expect(listActions).toEqual([
        "list",
        "create",
        "list",
        "read",
        "add-item",
        "list",
        "read",
        "read",
        "delete",
        "list",
      ]);
      const watch = page.getByRole("region", { name: "Visionnage déclaré" });
      await watch
        .getByLabel("Type de cible de visionnage")
        .selectOption("episode");
      await watch.getByLabel("Identifiant externe (TMDB / TVDB)").fill("42");
      await watch.getByLabel("Numéro de saison").fill("1");
      await watch.getByLabel("Numéro d’épisode").fill("1");
      await expect(
        watch.getByRole("button", { name: "Enregistrer le statut" }),
      ).toBeDisabled();
      await watch.getByRole("button", { name: "Lire le statut" }).click();
      await expect(watch.getByRole("status").first()).toContainText(
        "Version 0",
      );
      await watch.getByLabel("Statut déclaré").selectOption("watched");
      page.once("dialog", (dialog) => dialog.dismiss());
      await watch
        .getByRole("button", { name: "Enregistrer le statut" })
        .click();
      await expect(watch.getByRole("status").first()).toContainText(
        "Version 0",
      );
      page.once("dialog", (dialog) => dialog.accept());
      await watch
        .getByRole("button", { name: "Enregistrer le statut" })
        .click();
      await expect(watch.getByRole("status").first()).toContainText(
        "Statut enregistré : Vu · Version 1",
      );
      await watch.getByLabel("Numéro d’épisode").fill("2");
      await expect(
        watch.getByRole("button", { name: "Enregistrer le statut" }),
      ).toBeDisabled();
      await watch.getByLabel("TVDB de la série").fill("42");
      await watch
        .getByRole("button", { name: "Consulter la progression" })
        .click();
      await expect(watch.getByRole("status").last()).toContainText(
        "Progression déclarée : 1/2 épisodes vus",
      );
      await expect(watch.getByRole("status").last()).toContainText(
        "S1E2 · Second épisode · Inconnu (non déclaré) · Fichier déclaré",
      );
      await expect(
        watch.getByText("S1E1 · Premier épisode · Vu · Aucun fichier déclaré", {
          exact: true,
        }),
      ).toBeVisible();
      await watch.getByLabel("Filtre épisode (facultatif)").fill("2");
      await expect(
        watch.getByRole("button", { name: "Consulter la progression" }),
      ).toBeDisabled();
      await watch.getByLabel("Filtre saison (facultatif)").fill("1");
      await watch.getByLabel("Filtre disponibilité").selectOption("reported");
      await watch
        .getByRole("button", { name: "Consulter la progression" })
        .click();
      await expect(watch.getByRole("status").last()).toContainText(
        "Résultats filtrés (pas toute la série).",
      );
      await expect(watch.getByRole("status").last()).toContainText(
        "Fichiers déclarés / absents / inconnus : 1 / 0 / 0",
      );
      await expect(
        watch.getByText("S1E1 · Premier épisode · Vu · Aucun fichier déclaré", {
          exact: true,
        }),
      ).toHaveCount(0);
      expect(watchActions).toEqual([
        "watch-read",
        "watch-save",
        "watch-series",
        "watch-series",
      ]);
    } else if (phase === "quality-goals") {
      const goals = page.getByRole("region", {
        name: "Objectifs personnels de qualité",
      });
      await goals.getByRole("button", { name: "Lire mes objectifs" }).click();
      await expect(goals.getByRole("status")).toHaveText(
        "0 objectif(s) dans cette source",
      );
      await goals
        .getByLabel("Critère personnel")
        .selectOption("configured-quality-cutoff");
      await goals.getByLabel("Identifiant natif de la série").fill("2");
      await goals.getByLabel("Identifiant natif de l’épisode").fill("3");
      await goals.getByLabel("Saison (0 pour les spéciaux)").fill("1");
      await goals.getByLabel("Numéro de l’épisode").fill("3");
      await goals
        .getByRole("button", { name: "Ajouter la cible à la sélection" })
        .click();
      await expect(
        goals.getByText("Série #2 · S1 E3 (#3)", { exact: false }),
      ).toBeVisible();
      page.once("dialog", (d) => d.dismiss());
      await goals
        .getByRole("button", { name: "Créer l’objectif personnel" })
        .click();
      expect(goalActions).toEqual(["quality-goal-list"]);
      page.once("dialog", (d) => d.accept());
      await goals
        .getByRole("button", { name: "Créer l’objectif personnel" })
        .click();
      await expect(goals.getByRole("status")).toHaveText(
        "1 objectif(s) dans cette source",
      );
      await expect(
        goals.getByRole("heading", { name: "Qualité cible configurée" }),
      ).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await goals.getByRole("button", { name: "Évaluer cet objectif" }).click();
      await expect(
        goals.getByText(/Atteints : 0\/1 · Non atteints : 1 · Inconnus : 0/u),
      ).toBeVisible();
      await goals
        .getByRole("button", { name: "Planification de cet objectif" })
        .click();
      await expect(
        goals.getByText("Évaluation périodique désactivée", { exact: true }),
      ).toBeVisible();
      page.once("dialog", (d) => d.dismiss());
      await goals.getByRole("button", { name: "Activer chaque jour" }).click();
      expect(
        goalActions.filter((a) => a === "quality-goal-configure-schedule"),
      ).toHaveLength(0);
      page.once("dialog", (d) => d.accept());
      await goals.getByRole("button", { name: "Activer chaque jour" }).click();
      await expect(
        goals.getByText(/Évaluation activée · Chaque jour/u),
      ).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await goals
        .getByRole("button", { name: "Désactiver l’évaluation périodique" })
        .click();
      await expect(
        goals.getByText("Évaluation périodique désactivée", { exact: true }),
      ).toBeVisible();
      await goals
        .getByRole("button", {
          name: "Préférences de notification de cet objectif",
        })
        .click();
      await expect(
        goals.getByText("Notifications de résultats désactivées", {
          exact: true,
        }),
      ).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await goals
        .getByRole("button", {
          name: "Activer les notifications internes",
          exact: true,
        })
        .click();
      await expect(
        goals.getByText("Notifications de résultats activées (interne)", {
          exact: true,
        }),
      ).toBeVisible();
      const myNotices = page.getByRole("region", {
        name: "Notifications de mes objectifs",
      });
      await myNotices
        .getByRole("button", { name: "Lire mes notifications d’objectif" })
        .click();
      await expect(myNotices.getByRole("status")).toHaveText(
        "1 notification(s) · 1 non lue(s)",
      );
      await myNotices.getByRole("button", { name: "Marquer comme lu" }).click();
      await expect(myNotices.getByRole("status")).toHaveText(
        "1 notification(s) · 0 non lue(s)",
      );
      page.once("dialog", (d) => d.dismiss());
      await goals.getByRole("button", { name: "Supprimer l’objectif" }).click();
      await expect(
        goals.getByRole("heading", { name: "Qualité cible configurée" }),
      ).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await goals.getByRole("button", { name: "Supprimer l’objectif" }).click();
      await expect(goals.getByRole("status")).toHaveText(
        "0 objectif(s) dans cette source",
      );
      await goals
        .getByRole("button", { name: "Gérer mes fiches locales" })
        .click();
      await expect(goals.getByRole("status")).toHaveText(
        "0 fiche(s) personnelle(s)",
      );
      expect(goalActions).toEqual([
        "quality-goal-list",
        "quality-goal-create",
        "quality-goal-list",
        "quality-goal-refresh",
        "quality-goal-list",
        "quality-goal-schedule",
        "quality-goal-configure-schedule",
        "quality-goal-schedule",
        "quality-goal-configure-schedule",
        "quality-goal-schedule",
        "quality-goal-notice-preference",
        "quality-goal-set-notice-preference",
        "quality-goal-notice-preference",
        "quality-goal-notices",
        "quality-goal-mark-notice",
        "quality-goal-notices",
        "quality-goal-manage",
        "quality-goal-list",
        "quality-goal-headers",
      ]);

      await goals.getByRole("button", { name: "Lire mes objectifs" }).click();
      await goals
        .getByLabel("Type de sélection de l’objectif")
        .selectOption("sonarr-series");
      await goals.getByLabel("Identifiant natif du groupe").fill("2");
      await goals.getByLabel("Identifiant fournisseur du groupe").fill("401");
      await goals
        .getByRole("button", { name: "Prévisualiser le groupe" })
        .click();
      await expect(goals.getByRole("status")).toContainText("1 cibles connues");
      await expect(
        goals.getByRole("button", { name: "Retirer de la sélection" }),
      ).toHaveCount(0);
      page.once("dialog", (d) => d.accept());
      await goals
        .getByRole("button", { name: "Créer l’objectif personnel" })
        .click();
      await expect(
        goals.getByText(/Série entière · Composition vérifiée/),
      ).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await goals.getByRole("button", { name: "Évaluer cet objectif" }).click();
      await expect(
        goals.getByText(/Composition modifiée : progression historique/),
      ).toBeVisible();
      await expect(
        goals.getByRole("button", { name: "Évaluer cet objectif" }),
      ).toHaveCount(0);
      page.once("dialog", (d) => d.accept());
      await goals.getByRole("button", { name: "Supprimer l’objectif" }).click();
      await expect(goals.getByRole("status")).toHaveText(
        "0 objectif(s) dans cette source",
      );
    } else if (phase === "diagnostics-preferences") {
      const growth = page.getByRole("region", {
        name: "Historique de la bibliothèque",
      });
      await growth
        .getByRole("button", {
          name: "Consulter l’historique de bibliothèque",
        })
        .click();
      await expect(growth.getByRole("status")).toContainText(
        "Jours observés : 21/92 · Non observés : 71",
      );
      await expect(growth.getByRole("listitem")).toHaveCount(20);
      await expect(growth.getByRole("listitem").first()).toContainText(
        "Fichiers épisodes déclarés connus : 123",
      );
      await growth.getByRole("button", { name: "Jours précédents" }).click();
      await expect(growth.getByRole("listitem")).toHaveCount(1);
      const exportEvent = page.waitForEvent("download");
      await growth
        .getByRole("button", { name: "Exporter la page JSON" })
        .click();
      const growthDownload = await exportEvent;
      const growthPath = await growthDownload.path();
      if (!growthPath) throw Error("Missing export");
      const exportedGrowth = JSON.parse(await readFile(growthPath, "utf8"));
      expect(exportedGrowth).toMatchObject({
        source: id,
        page: 2,
        months: 3,
        recordedDays: 21,
      });
      expect(exportedGrowth.rows).toHaveLength(1);
      await growth.getByLabel("Période de croissance").selectOption("1");
      await expect(growth.getByRole("listitem")).toHaveCount(0);
      await growth
        .getByRole("button", {
          name: "Consulter l’historique de bibliothèque",
        })
        .click();
      await expect(growth.getByRole("status")).toHaveText(
        "Historique de bibliothèque indisponible.",
      );
      await expect(growth.getByRole("listitem")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Consulter le diagnostic" })
        .click();
      await expect(
        page.getByText(
          /Preuves partielles.*aucune preuve disque ou causalité/u,
        ),
      ).toBeVisible();
      await expect(
        page.getByText(
          /Avertissement · Stagnation possible \(1\) \/ 120 min · Possible.*Consulter la file dans Arr/u,
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Consulter les incidents" })
        .click();
      await expect(
        page.getByText(/Incident de disponibilité · Ouvert/u),
      ).toBeVisible();
      await expect(
        page.getByText(
          /Condition de file : blocages observés · Condition non observée \(pas une preuve de résolution\) · Dernier compte observé : 2/u,
        ),
      ).toBeVisible();

      await page
        .getByRole("button", { name: "Acquitter cet incident" })
        .click();
      expect(actions).not.toContain("acknowledge-incident");
      await page
        .getByRole("button", { name: "Confirmer l’acquittement" })
        .click();
      await expect(
        page.getByText(/Incident de disponibilité · Acquitté/u),
      ).toBeVisible();
      await expect(
        page.getByText(/acquitter ne résout pas un incident/u),
      ).toBeVisible();
      expect(reviews).toEqual([]);
      const wanted = page.locator("details").filter({
        has: page.getByText("Manquants et qualité cible", { exact: true }),
      });
      await wanted
        .getByText("Manquants et qualité cible", { exact: true })
        .click();
      await wanted.getByRole("button", { name: "Lire la liste" }).click();
      await expect(wanted.getByText(/Épisode actif/u)).toBeVisible();
      await expect(
        wanted.getByText(/Priorité : Normale.*Aucune exclusion personnelle/u),
      ).toBeVisible();

      await wanted.getByRole("button", { name: "Analyser la qualité" }).click();
      await expect(
        page.getByText("Aucun fichier déclaré", { exact: true }),
      ).toBeVisible();
      expect(reviews).toEqual(["wanted", "quality"]);
      expect(fallbackReads).toBe(0);
      expect(preferenceRequests).toEqual([]);
      await wanted
        .getByRole("button", { name: "Priorité et exclusion" })
        .click();
      const personal = page.locator("details").filter({
        has: page.getByText("Priorités et exclusions personnelles", {
          exact: true,
        }),
      });
      await expect(
        personal.getByText(
          "Préférences personnelles. Aucune exclusion effective",
          { exact: true },
        ),
      ).toBeVisible();
      await personal
        .getByRole("combobox", { name: "Priorité", exact: true })
        .selectOption("high");
      await personal
        .getByRole("combobox", { name: "Exclusion locale" })
        .selectOption("ignored");
      await personal
        .getByLabel("Motif personnel facultatif")
        .fill("Motif de recette");
      await personal
        .getByRole("button", { name: "Enregistrer mes préférences" })
        .click();
      await expect(
        personal.getByText("Préférences enregistrées. Ignoré", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        wanted.getByText(/Priorité : Haute.*Ignoré personnellement/u),
      ).toBeVisible();
      await wanted
        .getByRole("combobox", { name: "Préférences de cette page" })
        .selectOption("hide");
      await expect(wanted.getByText(/Épisode actif/u)).toHaveCount(0);
      await expect(
        wanted.getByText("Affichées sur cette page : 0 / 1", { exact: true }),
      ).toBeVisible();
      await wanted
        .getByRole("combobox", { name: "Préférences de cette page" })
        .selectOption("all");
      await expect(wanted.getByText(/Épisode actif/u)).toBeVisible();

      await personal
        .getByRole("combobox", { name: "Exclusion locale" })
        .selectOption("none");
      await personal
        .getByRole("button", { name: "Enregistrer mes préférences" })
        .click();
      await expect(
        personal.getByText(
          "Ces préférences ont changé. Relis avant d’enregistrer.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        personal.getByRole("button", { name: "Enregistrer mes préférences" }),
      ).toBeDisabled();
      expect(preferenceRequests).toEqual([
        "preference-read",
        "preference-save",
        "preference-save",
      ]);

      const queue = page.locator("details").filter({
        has: page.getByText("File de téléchargement", { exact: true }),
      });
      await queue.getByText("File de téléchargement", { exact: true }).click();
      await queue.getByRole("button", { name: "Lire la file" }).click();
      await expect(
        page.getByText(
          "Lecture active indisponible ou autorisation retirée. Recharge la page.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByText("Aucun fichier déclaré", { exact: true }),
      ).toHaveCount(0);
      expect(reviews).toEqual(["wanted", "quality", "queue"]);
      expect(fallbackReads).toBe(0);
    } else if (phase === "journal-dispatch-disable") {
      await page
        .getByRole("button", { name: "Consulter le journal des commandes" })
        .click();
      await expect(
        page.getByText(
          "État des commandes uniquement : transfert et fichier non vérifiés.",
        ),
      ).toBeVisible();
      await expect(
        page.getByText(/Série 2 S1 E3.*Acceptée par Arr/u),
      ).toBeVisible();
      await page.getByText("Détails et preuves du journal").click();
      await expect(
        page.getByText(
          "Référence : 12345678-1234-4234-8234-123456789abc · Commande Arr : 9",
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Vérifier l’état de la commande Arr" })
        .click();
      await expect(
        page.getByText(
          /État Arr : Terminée.*transfert et fichier non vérifiés/u,
        ),
      ).toBeVisible();
      await page
        .getByRole("combobox", { name: "Type d’opération" })
        .selectOption("targeted-search");
      await page
        .getByRole("combobox", { name: "Statistiques du journal" })
        .selectOption("30");
      expect(actions.filter((a) => a === "journal")).toHaveLength(1);
      await page
        .getByRole("button", { name: "Consulter le journal des commandes" })
        .click();
      await expect(
        page.getByText(
          "1 intentions · 1 admissions d’envoi (pas une preuve de transport).",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(page.getByText(/Acceptées par Arr : 1/u)).toBeVisible();
      await page.getByText("Intentions par jour UTC", { exact: true }).click();
      await expect(
        page.getByText(
          /2026-12-22 : 1 intentions · 1 admissions d’envoi · 1 acceptées/u,
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Autoriser les recherches ciblées" })
        .click();
      await expect(
        page.getByText(/Elle ne lance rien maintenant/u),
      ).toBeVisible();
      expect(actions).not.toContain("targeted-access-confirm");
      await page
        .getByRole("button", {
          name: "Confirmer l’autorisation de recherches ciblées",
        })
        .click();
      await expect(
        page.getByText("Active (recherches ciblées autorisées)", {
          exact: false,
        }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Consulter le journal des commandes" })
        .click();
      await page.getByText("Détails et preuves du journal").click();
      const reconcileButton = page.getByRole("button", {
        name: "Rapprocher le reçu (preuve terminale)",
      });
      await expect(reconcileButton).toBeHidden();
      await page
        .getByRole("button", { name: "Vérifier l’état de la commande Arr" })
        .click();
      await expect(reconcileButton).toBeVisible();
      expect(actions).not.toContain("command-reconcile");
      await reconcileButton.click();
      await expect(
        page.getByText(
          /Commande rapprochée sur preuve native terminale.*Aucun transfert ni fichier vérifié/u,
        ),
      ).toBeVisible();
      await expect(reconcileButton).toBeHidden();
      const dispatchPanel = page.locator("details").filter({
        has: page.getByText("Manquants et qualité cible", { exact: true }),
      });
      await dispatchPanel
        .getByText("Manquants et qualité cible", { exact: true })
        .click();
      await dispatchPanel
        .getByRole("button", { name: "Lire la liste" })
        .click();
      await dispatchPanel
        .getByRole("checkbox", {
          name: /Sélectionner Série de recette S1 E3/u,
        })
        .check();
      const scheduledSave = dispatchPanel.getByRole("button", {
        name: "Enregistrer le brouillon désactivé",
      });
      await expect(scheduledSave).toBeHidden();
      await dispatchPanel
        .getByRole("button", { name: "Préparer un brouillon planifié" })
        .click();
      await expect(scheduledSave).toBeVisible();
      expect(actions).not.toContain("scheduled-draft-save");
      await scheduledSave.click();
      await expect(
        dispatchPanel.getByText(
          "Brouillon enregistré et désactivé. Aucune commande envoyée.",
          { exact: true },
        ),
      ).toBeVisible();
      expect(savedScheduledDraft).toBe(true);
      await dispatchPanel
        .getByRole("button", { name: "Voir le brouillon" })
        .click();
      await expect(
        dispatchPanel.getByText(/Brouillon inactif : 1 élément/u),
      ).toBeVisible();
      await dispatchPanel
        .getByRole("button", { name: "Annuler le brouillon", exact: true })
        .click();
      await expect(
        dispatchPanel.getByText("Aucun brouillon enregistré.", {
          exact: true,
        }),
      ).toBeVisible();
      expect(savedScheduledDraft).toBe(false);
      await dispatchPanel
        .getByRole("button", { name: "Préparer un brouillon planifié" })
        .click();
      await scheduledSave.click();
      await dispatchPanel
        .getByRole("button", { name: "Préparer l’activation" })
        .click();
      await expect(
        dispatchPanel.getByText(
          /Consentement distinct : autoriser des recherches récurrentes/u,
        ),
      ).toBeVisible();
      expect(actions).not.toContain("scheduled-rule-confirm");
      await dispatchPanel
        .getByRole("button", {
          name: "Autoriser les recherches automatiques",
        })
        .click();
      await expect(
        dispatchPanel.getByText(
          /Règle activée\. Les recherches seront déclenchées/u,
        ),
      ).toBeVisible();
      await dispatchPanel
        .getByRole("button", { name: "Désactiver la règle" })
        .click();
      await expect(
        dispatchPanel.getByText(
          /Règle annulée\. Les commandes déjà acceptées/u,
        ),
      ).toBeVisible();

      await dispatchPanel
        .getByText("Fenêtres de maintenance", { exact: true })
        .click();
      await dispatchPanel
        .getByLabel("Début (heure locale)")
        .fill("2099-12-23T12:00");
      await dispatchPanel
        .getByRole("button", { name: "Enregistrer la maintenance" })
        .click();
      await expect(
        dispatchPanel.getByText("Maintenance enregistrée.", { exact: true }),
      ).toBeVisible();
      await dispatchPanel
        .getByRole("button", { name: "Annuler la maintenance" })
        .click();
      await expect(
        dispatchPanel.getByText("Maintenance annulée.", { exact: true }),
      ).toBeVisible();
      expect(actions).not.toContain("targeted-search-execute");
      await dispatchPanel
        .getByRole("button", {
          name: "Préparer une recherche ciblée (sans lancement)",
        })
        .click();
      const launch = dispatchPanel.getByRole("button", {
        name: "Lancer maintenant la recherche ciblée",
      });
      await expect(launch).toHaveCount(0);
      await dispatchPanel
        .getByRole("button", {
          name: "Confirmer cette préparation (sans lancer)",
        })
        .click();
      await expect(launch).toBeVisible();
      expect(actions).not.toContain("targeted-search-execute");
      await launch.click();
      await expect(
        dispatchPanel.getByText(/Commande acceptée par Arr : n° 71/u),
      ).toBeVisible();
      expect(
        actions.filter((a) => a === "targeted-search-execute"),
      ).toHaveLength(1);
      batchMode = true;
      await dispatchPanel
        .getByRole("checkbox", {
          name: "Analyser aussi la première page de la file",
        })
        .uncheck();
      await dispatchPanel
        .getByRole("button", { name: "Lire la liste" })
        .click();
      await dispatchPanel
        .getByRole("checkbox", {
          name: /Sélectionner Série de recette S1 E3/u,
        })
        .check();
      await dispatchPanel
        .getByRole("checkbox", {
          name: /Sélectionner Série de recette S1 E4/u,
        })
        .check();
      await dispatchPanel
        .getByRole("button", {
          name: "Préparer une recherche ciblée (sans lancement)",
        })
        .click();
      const batchLaunch = dispatchPanel.getByRole("button", {
        name: "Lancer la recherche groupée (2 éléments)",
      });
      await expect(batchLaunch).toHaveCount(0);
      await dispatchPanel
        .getByRole("button", {
          name: "Confirmer cette préparation (sans lancer)",
        })
        .click();
      await expect(batchLaunch).toBeVisible();
      expect(actions).not.toContain("targeted-batch-execute");
      await batchLaunch.click();
      await expect(
        dispatchPanel.getByText(
          /Lot terminé ou arrêté.*Aucun téléchargement ni fichier confirmé/u,
        ),
      ).toBeVisible();
      await expect(
        dispatchPanel.getByText("Épisode n°4 · Non tentée", { exact: true }),
      ).toBeVisible();
      expect(
        actions.filter((a) => a === "targeted-batch-execute"),
      ).toHaveLength(1);
      await page
        .getByRole("button", {
          name: "Retirer l’autorisation des recherches ciblées",
        })
        .click();
      await page.getByRole("button", { name: "Confirmer le retrait" }).click();
      await expect(
        page.getByText("Active (lecture seule)", { exact: false }),
      ).toBeVisible();
      const evidencePanel = page
        .locator("details")
        .filter({ has: page.getByText("Suivi d’un média", { exact: true }) });
      await evidencePanel
        .getByText("Suivi d’un média", { exact: true })
        .click();
      await evidencePanel.getByLabel("Identifiant natif de la série").fill("2");
      await evidencePanel
        .getByRole("button", { name: "Diagnostiquer ce média" })
        .click();
      await expect(
        evidencePanel.getByText(
          /Suivi global désactivé · Fait remonté.*Vérifier le suivi dans Arr/u,
        ),
      ).toBeVisible();
      await expect(
        evidencePanel.getByText(
          /Preuves partielles.*aucune preuve de fichier sur disque/u,
        ),
      ).toBeVisible();
      expect(reviews.at(-1)).toBe("media-diagnostics");
      await page
        .getByRole("button", { name: "Désactiver (retour au brouillon)" })
        .click();
      await expect(testButton).toBeVisible();
      await expect(confirm).toBeHidden();
      await expect(
        page.getByText("Aucun fichier déclaré", { exact: true }),
      ).toHaveCount(0);
      expect(fallbackReads).toBe(0);
    }
    expect(
      actions.filter(
        (a) =>
          ![
            "list",
            "lists-read",
            "lists-save",
            "lists-presence",
            "watch-read",
            "watch-save",
            "watch-series",
            "quality-goal-list",
            "quality-goal-create",
            "quality-goal-preview-group",
            "quality-goal-refresh",
            "quality-goal-manage",
            "quality-goal-headers",
            "quality-goal-schedule",
            "quality-goal-configure-schedule",
            "quality-goal-notice-preference",
            "quality-goal-set-notice-preference",
            "quality-goal-notices",
            "quality-goal-mark-notice",
          ].includes(a),
      ),
    ).toEqual(
      {
        "activation-supervision": [
          "command-gate",
          "command-gate-prepare",
          "command-gate-confirm",
          "test",
          "activate",
          "read",
          "health-history",
          "health-history",
          "health-history",
          "health-history",
          "health-history",
          "system-health",
          "system-health",
          "system-mcp-statistics",
          "download-observations",
          "download-observations",
        ],
        "library-personal": [
          "library-statistics",
          "library-recently-added",
          "review",
          "taste-read",
          "taste-save",
          "taste-candidates",
        ],
        "quality-goals": [],
        "diagnostics-preferences": [
          "library-growth",
          "library-growth",
          "library-growth",
          "library-growth",
          "source-diagnostics",
          "source-incidents",
          "acknowledge-incident",
          "source-incidents",
        ],
        "journal-dispatch-disable": [
          "journal",
          "command-status",
          "journal",
          "targeted-access-prepare",
          "targeted-access-confirm",
          "journal",
          "command-status",
          "command-reconcile",
          "scheduled-draft-prepare",
          "scheduled-draft-save",
          "scheduled-draft-list",
          "scheduled-rule-list",
          "scheduled-draft-read",
          "scheduled-draft-cancel",
          "scheduled-draft-list",
          "scheduled-rule-list",
          "scheduled-draft-prepare",
          "scheduled-draft-save",
          "scheduled-draft-list",
          "scheduled-rule-list",
          "scheduled-rule-prepare",
          "scheduled-rule-confirm",
          "scheduled-draft-list",
          "scheduled-rule-list",
          "scheduled-rule-cancel",
          "scheduled-draft-list",
          "scheduled-rule-list",
          "scheduled-maintenance-create",
          "scheduled-maintenance-list",
          "scheduled-maintenance-cancel",
          "scheduled-maintenance-list",
          "targeted-search-execute",
          "targeted-batch-execute",
          "targeted-access-prepare",
          "targeted-access-confirm",
          "disable",
        ],
      }[phase],
    );
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
}

for (const phase of [
  "activation-supervision",
  "library-personal",
  "quality-goals",
  "diagnostics-preferences",
  "journal-dispatch-disable",
]) {
  test("active-source UI: " + phase, ({ page }) =>
    exerciseActiveSourceUi(page, phase),
  );
}

for (const reconcileUnknown of [false, true])
  test(
    "active Radarr metadata lookup is explicit and clears results on editing or revoked access (" +
      (reconcileUnknown ? "uncertain receipt" : "accepted receipt") +
      ")",
    async ({ page }) => {
      const child = spawn(
        process.execPath,
        ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
        { stdio: ["ignore", "pipe", "ignore"] },
      );
      const reader = createInterface({ input: child.stdout });
      try {
        const ready = await reader[Symbol.asyncIterator]().next(),
          demo = JSON.parse(ready.value);
        await page.goto(demo.url);
        await page.getByLabel("Adresse e-mail").fill(demo.email);
        await page.getByLabel("Mot de passe").fill(demo.password);
        await page.getByRole("button", { name: "Continuer" }).click();
        await page.getByLabel("Code de vérification").fill(demo.code);
        await page.getByRole("button", { name: "Continuer" }).click();
        const id = "arr-00000000-0000-0000-0000-000000000001",
          calls = [],
          writeCalls = [],
          accessProof = "11111111-2222-4333-8444-555555555555",
          movieProof = "66666666-7777-4888-8999-aaaaaaaaaaaa";
        let denied = false,
          granted = false,
          submitted = false,
          reconciled = false,
          reconciliationAttempts = 0;
        const additionReceipt = () => ({
          operationId: movieProof,
          source: id,
          tmdbId: 420,
          state: reconcileUnknown
            ? reconciled
              ? "registration-observed"
              : "outcome-unknown"
            : "accepted",
          reason: reconcileUnknown
            ? reconciled
              ? "registration-observed"
              : "transport-unknown"
            : "native-accepted",
          nativeMovieId: reconcileUnknown && !reconciled ? null : 81,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          searchRequested: false,
          download: "not-verified",
        });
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
            writeCalls.push(q);
            if (q.action === "movie-addition-access-status")
              return route.fulfill({
                json: {
                  state: "movie-addition-access-status",
                  enabled: granted,
                  writeHeld: false,
                },
              });
            if (
              q.action === "movie-addition-access-prepare" &&
              q.enable === true &&
              !granted
            )
              return route.fulfill({
                json: {
                  state: "movie-addition-access-preview",
                  enable: true,
                  proof: accessProof,
                  expiresInMs: 120000,
                  effect: "allow-explicit-movie-addition-only",
                },
              });
            if (
              q.action === "movie-addition-access-confirm" &&
              q.proof === accessProof &&
              q.enable === true
            ) {
              granted = true;
              return route.fulfill({
                json: { state: "movie-addition-access-changed", enabled: true },
              });
            }
            if (q.action === "movie-addition-prepare" && granted)
              return route.fulfill({
                json: {
                  state: "movie-addition-review",
                  source: id,
                  tmdbId: 420,
                  proof: movieProof,
                  expiresInMs: 120000,
                  movie: { title: "Film nouveau fictif", year: 2025 },
                  settings: {
                    profile: { id: 2, label: "HD" },
                    folder: { id: 3, label: "films" },
                    tags: [],
                    minimumAvailability: "announced",
                    mode: "unmonitored",
                    monitored: false,
                    searchRequested: false,
                  },
                  authorization: "confirmation-required",
                },
              });
            if (
              q.action === "movie-addition-confirm" &&
              q.query.proof === movieProof &&
              granted &&
              !submitted
            ) {
              submitted = true;
              return route.fulfill({
                json: {
                  state: "journal-result",
                  result: { state: "recorded", receipt: additionReceipt() },
                },
              });
            }
            if (
              q.action === "movie-addition-receipt" &&
              q.query.operationId === movieProof &&
              submitted
            )
              return route.fulfill({
                json: {
                  state: "movie-addition-receipt",
                  receipt: additionReceipt(),
                },
              });
            if (
              q.action === "movie-addition-reconcile" &&
              q.query.operationId === movieProof &&
              submitted &&
              reconcileUnknown
            ) {
              reconciliationAttempts++;
              if (reconciliationAttempts === 1)
                return route.fulfill({ json: { state: "not-submitted" } });
              reconciled = true;
              return route.fulfill({
                json: {
                  state: "movie-addition-receipt",
                  receipt: additionReceipt(),
                },
              });
            }
            return route.fulfill({ status: 404 });
          }
          return route.fulfill({
            json: {
              state: "listed",
              items: [
                {
                  id,
                  kind: "radarr",
                  name: "Source Radarr fictive",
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
          if (denied) return route.fulfill({ status: 404 });
          if (q.review === "radarr-prepare-addition") {
            const profiles = [{ id: 2, label: "HD" }],
              folders = [{ id: 3, label: "films" }],
              tags = [{ id: 4, label: "famille" }];
            const selection = q.query.selection;
            return route.fulfill({
              json: {
                state: selection ? "prepared" : "choose-settings",
                source: id,
                tmdbId: 420,
                movie: {
                  tmdbId: 420,
                  title: "Film nouveau fictif",
                  year: 2025,
                  imdbId: null,
                },
                references: { profiles, folders, tags },
                registration: "not-observed",
                authorization: "not-granted",
                observedAtMs: Date.now(),
                ...(selection
                  ? {
                      settings: {
                        profile: profiles[0],
                        folder: folders[0],
                        tags: [],
                        minimumAvailability: selection.minimumAvailability,
                        mode: selection.mode,
                        monitored: false,
                        searchForMovie: false,
                        futureAutomaticSearchPossible: false,
                      },
                    }
                  : {}),
              },
            });
          }
          return route.fulfill({
            json: {
              state: "observed",
              source: id,
              observedAtMs: Date.now(),
              lookupVersion: "7.0.3.10918",
              candidates: [
                {
                  tmdbId: 420,
                  title: "Film nouveau fictif",
                  year: 2025,
                  imdbId: null,
                  originalTitle: null,
                  overview: "Synopsis fictif",
                  genres: null,
                  runtime: null,
                  rating: { provider: "tmdb", tenths: 82, votes: 50 },
                  reportedStatus: "released",
                  collection: { tmdbId: 321, title: "Saga fictive" },
                  excluded: null,
                  reportedNativeId: null,
                  registration: "not-checked",
                },
              ],
              matching: 1,
              conflicting: 0,
              truncated: false,
              presence: "not-checked",
            },
          });
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        expect(writeCalls).toEqual([]);
        await page
          .getByRole("button", {
            name: "Vérifier l’autorisation d’ajout de films",
          })
          .click();
        await expect(
          page.getByText("Ajout de films non autorisé.", { exact: true }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Autoriser l’ajout de films" })
          .click();
        await expect(page.getByText(/Aucun ajout maintenant/u)).toBeVisible();
        expect(granted).toBe(false);
        await page
          .getByRole("button", {
            name: "Confirmer le changement d’autorisation",
          })
          .click();
        await expect.poll(() => granted).toBe(true);
        // The successful grant refreshes the source rows. Wait for the old
        // confirmation panel to disappear before opening a newly rendered panel.
        await expect(page.getByText(/Aucun ajout maintenant/u)).toBeHidden();
        expect(writeCalls.map((q) => q.action)).toEqual([
          "movie-addition-access-status",
          "movie-addition-access-prepare",
          "movie-addition-access-confirm",
        ]);
        const heading = page.getByText(
          "Rechercher de nouveaux films dans Radarr",
          {
            exact: true,
          },
        );
        await expect(heading).toBeVisible();
        await heading.click();
        const type = page.getByRole("combobox", {
            name: "Type de recherche",
            exact: true,
          }),
          term = page.getByRole("textbox", {
            name: "Titre ou identifiant fournisseur",
            exact: true,
          }),
          button = page.getByRole("button", {
            name: "Lancer la recherche de métadonnées",
          });
        await type.selectOption("tmdb");
        await term.fill("420");
        expect(calls).toEqual([]);
        await button.click();
        await expect(
          page.getByText("Film nouveau fictif (2025) · TMDB 420", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByText(/Note signalée : 8,2\/10 · TMDB · 50 votes/u),
        ).toBeVisible();
        await expect(
          page.getByText(/Collection signalée : Saga fictive \(TMDB 321\)/u),
        ).toBeVisible();
        expect(calls).toEqual([
          {
            action: "review",
            draftId: id,
            review: "radarr-lookup",
            query: { source: id, query: { mode: "tmdb", id: 420 } },
          },
        ]);
        await page
          .getByRole("button", { name: "Préparer l’ajout de ce film" })
          .click();
        const prepareId = page.getByRole("textbox", {
          name: "Identifiant TMDB du film",
        });
        await expect(prepareId).toHaveValue("420");
        expect(calls).toHaveLength(1);
        await page
          .getByRole("button", { name: "Vérifier le film et les réglages" })
          .click();
        await expect(
          page.getByText(
            "Aucune inscription observée pour cet identifiant. Choisis les réglages.",
            { exact: true },
          ),
        ).toBeVisible();
        expect(calls[1]).toEqual({
          action: "review",
          draftId: id,
          review: "radarr-prepare-addition",
          query: { source: id, tmdbId: 420 },
        });
        const preview = page.getByRole("button", {
          name: "Prévisualiser les réglages choisis",
        });
        await expect(preview).toBeDisabled();
        await page
          .getByRole("combobox", { name: "Profil de qualité", exact: true })
          .selectOption("2");
        await page
          .getByRole("combobox", { name: "Dossier racine", exact: true })
          .selectOption("3");
        await page
          .getByRole("combobox", {
            name: "Disponibilité minimale",
            exact: true,
          })
          .selectOption("announced");
        await page
          .getByRole("combobox", { name: "Mode d’ajout", exact: true })
          .selectOption("unmonitored");
        expect(calls).toHaveLength(2);
        await preview.click();
        await expect(
          page.getByText(/Prévisualisation seulement — aucun ajout/u),
        ).toBeVisible();
        expect(calls[2]).toEqual({
          action: "review",
          draftId: id,
          review: "radarr-prepare-addition",
          query: {
            source: id,
            tmdbId: 420,
            selection: {
              profileId: 2,
              folderId: 3,
              tagIds: [],
              minimumAvailability: "announced",
              mode: "unmonitored",
            },
          },
        });
        const request = page.getByRole("button", {
          name: "Demander une confirmation d’ajout",
        });
        const confirmMovie = page.getByRole("button", {
          name: "Confirmer l’ajout dans Radarr",
        });
        expect(writeCalls).toHaveLength(3);
        await expect(confirmMovie).toBeHidden();
        await request.click();
        await expect(confirmMovie).toBeVisible();
        expect(submitted).toBe(false);
        expect(writeCalls[3]).toEqual({
          action: "movie-addition-prepare",
          draftId: id,
          query: calls[2].query,
        });
        await page.getByRole("button", { name: "Annuler cette revue" }).click();
        await expect(confirmMovie).toBeHidden();
        expect(submitted).toBe(false);
        await request.click();
        await expect(confirmMovie).toBeVisible();
        await confirmMovie.click();
        await expect(
          page.getByText(
            reconcileUnknown
              ? /Résultat non confirmé : ne pas relancer l’ajout/u
              : /Film inscrit dans Radarr, ID natif 81/u,
          ),
        ).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Identifiant du reçu d’ajout" }),
        ).toHaveValue(movieProof);
        expect(submitted).toBe(true);
        expect(
          writeCalls.filter((q) => q.action === "movie-addition-confirm"),
        ).toEqual([
          {
            action: "movie-addition-confirm",
            draftId: id,
            query: { source: id, proof: movieProof },
          },
        ]);
        await page
          .getByRole("button", { name: "Relire le reçu d’ajout" })
          .click();
        await expect
          .poll(() => writeCalls.at(-1)?.action)
          .toBe("movie-addition-receipt");
        await expect(confirmMovie).toBeHidden();
        const reconcileButton = page.getByRole("button", {
          name: "Vérifier l’inscription Radarr sans réessayer l’ajout",
        });
        if (reconcileUnknown) {
          await expect(reconcileButton).toBeVisible();
          expect(reconciliationAttempts).toBe(0);
          await reconcileButton.click();
          await expect(
            page.getByText(
              /Inscription non vérifiée ; le résultat reste incertain/u,
            ),
          ).toBeVisible();
          await expect(reconcileButton).toBeVisible();
          await reconcileButton.click();
          await expect(
            page.getByText(
              /Inscription observée après incertitude, causalité non établie/u,
            ),
          ).toBeVisible();
          await expect(reconcileButton).toBeHidden();
          expect(reconciliationAttempts).toBe(2);
          expect(
            writeCalls.filter((q) => q.action === "movie-addition-confirm"),
          ).toHaveLength(1);
          expect(
            writeCalls.filter((q) => q.action === "movie-addition-reconcile"),
          ).toEqual(
            Array(2).fill({
              action: "movie-addition-reconcile",
              draftId: id,
              query: { source: id, operationId: movieProof },
            }),
          );
        } else await expect(reconcileButton).toBeHidden();
        await term.fill("421");
        await expect(
          page
            .getByRole("list", { name: "Résultats de recherche Radarr" })
            .getByText("Film nouveau fictif (2025) · TMDB 420", {
              exact: true,
            }),
        ).toBeHidden();
        expect(calls).toHaveLength(3);
        denied = true;
        await button.click();
        await expect(
          page.getByText(
            /Lecture active indisponible ou autorisation retirée/u,
          ),
        ).toBeVisible();
        await expect(button).toBeDisabled();
        expect(calls).toHaveLength(4);
        await expect(preview).toBeHidden();
      } finally {
        reader.close();
        child.kill();
        await once(child, "close");
      }
    },
  );

test("active Sonarr metadata lookup is explicit and shows exact series and known seasons", async ({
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
    const id = "arr-00000000-0000-0000-0000-000000000001",
      calls = [];
    let revoked = false;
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
      if (q.action !== "list") return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          state: "listed",
          items: [
            {
              id,
              kind: "sonarr",
              name: "Sonarr fictif",
              state: "active-read-only",
              version: "4.0.20.3014",
            },
          ],
          truncated: false,
        },
      });
    });
    await page.route("**/api/v1/local/active-arr-review", (route) => {
      const q = route.request().postDataJSON();
      calls.push(q);
      if (revoked) return route.fulfill({ status: 404 });
      if (q.review === "sonarr-prepare-addition") {
        const refs = {
            profiles: [{ id: 2, label: "HD" }],
            folders: [{ id: 3, label: "series" }],
            tags: [{ id: 4, label: "family" }],
          },
          selection = q.query.selection;
        return route.fulfill({
          json: {
            state: selection ? "prepared" : "choose-settings",
            source: id,
            tvdbId: 420,
            series: {
              tvdbId: 420,
              title: "Série nouvelle",
              year: 2025,
              seriesType: "anime",
              seasons: [0, 1, 2],
            },
            references: refs,
            registration: "not-observed",
            authorization: "not-granted",
            observedAtMs: Date.now(),
            ...(selection
              ? {
                  settings: {
                    profile: refs.profiles[0],
                    folder: refs.folders[0],
                    tags: [],
                    seriesType: "anime",
                    seasonFolder: true,
                    mode: "monitor-only",
                    plan: {
                      selectedSeasons: [1, 2],
                      seasonFlags: [
                        { seasonNumber: 0, monitored: false },
                        { seasonNumber: 1, monitored: true },
                        { seasonNumber: 2, monitored: true },
                      ],
                      monitorNewItems: "none",
                      nativeMonitor: "skip",
                      monitored: true,
                      searchForMissingEpisodes: false,
                      searchForCutoffUnmetEpisodes: false,
                    },
                    authorization: "not-granted",
                  },
                }
              : {}),
          },
        });
      }
      if (q.review !== "sonarr-lookup") return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          state: "observed",
          source: id,
          observedAtMs: Date.now(),
          lookupVersion: "4.0.20.3014",
          candidates: [
            {
              tvdbId: 420,
              title: "Série nouvelle",
              year: 2025,
              imdbId: "tt0000420",
              originalTitle: null,
              overview: "Synopsis fictif",
              genres: null,
              runtime: null,
              rating: { provider: "sonarr-reported", tenths: 73, votes: 12 },
              seriesType: "anime",
              status: "continuing",
              seasons: [0, 1, 2],
              nextAiring: "2027-01-02T18:00:00Z",
              reportedNativeId: null,
              registration: "not-checked",
            },
          ],
          matching: 1,
          conflicting: 0,
          truncated: false,
          presence: "not-checked",
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByText("Rechercher de nouvelles séries dans Sonarr", { exact: true })
      .click();
    const mode = page.getByRole("combobox", {
        name: "Type de recherche",
        exact: true,
      }),
      term = page.getByRole("textbox", {
        name: "Titre ou identifiant fournisseur",
      }),
      search = page.getByRole("button", {
        name: "Lancer la recherche de métadonnées",
      });
    await mode.selectOption("tvdb");
    await term.fill("420");
    expect(calls).toEqual([]);
    await search.click();
    await expect(
      page.getByText("Série nouvelle (2025) · TVDB 420", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Saisons connues : S00, S01, S02", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Résultats de recherche Sonarr" }),
    ).toContainText("Prochaine diffusion signalée : 2027-01-02T18:00:00Z");
    await expect(
      page.getByText(
        /Note signalée : 7,3\/10 · Sonarr \(source signalée\) · 12 votes/u,
      ),
    ).toBeVisible();
    expect(calls).toEqual([
      {
        action: "review",
        draftId: id,
        review: "sonarr-lookup",
        query: { source: id, query: { mode: "tvdb", id: 420 } },
      },
    ]);
    await page
      .getByRole("button", { name: "Préparer l’ajout de cette série" })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Identifiant TVDB de la série" }),
    ).toHaveValue("420");
    expect(calls).toHaveLength(1);
    await page
      .getByRole("button", { name: "Vérifier la série et les réglages" })
      .click();
    await expect(
      page.getByText(
        "Aucune inscription observée. Choisis les réglages et saisons.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(calls[1]).toEqual({
      action: "review",
      draftId: id,
      review: "sonarr-prepare-addition",
      query: { source: id, tvdbId: 420 },
    });
    const preview = page.getByRole("button", {
      name: "Prévisualiser la sélection des saisons",
    });
    await expect(preview).toBeDisabled();
    await page
      .getByRole("combobox", { name: "Profil de qualité", exact: true })
      .selectOption("2");
    await page
      .getByRole("combobox", { name: "Dossier racine", exact: true })
      .selectOption("3");
    await page
      .getByRole("combobox", { name: "Mode d’ajout", exact: true })
      .selectOption("monitor-only");
    await page
      .getByRole("combobox", { name: "Saisons à suivre", exact: true })
      .selectOption("last-n");
    await page
      .getByRole("combobox", {
        name: "Nombre de dernières saisons",
        exact: true,
      })
      .selectOption("2");
    await page
      .getByRole("checkbox", { name: "Surveiller les nouvelles saisons" })
      .uncheck();
    expect(calls).toHaveLength(2);
    await preview.click();
    await expect(
      page.getByText(
        /Prévisualisation seulement — aucun ajout. Saisons sélectionnées : S01, S02/u,
      ),
    ).toBeVisible();
    expect(calls[2]).toEqual({
      action: "review",
      draftId: id,
      review: "sonarr-prepare-addition",
      query: {
        source: id,
        tvdbId: 420,
        selection: {
          profileId: 2,
          folderId: 3,
          tagIds: [],
          seriesType: "anime",
          seasonFolder: true,
          mode: "monitor-only",
          seasonSelection: { kind: "last-n", count: 2 },
          includeSpecials: false,
          futureSeasons: false,
        },
      },
    });
    await term.fill("421");
    await expect(
      page
        .getByRole("list", { name: "Résultats de recherche Sonarr" })
        .getByText("Série nouvelle (2025) · TVDB 420", { exact: true }),
    ).toBeHidden();
    expect(calls).toHaveLength(3);
    revoked = true;
    await search.click();
    await expect(
      page.getByText(/Lecture active indisponible ou autorisation retirée/u),
    ).toBeVisible();
    await expect(search).toBeDisabled();
    expect(calls).toHaveLength(4);
  } finally {
    reader.close();
    child.kill();
    await once(child, "close");
  }
});

for (const uncertain of [false, true])
  test(
    "active Sonarr unmonitored addition requires its own access and one confirmation (" +
      (uncertain ? "uncertain receipt" : "accepted receipt") +
      ")",
    async ({ page }) => {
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
        const id = "arr-00000000-0000-0000-0000-000000000001",
          accessProof = "11111111-2222-4333-8444-555555555555",
          reviewProof = "66666666-7777-4888-8999-aaaaaaaaaaaa",
          refs = {
            profiles: [{ id: 2, label: "HD" }],
            folders: [{ id: 3, label: "series" }],
            tags: [{ id: 4, label: "family" }],
          },
          settings = {
            profile: refs.profiles[0],
            folder: refs.folders[0],
            tags: [],
            seriesType: "anime",
            seasonFolder: true,
            mode: "unmonitored",
            monitored: false,
            seasons: [0, 1, 2].map((seasonNumber) => ({
              seasonNumber,
              monitored: false,
            })),
            futureSeasons: false,
            searchRequested: false,
          },
          calls = [];
        let granted = false,
          submitted = false,
          observed = false;
        const receipt = () => ({
          operationId: reviewProof,
          source: id,
          tvdbId: 420,
          state: uncertain
            ? observed
              ? "registration-observed"
              : "outcome-unknown"
            : "accepted",
          reason: uncertain
            ? observed
              ? "registration-observed"
              : "transport-unknown"
            : "native-accepted",
          nativeSeriesId: uncertain && !observed ? null : 81,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          monitoring: uncertain
            ? "not-verified"
            : "series-reported-unmonitored",
          episodes: "not-verified",
          searchRequested: false,
          download: "not-verified",
        });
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
          if (q.action === "list")
            return route.fulfill({
              json: {
                state: "listed",
                items: [
                  {
                    id,
                    kind: "sonarr",
                    name: "Sonarr fictif",
                    state: "active-read-only",
                    version: "4.0.20.3014",
                    ...(granted ? { seriesAdditionEnabled: true } : {}),
                  },
                ],
                truncated: false,
              },
            });
          calls.push(q);
          if (q.action === "series-addition-access-status")
            return route.fulfill({
              json: {
                state: "series-addition-access-status",
                enabled: granted,
                writeHeld: false,
                nativeQualified: true,
              },
            });
          if (
            q.action === "series-addition-access-prepare" &&
            q.enable === true &&
            !granted
          )
            return route.fulfill({
              json: {
                state: "series-addition-access-preview",
                enable: true,
                proof: accessProof,
                expiresInMs: 120000,
                effect: "allow-explicit-unmonitored-series-addition-only",
              },
            });
          if (
            q.action === "series-addition-access-confirm" &&
            q.proof === accessProof &&
            q.enable === true
          ) {
            granted = true;
            return route.fulfill({
              json: { state: "series-addition-access-changed", enabled: true },
            });
          }
          if (q.action === "series-addition-prepare" && granted && !submitted)
            return route.fulfill({
              json: {
                state: "series-addition-review",
                source: id,
                tvdbId: 420,
                proof: reviewProof,
                expiresInMs: 120000,
                series: { title: "Série nouvelle", year: 2025 },
                settings,
                authorization: "confirmation-required",
              },
            });
          if (
            q.action === "series-addition-confirm" &&
            q.query.proof === reviewProof &&
            granted &&
            !submitted
          ) {
            submitted = true;
            if (uncertain) return route.abort("connectionreset");
            return route.fulfill({
              json: {
                state: "journal-result",
                result: { state: "recorded", receipt: receipt() },
              },
            });
          }
          if (
            q.action === "series-addition-receipt" &&
            submitted &&
            q.query.operationId === reviewProof
          )
            return route.fulfill({
              json: { state: "series-addition-receipt", receipt: receipt() },
            });
          if (
            q.action === "series-addition-reconcile" &&
            uncertain &&
            submitted &&
            q.query.operationId === reviewProof
          ) {
            observed = true;
            return route.fulfill({
              json: { state: "series-addition-receipt", receipt: receipt() },
            });
          }
          return route.fulfill({ status: 404 });
        });
        await page.route("**/api/v1/local/active-arr-review", (route) => {
          const q = route.request().postDataJSON(),
            sel = q.query?.selection;
          if (q.review !== "sonarr-prepare-addition")
            return route.fulfill({ status: 404 });
          const isDormant = sel?.mode === "unmonitored";
          return route.fulfill({
            json: {
              state: submitted
                ? "existing"
                : sel
                  ? "prepared"
                  : "choose-settings",
              source: id,
              tvdbId: 420,
              series: submitted
                ? { tvdbId: 420, title: "Série nouvelle", nativeId: 81 }
                : {
                    tvdbId: 420,
                    title: "Série nouvelle",
                    year: 2025,
                    seriesType: "anime",
                    seasons: [0, 1, 2],
                  },
              references: refs,
              registration: "not-observed",
              authorization: "not-granted",
              observedAtMs: Date.now(),
              ...(sel
                ? {
                    settings: {
                      profile: refs.profiles[0],
                      folder: refs.folders[0],
                      tags: [],
                      seriesType: "anime",
                      seasonFolder: true,
                      mode: sel.mode,
                      plan: {
                        selectedSeasons: isDormant ? [] : [1, 2],
                        seasonFlags: [0, 1, 2].map((seasonNumber) => ({
                          seasonNumber,
                          monitored: !isDormant && seasonNumber > 0,
                        })),
                        monitorNewItems: "none",
                        nativeMonitor: isDormant ? "none" : "skip",
                        monitored: !isDormant,
                        searchForMissingEpisodes: false,
                        searchForCutoffUnmetEpisodes: false,
                      },
                      authorization: "not-granted",
                    },
                  }
                : {}),
            },
          });
        });
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        await page
          .getByRole("button", {
            name: "Vérifier l’autorisation d’ajout de séries",
          })
          .click();
        await page
          .getByRole("button", {
            name: "Autoriser l’ajout de séries",
            exact: true,
          })
          .click();
        await expect(
          page.getByText(
            /Autoriser uniquement les inscriptions explicitement confirmées de séries non surveillées/u,
          ),
        ).toBeVisible();
        await page
          .getByRole("button", {
            name: "Confirmer le changement d’autorisation",
          })
          .click();
        await expect(
          page.getByRole("button", {
            name: "Vérifier l’autorisation d’ajout de séries",
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: "Autoriser l’ajout de séries",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", {
            name: "Vérifier l’autorisation d’ajout de séries",
          }),
        ).toBeVisible();
        expect(calls.map((q) => q.action)).toEqual([
          "series-addition-access-status",
          "series-addition-access-prepare",
          "series-addition-access-confirm",
        ]);
        await page
          .getByText("Préparer l’ajout d’une série", { exact: true })
          .click();
        const idField = page.getByRole("textbox", {
          name: "Identifiant TVDB de la série",
        });
        await idField.fill("420");
        await page
          .getByRole("button", { name: "Vérifier la série et les réglages" })
          .click();
        await page
          .getByRole("combobox", { name: "Profil de qualité", exact: true })
          .selectOption("2");
        await page
          .getByRole("combobox", { name: "Dossier racine", exact: true })
          .selectOption("3");
        const mode = page.getByRole("combobox", {
            name: "Mode d’ajout",
            exact: true,
          }),
          seasons = page.getByRole("combobox", {
            name: "Saisons à suivre",
            exact: true,
          }),
          preview = page.getByRole("button", {
            name: "Prévisualiser la sélection des saisons",
          }),
          review = page.getByRole("button", {
            name: "Demander une confirmation d’ajout de série",
          }),
          confirmation = page.getByRole("button", {
            name: "Confirmer l’ajout dans Sonarr",
          });
        await mode.selectOption("monitor-only");
        await seasons.selectOption("all");
        await page
          .getByRole("checkbox", { name: "Surveiller les nouvelles saisons" })
          .uncheck();
        await preview.click();
        await expect(
          page.getByText(
            /Prévisualisation seulement — aucun ajout. Saisons sélectionnées : S01, S02/u,
          ),
        ).toBeVisible();
        await expect(review).toBeHidden();
        await mode.selectOption("unmonitored");
        await seasons.selectOption("none");
        await preview.click();
        await expect(review).toBeEnabled();
        await review.click();
        await expect(
          page.getByText(/Toutes les saisons non surveillées/u),
        ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "series-addition-confirm"),
        ).toHaveLength(0);
        await page
          .getByRole("checkbox", { name: "Dossiers par saison" })
          .uncheck();
        await expect(confirmation).toBeHidden();
        await page
          .getByRole("checkbox", { name: "Dossiers par saison" })
          .check();
        await preview.click();
        await review.click();
        await confirmation.click();
        await expect(
          page.getByRole("textbox", {
            name: "Identifiant du reçu d’ajout de série",
          }),
        ).toHaveValue(reviewProof);
        if (uncertain) {
          await expect(
            page.getByText(/Réponse inconnue. Relis le reçu/u),
          ).toBeVisible();
          await page
            .getByRole("button", { name: "Relire le reçu d’ajout de série" })
            .click();
          await expect(
            page.getByText(/Résultat non confirmé : ne pas relancer l’ajout/u),
          ).toBeVisible();
          await page
            .getByRole("button", {
              name: "Vérifier l’inscription Sonarr sans réessayer l’ajout",
            })
            .click();
          await expect(
            page.getByText(
              /Inscription observée après incertitude, causalité non établie/u,
            ),
          ).toBeVisible();
        } else
          await expect(
            page.getByText(
              /Série inscrite dans Sonarr, non surveillée selon le reçu/u,
            ),
          ).toBeVisible();
        expect(
          calls.filter((q) => q.action === "series-addition-confirm"),
        ).toHaveLength(1);
        expect(
          calls.filter((q) => q.action === "series-addition-prepare"),
        ).toHaveLength(2);
        expect(
          calls.filter((q) => q.action === "series-addition-reconcile"),
        ).toHaveLength(uncertain ? 1 : 0);
        await expect(review).toBeHidden();
        await expect(confirmation).toBeHidden();
      } finally {
        reader.close();
        child.kill();
        await once(child, "close");
      }
    },
  );

test("two-source diagnostics separates partial evidence from unavailable and rejects stale selection", async ({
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
    const a = "arr-00000000-0000-0000-0000-000000000001",
      b = "arr-00000000-0000-0000-0000-000000000002",
      c = "arr-00000000-0000-0000-0000-000000000003",
      calls = [];
    const overviewCalls = [],
      versionCalls = [],
      searchCalls = [];
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch(),
        body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, activeConnectionsAvailable: true, items: [] },
      });
    });
    await page.route(
      "**/api/v1/local/active-arr-connections",
      async (route) => {
        const q = route.request().postDataJSON();
        if (q.action === "list")
          return route.fulfill({
            json: {
              state: "listed",
              items: [
                {
                  id: a,
                  kind: "sonarr",
                  name: "Sonarr fictif",
                  state: "active-read-only",
                  version: "4.0.20.3014",
                },
                {
                  id: b,
                  kind: "radarr",
                  name: "Radarr fictif",
                  state: "active-read-only",
                  version: "7.0.3.1",
                },
                {
                  id: c,
                  kind: "sonarr",
                  name: "Autre Sonarr fictif",
                  state: "active-read-only",
                  version: "4.0.20.3014",
                },
              ],
              truncated: false,
            },
          });
        if (q.action === "library-search") {
          searchCalls.push(q.query);
          if (q.query.sources.length === 1 && q.query.sources[0] === b) {
            expect(q.query.filters).toEqual({
              fileQualityId: 5,
              customFormatId: 17,
              minCustomFormatScore: -5,
              maxCustomFormatScore: 0,
            });
            const observedAt = "2026-12-28T15:00:00Z";
            return route.fulfill({
              json: {
                state: "library-search",
                result: {
                  basis: "fresh-authorized-source-copy-search",
                  observedAt,
                  sources: [
                    {
                      source: b,
                      state: "observed",
                      kind: "film",
                      observedAt,
                      scanned: 1,
                      matched: 1,
                      excluded: 0,
                      unknownFilter: 0,
                      otherKind: 0,
                    },
                  ],
                  partial: false,
                  kind: "all",
                  filters: q.query.filters,
                  sort: "title",
                  sortDirection: "asc",
                  pageSize: 20,
                  offset: 0,
                  total: 1,
                  nextCursor: null,
                  continuationUnavailable: false,
                  responseLimited: false,
                  physicalFileEvidence: "not-checked",
                  rows: [
                    {
                      source: b,
                      kind: "film",
                      nativeId: 12,
                      canonicalId: 111,
                      title: "Film qualité fictif",
                      year: 2026,
                      runtimeMinutes: 100,
                      director: null,
                      cast: null,
                      tagIds: null,
                      qualityProfileId: 1,
                      configuredCutoffId: null,
                      fileMetadata: null,
                      fileQualityMetadata: {
                        qualityId: 5,
                        customFormatIds: [17, 22],
                        customFormatScore: -5,
                      },
                      monitored: true,
                      fileState: "reported",
                      resolution: 1080,
                      declaredBytes: 100,
                      declaredEpisodeFiles: null,
                      addedAt: observedAt,
                      genres: [],
                      rating: null,
                      seriesStatus: null,
                    },
                  ],
                },
              },
            });
          }
          const requestedStructure =
            q.query.filters.seasonNumber === undefined
              ? {}
              : {
                  seasonNumber: 0,
                  declaredSeriesCoverage: "below",
                };
          expect(q.query.sources).toEqual([a, b]);
          expect(q.query.filters).toEqual({
            title: "Série",
            yearFrom: 2020,
            minRuntimeMinutes: 30,
            genres: ["drama"],
            ...requestedStructure,
          });
          const observedAt = "2026-12-28T15:00:00Z";
          return route.fulfill({
            json: {
              state: "library-search",
              ...(q.exportFormat === "csv"
                ? {
                    exported: {
                      format: "csv",
                      fileName: "arrpilot-library-search.csv",
                      mimeType: "text/csv;charset=utf-8",
                      basis: "fresh-authorized-source-copy-search",
                      observedAt,
                      partial: true,
                      offset: 0,
                      total: 1,
                      rowCount: 1,
                      nextCursor: null,
                      physicalFileEvidence: "not-checked",
                      csv: '"record_type","title"\r\n"summary",""\r\n"copy","Série fictive"\r\n',
                    },
                  }
                : {}),
              result: {
                basis: "fresh-authorized-source-copy-search",
                observedAt,
                sources: [
                  {
                    source: a,
                    state: "observed",
                    kind: "series",
                    observedAt,
                    scanned: 2,
                    matched: 1,
                    excluded: 0,
                    unknownFilter: 1,
                    otherKind: 0,
                  },
                  { source: b, state: "unavailable" },
                ],
                partial: true,
                kind: "all",
                filters: {
                  title: "Série",
                  yearFrom: 2020,
                  minRuntimeMinutes: 30,
                  genres: ["drama"],
                  ...requestedStructure,
                },
                sort: "title",
                sortDirection: "asc",
                pageSize: 20,
                offset: 0,
                total: 1,
                nextCursor: null,
                continuationUnavailable: false,
                responseLimited: false,
                physicalFileEvidence: "not-checked",
                rows: [
                  {
                    source: a,
                    kind: "series",
                    nativeId: 71,
                    canonicalId: 123,
                    title: "Série fictive",
                    year: 2026,
                    runtimeMinutes: 42,
                    director: null,
                    cast: null,
                    tagIds: null,
                    qualityProfileId: null,
                    configuredCutoffId: null,
                    fileMetadata: null,
                    monitored: true,
                    fileState: "reported",
                    resolution: null,
                    declaredBytes: 100,
                    declaredEpisodeFiles: 3,
                    seriesStructure: {
                      declaredTotalEpisodes: 5,
                      seasonNumbers: [0, 1, 2],
                    },
                    declaredSeriesCoverage: "below",
                    addedAt: observedAt,
                    genres: ["drama"],
                    rating: null,
                    seriesStatus: null,
                  },
                ],
              },
            },
          });
        }
        if (q.action === "library-media-versions") {
          versionCalls.push(q);
          expect(q).toEqual({
            action: "library-media-versions",
            sources: [a, b],
            kind: "series",
            canonicalId: 123,
            page: 1,
          });
          const observedAt = "2026-12-28T15:00:00Z";
          return route.fulfill({
            json: {
              state: "library-media-versions",
              result: {
                basis: "exact-external-identity-observed-source-copies",
                kind: "series",
                canonicalId: 123,
                observedAt,
                sources: [
                  {
                    source: a,
                    state: "observed",
                    kind: "sonarr",
                    observedAt,
                    observedCopies: 2,
                    unknownIdentityCopies: 1,
                    matchingCopies: 1,
                  },
                  { source: b, state: "unavailable" },
                ],
                partial: true,
                page: 1,
                total: 1,
                nextPage: null,
                physicalFileEvidence: "not-checked",
                physicalStorageTotal: null,
                rows: [
                  {
                    source: a,
                    nativeId: 71,
                    title: "Série fictive",
                    year: 2026,
                    monitored: true,
                    fileState: "reported",
                    resolution: null,
                    declaredBytes: 100,
                    declaredEpisodeFiles: 3,
                    addedAt: observedAt,
                  },
                ],
              },
            },
          });
        }
        if (q.action === "library-overview") {
          overviewCalls.push(q);
          const observedAt = "2026-12-28T15:00:00Z";
          if (q.sources[0] !== a) return route.fulfill({ status: 404 });
          const sources = [
            {
              source: a,
              state: "observed",
              kind: "sonarr",
              observedAt,
              copies: 2,
              unknownIdentityCopies: 1,
              statistics: {
                source: a,
                kind: "sonarr",
                observedAt,
                titles: 2,
                files: { reported: 1, none: 0, unknown: 1 },
                monitoring: { monitored: 2, unmonitored: 0 },
                seriesStorage: {
                  basis: "source-declared-not-physical-or-deduplicated",
                  declaredBytes: "100",
                },
              },
            },
            ...(q.sources.length === 2
              ? [{ source: b, state: "unavailable" }]
              : []),
          ];
          const groups = q.duplicatesOnly
            ? []
            : [
                {
                  kind: "series",
                  canonicalId: 123,
                  sourceCount: 1,
                  copyCount: 1,
                  copies: [
                    {
                      source: a,
                      copyCount: 1,
                      titleVariants: ["Série fictive"],
                      otherTitleVariants: 0,
                      files: { reported: 1, none: 0, unknown: 0 },
                      monitoring: { monitored: 1, unmonitored: 0 },
                      resolutions: [],
                    },
                  ],
                },
              ];
          return route.fulfill({
            json: {
              state: "library-overview",
              result: {
                basis:
                  "selected-source-catalogues-known-external-identities-only",
                observedAt,
                sources,
                partial: q.sources.length === 2,
                observedSources: 1,
                observedCopies: 2,
                knownIdentityCopies: 1,
                unknownIdentityCopies: 1,
                knownDistinctWorks: 1,
                multiSourceDuplicateWorks: 0,
                multiSourceDuplicateCopies: 0,
                physicalStorageTotal: null,
                page: q.page,
                filterKind: q.filterKind,
                duplicatesOnly: q.duplicatesOnly,
                total: groups.length,
                nextPage: null,
                rows: groups,
              },
            },
          });
        }
        if (q.action !== "source-diagnostics-group")
          return route.fulfill({ status: 404 });
        calls.push(q);
        const now = Date.now();
        return route.fulfill({
          json: {
            state: "source-diagnostics-group",
            result: {
              observedAtMs: now,
              basis:
                q.sources.length === 2
                  ? "two-selected-sources-same-stored-snapshot"
                  : "selected-sources-same-stored-snapshot",
              sources: [
                {
                  source: a,
                  state: "observed",
                  highestSeverity: "warning",
                  result: {
                    source: a,
                    observedAtMs: now,
                    evidenceState: "partial",
                    findings: [],
                  },
                },
                { source: b, state: "unavailable" },
                ...(q.sources.length === 3
                  ? [{ source: c, state: "unavailable" }]
                  : []),
              ],
              observedSources: 1,
              partialSources: 1,
              unavailableSources: q.sources.length - 1,
            },
          },
        });
      },
    );
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const read = page.getByRole("button", { name: "Comparer les diagnostics" });
    await expect(read).toBeVisible();
    expect(calls).toEqual([]);
    await read.click();
    await expect(
      page.getByText(
        /Sonarr fictif · Avertissement · 0 constats · Preuves partielles/u,
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/Radarr fictif · Indisponible ou autorisation retirée/u),
    ).toBeVisible();
    expect(calls).toEqual([
      { action: "source-diagnostics-group", sources: [a, b] },
    ]);
    const overview = page.getByRole("region", { name: "Médiathèque unifiée" });
    await overview
      .getByLabel("Deuxième source de bibliothèque (facultative)")
      .selectOption(b);
    await overview.getByRole("button", { name: "Lire la médiathèque" }).click();
    await expect(overview.getByRole("status")).toContainText(
      "Résultat partiel · 1/2 sources observées · 1 œuvres identifiées distinctes",
    );
    await expect(
      overview.getByText("Radarr fictif · Indisponible (aucun décompte)"),
    ).toBeVisible();
    await expect(
      overview.getByText("TVDB 123 · 1 exemplaires · 1 sources"),
    ).toBeVisible();
    await overview
      .getByRole("button", { name: "Comparer les exemplaires TVDB 123" })
      .click();
    const comparison = overview.getByRole("region", {
      name: "Comparaison des exemplaires",
    });
    await expect(comparison.getByRole("status")).toContainText(
      "Fichiers non vérifiés, aucun total physique",
    );
    await expect(
      comparison.getByText("Radarr fictif · Indisponible", { exact: true }),
    ).toBeVisible();
    await expect(
      comparison.getByText(
        /Série fictive.*ID local 71.*Octets déclarés 100.*Fichiers épisodes déclarés 3/u,
      ),
    ).toBeVisible();
    expect(versionCalls).toHaveLength(1);
    const exported = page.waitForEvent("download");
    await overview
      .getByRole("button", { name: "Exporter la page JSON" })
      .click();
    expect((await exported).suggestedFilename()).toBe(
      "arrpilot-library-page-1.json",
    );
    await expect(comparison).toBeHidden();
    await overview
      .getByText("Recherche avancée dans la bibliothèque", { exact: true })
      .click();
    await overview.getByLabel("Titre recherché", { exact: true }).fill("Série");
    await overview.getByLabel("Année min.", { exact: true }).fill("2020");
    await overview
      .getByLabel("Durée déclarée min. (min)", { exact: true })
      .fill("30");
    await overview
      .getByRole("combobox", { name: "Genre", exact: true })
      .selectOption("drama");
    await overview
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(
      overview.getByText("Résultat partiel · 1 exemplaires correspondants", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      overview.getByText(
        "Sonarr fictif · 1 correspondances · 1 filtres indéterminés",
        { exact: true },
      ),
    ).toBeVisible();
    const searchExport = page.waitForEvent("download");
    await overview
      .getByRole("button", { name: "Exporter les résultats JSON" })
      .click();
    expect((await searchExport).suggestedFilename()).toBe(
      "arrpilot-library-search.json",
    );
    expect(searchCalls).toHaveLength(2);
    const csvDownload = page.waitForEvent("download");
    await overview
      .getByRole("button", { name: "Exporter les résultats CSV" })
      .click();
    const csv = await csvDownload;
    expect(csv.suggestedFilename()).toBe("arrpilot-library-search.csv");
    expect(await readFile(await csv.path(), "utf8")).toContain(
      '"copy","Série fictive"',
    );
    expect(searchCalls).toHaveLength(3);
    await overview
      .getByLabel("Saison déclarée (numéro)", { exact: true })
      .fill("0");
    await overview
      .getByRole("combobox", {
        name: "Couverture de série déclarée",
        exact: true,
      })
      .selectOption("below");
    await overview
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(
      overview.getByText("Fichiers/épisodes déclarés : 3/5", { exact: false }),
    ).toBeVisible();
    expect(searchCalls).toHaveLength(4);
    const formatField = overview.getByLabel(
      "ID format personnalisé (une source)",
      { exact: true },
    );
    await formatField.fill("17");
    await overview
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(
      overview.getByText("Recherche indisponible ou curseur expiré.", {
        exact: true,
      }),
    ).toBeVisible();
    expect(searchCalls).toHaveLength(4); // no cross-source ID comparison
    await overview
      .getByLabel("Deuxième source de bibliothèque (facultative)")
      .selectOption("");
    await overview
      .getByLabel("Première source de bibliothèque")
      .selectOption(b);
    await overview.getByLabel("Titre recherché", { exact: true }).fill("");
    await overview.getByLabel("Année min.", { exact: true }).fill("");
    await overview
      .getByLabel("Durée déclarée min. (min)", { exact: true })
      .fill("");
    await overview
      .getByRole("combobox", { name: "Genre", exact: true })
      .selectOption("");
    await overview
      .getByLabel("Saison déclarée (numéro)", { exact: true })
      .fill("");
    await overview
      .getByRole("combobox", {
        name: "Couverture de série déclarée",
        exact: true,
      })
      .selectOption("");
    await overview
      .getByLabel("ID qualité fichier déclarée (une source)", { exact: true })
      .fill("5");
    await overview
      .getByLabel("Score de formats min. (une source)", { exact: true })
      .fill("-5");
    await overview
      .getByLabel("Score de formats max. (une source)", { exact: true })
      .fill("0");
    await overview
      .getByRole("button", { name: "Rechercher", exact: true })
      .click();
    await expect(
      overview.getByText(
        /Film qualité fictif.*Qualité fichier locale : 5.*Formats locaux : 17, 22.*Score déclaré : -5/u,
      ),
    ).toBeVisible();
    expect(searchCalls).toHaveLength(5);
    await overview
      .getByLabel("Première source de bibliothèque")
      .selectOption(a);
    await overview
      .getByLabel("Deuxième source de bibliothèque (facultative)")
      .selectOption(b);
    await overview
      .getByText("Recherche avancée dans la bibliothèque", { exact: true })
      .click();

    await overview.getByLabel("Doublons entre sources seulement").check();
    await overview.getByRole("button", { name: "Lire la médiathèque" }).click();
    await expect(overview.getByRole("status")).toContainText(
      "0 résultats du filtre",
    );
    await overview
      .getByLabel("Deuxième source de bibliothèque (facultative)")
      .selectOption(a);
    await expect(
      overview.getByRole("button", { name: "Lire la médiathèque" }),
    ).toBeDisabled();
    await expect(overview.getByRole("status")).toHaveText("");
    expect(overviewCalls.map((q) => q.duplicatesOnly)).toEqual([
      false,
      false,
      true,
    ]);
    await page.getByLabel("Deuxième instance de diagnostic").selectOption(a);
    await expect(read).toBeDisabled();
    await expect(page.getByText(/Sonarr fictif · Avertissement/u)).toHaveCount(
      0,
    );
    await page.getByLabel("Première instance de diagnostic").selectOption(b);
    await read.click();
    await expect(
      page.getByText("Diagnostic groupé indisponible.", { exact: true }),
    ).toBeVisible();
    expect(calls[1].sources).toEqual([b, a]);
    await page.getByLabel("Première instance de diagnostic").selectOption(a);
    await page.getByLabel("Deuxième instance de diagnostic").selectOption(b);
    const third = page.getByLabel("Instance de diagnostic 3 (facultative)");
    await third.selectOption(a);
    await expect(read).toBeDisabled();
    await third.selectOption(c);
    await read.click();
    await expect(page.getByText(/1\/3 instances lues/u)).toBeVisible();
    await expect(
      page.getByText(
        /Autre Sonarr fictif · Indisponible ou autorisation retirée/u,
      ),
    ).toBeVisible();
    expect(calls[2].sources).toEqual([a, b, c]);
    await third.selectOption("");
    await expect(
      page.getByText(
        /Autre Sonarr fictif · Indisponible ou autorisation retirée/u,
      ),
    ).toHaveCount(0);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("personal dashboard layout previews, persists, resets and rejects stale versions without native requests", async ({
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
    const keys = [
      "library-overview",
      "source-diagnostics-group",
      "mcp-statistics",
      "source-health",
      "downloads",
      "library-statistics",
      "library-growth",
      "taste",
      "lists",
      "watch",
      "diagnostics",
      "reports",
      "incidents",
    ];
    const defaults = () => keys.map((key) => ({ key, visible: true }));
    let layout = { widgets: defaults(), version: 0, updatedAtMs: null },
      conflict = false;
    const calls = [];
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch(),
        body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, activeConnectionsAvailable: true, items: [] },
      });
    });
    await page.route(
      "**/api/v1/local/active-arr-connections",
      async (route) => {
        const q = route.request().postDataJSON();
        calls.push(q);
        if (q.action === "list")
          return route.fulfill({
            json: {
              state: "listed",
              items: [
                {
                  id,
                  kind: "sonarr",
                  name: "Sonarr fictif",
                  state: "active-read-only",
                  version: "4.0.20.3014",
                },
              ],
              truncated: false,
              dashboardLayout: layout,
            },
          });
        if (q.action === "dashboard-layout-read")
          return route.fulfill({
            json: {
              state: "dashboard-layout",
              result: { state: "visible", layout },
            },
          });
        if (
          q.action === "dashboard-layout-save" ||
          q.action === "dashboard-layout-reset"
        ) {
          if (conflict) {
            conflict = false;
            layout = {
              ...layout,
              version: layout.version + 1,
              updatedAtMs: 1800000000000,
            };
            return route.fulfill({
              json: {
                state: "dashboard-layout",
                result: { state: "conflict" },
              },
            });
          }
          expect(q.expectedVersion).toBe(layout.version);
          layout = {
            widgets:
              q.action === "dashboard-layout-reset" ? defaults() : q.widgets,
            version: layout.version + 1,
            updatedAtMs: 1800000000000,
          };
          return route.fulfill({
            json: {
              state: "dashboard-layout",
              result: { state: "saved", layout },
            },
          });
        }
        throw Error("Unexpected native or admin request " + q.action);
      },
    );
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const area = page.getByRole("region", {
      name: "Tableau de bord personnel",
    });
    await expect(area).toBeVisible();
    const widgetGroup = page.locator('[aria-label="Widgets de cette source"]');
    const listWidget = widgetGroup.locator(
      '[aria-label="Listes personnelles"]',
    );
    const watchWidget = widgetGroup.locator(
      '[aria-label="Visionnage déclaré"]',
    );
    const order = async () =>
      widgetGroup
        .locator(":scope > section")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
    await expect(listWidget).toBeVisible();
    const before = await order();
    expect(before.indexOf("Listes personnelles")).toBeLessThan(
      before.indexOf("Visionnage déclaré"),
    );
    await area.getByText("Personnaliser les widgets", { exact: true }).click();
    const save = area.getByRole("button", {
        name: "Enregistrer la disposition",
      }),
      reset = area.getByRole("button", {
        name: "Réinitialiser la disposition",
      });
    await expect(save).toBeDisabled();
    await area
      .getByRole("button", { name: "Monter Visionnage déclaré" })
      .press("Enter");
    await area.getByRole("checkbox", { name: "Listes personnelles" }).uncheck();
    await area.getByRole("checkbox", { name: "Statistiques MCP" }).uncheck();
    await expect(listWidget).toBeHidden();
    await expect(watchWidget).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Vérifier le verrou de commande" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Consulter l’état du système" }),
    ).toBeVisible();
    const after = await order();
    expect(after.indexOf("Visionnage déclaré")).toBeLessThan(
      after.indexOf("Listes personnelles"),
    );
    expect(calls.map((c) => c.action)).toEqual(["list"]);
    await save.click();
    await expect(area.getByRole("status").first()).toHaveText(
      "Disposition enregistrée.",
    );
    expect(layout.version).toBe(1);
    await page.reload();
    await expect(watchWidget).toBeVisible();
    await expect(listWidget).toHaveCount(1);
    await expect(listWidget).toBeHidden();
    const restored = await order();
    expect(restored.indexOf("Visionnage déclaré")).toBeLessThan(
      restored.indexOf("Listes personnelles"),
    );
    await area.getByText("Personnaliser les widgets", { exact: true }).click();
    await reset.click();
    await expect(area.getByRole("status").first()).toHaveText(
      "Disposition enregistrée.",
    );
    await expect(listWidget).toBeVisible();
    const restoredDefault = await order();
    expect(restoredDefault.indexOf("Listes personnelles")).toBeLessThan(
      restoredDefault.indexOf("Visionnage déclaré"),
    );
    conflict = true;
    await area.getByRole("checkbox", { name: "Listes personnelles" }).uncheck();
    await save.click();
    await expect(area.getByRole("status").first()).toContainText(
      "Préférence modifiée ailleurs",
    );
    await expect(listWidget).toBeVisible();
    await expect(save).toBeDisabled();
    await area.getByRole("button", { name: "Relire la disposition" }).click();
    await expect(area.getByRole("status").first()).toHaveText(
      "Disposition lue.",
    );
    expect(calls.map((c) => c.action)).toEqual([
      "list",
      "dashboard-layout-save",
      "list",
      "dashboard-layout-reset",
      "dashboard-layout-save",
      "dashboard-layout-read",
    ]);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("active queue diagnosis is an explicit exact read with partial evidence and no actions", async ({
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
    const id = "arr-00000000-0000-0000-0000-000000000001",
      calls = [];
    let mismatch = false;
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
      if (q.action !== "list") return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          state: "listed",
          items: [
            {
              id,
              kind: "radarr",
              name: "Radarr fictif",
              state: "active-read-only",
              version: "7.0.3.1",
            },
          ],
          truncated: false,
        },
      });
    });
    await page.route("**/api/v1/local/active-arr-review", (route) => {
      const q = route.request().postDataJSON();
      calls.push(q);
      const now = new Date().toISOString();
      if (q.review === "queue")
        return route.fulfill({
          json: {
            state: "observed",
            kind: "radarr",
            page: 1,
            totalRecords: 1,
            nextPage: null,
            beyondPageLimit: false,
            observedAt: now,
            rows: [
              {
                queueId: 3,
                label: "Transfert fictif",
                state: "import-blocked",
                progress: 100,
                sizeBytes: 100,
                remainingBytes: 0,
              },
            ],
          },
        });
      if (q.review !== "download-diagnostics")
        return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          source: id,
          kind: "radarr",
          anchor: { page: 1, queueId: mismatch ? 4 : 3 },
          observedAt: now,
          evidenceState: "partial",
          history: "unavailable",
          progress: 100,
          sizeBytes: 100,
          remainingBytes: 0,
          basis: "fresh-queue-anchor-and-exact-native-history-page",
          findings: [
            {
              code: "queue-state",
              queueState: "import-blocked",
              certainty: "reported",
              severity: "error",
              evidence: "queue",
              observedAt: now,
              recommendation: "check-arr-queue",
            },
            {
              code: "history-unavailable",
              certainty: "unknown",
              severity: "information",
              evidence: "history",
              observedAt: null,
              recommendation: "wait-for-observation",
            },
          ],
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const panel = page.locator("details", {
      has: page.getByText("File de téléchargement", { exact: true }),
    });
    await panel.getByText("File de téléchargement", { exact: true }).click();
    await panel.getByRole("button", { name: "Lire la file" }).click();
    const diagnose = panel.getByRole("button", {
      name: "Diagnostiquer ce transfert",
    });
    await expect(diagnose).toBeVisible();
    await expect(panel.getByRole("status")).toHaveCount(1);
    expect(calls.map((q) => q.review)).toEqual(["queue"]);
    await diagnose.click();
    await expect(
      panel.getByText(
        /État signalé : Importation bloquée signalée · Erreur · Fait déclaré/u,
      ),
    ).toBeVisible();
    await expect(
      panel.getByText(/Historique lié indisponible · Information · Inconnu/u),
    ).toBeVisible();
    await expect(
      panel.getByText(
        /Preuves partielles · Ni état final, durée, causalité ni fichier prouvés/u,
      ),
    ).toBeVisible();
    expect(calls[1]).toEqual({
      action: "review",
      draftId: id,
      review: "download-diagnostics",
      query: { source: id, anchor: { page: 1, queueId: 3 } },
    });
    mismatch = true;
    await diagnose.click();
    await expect(
      panel.getByText("Diagnostic du transfert indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText(/État signalé : Importation bloquée/u),
    ).toHaveCount(0);
    expect(calls.map((q) => q.review)).toEqual([
      "queue",
      "download-diagnostics",
      "download-diagnostics",
    ]);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("deep diagnostic report displays observed coverage and unknowns for the chosen period", async ({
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
    const id = "arr-00000000-0000-0000-0000-000000000001",
      calls = [];
    let mismatch = false;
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
      if (q.action === "list")
        return route.fulfill({
          json: {
            state: "listed",
            items: [
              {
                id,
                kind: "radarr",
                name: "Radarr fictif",
                state: "active-read-only",
                version: "7.0.3.1",
              },
            ],
            truncated: false,
          },
        });
      if (q.action !== "diagnostic-report")
        return route.fulfill({ status: 404 });
      calls.push(q);
      const now = Date.now(),
        days = mismatch ? 1 : q.days;
      return route.fulfill({
        json: {
          state: "diagnostic-report",
          result: {
            source: id,
            days,
            observedAtMs: now,
            evidenceState: "partial",
            basis: "single-stored-snapshot-current-activation",
            current: {
              source: id,
              observedAtMs: now,
              evidenceState: "partial",
              findings: [
                {
                  code: "health-missing",
                  severity: "warning",
                  certainty: "unknown",
                  evidence: "health",
                  observedAtMs: null,
                  recommendation: "wait-for-observation",
                },
              ],
            },
            health: { coverageRatio: 0, availableRatio: null },
            downloads: {
              expectedSlots: days * 1440,
              recordedSlots: 0,
              missingSlots: days * 1440,
              maintenanceSlots: 0,
              queue: { complete: 0, partial: 0, unavailable: 0 },
              history: { complete: 0, partial: 0, unavailable: 0 },
            },
            scheduled: {
              basis: "captured-utc-slots-no-backfill",
              hour: [
                {
                  period: "hour",
                  slotStartMs: Math.floor(now / 3600000) * 3600000,
                  capturedAtMs: now,
                  healthObservedAtMs: now,
                  healthState: "unknown",
                  downloadState: "unknown",
                  downloadObservedAtMs: null,
                  openIncidents: 1,
                  coverage: null,
                },
              ],
              day: [],
            },
            incidents: {
              total: 1,
              open: 1,
              acknowledgedOpen: 1,
              groups: [
                {
                  code: "storage-warning",
                  episodes: 1,
                  open: 1,
                  acknowledgedOpen: 1,
                },
              ],
            },
          },
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const read = page.getByRole("button", {
      name: "Consulter le rapport",
      exact: true,
    });
    await expect(read).toBeVisible();
    await page.getByLabel("Période du rapport de diagnostic").selectOption("7");
    expect(calls).toEqual([]);
    await read.click();
    await expect(
      page.getByText(
        /Couverture de santé observée : 0 % · Disponibilité sur la durée observée éligible : Inconnue/u,
      ),
    ).toBeVisible();
    await expect(page.getByText(/0\/10080 · 10080 manquants/u)).toBeVisible();
    await expect(
      page.getByText(/1 ouverts · 1 ouverts acquittés/u),
    ).toBeVisible();
    await expect(
      page.getByText(/Aucune observation de santé · Inconnu/u),
    ).toBeVisible();
    await expect(
      page.getByText(/Diagnostics rapides planifiés: 1/u),
    ).toBeVisible();
    await expect(
      page.getByText(/Aucun rapport planifié capturé/u),
    ).toBeVisible();
    expect(calls).toEqual([
      { action: "diagnostic-report", draftId: id, days: 7 },
    ]);
    mismatch = true;
    await read.click();
    await expect(
      page.getByText("Rapport indisponible.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Couverture de santé observée/u)).toHaveCount(
      0,
    );
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("incident filters constrain an authorized fresh JSON export and deny mismatched reports", async ({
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
    const id = "arr-00000000-0000-0000-0000-000000000001",
      now = Date.now(),
      calls = [];
    let mismatch = false;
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
      if (q.action === "list")
        return route.fulfill({
          json: {
            state: "listed",
            items: [
              {
                id,
                kind: "radarr",
                name: "Radarr fictif",
                state: "active-read-only",
                version: "7.0.3.1",
              },
            ],
            truncated: false,
          },
        });
      if (q.action !== "source-incidents")
        return route.fulfill({ status: 404 });
      calls.push(q);
      return route.fulfill({
        json: {
          state: "source-incidents",
          result: {
            source: id,
            days: q.days,
            filter: mismatch ? { severity: "critical" } : q.filter,
            observedAtMs: now,
            fromMs: now - q.days * 86400000,
            total: 1,
            truncated: false,
            basis: "retained-alert-episodes-current-activation",
            incidents: [
              {
                id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
                code: "download-queue-blocked",
                severity: "warning",
                openedAtMs: now - 1000,
                lastSeenMs: now - 500,
                lastObservedCount: 1,
                scope: "transfer",
                acknowledgedAtMs: null,
                closedAtMs: now,
                resolution: "condition-not-observed",
                status: "condition-ended",
                stale: false,
                actorId: "should-not-leak",
              },
            ],
            groups: [
              {
                code: "download-queue-blocked",
                episodes: 1,
                open: 0,
                acknowledgedOpen: 0,
              },
            ],
          },
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByLabel("Type d’incident")
      .selectOption("download-queue-blocked");
    await page.getByLabel("Gravité de l’incident").selectOption("warning");
    await page.getByLabel("État de l’incident").selectOption("condition-ended");
    await page.getByLabel("Périmètre de l’incident").selectOption("transfer");
    await page
      .getByRole("button", { name: "Consulter les incidents", exact: true })
      .click();
    await expect(page.getByText(/1 épisodes d’incidents/u)).toBeVisible();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", {
        name: "Exporter les incidents (JSON)",
        exact: true,
      })
      .click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      /^arrpilot-incidents-\d{4}-\d{2}-\d{2}\.json$/u,
    );
    const exported = JSON.parse(await readFile(await file.path(), "utf8"));
    const filter = {
      code: "download-queue-blocked",
      severity: "warning",
      status: "condition-ended",
      scope: "transfer",
    };
    expect(exported).toMatchObject({
      source: id,
      filter,
      total: 1,
      truncated: false,
      incidents: [
        { lastObservedCount: 1, status: "condition-ended", scope: "transfer" },
      ],
    });
    expect(JSON.stringify(exported)).not.toContain("should-not-leak");
    expect(calls).toEqual([
      { action: "source-incidents", draftId: id, days: 30, filter },
      { action: "source-incidents", draftId: id, days: 30, filter },
    ]);
    mismatch = true;
    await page
      .getByRole("button", {
        name: "Exporter les incidents (JSON)",
        exact: true,
      })
      .click();
    await expect(
      page.getByText("Incidents indisponibles.", { exact: true }),
    ).toBeVisible();
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

for (const mode of ["radarr", "sonarr", "mixed"]) {
  const kind = mode === "mixed" ? "radarr" : mode;
  test(
    mode === "mixed"
      ? "owner mixed list goal requires explicit paired source and exact confirmation"
      : kind === "radarr"
        ? "owner film-list goal previews exact members and requires confirmation"
        : "owner Sonarr list and instance goals confirm canonical series manifest",
    async ({ page }) => {
      const child = spawn(
        process.execPath,
        ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
        { stdio: ["ignore", "pipe", "ignore"] },
      );
      const reader = createInterface({ input: child.stdout });
      try {
        const ready = await reader[Symbol.asyncIterator]().next();
        expect(ready.done).toBe(false);
        const demo = JSON.parse(ready.value);
        await page.goto(demo.url);
        await page.getByLabel("Adresse e-mail").fill(demo.email);
        await page.getByLabel("Mot de passe").fill(demo.password);
        await page.getByRole("button", { name: "Continuer" }).click();
        await page.getByLabel("Code de vérification").fill(demo.code);
        await page.getByRole("button", { name: "Continuer" }).click();
        const id = "arr-00000000-0000-0000-0000-000000000022",
          listId = "22222222-2222-4222-8222-222222222222",
          goalId = "44444444-4444-4444-8444-444444444444";
        const isSonarr = kind === "sonarr",
          isMixed = mode === "mixed",
          secondSource = "arr-00000000-0000-0000-0000-000000000033";
        const series = [
          { seriesId: 21, tvdbId: 401 },
          { seriesId: 22, tvdbId: 402 },
        ];
        const listReference = isMixed
          ? {
              kind: "mixed-personal-list",
              listId,
              filmSource: id,
              seriesSource: secondSource,
            }
          : {
              kind: isSonarr ? "sonarr-personal-list" : "radarr-personal-list",
              source: id,
              listId,
            };
        let requested = listReference,
          reference =
            isSonarr || isMixed ? { ...requested, series } : requested;
        const targets = [
          {
            source: id,
            target: isSonarr
              ? {
                  kind: "episode",
                  seriesId: 21,
                  episodeId: 33,
                  seasonNumber: 1,
                  episodeNumber: 1,
                }
              : { kind: "film", movieId: 21, tmdbId: 401 },
          },
          ...(isMixed
            ? [
                {
                  source: secondSource,
                  target: {
                    kind: "episode",
                    seriesId: 21,
                    episodeId: 33,
                    seasonNumber: 1,
                    episodeNumber: 1,
                  },
                },
              ]
            : []),
        ];
        let created = null,
          previews = 0,
          creates = 0;
        await page.route("**/api/v1/demo/instance-drafts", async (route) => {
          const response = await route.fetch();
          return route.fulfill({
            response,
            json: {
              ...(await response.json()),
              activeConnectionsAvailable: true,
              items: [],
            },
          });
        });
        await page.route(
          "**/api/v1/local/active-arr-connections",
          async (route) => {
            const v = route.request().postDataJSON();
            if (v.action === "list")
              return route.fulfill({
                json: {
                  state: "listed",
                  items: [
                    {
                      id,
                      kind,
                      name: kind + " goal fixture",
                      version: isSonarr ? "4.0.20.3014" : "7.0.3.10918",
                      state: "active-read-only",
                    },
                    ...(isMixed
                      ? [
                          {
                            id: secondSource,
                            kind: "sonarr",
                            name: "Sonarr paired fixture",
                            version: "4.0.20.3014",
                            state: "active-read-only",
                          },
                        ]
                      : []),
                  ],
                },
              });
            if (v.action === "read")
              return route.fulfill({
                json: {
                  state: "available",
                  kind,
                  library: isSonarr
                    ? { series: [{ title: "Série fictive" }] }
                    : { movies: [{ title: "Film fictif" }] },
                },
              });
            if (v.action === "lists-read")
              return route.fulfill({
                json: {
                  state: "lists-read",
                  result: {
                    state: "listed",
                    page: 1,
                    total: 1,
                    nextPage: null,
                    canCreate: true,
                    lists: [
                      {
                        id: listId,
                        name: isSonarr
                          ? "Séries de recette"
                          : "Films de recette",
                        kind: "custom",
                        version: 1,
                        createdAtMs: 1798506000000,
                        updatedAtMs: 1798506000000,
                        owned: true,
                        canEdit: true,
                        itemCount: isMixed ? 3 : isSonarr ? 2 : 1,
                        shared: false,
                      },
                    ],
                  },
                },
              });
            if (v.action === "quality-goal-list")
              return route.fulfill({
                json: {
                  state: "quality-goal",
                  result: {
                    state: "listed",
                    page: 1,
                    total: created ? 1 : 0,
                    canEdit: true,
                    goals: created ? [created] : [],
                  },
                },
              });
            if (v.action === "quality-goal-preview-group") {
              previews++;
              expect(v.query).toEqual(requested);
              return route.fulfill({
                json: {
                  state: "quality-goal",
                  result: {
                    state: "observed",
                    reference,
                    targets,
                    knownCount: targets.length,
                  },
                },
              });
            }
            if (v.action === "quality-goal-create") {
              creates++;
              expect(v.query).toMatchObject({
                group: reference,
                targets,
                confirmedByUser: true,
              });
              created = {
                id: goalId,
                status: "active",
                canEdit: true,
                version: 1,
                criterion: v.query.criterion,
                dueOn: null,
                createdAt: "2026-12-29T01:00:00Z",
                updatedAt: "2026-12-29T01:00:00Z",
                group: {
                  reference,
                  state: "reviewed",
                  checkedAtMs: 1798506000000,
                },
                targets,
                progress: null,
                recommendation: "evaluate",
                basis: "exact-selected-targets-native-declarations",
                diskEvidence: "not-checked",
                actionability: "not-established",
              };
              return route.fulfill({
                json: {
                  state: "quality-goal",
                  result: { state: "created", goalId, version: 1 },
                },
              });
            }
            if (v.action === "quality-goal-manage") {
              expect(v.query).toMatchObject({
                goalId,
                action: "delete",
                confirmedByUser: true,
                ...(isMixed ? { sources: [id, secondSource] } : {}),
              });
              created = null;
              return route.fulfill({
                json: {
                  state: "quality-goal",
                  result: { state: "deleted", id: goalId, version: 1 },
                },
              });
            }
            return route.fulfill({ json: { state: "denied" } });
          },
        );
        await page
          .getByRole("link", { name: "Configurer une instance" })
          .click();
        await page
          .getByRole("button", { name: "Lire le catalogue actif" })
          .first()
          .click();
        const goals = page
          .getByRole("region", {
            name: "Objectifs personnels de qualité",
          })
          .first();
        const lists = page
          .getByRole("region", { name: "Listes personnelles" })
          .first();
        await lists.getByRole("button", { name: "Lire mes listes" }).click();
        await lists
          .getByRole("button", {
            name: isMixed
              ? "Préparer un objectif mixte pour cette liste"
              : "Préparer un objectif pour cette liste",
          })
          .click();
        await expect(
          goals.getByLabel("Type de sélection de l’objectif"),
        ).toHaveValue(listReference.kind);
        await expect(
          goals.getByLabel(
            isMixed
              ? "Identifiant de ma liste mixte"
              : isSonarr
                ? "Identifiant de ma liste de séries"
                : "Identifiant de ma liste de films",
          ),
        ).toHaveValue(listId);
        if (isMixed) {
          const paired = goals.getByLabel(
            "Source Sonarr associée (choix explicite)",
          );
          await expect(paired).toHaveValue("");
          await expect(
            goals.getByRole("button", { name: "Prévisualiser le groupe" }),
          ).toBeDisabled();
          await paired.selectOption(secondSource);
          await expect(goals.getByRole("status")).toContainText(
            "sources sélectionnées",
          );
          expect(previews).toBe(0);
        }
        await goals
          .getByRole("button", { name: "Prévisualiser le groupe" })
          .click();
        await expect(goals.getByRole("status")).toContainText(
          targets.length + " cibles connues",
        );
        expect(previews).toBe(1);
        if (isSonarr || isMixed)
          await expect(
            goals.getByText(/#21 \/ TVDB 401; #22 \/ TVDB 402/),
          ).toBeVisible();
        await expect(
          goals.getByRole("button", { name: "Retirer de la sélection" }),
        ).toHaveCount(0);
        page.once("dialog", async (d) => {
          if (isSonarr || isMixed)
            expect(d.message()).toContain("#22 / TVDB 402");
          if (isMixed) {
            expect(d.message()).toContain(id);
            expect(d.message()).toContain(secondSource);
          }
          await d.dismiss();
        });
        await goals
          .getByRole("button", { name: "Créer l’objectif personnel" })
          .click();
        expect(creates).toBe(0);
        page.once("dialog", (d) => d.accept());
        await goals
          .getByRole("button", { name: "Créer l’objectif personnel" })
          .click();
        await expect(
          goals.getByText(
            isMixed
              ? /Ma liste mixte \(films et séries\) · Composition vérifiée/
              : isSonarr
                ? /Ma liste de séries · Composition vérifiée/
                : /Ma liste de films · Composition vérifiée/,
          ),
        ).toBeVisible();
        await expect(
          goals.getByText(/Conseil : Évaluer cet objectif/),
        ).toBeVisible();
        expect(creates).toBe(1);
        if (isMixed) {
          await expect(
            goals.getByText(/Sonarr paired fixture · Série #21/),
          ).toBeVisible();
          page.once("dialog", (d) => d.accept());
          await goals
            .getByRole("button", { name: "Supprimer l’objectif" })
            .click();
          await expect(goals.getByRole("status")).toHaveText(
            "0 objectif(s) dans les sources sélectionnées",
          );
        }
        if (isSonarr) {
          page.once("dialog", (d) => d.accept());
          await goals
            .getByRole("button", { name: "Supprimer l’objectif" })
            .click();
          await expect(goals.getByRole("status")).toHaveText(
            "0 objectif(s) dans cette source",
          );
          requested = { kind: "sonarr-instance", source: id };
          reference = { ...requested, series };
          await goals
            .getByLabel("Type de sélection de l’objectif")
            .selectOption("sonarr-instance");
          await goals
            .getByRole("button", { name: "Prévisualiser le groupe" })
            .click();
          await expect(goals.getByText(/#22 \/ TVDB 402/)).toBeVisible();
          page.once("dialog", (d) => d.accept());
          await goals
            .getByRole("button", { name: "Créer l’objectif personnel" })
            .click();
          await expect(
            goals.getByText(/Petite instance Sonarr · Composition vérifiée/),
          ).toBeVisible();
          expect(creates).toBe(2);
        }
      } finally {
        reader.close();
        if (child.exitCode === null && child.signalCode === null) {
          const stopped = once(child, "exit");
          child.kill("SIGTERM");
          expect((await stopped)[0]).toBe(0);
        }
      }
    },
  );
}

test("notification centre combines explicit sources and private goals, marks exact events and clears withdrawn access", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    const radarr = "arr-00000000-0000-0000-0000-000000000022",
      sonarr = "arr-00000000-0000-0000-0000-000000000033";
    const sourceNotice = "22222222-2222-4222-8222-222222222222",
      goalNotice = "33333333-3333-4333-8333-333333333333",
      goalId = "44444444-4444-4444-8444-444444444444";
    const calls = [];
    let sourceRead = false,
      goalRead = false,
      deny = false;
    const now = Date.now();
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      return route.fulfill({
        response,
        json: {
          ...(await response.json()),
          activeConnectionsAvailable: true,
          items: [],
        },
      });
    });
    await page.route(
      "**/api/v1/local/active-arr-connections",
      async (route) => {
        const q = route.request().postDataJSON();
        if (q.action === "list")
          return route.fulfill({
            json: {
              state: "listed",
              items: [
                {
                  id: radarr,
                  kind: "radarr",
                  name: "Film fixture",
                  version: "7.0.3.10918",
                  state: "active-read-only",
                },
                {
                  id: sonarr,
                  kind: "sonarr",
                  name: "Series fixture",
                  version: "4.0.20.3014",
                  state: "active-read-only",
                },
              ],
            },
          });
        if (q.action === "notification-overview") {
          calls.push(q);
          if (deny) return route.fulfill({ json: { state: "denied" } });
          const hasFilm = q.query.sources.includes(radarr),
            hasSeries = q.query.sources.includes(sonarr),
            items = [];
          if (hasFilm)
            items.push({
              kind: "source",
              event: {
                id: sourceNotice,
                source: radarr,
                category: "health",
                code: "native-health-warning",
                transition: "opened",
                severity: "warning",
                observedAtMs: now - 10,
                candidateVersion: null,
                readAtMs: sourceRead ? now : null,
              },
            });
          if (hasFilm && hasSeries)
            items.push({
              kind: "goal",
              notice: {
                id: goalNotice,
                goalId,
                definitionVersion: 1,
                code: "goal-met",
                observedAtMs: now - 20,
                readAtMs: goalRead ? now : null,
              },
            });
          return route.fulfill({
            json: {
              state: "notification-overview",
              result: {
                state: "overview",
                observedAtMs: now,
                sourceDays: q.query.days,
                sources: q.query.sources.map((source) => ({
                  source,
                  observedAtMs: now,
                  unread: source === radarr && !sourceRead ? 1 : 0,
                  more: false,
                })),
                goals: {
                  retentionDays: 366,
                  total: hasFilm && hasSeries ? 1 : 0,
                  unread: hasFilm && hasSeries && !goalRead ? 1 : 0,
                },
                items,
                truncated: false,
              },
            },
          });
        }
        if (q.action === "notification-mark") {
          calls.push(q);
          sourceRead = true;
          return route.fulfill({ json: { state: "notification-saved" } });
        }
        if (q.action === "quality-goal-mark-notice") {
          calls.push(q);
          goalRead = true;
          return route.fulfill({
            json: {
              state: "quality-goal",
              result: { state: "marked", id: goalNotice, readAtMs: now },
            },
          });
        }
        return route.fulfill({ json: { state: "denied" } });
      },
    );
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const panel = page.getByRole("region", {
      name: "Centre de notifications",
      exact: true,
    });
    await expect(panel).toBeVisible();
    const read = panel.getByRole("button", {
      name: "Lire le centre de notifications",
    });
    await expect(read).toBeDisabled();
    await panel.getByLabel("Film fixture · radarr").check();
    await panel.getByLabel("Series fixture · sonarr").check();
    await panel.getByLabel("Période des sources :").selectOption("7");
    await read.click();
    await expect(
      panel.getByText("Film fixture · 1 non lue(s) · 7 jour(s) glissant(s)", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      panel.getByText(
        "Objectifs personnels · 1 non lue(s) sur 1 · rétention 366 jours",
        { exact: true },
      ),
    ).toBeVisible();
    const rows = panel.getByRole("list", { name: "Notifications récentes" });
    await expect(rows.getByRole("listitem")).toHaveCount(2);
    await rows
      .getByRole("listitem")
      .filter({ hasText: "Avertissement natif" })
      .getByRole("button", { name: "Marquer lu" })
      .click();
    await expect(
      panel.getByText("Film fixture · 0 non lue(s) · 7 jour(s) glissant(s)", {
        exact: true,
      }),
    ).toBeVisible();
    await rows
      .getByRole("listitem")
      .filter({ hasText: "Objectif atteint selon Arr" })
      .getByRole("button", { name: "Marquer lu" })
      .click();
    await expect(
      panel.getByText(
        "Objectifs personnels · 0 non lue(s) sur 1 · rétention 366 jours",
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      calls.filter(
        (q) =>
          q.action === "notification-mark" ||
          q.action === "quality-goal-mark-notice",
      ),
    ).toEqual([
      { action: "notification-mark", draftId: radarr, eventId: sourceNotice },
      {
        action: "quality-goal-mark-notice",
        query: { sources: [radarr, sonarr], id: goalNotice },
      },
    ]);
    await panel.getByLabel("Series fixture · sonarr").uncheck();
    await expect(rows.getByRole("listitem")).toHaveCount(0);
    deny = true;
    await read.click();
    await expect(
      panel.getByText("Notifications indisponibles ou autorisation retirée.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(rows.getByRole("listitem")).toHaveCount(0);
    expect(calls.at(-1)).toEqual({
      action: "notification-overview",
      query: { sources: [radarr], days: 7 },
    });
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

test("active source agenda filters surveillance with full-window statistics and refuses incomplete export", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    const radarr = "arr-00000000-0000-0000-0000-000000000022",
      sonarr = "arr-00000000-0000-0000-0000-000000000033",
      sonarr2 = "arr-00000000-0000-0000-0000-000000000055";
    const requests = [];
    const subscriptionRequests = [];
    let subscription = null;
    const subscriptionId = "a".repeat(32),
      firstSecret = "x".repeat(43),
      secondSecret = "y".repeat(43);
    let partial = false,
      onlySonarr = false;
    const personalId = "00000000-0000-4000-8000-000000000044";
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch();
      return route.fulfill({
        response,
        json: {
          ...(await response.json()),
          activeConnectionsAvailable: true,
          items: [],
        },
      });
    });
    await page.route(
      "**/api/v1/local/active-arr-connections",
      async (route) => {
        const q = route.request().postDataJSON();
        if (q.action === "list")
          return route.fulfill({
            json: {
              state: "listed",
              items: [
                {
                  id: radarr,
                  kind: "radarr",
                  name: "Film fixture",
                  version: "7.0.3.10918",
                  state: "active-read-only",
                },
                {
                  id: sonarr,
                  kind: "sonarr",
                  name: "Series fixture",
                  version: "4.0.20.3014",
                  state: "active-read-only",
                },
                {
                  id: sonarr2,
                  kind: "sonarr",
                  name: "Second series fixture",
                  version: "4.0.20.3014",
                  state: "active-read-only",
                },
              ].filter((item) => !onlySonarr || item.kind === "sonarr"),
            },
          });
        if (q.action === "read" && q.draftId === sonarr) {
          return route.fulfill({
            json: {
              state: "available",
              kind: "sonarr",
              library: { series: [{ id: 21, title: "Série saison fixture" }] },
              episodeSelections: { 21: Date.now() + "." + "a".repeat(64) },
            },
          });
        }
        if (q.action === "season-calendar") {
          requests.push(q);
          const base = {
            state: "observed",
            mode: q.query.mode,
            source: sonarr,
            observedAt: "2025-03-01T10:00:00.000Z",
            basis: "one-source-series-episode-declarations",
            page: 1,
            totalMatches: 1,
            nextPage: null,
            counts: { candidates: 2, excluded: 0, unknown: 1 },
          };
          const episode = {
            kind: "episode",
            seasonNumber: 3,
            episodeNumber: 2,
            title: "Finale fixture",
            airDateUtc: null,
            airDate: "2025-03-03",
            timing: "upcoming-declared-day",
            episodeMonitored: true,
            fileReported: true,
            premiere: null,
            declaredFinale: "season",
          };
          const completed = {
            kind: "season",
            seasonNumber: 3,
            declaredEpisodes: 2,
            finaleEpisodeNumber: 2,
            declaredFinale: "season",
            finaleAirDateUtc: null,
            finaleAirDate: "2025-03-03",
            evidence:
              "all-contiguous-declared-episodes-report-file-with-declared-finale",
          };
          return route.fulfill({
            json: {
              state: "season-calendar",
              result: {
                ...base,
                rows: [q.query.mode === "completed" ? completed : episode],
              },
            },
          });
        }
        if (q.action === "grouped-calendar" || q.action === "watch-calendar") {
          requests.push(q);
          const episode = {
            kind: "episode",
            day: "2025-03-02",
            seriesTitle: "Series fixture",
            seasonNumber: 1,
            episodeNumber: 2,
            episodeTitle: "Épisode regroupé",
            airDateUtc: "2025-03-02T10:00:00.000Z",
            monitored: false,
            hasFile: false,
          };
          return route.fulfill({
            json: {
              state: q.action,
              result: {
                ...(q.action === "watch-calendar"
                  ? {
                      watch: {
                        basis: "account-declared-watch-status",
                        scope: q.query.watchScope,
                        status: q.query.watchStatus,
                        sources: q.query.sources.map((s) => ({
                          source: s.source,
                          state:
                            s.source === radarr ? "unavailable" : "observed",
                          candidates: s.source === radarr ? null : 1,
                          unknownIdentity: s.source === radarr ? null : 0,
                          unknownWatch: s.source === radarr ? null : 0,
                          matched: s.source === radarr ? null : 1,
                        })),
                      },
                    }
                  : {}),
                basis: "canonical-source-declared-events-only",
                state: q.query.sources.some((s) => s.source === radarr)
                  ? "partial"
                  : "observed",
                sources: q.query.sources.map((s) => ({
                  ...s,
                  state: s.source === radarr ? "unavailable" : "observed",
                  events: s.source === radarr ? null : 1,
                })),
                page: 1,
                totalMatches: 1,
                totalCopies: 2,
                sourceOnlyGroups: 0,
                nextPage: null,
                groups: [
                  {
                    identity: "canonical",
                    kind: "episode",
                    day: "2025-03-02",
                    dateConsistency: "different-declared-dates",
                    copies: [
                      { source: sonarr, event: episode },
                      {
                        source: sonarr2,
                        event: {
                          ...episode,
                          day: "2025-03-03",
                          airDateUtc: "2025-03-03T10:00:00.000Z",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          });
        }
        if (q.action === "lists-read") {
          requests.push(q);
          return route.fulfill({
            json: {
              state: "lists-read",
              result: {
                state: "listed",
                page: 1,
                total: 1,
                nextPage: null,
                lists: [
                  {
                    id: personalId,
                    name: "Ma liste",
                    kind: "favorites",
                    itemCount: 2,
                  },
                ],
                canCreate: false,
              },
            },
          });
        }
        if (
          q.action === "calendar-overview" ||
          q.action === "personal-calendar"
        ) {
          requests.push(q);
          const coverage = partial ? "partial" : "observed";
          const agenda = {
            state: coverage,
            sources: {
              sonarr: "observed",
              radarr: partial ? "unavailable" : "observed",
            },
            page: 1,
            totalMatches: 1,
            nextPage: null,
            rows: [
              {
                kind: "episode",
                day: "2025-03-02",
                seriesTitle: "Series fixture",
                seasonNumber: 1,
                episodeNumber: 2,
                episodeTitle: "Épisode non surveillé",
                airDateUtc: "2025-03-02T10:00:00.000Z",
                monitored: false,
                hasFile: false,
              },
            ],
            statistics: {
              basis: "filtered-source-declared-events",
              coverage,
              sourceEvents: { sonarr: 1, radarr: partial ? null : 0 },
              kinds: {
                episode: 1,
                theatricalOn: 0,
                digitalOn: 0,
                physicalOn: 0,
              },
              monitoring: { monitored: 0, unmonitored: 1, unknown: 0 },
              fileState: { reported: 0, none: 1, unknown: 0 },
              days: [{ day: "2025-03-02", count: 1 }],
            },
          };
          return route.fulfill({
            json:
              q.action === "personal-calendar"
                ? {
                    state: "personal-calendar",
                    result: {
                      basis: "selected-visible-list-canonical-identity-only",
                      list: {
                        id: personalId,
                        version: 3,
                        kind: "favorites",
                        items: 2,
                      },
                      unidentifiedSourceRows: {
                        sonarr: 1,
                        radarr: partial ? null : 0,
                      },
                      agenda,
                    },
                  }
                : { state: "calendar-overview", result: agenda },
          });
        }
        if (q.action === "calendar-export") {
          requests.push(q);
          return route.fulfill({
            json: {
              state: "calendar-export",
              ics: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Observed synthetic event\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
            },
          });
        }
        if (q.action.startsWith("calendar-subscription")) {
          subscriptionRequests.push(q);
          if (q.action === "calendar-subscriptions-list")
            return route.fulfill({
              json: {
                state: "calendar-subscriptions",
                result: subscription ? [subscription] : [],
              },
            });
          if (
            q.action === "calendar-subscription-issue" &&
            q.confirmedByUser === true
          ) {
            subscription = {
              id: subscriptionId,
              sonarr: q.query.sonarr,
              radarr: q.query.radarr,
              horizon: q.query.horizon,
              includeUnmonitored: q.query.includeUnmonitored,
              filters: q.query.filters,
              expiresAtMs: Date.now() + 864000000,
            };
            return route.fulfill({
              json: {
                state: "calendar-subscription-issued",
                subscription,
                feedPath: "/api/v1/local/calendar-feed/" + firstSecret + ".ics",
              },
            });
          }
          if (
            q.action === "calendar-subscription-rotate" &&
            q.id === subscription?.id &&
            q.confirmedByUser === true
          )
            return route.fulfill({
              json: {
                state: "calendar-subscription-issued",
                subscription,
                feedPath:
                  "/api/v1/local/calendar-feed/" + secondSecret + ".ics",
              },
            });
          if (
            q.action === "calendar-subscription-revoke" &&
            q.id === subscription?.id &&
            q.confirmedByUser === true
          ) {
            subscription = null;
            return route.fulfill({
              json: { state: "calendar-subscription-revoked" },
            });
          }
        }
        return route.fulfill({ json: { state: "denied" } });
      },
    );
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    const panel = page.locator(
      'details[aria-label="Agenda des sources actives"]',
    );
    await panel
      .getByText("Agenda des sources actives", { exact: true })
      .click();
    await panel.getByLabel("Sonarr", { exact: true }).selectOption(sonarr);
    await panel.getByLabel("Radarr", { exact: true }).selectOption(radarr);
    await panel.getByLabel("Début (UTC)").fill("2025-02-25");
    await panel.getByLabel("Fin (UTC)").fill("2025-03-03");
    await panel
      .getByLabel("Filtre de surveillance")
      .selectOption("unmonitored");
    await expect(
      panel.getByLabel("Inclure les titres non surveillés"),
    ).toBeChecked();
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(/Événements filtrés observés : 1 · Sonarr 1 · Radarr 0/),
    ).toBeVisible();
    await expect(panel.getByText(/Épisode non surveillé/)).toBeVisible();
    expect(requests[0]).toEqual({
      action: "calendar-overview",
      query: {
        sonarrSource: sonarr,
        radarrSource: radarr,
        window: {
          from: "2025-02-25",
          to: "2025-03-03",
          includeUnmonitored: true,
        },
        page: 1,
        includeStatistics: true,
        monitoring: "unmonitored",
      },
    });
    const save = panel.getByRole("button", {
      name: "Exporter la période (.ics)",
    });
    await expect(save).toBeEnabled();
    const downloaded = page.waitForEvent("download");
    await save.click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe("arrpilot-agenda.ics");
    const ics = await readFile(await file.path(), "utf8");
    expect(ics).toContain("Observed synthetic event");
    expect(requests[1]).toEqual({ ...requests[0], action: "calendar-export" });
    partial = true;
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(/Résultat partiel. Source indisponible : Radarr/),
    ).toBeVisible();
    await expect(
      panel.getByText(/Sonarr 1 · Radarr indisponible/),
    ).toBeVisible();
    await expect(save).toBeDisabled();
    const subPanel = panel
      .locator("details")
      .filter({ hasText: "Abonnements calendrier privés" });
    await panel
      .getByText("Abonnements calendrier privés", { exact: true })
      .click();
    await expect(subPanel.getByLabel("URL privée à copier")).toBeHidden();
    await subPanel.getByLabel("Horizon (jours)").selectOption("180");
    await subPanel.getByLabel("Validité (jours)").fill("45");
    page.once("dialog", (dialog) => dialog.dismiss());
    await subPanel
      .getByRole("button", { name: "Créer un abonnement privé" })
      .click();
    expect(subscriptionRequests).toHaveLength(0);
    page.once("dialog", (dialog) => dialog.accept());
    await subPanel
      .getByRole("button", { name: "Créer un abonnement privé" })
      .click();
    const privateUrl = subPanel.getByLabel("URL privée à copier");
    await expect(privateUrl).toBeVisible();
    await expect(privateUrl).toHaveValue(
      new RegExp("/api/v1/local/calendar-feed/" + firstSecret + "[.]ics$"),
    );
    expect(subscriptionRequests[0]).toEqual({
      action: "calendar-subscription-issue",
      query: {
        sonarr,
        radarr,
        horizon: 180,
        lifetimeDays: 45,
        includeUnmonitored: true,
        filters: { monitoring: "unmonitored" },
      },
      confirmedByUser: true,
    });
    await subPanel
      .getByRole("button", { name: "Lister mes abonnements" })
      .click();
    await expect(privateUrl).toBeHidden();
    await expect(privateUrl).toHaveValue("");
    await expect(
      subPanel.getByText(/Series fixture \+ Film fixture/),
    ).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await subPanel.getByRole("button", { name: "Régénérer l’URL" }).click();
    await expect(privateUrl).toHaveValue(
      new RegExp("/api/v1/local/calendar-feed/" + secondSecret + "[.]ics$"),
    );
    await panel
      .getByText("Abonnements calendrier privés", { exact: true })
      .click();
    await expect(privateUrl).toHaveValue("");
    await panel
      .getByText("Abonnements calendrier privés", { exact: true })
      .click();
    await subPanel
      .getByRole("button", { name: "Lister mes abonnements" })
      .click();
    page.once("dialog", (dialog) => dialog.accept());
    await subPanel.getByRole("button", { name: "Révoquer" }).click();
    await expect(subPanel.getByText("Aucun abonnement visible.")).toBeVisible();
    expect(
      subscriptionRequests.some(
        (q) =>
          q.action === "calendar-subscription-revoke" &&
          q.confirmedByUser === true,
      ),
    ).toBe(true);
    partial = false;
    await panel.getByRole("button", { name: "Charger mes listes" }).click();
    await expect(
      panel.getByText("Listes visibles : 1. 100 éléments maximum par liste."),
    ).toBeVisible();
    await panel.getByLabel("Liste personnelle").selectOption(personalId);
    await expect(
      subPanel.getByRole("button", { name: "Créer un abonnement privé" }),
    ).toBeDisabled();
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(/Liste sélectionnée, éléments : 2/),
    ).toBeVisible();
    await expect(
      panel.getByText(
        /Lignes sans identité canonique exclues : Sonarr 1 · Radarr 0/,
      ),
    ).toBeVisible();
    await expect(save).toBeDisabled();
    expect(requests.at(-1)).toMatchObject({
      action: "personal-calendar",
      query: { listId: personalId, sonarrSource: sonarr, radarrSource: radarr },
    });
    await panel.getByLabel("Liste personnelle").selectOption("");
    await expect(
      subPanel.getByRole("button", { name: "Créer un abonnement privé" }),
    ).toBeEnabled();
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(save).toBeEnabled();
    expect(requests.at(-1).query.listId).toBeUndefined();
    await panel.getByLabel("Regrouper plusieurs sources").check();
    await panel.getByLabel("Series fixture (Sonarr)", { exact: true }).check();
    await panel
      .getByLabel("Second series fixture (Sonarr)", { exact: true })
      .check();
    await panel.getByLabel("Film fixture (Radarr)", { exact: true }).check();
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(/Événements regroupés : 1 · Copies observées : 2/),
    ).toBeVisible();
    await expect(panel.getByText(/Dates déclarées différentes/)).toBeVisible();
    await expect(
      panel.getByText(/Résultat partiel. Source indisponible : Film fixture/),
    ).toBeVisible();
    await expect(
      panel.getByText(/Second series fixture · Series fixture/),
    ).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(
      subPanel.getByRole("button", { name: "Créer un abonnement privé" }),
    ).toBeDisabled();
    expect(requests.at(-1)).toMatchObject({
      action: "grouped-calendar",
      query: {
        sources: [
          { source: radarr, kind: "radarr" },
          { source: sonarr, kind: "sonarr" },
          { source: sonarr2, kind: "sonarr" },
        ],
        monitoring: "unmonitored",
      },
    });
    expect(requests.at(-1).query.sonarrSource).toBeUndefined();
    await panel.getByLabel("Filtre de visionnage").selectOption("in-progress");
    await panel
      .getByLabel("Niveau de déclaration")
      .selectOption("series-or-film");
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(
        /Visionnage déclaré : En cours · série\/film · 2\/2 copies filtrées/,
      ),
    ).toBeVisible();
    await expect(panel.getByText(/Dates déclarées différentes/)).toBeVisible();
    expect(requests.at(-1)).toMatchObject({
      action: "watch-calendar",
      query: { watchScope: "series-or-film", watchStatus: "in-progress" },
    });
    await expect(save).toBeDisabled();
    await panel.getByLabel("Regrouper plusieurs sources").uncheck();
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(save).toBeEnabled();
    const seasonPanel = page.locator(
      'details[aria-label="Calendrier des saisons · Series fixture"]',
    );
    await seasonPanel
      .getByText("Calendrier des saisons", { exact: true })
      .click();
    await seasonPanel
      .getByRole("button", { name: "Charger les séries" })
      .click();
    const seasonSelect = seasonPanel.getByRole("combobox", {
      name: "Série",
      exact: true,
    });
    await expect(seasonSelect).toBeEnabled();
    await seasonSelect.selectOption({ label: "Série saison fixture" });
    await expect(seasonSelect).toHaveValue("21");
    await seasonPanel
      .getByLabel("Numéro de saison (0 pour les spéciaux)")
      .fill("3");
    await seasonPanel
      .getByRole("button", { name: "Lire le calendrier de saison" })
      .click();
    await expect(
      seasonPanel.getByText(
        /S3 E2 · Finale fixture · 2025-03-03 · Heure inconnue/,
      ),
    ).toBeVisible();
    expect(requests.at(-1)).toMatchObject({
      action: "season-calendar",
      draftId: sonarr,
      seriesId: 21,
      query: { mode: "schedule", season: 3 },
    });
    await seasonPanel.getByLabel("Vue de saison").selectOption("completed");
    await seasonPanel
      .getByRole("button", { name: "Lire le calendrier de saison" })
      .click();
    await expect(
      seasonPanel.getByText(/2 épisodes contigus déclarent un fichier/),
    ).toBeVisible();
    expect(requests.at(-1).query.season).toBeUndefined();
    await seasonPanel
      .getByText("Calendrier des saisons", { exact: true })
      .click();
    await expect(seasonPanel.locator("select").first()).toBeDisabled();
    await seasonPanel
      .getByText("Calendrier des saisons", { exact: true })
      .click();
    await expect(
      seasonPanel.getByRole("button", { name: "Lire le calendrier de saison" }),
    ).toBeDisabled();
    // Only same-type active instances still expose the group agenda, with no
    // impossible pair selection or accidental full-pair subscription.
    onlySonarr = true;
    await page.reload();
    const stayedOnSetup = await panel
      .waitFor({ state: "visible", timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    if (!stayedOnSetup)
      await page.getByRole("link", { name: "Configurer une instance" }).click();
    await expect(panel).toBeVisible();
    await panel
      .getByText("Agenda des sources actives", { exact: true })
      .click();
    await expect(panel.getByLabel("Regrouper plusieurs sources")).toBeChecked();
    await expect(
      panel.getByLabel("Regrouper plusieurs sources"),
    ).toBeDisabled();
    await expect(panel.getByLabel("Radarr", { exact: true })).toBeHidden();
    await panel.getByLabel("Series fixture (Sonarr)", { exact: true }).check();
    await panel
      .getByLabel("Second series fixture (Sonarr)", { exact: true })
      .check();
    await panel.getByLabel("Début (UTC)").fill("2025-02-25");
    await panel.getByLabel("Fin (UTC)").fill("2025-03-03");
    await panel
      .getByLabel("Filtre de surveillance")
      .selectOption("unmonitored");
    await panel.getByRole("button", { name: "Lire l’agenda commun" }).click();
    await expect(
      panel.getByText(/Événements regroupés : 1 · Copies observées : 2/),
    ).toBeVisible();
    await expect(panel.getByText(/Dates déclarées différentes/)).toBeVisible();
    await expect(save).toBeDisabled();
    expect(requests.at(-1)).toMatchObject({
      action: "grouped-calendar",
      query: {
        sources: [
          { source: sonarr, kind: "sonarr" },
          { source: sonarr2, kind: "sonarr" },
        ],
      },
    });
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

test("active metadata lookup Web navigation uses exact cached pages and fails closed on expiry", async ({
  page,
}) => {
  const child = spawn(
      process.execPath,
      ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
      { stdio: ["ignore", "pipe", "ignore"] },
    ),
    reader = createInterface({ input: child.stdout });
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
    const id = "arr-00000000-0000-0000-0000-000000000001",
      sessionId = "11111111-2222-4333-8444-555555555555",
      calls = [];
    let expired = false,
      providerCalls = 0;
    await page.route("**/api/v1/demo/instance-drafts", async (route) => {
      const response = await route.fetch(),
        body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, activeConnectionsAvailable: true, items: [] },
      });
    });
    await page.route("**/api/v1/local/active-arr-connections", (route) =>
      route.fulfill({
        json: {
          state: "listed",
          items: [
            {
              id,
              kind: "sonarr",
              name: "Sonarr fictif",
              state: "active-read-only",
              version: "4.0.20.3014",
            },
          ],
          truncated: false,
        },
      }),
    );
    await page.route("**/api/v1/local/active-arr-review", (route) => {
      const q = route.request().postDataJSON();
      calls.push(q);
      if (q.review !== "sonarr-lookup") return route.fulfill({ status: 404 });
      const r = q.query;
      if (!r.sessionId) providerCalls++;
      else if (
        expired ||
        r.sessionId !== sessionId ||
        r.source !== id ||
        r.query.title !== "Fixture" ||
        r.pageSize !== 10
      )
        return route.fulfill({ json: { state: "unavailable", source: id } });
      const n = r.page ?? 1,
        start = (n - 1) * 10,
        candidates = Array.from(
          { length: Math.min(10, 12 - start) },
          (_, i) => ({
            tvdbId: 420 + start + i,
            title: `Fixture page ${start + i + 1}`,
            year: 2025,
            imdbId: null,
            originalTitle: null,
            overview: null,
            genres: null,
            runtime: null,
            rating: null,
            seriesType: "standard",
            status: "continuing",
            seasons: [1],
            nextAiring: null,
            reportedNativeId: null,
            registration: "not-checked",
          }),
        );
      return route.fulfill({
        json: {
          state: "observed",
          source: id,
          observedAtMs: Date.now(),
          lookupVersion: "4.0.20.3014",
          matching: 12,
          conflicting: 0,
          truncated: true,
          presence: "not-checked",
          pagination: {
            sessionId,
            page: n,
            pageSize: 10,
            total: 12,
            nextPage: n === 1 ? 2 : null,
          },
          candidates,
          ...(r.verifyPresenceId !== undefined
            ? {
                presenceCheck: {
                  state: "registered",
                  candidateId: r.verifyPresenceId,
                  observedAtMs: Date.now(),
                  nativeId: 7,
                  profileId: 3,
                  monitored: true,
                  fileState: "unknown",
                  quality: null,
                },
              }
            : {}),
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await page
      .getByText("Rechercher de nouvelles séries dans Sonarr", { exact: true })
      .click();
    const term = page.getByRole("textbox", {
      name: "Titre ou identifiant fournisseur",
    });
    await term.fill("Fixture");
    await page
      .getByRole("button", { name: "Lancer la recherche de métadonnées" })
      .click();
    await expect(
      page.getByText("Fixture page 10 (2025) · TVDB 429", { exact: true }),
    ).toBeVisible();
    const navigation = page.getByRole("navigation", {
      name: "Pages de résultats",
      exact: true,
    });
    await navigation
      .getByRole("button", { name: "Page suivante", exact: true })
      .click();
    await expect(
      page.getByText("Fixture page 11 (2025) · TVDB 430", { exact: true }),
    ).toBeVisible();
    expect(calls.at(-1).query).toEqual({
      source: id,
      query: { mode: "title", title: "Fixture" },
      sessionId,
      page: 2,
      pageSize: 10,
    });
    expect(providerCalls).toBe(1);
    const selected = page
      .getByRole("list", { name: "Résultats de recherche Sonarr" })
      .getByRole("listitem")
      .filter({ hasText: "Fixture page 11 (2025) · TVDB 430" });
    await selected
      .getByRole("button", { name: "Vérifier la présence locale" })
      .click();
    await expect(
      selected.getByText(/Inscription observée dans la source/),
    ).toBeVisible();
    expect(calls.at(-1).query).toEqual({
      source: id,
      query: { mode: "title", title: "Fixture" },
      sessionId,
      page: 2,
      pageSize: 10,
      verifyPresenceId: 430,
    });
    expect(providerCalls).toBe(1);

    await expect(
      navigation.getByRole("button", { name: "Page suivante", exact: true }),
    ).toBeDisabled();
    expired = true;
    await navigation
      .getByRole("button", { name: "Page précédente", exact: true })
      .click();
    await expect(page.getByText(/Recherche indisponible/u)).toBeVisible();
    await expect(
      page.getByText("Fixture page 11 (2025) · TVDB 430", { exact: true }),
    ).toHaveCount(0);
    expect(providerCalls).toBe(1);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("account security panel renders an owner password recovery notice", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    const demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    const security = page.getByRole("region", {
      name: "Sécurité de mon compte",
    });
    await expect(
      security.getByText("Aucun événement enregistré dans cette période."),
    ).toBeVisible();
    // Synthetic projection for rendering; an actual owner-only production API
    // response and atomic database reset are tested separately.
    await page.route("**/api/v1/private/account-security", (route) =>
      route.fulfill({
        json: {
          count: 1,
          truncated: false,
          items: [
            {
              id: "bbdcc3b4-1e1b-4ee9-bcc1-92282bc78c1d",
              code: "password-reset-local",
              observedAtMs: Date.now(),
            },
          ],
        },
      }),
    );
    await security.getByRole("button", { name: "Actualiser" }).click();
    await expect(
      security.getByText(
        "Mot de passe réinitialisé localement ; sessions et autorisations MCP révoquées",
      ),
    ).toBeVisible();
    await page.unroute("**/api/v1/private/account-security");
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});

test("administrator account directory pages safely and clears on access loss", async ({
  page,
}) => {
  const child = spawn(
    process.execPath,
    ["apps/server/test/local-preview-browser-fixture.mjs", "source-setup"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next(),
      demo = JSON.parse(ready.value);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const directory = page.getByRole("region", {
      name: "Comptes utilisateurs",
    });
    const [localPart, domainPart] = demo.email.trim().split("@");
    const normalizedEmail =
      localPart.toLowerCase() + "@" + domainToASCII(domainPart).toLowerCase();
    await expect(
      directory.getByText(normalizedEmail + " (vous)", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      directory.getByText("Administrateur · Actif · MFA confirmé", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      directory.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();
    const fixtureRow = (index) => ({
      email: `fixture-${index.toString().padStart(2, "0")}@fixture.invalid`,
      role: "user",
      builtinRole: true,
      active: index !== 50,
      mfa: index === 50 ? "missing" : "confirmed",
      self: false,
    });
    let denied = false;
    await page.route(/\/api\/v1\/admin\/accounts\?page=\d+$/u, (route) => {
      if (denied) return route.fulfill({ status: 403 });
      const p = Number(new URL(route.request().url()).searchParams.get("page"));
      return route.fulfill({
        json: {
          page: p,
          total: 51,
          items:
            p === 1
              ? Array.from({ length: 50 }, (_, i) => fixtureRow(i))
              : [fixtureRow(50)],
        },
      });
    });
    await directory
      .getByRole("button", { name: "Actualiser les comptes" })
      .click();
    await expect(
      directory.getByText("51 compte(s) · Page 1", { exact: true }),
    ).toBeVisible();
    await expect(
      directory.getByText(normalizedEmail + " (vous)", {
        exact: true,
      }),
    ).toHaveCount(0);
    await directory.getByRole("button", { name: "Page suivante" }).click();
    await expect(
      directory.getByText("fixture-50@fixture.invalid", { exact: true }),
    ).toBeVisible();
    await expect(
      directory.getByText("Utilisateur · Désactivé · MFA absent", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      directory.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();
    denied = true;
    await directory
      .getByRole("button", { name: "Actualiser les comptes" })
      .click();
    await expect(directory).toHaveCount(0);
    await page.unroute(/\/api\/v1\/admin\/accounts\?page=\d+$/u);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
