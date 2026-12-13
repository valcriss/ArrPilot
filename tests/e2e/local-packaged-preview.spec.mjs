import process from "node:process";
import { spawn } from "node:child_process";
import { once } from "node:events";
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
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(demo.code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(
      page.getByText("Configuration locale privée :", { exact: false }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    await expect(
      page.getByRole("heading", { name: "Configurer une instance" }),
    ).toBeVisible();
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

    // The browser exercises the actual packaged setup UI. The real approved
    // HTTPS/OAuth path is exercised by arr-tls-channel.test.mjs separately.
    await expect(
      page.getByRole("button", { name: "Lire les profils et les dossiers" }),
    ).toHaveCount(0);
    const draftApi = "**/api/v1/demo/instance-drafts";
    await page.route(draftApi, async (route) => {
      const current = await route.fetch();
      const state = await current.json();
      await route.fulfill({
        response: current,
        json: { ...state, privateAdditionAvailable: true },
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
    let readyForSimulation = false;
    const rehearsalIds = [];
    await page.route(draftApi + "/private-addition", async (route) => {
      requests++;
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-arrpilot-csrf"]).toBeTruthy();
      const body = route.request().postDataJSON();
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
      expect(body.input.kind).toBe("sonarr");
      expect(body.input.source).toMatch(/^arr-/);
      if (body.kind === "references") {
        await route.fulfill({
          json: {
            ...body.input,
            profiles: {
              state: "available",
              rows: [{ id: 5, name: "Profil local" }],
            },
            folders: {
              state: "available",
              rows: [{ id: 8, path: "/test-series" }],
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
    await page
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
      name: "Titre à rechercher",
    });
    const submit = catalogue.getByRole("button", { name: "Chercher le titre" });
    await text.fill("Absent");
    await submit.click();
    await expect(
      catalogue.getByText("Aucune copie ne correspond à ce titre."),
    ).toBeVisible();
    await text.fill("Panne");
    await submit.click();
    await expect(catalogue.getByText("Catalogue indisponible.")).toBeVisible();
    await text.fill("Série");
    await submit.click();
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
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
