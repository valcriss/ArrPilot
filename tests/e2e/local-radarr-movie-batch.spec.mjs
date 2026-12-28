import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

test("grouped Radarr selection keeps exact sources and settings, confirms once and recovers independent receipts", async ({
  page,
}) => {
  test.setTimeout(60_000);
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
    const sources = [
      {
        id: "arr-00000000-0000-0000-0000-000000000001",
        kind: "radarr",
        name: "Radarr A fictif",
        state: "active-read-only",
        version: "7.0.3.10918",
        movieAdditionEnabled: true,
      },
      {
        id: "arr-00000000-0000-0000-0000-000000000002",
        kind: "radarr",
        name: "Radarr B fictif",
        state: "active-read-only",
        version: "7.0.3.10918",
        movieAdditionEnabled: true,
      },
    ];
    const settings = {
      profileId: 11,
      folderId: 31,
      tagIds: [],
      minimumAvailability: "announced",
      mode: "unmonitored",
    };
    const refs = {
      profiles: [{ id: 11, label: "HD" }],
      folders: [{ id: 31, label: "Films" }],
      tags: [],
    };
    const plan = {
      items: sources.map((s) => ({
        source: s.id,
        tmdbId: 420,
        selection: settings,
      })),
    };
    const ref = "11111111-2222-4333-8444-555555555555",
      digest = "a".repeat(64),
      children = [
        "66666666-7777-4888-8999-aaaaaaaaaaaa",
        "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      ];
    const calls = [];
    const outcomeEntries = () =>
      plan.items.map((e, i) => ({
        source: e.source,
        tmdbId: e.tmdbId,
        operationId: children[i],
        outcome: i === 0 ? "accepted" : "outcome-unknown",
        nativeMovieId: i === 0 ? 81 : null,
        searchRequested: false,
        download: "not-verified",
      }));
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
          json: { state: "listed", items: sources, truncated: false },
        });
      calls.push(q);
      if (q.action === "movie-addition-batch-prepare") {
        expect(q.query).toEqual(plan);
        return route.fulfill({
          json: {
            state: "batch-review",
            batchRef: ref,
            planDigest: digest,
            expiresInMs: 120000,
            confirmable: true,
            authorization: "confirmation-required",
            entries: plan.items.map((e, i) => ({
              source: e.source,
              tmdbId: e.tmdbId,
              outcome: "ready",
              movie: { title: "Film fictif " + i, year: 2025 },
              settings: {
                profile: refs.profiles[0],
                folder: refs.folders[0],
                tags: [],
                minimumAvailability: "announced",
                mode: "unmonitored",
                monitored: false,
                searchRequested: false,
              },
            })),
          },
        });
      }
      if (q.action === "movie-addition-batch-confirm") {
        expect(q.query).toEqual({ batchRef: ref, planDigest: digest });
        return route.fulfill({
          json: {
            state: "batch-result",
            batchRef: ref,
            planDigest: digest,
            entries: outcomeEntries(),
            fileEvidence: "not-checked",
            transfer: "not-verified",
          },
        });
      }
      if (q.action === "movie-addition-batch-receipts") {
        expect(q.query).toEqual({ batchRef: ref, plan });
        return route.fulfill({
          json: {
            state: "batch-receipts",
            batchRef: ref,
            planDigest: digest,
            absence: "not-established",
            entries: outcomeEntries().map((e, i) => ({
              source: e.source,
              tmdbId: e.tmdbId,
              operationId: e.operationId,
              state: "visible",
              receipt: {
                operationId: e.operationId,
                source: e.source,
                tmdbId: e.tmdbId,
                state: e.outcome,
                reason: i === 0 ? "native-accepted" : "transport-unknown",
                nativeMovieId: e.nativeMovieId,
                createdAtMs: 1000,
                updatedAtMs: 1001,
                searchRequested: false,
                download: "not-verified",
              },
            })),
          },
        });
      }
      return route.fulfill({ json: { state: "denied" } });
    });
    await page.route("**/api/v1/local/active-arr-review", (route) => {
      const q = route.request().postDataJSON();
      expect(q.review).toBe("radarr-prepare-addition");
      expect(q.query.source).toBe(q.draftId);
      const selection = q.query.selection;
      return route.fulfill({
        json: {
          state: selection ? "prepared" : "choose-settings",
          source: q.draftId,
          tmdbId: 420,
          movie: {
            tmdbId: 420,
            title: "Film fictif",
            year: 2025,
            imdbId: null,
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
                  minimumAvailability: "announced",
                  mode: "unmonitored",
                  monitored: false,
                  searchForMovie: false,
                  futureAutomaticSearchPossible: false,
                },
              }
            : {}),
        },
      });
    });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    for (const source of sources) {
      const row = page
        .getByText(new RegExp("^" + source.name + " · radarr · Active"))
        .locator("..");
      await row
        .getByText("Préparer l’ajout d’un film", { exact: true })
        .click();
      await row
        .getByRole("textbox", { name: "Identifiant TMDB du film" })
        .fill("420");
      await row
        .getByRole("button", { name: "Vérifier le film et les réglages" })
        .click();
      await row
        .getByRole("combobox", { name: "Profil de qualité" })
        .selectOption("11");
      await row
        .getByRole("combobox", { name: "Dossier racine" })
        .selectOption("31");
      await row
        .getByRole("combobox", { name: "Disponibilité minimale" })
        .selectOption("announced");
      await row
        .getByRole("combobox", { name: "Mode d’ajout" })
        .selectOption("unmonitored");
      await row
        .getByRole("button", { name: "Prévisualiser les réglages choisis" })
        .click();
      await row
        .getByRole("button", { name: "Ajouter à la sélection groupée" })
        .click();
    }
    const group = page
      .getByText("Sélection groupée de films", { exact: true })
      .locator("..");
    expect(calls).toEqual([]);
    await expect(
      group.getByRole("button", { name: "Confirmer les ajouts prêts du lot" }),
    ).toBeHidden();
    await group
      .getByRole("button", { name: "Préparer la revue du lot" })
      .click();
    await expect(group.getByText(/Prêt, confirmation requise/u)).toHaveCount(2);
    expect(calls.map((q) => q.action)).toEqual([
      "movie-addition-batch-prepare",
    ]);
    await group
      .getByRole("button", { name: "Confirmer les ajouts prêts du lot" })
      .click();
    await expect(group.getByText(/Ajout accepté/u)).toBeVisible();
    await expect(
      group.getByText(/Résultat inconnu, ne pas réessayer/u),
    ).toBeVisible();
    expect(calls.map((q) => q.action)).toEqual([
      "movie-addition-batch-prepare",
      "movie-addition-batch-confirm",
    ]);
    await expect(
      group.getByRole("button", { name: "Confirmer les ajouts prêts du lot" }),
    ).toBeHidden();
    const recovery = group.getByRole("textbox", {
      name: /Référence de récupération du lot/u,
    });
    expect(JSON.parse(await recovery.inputValue())).toEqual({
      batchRef: ref,
      plan,
    });
    await group
      .getByRole("button", { name: "Relire les reçus du lot" })
      .click();
    await expect(group.getByText(/Aucun ajout relancé/u)).toBeVisible();
    expect(calls.map((q) => q.action)).toEqual([
      "movie-addition-batch-prepare",
      "movie-addition-batch-confirm",
      "movie-addition-batch-receipts",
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
