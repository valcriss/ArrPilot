/** Disposable, loopback-only browser regression for approved native Sonarr and Radarr. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const { AbortSignal, setTimeout, clearTimeout } = globalThis;
const expect = playwrightExpect.configure({ timeout: 15_000 });
const draftsPath = "/api/v1/demo/instance-drafts";
const cataloguePath = draftsPath + "/private-radarr-page";

export async function rehearseNativeWebCatalogue(
  sonarr,
  radarr,
  authority,
  radarrPauseFile,
) {
  const cleanup = [];
  let server;
  let browser;
  async function stopServer() {
    if (!server || server.exitCode !== null || server.signalCode !== null)
      return;
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    const watchdog = setTimeout(() => server.kill("SIGKILL"), 3000);
    try {
      await exited;
    } finally {
      clearTimeout(watchdog);
    }
  }

  try {
    const f = await localPreviewFixture({ after: (fn) => cleanup.push(fn) });
    const caPath = join(dirname(f.file), "native-web-ca.pem");
    const approvalPath = join(dirname(f.file), "native-web-approval.json");
    await writeFile(caPath, authority, { mode: 0o600, flag: "wx" });

    async function start(approved) {
      server = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL("./packaged-native-read-proof.mjs", import.meta.url),
          ),
          "--fixture-child",
        ],
        {
          env: {
            ...f.env,
            PATH: process.env.PATH,
            ...(approved
              ? {
                  NODE_EXTRA_CA_CERTS: caPath,
                  ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalPath,
                }
              : {}),
          },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const phase = approved ? "approved" : "setup";
      const [buffer] = await Promise.race([
        once(server.stdout, "data", {
          signal: AbortSignal.timeout(8000),
        }).catch((cause) => {
          throw new Error("Packaged Web " + phase + " startup timed out", {
            cause,
          });
        }),
        once(server, "close").then(([status, signal]) => {
          throw new Error(
            "Packaged Web " +
              phase +
              " exited before readiness (" +
              (signal ?? status) +
              ")",
          );
        }),
      ]);
      const origin = buffer.toString().trim();
      assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
      return origin;
    }

    browser = await chromium.launch();
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);

    async function login(origin) {
      await page.goto(origin);
      await page.getByLabel("Adresse e-mail").fill(f.email);
      await page.getByLabel("Mot de passe").fill(f.password);
      await page.getByRole("button", { name: "Continuer" }).click();
      const challenge = page.getByLabel("Code de vérification");
      await challenge.waitFor();
      const step = Math.floor(Date.now() / 30_000);
      await challenge.fill(localPreviewFixtureCode(step));
      await page.getByRole("button", { name: "Continuer" }).click();
      await page.getByRole("link", { name: "Configurer une instance" }).click();
      await expect(
        page.getByRole("heading", { name: "Configurer une instance" }),
      ).toBeVisible();
      return step;
    }

    const initial = await start(false);
    const step = await login(initial);
    const drafts = await (await page.request.get(initial + draftsPath)).json();
    assert.deepEqual(drafts.items, []);
    const pending = [];
    for (const [kind, name, fixture] of [
      ["sonarr", "Sonarr natif de recette", sonarr],
      ["radarr", "Radarr natif de recette", radarr],
    ]) {
      const saved = await page.request.post(initial + draftsPath, {
        headers: { Origin: initial, "X-ArrPilot-Csrf": drafts.csrf },
        data: { kind, name, baseUrl: fixture.baseUrl, apiKey: fixture.key },
      });
      assert.equal(saved.status(), 201);
      pending.push({
        draftId: (await saved.json()).id,
        baseUrl: fixture.baseUrl,
        address: fixture.address,
        keySha256: createHash("sha256").update(fixture.key).digest("hex"),
      });
    }
    const source = pending[1].draftId;
    const read = (origin, csrf, pageNumber, title) =>
      page.request.post(origin + cataloguePath, {
        headers: { Origin: origin, "X-ArrPilot-Csrf": csrf },
        data: { source, page: pageNumber, ...(title ? { title } : {}) },
      });
    assert.equal((await read(initial, drafts.csrf, 1)).status(), 404);

    await stopServer();
    await context.clearCookies();
    await writeFile(
      approvalPath,
      JSON.stringify({
        version: 1,
        sources: pending,
      }),
      { mode: 0o600, flag: "wx" },
    );
    const wait = (step + 1) * 30_000 + 250 - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const origin = await start(true);
    await login(origin);
    const list = await (await page.request.get(origin + draftsPath)).json();
    assert.equal(list.items.length, 2);
    assert.equal(list.privateReadAvailable, true);

    for (const kind of ["Sonarr", "Radarr"]) {
      await page
        .getByRole("checkbox", {
          name:
            "Sélectionner pour la lecture groupée : " +
            kind +
            " natif de recette",
        })
        .check();
    }
    const group = page.getByRole("region", {
      name: "Lecture groupée des sources privées",
    });
    await group
      .getByRole("button", {
        name: "Vérifier les approbations sélectionnées",
      })
      .click();
    await expect(
      group.getByText(
        "2 / 2 approbations vérifiées. Aucune source contactée.",
        { exact: true },
      ),
    ).toBeVisible();

    const seriesRow = page.getByRole("listitem").filter({
      hasText: "Sonarr natif de recette",
    });
    const readSeries = seriesRow.getByRole("button", {
      name: "Lire la source approuvée : Sonarr natif de recette",
    });
    const series = seriesRow.getByRole("region", {
      name: "Titres lus : Sonarr natif de recette",
    });
    await expect(series).toBeHidden();
    await group
      .getByRole("button", {
        name: "Aller à la lecture Sonarr : Sonarr natif de recette",
      })
      .click();
    await expect(readSeries).toBeFocused();
    await expect(series).toBeHidden();
    await group
      .getByRole("button", {
        name: "Ouvrir la recherche Radarr : Radarr natif de recette",
      })
      .click();
    await readSeries.click();
    await expect(series).toBeVisible();
    await expect(
      series.getByText("Titres 1 à 20 sur 100 · Page 1 sur 5."),
    ).toBeVisible();

    const row = page.getByRole("listitem").filter({
      hasText: "Radarr natif de recette",
    });
    const section = row.locator("details").filter({
      has: page.getByText("Parcourir le catalogue Radarr", { exact: true }),
    });
    await expect(section).toHaveAttribute("open", "");
    const search = section.getByRole("button", {
      name: "Rechercher",
      exact: true,
    });
    const rows = section.getByRole("listitem");
    const check = async (label, count) => {
      await expect(section.getByText(label, { exact: true })).toBeVisible();
      await expect(rows).toHaveCount(count);
    };
    await search.click();
    await check("Page 1 · 10000 films", 20);
    const first = await rows.first().textContent();
    await section.getByRole("button", { name: "Page suivante" }).click();
    await check("Page 2 · 10000 films", 20);
    assert.notEqual(await rows.first().textContent(), first);
    const target = section.getByRole("spinbutton", { name: "Numéro de page" });
    await expect(target).toHaveAttribute("max", "500");
    await target.fill("500");
    await section.getByRole("button", { name: "Aller à la page" }).click();
    await check("Page 500 · 10000 films", 20);
    await expect(
      rows
        .first()
        .getByText("Aucun fichier signalé par Radarr", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();

    await section
      .getByRole("searchbox", { name: "Titre ou identifiant TMDB" })
      .fill("tmdb:2000002002");
    await section
      .getByRole("combobox", { name: "Suivi" })
      .selectOption("unmonitored");
    await section
      .getByRole("combobox", { name: "État du fichier" })
      .selectOption("reported");
    await section.getByLabel("Résolution du fichier").selectOption("2160");

    await section.getByLabel("Début de période").fill("2024-01-02");
    await section.getByLabel("Fin de période").fill("2024-01-02");
    await section.getByLabel("Type de sortie").selectOption("digitalOn");
    await section.getByLabel("Statistiques des résultats").check();
    await expect(target).toBeDisabled();
    await expect(rows).toHaveCount(0);
    await search.click();
    await check("Page 1 · 1 films", 1);
    await expect(rows.first()).toContainText("Film fictif 2");
    await expect(
      rows.first().getByText("Fichier signalé par Radarr", { exact: true }),
    ).toBeVisible();
    const fileSummary = section.getByText(
      "Fichiers pour l’ensemble des résultats : signalés 1 · non signalés 0 · état inconnu 0",
      { exact: true },
    );
    await expect(fileSummary).toBeVisible();
    await expect(target).toBeDisabled();
    await expect(
      rows.first().getByText("Résolution déclarée : 2160p", { exact: true }),
    ).toBeVisible();
    await expect(rows.first().locator("time")).toHaveText("2024-01-02");
    const releaseSummary = section.getByText(
      "Pour cette période : 1 dans la période · 0 hors période · 0 sans date de sortie connue",
      { exact: true },
    );
    await expect(releaseSummary).toBeVisible();
    await expect(
      section.getByText("Statistiques de cette source", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByText("Genres (plusieurs par titre) :", { exact: false }),
    ).toContainText("science-fiction : 1");

    await expect(
      section.getByText("Film(s) suivis : 0 · non suivis : 1", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByText("Taille déclarée (sous-total connu) :", {
        exact: false,
      }),
    ).toContainText("fichiers avec taille : 1 · taille inconnue : 0");
    await expect(
      section.getByText("Ni occupation physique du disque", { exact: false }),
    ).toBeVisible();

    for (const sourceRow of [seriesRow, row]) {
      const queue = sourceRow.locator("details").filter({
        has: page.getByText("File de téléchargement", { exact: true }),
      });
      await queue.getByText("File de téléchargement", { exact: true }).click();
      await queue
        .getByRole("button", { name: "Prendre une référence" })
        .click();
      const queueStatus = queue.getByRole("status");
      await expect(queueStatus).toHaveText(
        /^Aucun transfert signalé\. · .+ UTC$/,
      );
      await expect(queueStatus.locator("time")).toHaveAttribute(
        "datetime",
        /^\d{4}-\d{2}-\d{2}T.+Z$/,
      );
      await expect(queue.getByRole("listitem")).toHaveCount(0);
      await expect(
        queue.getByText("Référence prise, aucune comparaison pour l’instant.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        queue.getByRole("button", { name: "Comparer avec la référence" }),
      ).toBeEnabled();
      assert.ok(!(await queue.innerText()).includes("qobs1."));
      await expect(
        queue.getByText("Sur cette page uniquement : 0 entrées", {
          exact: false,
        }),
      ).toBeVisible();
    }
    const pair = page.getByRole("region", {
      name: "Files de téléchargement sélectionnées",
    });
    await pair
      .getByRole("combobox", { name: "Première source" })
      .selectOption(list.items.find((item) => item.kind === "sonarr").id);
    await pair
      .getByRole("combobox", { name: "Deuxième source" })
      .selectOption(list.items.find((item) => item.kind === "radarr").id);
    const readQueues = pair.getByRole("button", {
      name: "Lire les deux files",
    });
    await readQueues.click();
    await expect(
      pair.getByText(
        "2 / 2 sources lues · 0 entrées signalées (non dédupliquées).",
        { exact: true },
      ),
    ).toBeVisible();
    for (const sourceRow of [seriesRow, row]) {
      const history = sourceRow.locator("details").filter({
        has: page.getByText("Historique des téléchargements", {
          exact: true,
        }),
      });
      await history
        .getByText("Historique des téléchargements", { exact: true })
        .click();
      await history.getByRole("button", { name: "Lire l’historique" }).click();
      await expect(
        history.getByText("Aucun événement signalé.", { exact: false }),
      ).toBeVisible();
      await expect(history.getByRole("listitem")).toHaveCount(0);
      await expect(
        history.getByText(
          "Identités natives sur cette page : 0/0 événements éligibles · groupes liés : 0",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        history.getByText("Sur cette page uniquement : 0 événements", {
          exact: false,
        }),
      ).toBeVisible();
    }
    for (const [sourceRow, sourceFixture] of [
      [seriesRow, sonarr],
      [row, radarr],
    ]) {
      const evidence = sourceRow
        .locator("details")
        .filter({ has: page.getByText("Suivi d’un média", { exact: true }) });
      if (sourceFixture.kind === "Radarr") {
        await rows
          .first()
          .getByRole("button", { name: "Choisir ce média" })
          .click();
      } else {
        await evidence.getByText("Suivi d’un média", { exact: true }).click();
        await evidence
          .getByRole("spinbutton")
          .fill(String(sourceFixture.evidenceId));
      }
      await expect(evidence.getByRole("spinbutton")).toHaveValue(
        String(sourceFixture.evidenceId),
      );
      await evidence
        .getByRole("combobox", { name: "Statut natif" })
        .selectOption("downloading");
      await evidence
        .getByRole("combobox", { name: "Protocole natif" })
        .selectOption("torrent");
      await evidence
        .getByRole("combobox", { name: "Type d’événement natif" })
        .selectOption("ignored-recorded");
      const evidenceResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            draftsPath + "/private-media-evidence" &&
          response.request().method() === "POST",
      );
      await evidence.getByRole("button", { name: "Lire le suivi" }).click();
      const nativeResponse = await evidenceResponse;
      const result = nativeResponse.ok() ? await nativeResponse.json() : null;
      // Only fixed outcome categories are needed to distinguish transport,
      // projection and browser rendering. Never log the native payload.
      const state = (value) =>
        ["observed", "partial", "unavailable"].includes(value)
          ? value
          : "invalid";
      process.stderr.write(
        JSON.stringify({
          fixture: sourceFixture.kind,
          status: nativeResponse.status(),
          evidence: state(result?.state),
          queue: state(result?.queue?.state),
          history: state(result?.history?.state),
        }) + "\n",
      );
      assert.equal(result?.state, "observed");
      assert.equal(result.queue.state, "observed");
      assert.equal(result.history.state, "observed");
      assert.deepEqual(result.history.nativeEventGroups, {
        scope: "current-history-page",
        eligibleEvents: 0,
        identityKnownEvents: 0,
        singletonIdentityEvents: 0,
        groups: [],
      });
      assert.equal(result.transferCorrelation, "not-established");
      assert.deepEqual(result.nativeTransferLinks, {
        scope: "current-queue-and-history-pages",
        linkableQueueEntries: 0,
        linkableHistoryEvents: 0,
        ambiguousQueueEntries: 0,
        links: [],
      });
      assert.deepEqual(result.queue.appliedFilters, {
        nativeStatus: "downloading",
        protocol: "torrent",
      });
      assert.deepEqual(result.history.appliedFilters, {
        event: "ignored-recorded",
      });
      await expect(evidence.getByRole("status")).toHaveText(
        "Observations disponibles.",
      );
      await expect(
        evidence.getByText("Fichier signalé par Arr", { exact: false }),
      ).toBeVisible();
      await expect(
        evidence.getByText("Aucune entrée signalée.", { exact: false }),
      ).toHaveCount(2);
      await expect(
        evidence.getByText("Sur cette page uniquement : 0 entrées", {
          exact: false,
        }),
      ).toBeVisible();
      await expect(
        evidence.getByText("Sur cette page uniquement : 0 événements", {
          exact: false,
        }),
      ).toBeVisible();
      await expect(
        evidence.getByText(
          "Aucun lien établi sur ces pages ; cela ne prouve pas une absence de transfert.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        evidence.getByText(
          "Identités natives sur cette page : 0/0 événements éligibles · groupes liés : 0",
          { exact: true },
        ),
      ).toBeVisible();
      await evidence.getByRole("spinbutton").fill("");
      await expect(
        evidence.getByText("Aucun lien établi sur ces pages", { exact: false }),
      ).toHaveCount(0);
      await expect(
        evidence.getByText("Fichier signalé par Arr", { exact: false }),
      ).toHaveCount(0);
      const releases = sourceRow.locator("details").filter({
        has: page.getByText("Recherche interactive de releases", {
          exact: true,
        }),
      });
      await releases
        .getByText("Recherche interactive de releases", { exact: true })
        .click();
      const target = sourceFixture.releaseTarget;
      if (target.kind === "film") {
        await releases
          .getByLabel("Identifiant natif du film")
          .fill(String(target.movieId));
      } else {
        await releases
          .getByLabel("Identifiant natif de la série")
          .fill(String(target.seriesId));
        await releases
          .getByLabel("Saison", { exact: true })
          .fill(String(target.seasonNumber));
        await releases
          .getByLabel("Épisode", { exact: true })
          .fill(String(target.episodeNumber));
      }
      const releaseResponse = () =>
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              draftsPath + "/private-release-search" &&
            response.request().method() === "POST",
        );
      const firstRelease = releaseResponse();
      await releases
        .getByRole("button", { name: "Rechercher les releases" })
        .click();
      const nativeRelease = await (await firstRelease).json();
      assert.equal(nativeRelease.status, "empty");
      assert.deepEqual(nativeRelease.target, target);
      assert.equal(nativeRelease.feedHealth, "unverified");
      await expect(releases.getByRole("status")).toHaveText(
        "Aucune ligne renvoyée par Arr ; état des indexeurs non confirmé.",
      );
      const nextRelease = releaseResponse();
      await releases.getByLabel("Résultats affichés").selectOption("all");
      const cachedRelease = await (await nextRelease).json();
      assert.equal(cachedRelease.status, "empty");
      assert.equal(cachedRelease.sessionId, nativeRelease.sessionId);
      assert.equal(cachedRelease.observedAt, nativeRelease.observedAt);
      await expect(releases.getByRole("status")).toHaveText(
        "Aucune ligne renvoyée par Arr ; état des indexeurs non confirmé.",
      );
    }
    const rendered = await page.content();
    assert.ok(!rendered.includes(radarr.key) && !rendered.includes(sonarr.key));

    // Pause only the disposable Radarr relay, after results are visible.
    // Sonarr stays available and Radarr's previous matches must not linger.
    await writeFile(radarrPauseFile, "", { mode: 0o600, flag: "wx" });
    try {
      await search.click();
      await expect(
        section.getByText("Catalogue indisponible.", { exact: true }),
      ).toBeVisible();
      await readQueues.click();
      await expect(
        pair.getByText(
          "1 / 2 sources lues · 0 entrées signalées (non dédupliquées).",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        pair
          .getByRole("region", { name: "File de la deuxième source" })
          .getByText("Source indisponible.", { exact: true }),
      ).toBeVisible();
      await expect(rows).toHaveCount(0);
      await expect(fileSummary).toHaveCount(0);
      await expect(releaseSummary).toHaveCount(0);
      await expect(target).toBeDisabled();
      await expect(
        series.getByText("Titres 1 à 20 sur 100 · Page 1 sur 5."),
      ).toBeVisible();
    } finally {
      await unlink(radarrPauseFile);
    }

    await search.click();
    await check("Page 1 · 1 films", 1);
    await expect(fileSummary).toBeVisible();

    await context.clearCookies();
    await search.click();
    await expect(fileSummary).toHaveCount(0);
    await expect(rows).toHaveCount(0);
    await expect(
      section.getByText("Accès à vérifier de nouveau.", { exact: true }),
    ).toBeVisible();
    assert.equal((await read(origin, list.csrf, 500)).status(), 401);
    return {
      webSonarr: "verified",
      series: 100,
      webRadarr: "verified",
      total: 10_000,
      lastPage: 500,
      filtered: 1,
      radarrOutage: "cleared-and-retried",
    };
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        await stopServer();
      } finally {
        for (const work of cleanup.reverse()) await work();
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { fixtures, authority, mode, radarrPauseFile } = JSON.parse(
    readFileSync(0, "utf8"),
  );
  assert.equal(mode, "web");
  assert.match(
    radarrPauseFile,
    /\/arrpilot-verified-native-[^/]+\/radarr-paused$/u,
  );
  const radarr = fixtures.find(({ kind }) => kind === "Radarr");
  const sonarr = fixtures.find(({ kind }) => kind === "Sonarr");
  assert.ok(sonarr && radarr, "Both isolated native fixtures are required");
  process.stdout.write(
    JSON.stringify(
      await rehearseNativeWebCatalogue(
        sonarr,
        radarr,
        authority,
        radarrPauseFile,
      ),
    ) + "\n",
  );
}
