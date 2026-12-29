import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import process from "node:process";
import { expect, test } from "@playwright/test";

test("grouped Sonarr series selection keeps exact sources and settings, confirms once and recovers independent receipts", async ({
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
        kind: "sonarr",
        name: "Sonarr A fictif",
        state: "active-read-only",
        version: "4.0.20.3014",
        seriesAdditionEnabled: true,
      },
      {
        id: "arr-00000000-0000-0000-0000-000000000002",
        kind: "sonarr",
        name: "Sonarr B fictif",
        state: "active-read-only",
        version: "4.0.20.3014",
        seriesAdditionEnabled: true,
      },
    ];
    const settings = {
      profileId: 11,
      folderId: 31,
      tagIds: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    };
    const refs = {
      profiles: [{ id: 11, label: "HD" }],
      folders: [{ id: 31, label: "Series" }],
      tags: [],
    };
    const plan = {
      items: sources.map((s) => ({
        source: s.id,
        tvdbId: 420,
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
        tvdbId: e.tvdbId,
        operationId: children[i],
        outcome: i === 0 ? "accepted" : "outcome-unknown",
        nativeSeriesId: i === 0 ? 81 : null,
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
      if (q.action === "series-addition-batch-prepare") {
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
              tvdbId: e.tvdbId,
              outcome: "ready",
              series: { title: "Série fictive " + i, year: 2025 },
              settings: {
                profile: refs.profiles[0],
                folder: refs.folders[0],
                tags: [],
                seriesType: "standard",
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
            })),
          },
        });
      }
      if (q.action === "series-addition-batch-confirm") {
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
      if (q.action === "series-addition-batch-receipts") {
        expect(q.query).toEqual({ batchRef: ref, plan });
        return route.fulfill({
          json: {
            state: "batch-receipts",
            batchRef: ref,
            planDigest: digest,
            absence: "not-established",
            entries: outcomeEntries().map((e, i) => ({
              source: e.source,
              tvdbId: e.tvdbId,
              operationId: e.operationId,
              state: "visible",
              receipt: {
                operationId: e.operationId,
                source: e.source,
                tvdbId: e.tvdbId,
                state: e.outcome,
                reason: i === 0 ? "native-accepted" : "transport-unknown",
                nativeSeriesId: e.nativeSeriesId,
                createdAtMs: 1000,
                updatedAtMs: 1001,
                monitoring:
                  i === 0 ? "series-reported-unmonitored" : "not-verified",
                episodes: "not-verified",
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
      const envelope = route.request().postDataJSON();
      expect(envelope.action).toBe("review");
      expect(envelope.review).toBe("sonarr-prepare-addition");
      const q = envelope.query;
      expect(envelope.draftId).toBe(q.source);
      expect(sources.map((v) => v.id)).toContain(q.source);
      expect(q.tvdbId).toBe(420);
      const selection = q.selection;
      return route.fulfill({
        json: {
          state: selection ? "prepared" : "choose-settings",
          source: q.source,
          tvdbId: 420,
          series: {
            tvdbId: 420,
            title: "Série fictive",
            year: 2025,
            seriesType: "standard",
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
                  seriesType: "standard",
                  seasonFolder: true,
                  mode: "unmonitored",
                  plan: {
                    selectedSeasons: [],
                    seasonFlags: [0, 1, 2].map((seasonNumber) => ({
                      seasonNumber,
                      monitored: false,
                    })),
                    monitorNewItems: "none",
                    nativeMonitor: "none",
                    monitored: false,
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
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    for (const source of sources) {
      const row = page
        .getByText(new RegExp("^" + source.name + " · sonarr · Active"))
        .locator("..");
      await row
        .getByText("Préparer l’ajout d’une série", { exact: true })
        .click();
      await row
        .getByRole("textbox", { name: "Identifiant TVDB de la série" })
        .fill("420");
      await row
        .getByRole("button", { name: "Vérifier la série et les réglages" })
        .click();
      await row
        .getByRole("combobox", { name: "Profil de qualité" })
        .selectOption("11");
      await row
        .getByRole("combobox", { name: "Dossier racine" })
        .selectOption("31");
      await row
        .getByRole("combobox", { name: "Type de série" })
        .selectOption("standard");
      await row
        .getByRole("combobox", { name: "Saisons à suivre" })
        .selectOption("none");
      await row
        .getByRole("checkbox", { name: "Surveiller les nouvelles saisons" })
        .uncheck();
      await row
        .getByRole("combobox", { name: "Mode d’ajout" })
        .selectOption("unmonitored");
      await row
        .getByRole("button", { name: "Prévisualiser la sélection des saisons" })
        .click();
      await row
        .getByRole("button", {
          name: "Ajouter à la sélection groupée de séries",
        })
        .click();
    }
    const group = page
      .getByText("Sélection groupée de séries", { exact: true })
      .locator("..");
    expect(calls).toEqual([]);
    await expect(
      group.getByRole("button", {
        name: "Confirmer les ajouts de séries prêts du lot",
      }),
    ).toBeHidden();
    await group
      .getByRole("button", { name: "Préparer la revue du lot de séries" })
      .click();
    await expect(group.getByText(/Prêt, confirmation requise/u)).toHaveCount(2);
    expect(calls.map((q) => q.action)).toEqual([
      "series-addition-batch-prepare",
    ]);
    await group
      .getByRole("button", {
        name: "Confirmer les ajouts de séries prêts du lot",
      })
      .click();
    await expect(group.getByText(/Ajout accepté/u)).toBeVisible();
    await expect(
      group.getByText(/Résultat inconnu, ne pas réessayer/u),
    ).toBeVisible();
    expect(calls.map((q) => q.action)).toEqual([
      "series-addition-batch-prepare",
      "series-addition-batch-confirm",
    ]);
    await expect(
      group.getByRole("button", {
        name: "Confirmer les ajouts de séries prêts du lot",
      }),
    ).toBeHidden();
    const recovery = group.getByRole("textbox", {
      name: /Référence de récupération du lot/u,
    });
    expect(JSON.parse(await recovery.inputValue())).toEqual({
      batchRef: ref,
      plan,
    });
    await group
      .getByRole("button", { name: "Relire les reçus du lot de séries" })
      .click();
    await expect(group.getByText(/Aucun ajout relancé/u)).toBeVisible();
    expect(calls.map((q) => q.action)).toEqual([
      "series-addition-batch-prepare",
      "series-addition-batch-confirm",
      "series-addition-batch-receipts",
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
