import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { URLSearchParams } from "node:url";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

async function login(page, demo, account) {
  await page.goto(demo.url);
  await page.getByLabel("Adresse e-mail").fill(account.email);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Continuer" }).click();
  const code = page.getByLabel("Code de vérification");
  await expect(code).toBeVisible();
  expect(
    (await page.request.get(demo.url + "/api/v1/demo/library")).status(),
  ).toBe(401);
  await code.fill(
    execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim(),
  );
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(demo.url + "/");
}

async function callMcp(request, demo, token, name, args = {}) {
  const mcp = await request.post(demo.mcpUrl, {
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: "Bearer " + token,
      "MCP-Protocol-Version": "2025-11-25",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    },
  });
  expect(mcp.status()).toBe(200);
  const body = await mcp.text();
  const data = mcp.headers()["content-type"]?.startsWith("text/event-stream")
    ? body
        .split("\n")
        .find((line) => line.startsWith("data: "))
        ?.slice(6)
    : body;
  expect(data).toBeTruthy();
  return JSON.parse(data).result;
}

async function readMcp(request, demo, token, name, args = {}) {
  const result = await callMcp(request, demo, token, name, args);
  expect(result.isError).not.toBe(true);
  return result.structuredContent;
}

async function libraryFor(page, request, demo, token) {
  const web = await page.request.get(demo.url + "/api/v1/demo/library");
  expect(web.status()).toBe(200);
  const webLibrary = await web.json();
  expect(
    await readMcp(request, demo, token, "list_demo_library_sources"),
  ).toEqual(webLibrary);
  return webLibrary;
}

test("rehearse Sonarr and Radarr drafts, then verify observer scope in Web and MCP", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const draftApi = demo.url + "/api/v1/demo/instance-drafts";
    const original =
      await test.step("Se connecter avec le second facteur et comparer la médiathèque de départ", async () => {
        await login(page, demo, demo);
        return libraryFor(page, request, demo, demo.fixtureMcpToken);
      });
    await page.getByRole("link", { name: "Configurer une instance" }).click();
    for (const [kind, title, profile, folder] of [
      ["sonarr", "Séries de recette", "11", "31"],
      ["radarr", "Films de recette", "21", "42"],
    ]) {
      await test.step("Préparer et vérifier le brouillon " + kind, async () => {
        await page.getByLabel("Type", { exact: true }).selectOption(kind);
        await page.getByLabel("Nom", { exact: true }).fill(title);
        await page
          .getByLabel("Adresse de base (facultative)")
          .fill("https://" + kind + ".example.invalid/");
        await page
          .getByLabel("Clé API (facultative)")
          .fill("fixture-" + kind + "-test-only");
        await page
          .getByRole("button", { name: "Enregistrer le brouillon" })
          .click();
        const row = page.locator("#draft-rows > li").filter({ hasText: title });
        await expect(row).toContainText("Brouillon");
        await row
          .getByRole("button", { name: "Préparer les réglages : " + title })
          .click();
        await page
          .getByRole("button", { name: "Tester la connexion de démonstration" })
          .click();
        await expect(
          page.getByLabel("Brouillon de destination").locator("option:checked"),
        ).toHaveText(title);
        await page
          .getByLabel("Profil de qualité de test")
          .selectOption(profile);
        await page.getByLabel("Dossier racine de test").selectOption(folder);
        await page
          .getByRole("button", {
            name: "Enregistrer les réglages de démonstration",
          })
          .click();
        await expect(row).toContainText("Réglages de démo :");
        await row
          .getByRole("button", { name: "Vérifier la préparation : " + title })
          .click();
        await expect(row.getByRole("status")).toHaveText(
          "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
        );
      });
    }
    await test.step("Refuser le profil Sonarr retiré, puis choisir explicitement son remplaçant", async () => {
      const title = "Séries de recette";
      const row = page.locator("#draft-rows > li").filter({ hasText: title });
      const readDrafts = async () => {
        const response = await page.request.get(draftApi);
        expect(response.status()).toBe(200);
        return (await response.json()).items;
      };
      const before = await readDrafts();
      const saved = before.find((item) => item.name === title);
      expect(saved.demoDefaults.profile.id).toBe(11);
      await row
        .getByRole("button", { name: "Préparer les réglages : " + title })
        .click();
      const probe = page.getByRole("button", {
        name: "Tester la connexion de démonstration",
      });
      const profile = page.getByLabel("Profil de qualité de test");
      const folder = page.getByLabel("Dossier racine de test");
      const save = page.getByRole("button", {
        name: "Enregistrer les réglages de démonstration",
      });
      await probe.click();
      await profile.selectOption("11");
      await folder.selectOption("31");

      const omitted = once(child, "message");
      child.send("omit-fixture-sonarr-hd-profile");
      expect(await omitted).toEqual(["fixture-sonarr-hd-profile-omitted"]);
      await save.click();
      await expect(
        page.getByText(
          "Le profil de qualité n’est plus disponible. Relance le test et choisis un autre profil.",
          { exact: true },
        ),
      ).toBeVisible();

      const verify = row.getByRole("button", {
        name: "Vérifier la préparation : " + title,
      });
      await verify.click();
      await expect(row.getByRole("status")).toHaveText(
        "Le profil de qualité n’est plus disponible. Relance le test et choisis un autre profil.",
      );
      expect(await readDrafts()).toEqual(before);

      await probe.click();
      await expect(profile.locator('option[value="12"]')).toHaveText(
        "Séries UHD",
      );
      await expect(profile.locator('option[value="11"]')).toHaveCount(0);
      await expect(profile).toHaveValue("");
      await expect(save).toBeDisabled();
      await profile.selectOption("12");
      await folder.selectOption("31");
      await save.click();
      await expect(row).toContainText("Réglages de démo : Séries UHD");
      await verify.click();
      await expect(row.getByRole("status")).toHaveText(
        "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
      );
      const after = await readDrafts();
      expect(after.find((item) => item.id === saved.id)).toMatchObject({
        state: "draft",
        demoDefaults: {
          profile: { id: 12, name: "Séries UHD" },
          folder: saved.demoDefaults.folder,
        },
      });
      expect(after.filter((item) => item.id !== saved.id)).toEqual(
        before.filter((item) => item.id !== saved.id),
      );
    });
    await test.step("Distinguer le dossier retiré de la lecture indisponible", async () => {
      async function changeFixture(command, acknowledgement) {
        const pending = once(child, "message");
        child.send(command);
        expect(await pending).toEqual([acknowledgement]);
      }
      const before = (await (await page.request.get(draftApi)).json()).items;
      async function verify(title, message) {
        const row = page.locator("#draft-rows > li").filter({ hasText: title });
        await row
          .getByRole("button", { name: "Vérifier la préparation : " + title })
          .click();
        await expect(row.getByRole("status")).toHaveText(message);
      }
      await changeFixture(
        "omit-fixture-radarr-family-folder",
        "fixture-radarr-family-folder-omitted",
      );
      await verify(
        "Films de recette",
        "Le dossier racine n’est plus disponible. Relance le test et choisis un autre dossier.",
      );
      await changeFixture(
        "pause-fixture-sonarr-profiles",
        "fixture-sonarr-profiles-mode-changed",
      );
      await verify(
        "Séries de recette",
        "Serveur de test indisponible. Les réglages enregistrés n’ont pas été modifiés.",
      );
      await changeFixture(
        "resume-fixture-sonarr-profiles",
        "fixture-sonarr-profiles-mode-changed",
      );
      await verify(
        "Séries de recette",
        "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
      );
      const after = await page.request.get(draftApi);
      expect(after.status()).toBe(200);
      expect((await after.json()).items).toEqual(before);
    });
    await test.step("Vérifier que les brouillons n’ajoutent aucune source à la médiathèque", async () => {
      await page.reload();
      const saved = await (await page.request.get(draftApi)).json();
      expect(saved.items).toHaveLength(2);
      for (const draft of saved.items) {
        expect(draft).toMatchObject({
          state: "draft",
          hasApiKey: true,
          demoDefaults: { provenance: "local-fixture" },
        });
        expect(JSON.stringify(original)).not.toContain(draft.id);
      }
      expect(
        await libraryFor(page, request, demo, demo.fixtureMcpToken),
      ).toEqual(original);
    });
    await test.step("Filtrer une source en panne sans recalculer la santé", async () => {
      await page.goto(demo.url);
      await page
        .getByRole("button", { name: "Instances", exact: true })
        .click();
      const healthPath = demo.url + "/api/v1/demo/library/health";
      const choice = page.getByLabel("Source du diagnostic");
      await expect(
        choice.locator('option[value="sonarr-offline"]'),
      ).toHaveCount(1);
      const checks = [];
      page.on("request", (req) => {
        if (req.url() === healthPath) checks.push(req.method());
      });
      await choice.selectOption("sonarr-offline");
      await expect(
        page.getByRole("group", { name: "sonarr-offline", exact: true }),
      ).toContainText("Inaccessible");
      await expect(
        page.getByRole("group", { name: "sonarr-main", exact: true }),
      ).toHaveCount(0);
      const destination = page.locator("details.demo-destination");
      await destination.getByText("Aperçu de la destination").click();
      await expect(destination.getByRole("status")).toHaveText(
        "Plusieurs instances sont disponibles. Choisis la destination.",
      );
      await destination
        .getByLabel("Défaut de l’installation")
        .selectOption("sonarr-main");
      await expect(destination.getByRole("status")).toHaveText(
        "Destination : sonarr-main (Défaut de l’installation)",
      );
      const settings = destination.getByRole("group", {
        name: "Réglages fictifs de cette instance",
      });
      const profile = settings.getByLabel("Profil demandé");
      const folder = settings.getByLabel("Dossier demandé");
      await expect(
        settings.getByText("HD · sonarr-main (Défaut de l’instance)", {
          exact: true,
        }),
      ).toBeVisible();
      await settings
        .getByLabel("Simuler une préférence pour ces réglages")
        .check();
      await expect(
        settings.getByText("UHD · sonarr-main (Préférence utilisateur)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        settings.getByText(
          "/demo/sonarr-main/archive (Préférence utilisateur)",
          { exact: true },
        ),
      ).toBeVisible();
      await profile.selectOption("11");
      await folder.selectOption("31");
      await expect(
        settings.getByText("HD · sonarr-main (Choix explicite)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        settings.getByText("/demo/sonarr-main/media (Choix explicite)", {
          exact: true,
        }),
      ).toBeVisible();
      await destination
        .getByLabel("Préférence utilisateur")
        .selectOption("sonarr-east");
      await expect(destination.getByRole("status")).toHaveText(
        "Destination : sonarr-east (Préférence utilisateur)",
      );
      await expect(profile).toHaveValue("");
      await expect(folder).toHaveValue("");
      await expect(
        settings.getByLabel("Simuler une préférence pour ces réglages"),
      ).not.toBeChecked();
      await expect(profile.locator('option[value="11"]')).toHaveText(
        "HD · sonarr-east",
      );
      await expect(folder.locator('option[value="31"]')).toHaveText(
        "/demo/sonarr-east/media",
      );
      await expect(
        settings.getByText("HD · sonarr-east (Défaut de l’instance)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        settings.getByText("/demo/sonarr-east/media (Défaut de l’instance)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(settings).not.toContainText("sonarr-main");
      await destination
        .getByLabel("Instance demandée")
        .selectOption("sonarr-main");
      await expect(destination.getByRole("status")).toHaveText(
        "Destination : sonarr-main (Instance demandée)",
      );
      await destination
        .getByLabel("Instance demandée")
        .selectOption("sonarr-offline");
      await expect(destination.getByRole("status")).toHaveText(
        "L’instance demandée n’est pas disponible pour ce choix. Aucune autre instance sélectionnée.",
      );
      await expect(settings).toHaveCount(0);
      // Delay a legitimate old response while switching to another destination.
      const mainCatalogUrl =
        demo.url + "/api/v1/demo/destination-settings?source=sonarr-main";
      const reached = Promise.withResolvers();
      const release = Promise.withResolvers();
      await page.route(mainCatalogUrl, async (route) => {
        const originalCatalog = await route.fetch();
        reached.resolve(originalCatalog.status());
        await release.promise;
        // The browser may already have canceled the request on switching.
        await route
          .fulfill({ response: originalCatalog })
          .catch(() => undefined);
      });
      try {
        await destination
          .getByLabel("Instance demandée")
          .selectOption("sonarr-main");
        expect(await reached.promise).toBe(200);
        await destination
          .getByLabel("Instance demandée")
          .selectOption("sonarr-east");
        await expect(profile.locator('option[value="11"]')).toHaveText(
          "HD · sonarr-east",
        );
      } finally {
        release.resolve();
        await page.unroute(mainCatalogUrl);
      }
      await expect(settings).not.toContainText("sonarr-main");
      await test.step("Garder les profils si aucun dossier n’est configuré, puis récupérer après un refus", async () => {
        let responseMode = "empty";
        const destinationReads = [];
        await page.route(mainCatalogUrl, async (route) => {
          destinationReads.push(route.request().method());
          if (responseMode === "unavailable") {
            await route.fulfill({ status: 503 });
          } else if (responseMode === "empty") {
            const response = await route.fetch();
            const native = await response.json();
            expect(native.folders.length).toBeGreaterThan(0);
            await route.fulfill({ response, json: { ...native, folders: [] } });
          } else {
            await route.continue();
          }
        });
        try {
          const requested = destination.getByLabel("Instance demandée");
          await requested.selectOption("sonarr-main");
          await expect(folder).toBeDisabled();
          await expect(folder.locator("option:checked")).toHaveText(
            "Aucun dossier racine configuré",
          );
          await expect(profile).toBeEnabled();
          await profile.selectOption("12");
          await expect(
            settings.getByText("UHD · sonarr-main (Choix explicite)", {
              exact: true,
            }),
          ).toBeVisible();
          await expect(
            settings.getByText(
              "Il faut un profil et un dossier racine pour compléter cet aperçu.",
              { exact: true },
            ),
          ).toBeVisible();

          await page.getByLabel("Langue", { exact: true }).selectOption("en");
          const englishFolder = destination.getByLabel("Requested root folder");
          await expect(englishFolder).toBeDisabled();
          await expect(englishFolder.locator("option:checked")).toHaveText(
            "No root folders configured",
          );
          await expect(
            destination.getByText(
              "A quality profile and a root folder are needed to complete this preview.",
              { exact: true },
            ),
          ).toBeVisible();
          await page.getByLabel("Language", { exact: true }).selectOption("fr");

          responseMode = "unavailable";
          await requested.selectOption("sonarr-east");
          await expect(folder).toBeEnabled();
          await requested.selectOption("sonarr-main");
          await expect(destination.getByRole("alert")).toHaveText(
            "Impossible de relire les profils et dossiers de cette instance de test.",
          );
          await expect(folder).toHaveCount(0);
          await expect(profile).toHaveCount(0);
          await expect(
            destination.getByText("Aucun dossier racine configuré", {
              exact: true,
            }),
          ).toHaveCount(0);

          responseMode = "restored";
          await destination
            .getByRole("button", { name: "Réessayer la lecture" })
            .click();
          await expect(folder).toBeEnabled();
          await expect(profile).toHaveValue("");
          await expect(folder.locator('option[value="31"]')).toHaveText(
            "/demo/sonarr-main/media",
          );
          await expect(destination.getByRole("alert")).toHaveCount(0);
          expect(destinationReads).toEqual(["GET", "GET", "GET"]);
        } finally {
          await page.unroute(mainCatalogUrl);
        }
      });
      expect(checks).toEqual([]);
      const web = await (await page.request.get(healthPath)).json();
      const mcp = await readMcp(
        request,
        demo,
        demo.fixtureMcpToken,
        "list_demo_source_health",
        { source: "sonarr-offline" },
      );
      expect(mcp.sources).toStrictEqual(
        web.sources.filter(({ id }) => id === "sonarr-offline"),
      );
      expect(mcp.sources[0].state).toBe("unavailable");
      await page.goto(demo.url + "/configuration/instances");
    });
    await test.step("Chercher un titre homonyme et prévisualiser seulement le film choisi", async () => {
      await page.goto(demo.url);
      await page.getByRole("button", { name: "Films", exact: true }).click();
      const panel = page.getByRole("region", {
        name: "Rechercher un film fictif",
      });
      const title = panel.getByLabel("Titre à rechercher");
      const year = panel.getByLabel("Année (facultative)");
      const find = panel.getByRole("button", {
        name: "Rechercher dans la démo",
      });
      const preparation = panel.locator("details.demo-destination");
      const reads = [];
      const track = (request) => {
        if (
          request.url().startsWith(demo.url + "/api/v1/demo/library/health") ||
          request
            .url()
            .startsWith(demo.url + "/api/v1/demo/destination-settings") ||
          request.method() !== "GET"
        ) {
          reads.push([request.method(), request.url()]);
        }
      };
      page.on("request", track);
      try {
        await expect(find).toBeDisabled();
        await title.fill("signal d'ambre");
        await find.click();
        const older = panel.getByRole("radio", {
          name: "Le Signal d’Ambre (1989)",
        });
        const newer = panel.getByRole("radio", {
          name: "Le Signal d’Ambre (2025)",
        });
        await expect(older).not.toBeChecked();
        await expect(newer).not.toBeChecked();
        await expect(preparation).toHaveCount(0);
        expect(reads).toEqual([]);
        const toolName = "search_demo_movie_catalogue";
        const query = { title: "signal d'ambre" };
        const results = await readMcp(
          request,
          demo,
          demo.fixtureMcpToken,
          toolName,
          query,
        );
        expect(results).toEqual({
          source: "fictional-catalogue",
          matches: [
            { id: "demo-ambre-2025", title: "Le Signal d’Ambre", year: 2025 },
            { id: "demo-ambre-1989", title: "Le Signal d’Ambre", year: 1989 },
          ],
        });
        expect(await panel.getByRole("radio").count()).toBe(
          results.matches.length,
        );
        for (const { title, year } of results.matches) {
          await expect(
            panel.getByRole("radio", { name: title + " (" + year + ")" }),
          ).not.toBeChecked();
        }
        expect(
          await readMcp(request, demo, demo.fixtureMcpToken, toolName, {
            ...query,
            year: 1989,
          }),
        ).toEqual({
          source: "fictional-catalogue",
          matches: [results.matches[1]],
        });
        expect(
          await readMcp(request, demo, demo.fixtureMcpToken, toolName, {
            ...query,
            year: 1998,
          }),
        ).toEqual({
          source: "fictional-catalogue",
          matches: [],
        });
        expect(
          (
            await callMcp(request, demo, demo.fixtureMcpToken, toolName, {
              ...query,
              year: "1989",
            })
          ).structuredContent,
        ).toBeUndefined();
        const unauthenticated = await request.post(demo.mcpUrl, {
          headers: { Accept: "application/json, text/event-stream" },
          data: {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: toolName, arguments: query },
          },
        });
        expect(unauthenticated.status()).toBe(401);

        const previewTool = "preview_demo_movie_preparation";
        const selectedFilm = results.matches[1];
        const prepareAs = (token, source, intent, minimumAvailability) =>
          readMcp(request, demo, token, previewTool, {
            movieId: selectedFilm.id,
            ...(source === undefined ? {} : { source }),
            ...(intent === undefined ? {} : { intent }),
            ...(minimumAvailability === undefined
              ? {}
              : { minimumAvailability }),
          });
        const previewAdmin = (source, intent, minimumAvailability) =>
          prepareAs(demo.fixtureMcpToken, source, intent, minimumAvailability);
        expect(await previewAdmin()).toEqual({
          demo: true,
          preview: {
            state: "choose-destination",
            movie: selectedFilm,
            choices: ["radarr-main", "radarr-west"],
          },
        });
        expect(await previewAdmin("radarr-main")).toEqual({
          demo: true,
          preview: {
            state: "preview",
            movie: selectedFilm,
            destination: "radarr-main",
            profile: { id: 11, label: "HD · radarr-main" },
            folder: { id: 31, label: "/demo/radarr-main/media" },
            intent: null,
            minimumAvailability: null,
            registration: { state: "not-registered" },
            tagPreview: {
              state: "not-requested",
              options: [
                { id: 81, label: "Découverte" },
                { id: 82, label: "À revoir" },
              ],
            },
            summary: {
              state: "missing-choices",
              missing: ["intent", "minimumAvailability"],
            },
          },
        });
        expect(await previewAdmin("sonarr-main")).toEqual({
          demo: true,
          preview: { state: "destination-unavailable", movie: selectedFilm },
        });
        expect(
          await readMcp(request, demo, demo.fixtureMcpToken, previewTool, {
            movieId: "demo-unknown",
          }),
        ).toEqual({
          demo: true,
          preview: { state: "unknown-film" },
        });
        const readAsObserver = () =>
          callMcp(
            request,
            demo,
            demo.fixtureObserver.mcpToken,
            toolName,
            query,
          );
        const denied = await readAsObserver();
        expect(denied.isError).toBe(true);
        expect(denied.structuredContent).toBeUndefined();
        const { csrf } = await (await page.request.get(draftApi)).json();
        async function grantRadarr(allow) {
          const outcome = await page.request.post(
            demo.url + "/api/v1/demo/observer-access",
            {
              headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
              data: { sourceId: "radarr-main", expected: !allow, allow },
            },
          );
          expect(outcome.status()).toBe(204);
        }
        await grantRadarr(true);
        try {
          expect((await readAsObserver()).structuredContent).toEqual(results);
          expect(
            await prepareAs(demo.fixtureObserver.mcpToken, "radarr-west"),
          ).toEqual({
            demo: true,
            preview: { state: "destination-unavailable", movie: selectedFilm },
          });
          expect(await prepareAs(demo.fixtureObserver.mcpToken)).toEqual(
            await previewAdmin("radarr-main"),
          );
        } finally {
          await grantRadarr(false);
        }
        expect(await readAsObserver()).toEqual(denied);
        expect(
          await prepareAs(
            demo.fixtureObserver.mcpToken,
            "radarr-main",
            "monitor-and-search",
            "released",
          ),
        ).toEqual({
          demo: true,
          preview: { state: "destination-unavailable", movie: selectedFilm },
        });

        await older.check();
        await expect(
          panel.getByText("Film sélectionné : Le Signal d’Ambre (1989)", {
            exact: true,
          }),
        ).toBeVisible();
        const requested = preparation.getByLabel("Instance demandée");
        await expect(preparation.getByRole("status")).toHaveText(
          "Plusieurs instances sont disponibles. Choisis la destination.",
        );
        await expect(
          requested.locator('option[value="sonarr-main"]'),
        ).toHaveCount(0);
        await requested.selectOption("radarr-main");
        const profile = preparation.getByLabel("Profil demandé");
        await expect(profile.locator('option[value="11"]')).toHaveText(
          "HD · radarr-main",
        );
        await expect(
          preparation
            .getByLabel("Dossier demandé")
            .locator('option[value="31"]'),
        ).toHaveText("/demo/radarr-main/media");

        const intentField = panel.getByLabel(
          "Mode de surveillance et de recherche",
        );
        await expect(intentField).toHaveValue("");
        const futureSearch = panel.getByText(
          "Radarr peut encore lancer des recherches automatiques plus tard.",
          { exact: false },
        );
        const initialPreview = await previewAdmin("radarr-main");
        const summary = panel.getByRole("region", {
          name: "Bilan de la préparation",
        });
        await expect(summary.getByRole("listitem")).toHaveText([
          "Mode de surveillance et de recherche",
          "Seuil de disponibilité",
        ]);
        for (const [mode, label, monitored, initialSearch] of [
          [
            "monitor-and-search",
            "Surveillance et recherche initiale",
            true,
            true,
          ],
          ["manual-later", "Recherche manuelle plus tard", true, false],
          ["monitor-only", "Surveillance seule", true, false],
          ["unmonitored", "Non surveillé", false, false],
        ]) {
          await intentField.selectOption({ label });
          await expect(intentField).toHaveValue(mode);
          expect(await previewAdmin("radarr-main", mode)).toEqual({
            demo: true,
            preview: {
              ...initialPreview.preview,
              intent: { mode, monitored, initialSearch },
              summary: {
                state: "missing-choices",
                missing: ["minimumAvailability"],
              },
            },
          });
          await expect(summary.getByRole("listitem")).toHaveText([
            "Seuil de disponibilité",
          ]);
          if (monitored && !initialSearch) {
            await expect(futureSearch).toBeVisible();
          } else {
            await expect(futureSearch).toHaveCount(0);
          }
          await expect(profile.locator('option[value="11"]')).toHaveText(
            "HD · radarr-main",
          );
        }
        const invalidIntent = await callMcp(
          request,
          demo,
          demo.fixtureMcpToken,
          previewTool,
          {
            movieId: selectedFilm.id,
            source: "radarr-main",
            intent: "search-now",
          },
        );
        expect(invalidIntent.isError).toBe(true);
        expect(invalidIntent.structuredContent).toBeUndefined();

        const minimumField = panel.getByLabel("Seuil de disponibilité");
        await expect(minimumField).toHaveValue("");
        await expect(
          panel.getByText(
            "Un seuil demandé, pas une date confirmée ni la preuve qu’un fichier est disponible.",
            { exact: true },
          ),
        ).toBeVisible();
        for (const [minimumAvailability, label] of [
          ["theatrical", "Sortie en salle"],
          ["released", "Sortie numérique ou physique"],
        ]) {
          await minimumField.selectOption({ label });
          await expect(minimumField).toHaveValue(minimumAvailability);
          await expect(summary.getByRole("status")).toHaveText(
            "Réglages renseignés pour l’aperçu. Aucun ajout n’est autorisé ni lancé.",
          );
          await expect(intentField).toHaveValue("unmonitored");
          expect(
            await previewAdmin(
              "radarr-main",
              "unmonitored",
              minimumAvailability,
            ),
          ).toEqual({
            demo: true,
            preview: {
              ...initialPreview.preview,
              minimumAvailability,
              summary: { state: "consultative-only" },
              intent: {
                mode: "unmonitored",
                monitored: false,
                initialSearch: false,
              },
            },
          });
          await expect(profile.locator('option[value="11"]')).toHaveText(
            "HD · radarr-main",
          );
        }
        expect(await previewAdmin("radarr-main")).toEqual(initialPreview);
        const invalidMinimum = await callMcp(
          request,
          demo,
          demo.fixtureMcpToken,
          previewTool,
          {
            movieId: selectedFilm.id,
            source: "radarr-main",
            minimumAvailability: "today",
          },
        );
        expect(invalidMinimum.isError).toBe(true);
        expect(invalidMinimum.structuredContent).toBeUndefined();

        await newer.check();
        await expect(
          panel.getByText("Film sélectionné : Le Signal d’Ambre (2025)", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(requested).toHaveValue("");
        await expect(profile).toHaveCount(0);
        await expect(intentField).toHaveValue("");
        await intentField.selectOption("monitor-only");
        await expect(minimumField).toHaveValue("");
        await minimumField.selectOption("theatrical");

        await year.fill("1989");
        await expect(intentField).toHaveCount(0);
        await expect(minimumField).toHaveCount(0);
        await expect(preparation).toHaveCount(0);
        await expect(panel.getByRole("radio")).toHaveCount(0);
        await find.click();
        await expect(panel.getByRole("radio")).toHaveCount(1);
        await expect(older).not.toBeChecked();
        await expect(newer).toHaveCount(0);
        await year.fill("1998");
        await find.click();
        await expect(
          panel.getByText("Aucun titre fictif ne correspond.", { exact: true }),
        ).toBeVisible();

        expect(reads).toEqual([
          ["GET", demo.url + "/api/v1/demo/library/health"],
          [
            "GET",
            demo.url + "/api/v1/demo/destination-settings?source=radarr-main",
          ],
          ["GET", demo.url + "/api/v1/demo/library/health"],
        ]);
        expect(
          await libraryFor(page, request, demo, demo.fixtureMcpToken),
        ).toEqual(original);
      } finally {
        page.off("request", track);
      }
    });
    await test.step("Vérifier puis retirer le droit de lecture de l’observateur", async () => {
      observerContext = await browser.newContext({
        viewport: page.viewportSize(),
      });
      const observer = await observerContext.newPage();
      await login(observer, demo, demo.fixtureObserver);
      expect((await observer.request.get(draftApi)).status()).toBe(403);
      await expect(
        observer.getByText("Les Archives de l’Est", { exact: true }),
      ).toBeVisible();
      const observed = await libraryFor(
        observer,
        request,
        demo,
        demo.fixtureObserver.mcpToken,
      );
      expect(observed.sources.map(({ id }) => id)).toEqual(["sonarr-east"]);
      await observer
        .getByRole("button", { name: "Instances", exact: true })
        .click();
      const filter = observer.getByLabel("Source du diagnostic");
      await filter.selectOption("sonarr-east");
      await expect(
        observer.getByRole("group", { name: "sonarr-east", exact: true }),
      ).toBeVisible();
      const destination = observer.locator("details.demo-destination");
      await destination.getByText("Aperçu de la destination").click();
      await expect(destination.getByRole("status")).toHaveText(
        "Destination : sonarr-east (Seule instance compatible)",
      );
      const explicit = destination.getByLabel("Instance demandée");
      await expect(explicit.locator('option[value="sonarr-main"]')).toHaveCount(
        0,
      );
      await explicit.selectOption("sonarr-east");
      const settingsPath =
        demo.url + "/api/v1/demo/destination-settings?source=";
      expect(
        (await observer.request.get(settingsPath + "sonarr-main")).status(),
      ).toBe(404);
      expect(
        (await observer.request.get(settingsPath + "unknown-source")).status(),
      ).toBe(404);
      const observerHealth = (source) =>
        readMcp(
          request,
          demo,
          demo.fixtureObserver.mcpToken,
          "list_demo_source_health",
          { source },
        );
      expect(await observerHealth("sonarr-main")).toStrictEqual({
        sources: [],
      });
      expect(await observerHealth("unknown-source")).toStrictEqual({
        sources: [],
      });
      await page.goto(demo.url + "/configuration/instances");
      await page
        .getByRole("button", { name: "Retirer l’accès : Sonarr Est" })
        .click();
      await page
        .getByRole("button", {
          name: "Confirmer : retirer l’accès à Sonarr Est",
        })
        .click();
      await expect(
        page.getByRole("button", { name: "Accorder l’accès : Sonarr Est" }),
      ).toBeVisible();
      await observer.getByRole("button", { name: "Relire les états" }).click();
      await expect(
        observer.getByRole("status").filter({ hasText: "Source non visible" }),
      ).toBeVisible();
      await expect(filter.locator('option[value="sonarr-east"]')).toHaveCount(
        0,
      );
      await expect(
        observer.getByRole("group", { name: "sonarr-east", exact: true }),
      ).toHaveCount(0);
      await expect(destination.getByRole("status")).toHaveText(
        "L’instance demandée n’est pas disponible pour ce choix. Aucune autre instance sélectionnée.",
      );
      await expect(explicit.locator('option[value="sonarr-east"]')).toHaveCount(
        0,
      );
      expect(
        (await observer.request.get(settingsPath + "sonarr-east")).status(),
      ).toBe(404);
      expect(await observerHealth("sonarr-east")).toStrictEqual({
        sources: [],
      });
      await observer.reload();
      await expect(
        observer.getByText("Les Archives de l’Est", { exact: true }),
      ).toHaveCount(0);
      expect(
        (
          await libraryFor(
            observer,
            request,
            demo,
            demo.fixtureObserver.mcpToken,
          )
        ).sources,
      ).toEqual([]);
      expect(
        await libraryFor(page, request, demo, demo.fixtureMcpToken),
      ).toEqual(original);
    });
    await test.step("Vérifier une inscription sans fichier sur la seule destination choisie", async () => {
      await page.goto(demo.url);
      await page.getByRole("button", { name: "Films", exact: true }).click();
      const registrationPath = "/api/v1/demo/movie-registration";
      const movieId = "demo-ciel-papier-2025";
      const previewTool = "preview_demo_movie_preparation";
      const panel = page.getByRole("region", {
        name: "Rechercher un film fictif",
      });
      await panel.getByLabel("Titre à rechercher").fill("ciel de papier");
      await panel.getByLabel("Année (facultative)").fill("");
      await panel
        .getByRole("button", { name: "Rechercher dans la démo" })
        .click();
      await panel
        .getByRole("radio", { name: "Un ciel de papier (2025)" })
        .check();
      const destination = panel.getByLabel("Instance demandée");
      const requestedTags = [{ id: 81, label: "Découverte" }];
      const previewAs = (token, source, tagChoice) =>
        readMcp(request, demo, token, previewTool, {
          movieId,
          source,
          ...(tagChoice === undefined ? {} : { tagChoice }),
        });
      const registrationUrl = (source) =>
        demo.url +
        registrationPath +
        "?" +
        new URLSearchParams({ movieId, source });
      await destination.selectOption("radarr-main");
      await expect(
        panel.getByText("Film déjà enregistré, sans fichier dans la démo.", {
          exact: true,
        }),
      ).toBeVisible();
      const main = (await previewAs(demo.fixtureMcpToken, "radarr-main"))
        .preview;
      const summary = panel.getByRole("region", {
        name: "Bilan de la préparation",
      });
      await expect(summary.getByRole("status")).toHaveText(
        "Ce film est déjà enregistré ici. Aucun nouvel ajout n’est proposé.",
      );
      expect(main.summary).toEqual({ state: "already-registered" });
      const tags = panel.getByRole("group", {
        name: "Étiquettes facultatives",
      });
      const tag = tags.getByRole("checkbox", { name: "Découverte" });
      await expect(tag).toBeVisible();
      await expect(tag).not.toBeChecked();
      await expect(tags.getByText("Aucune étiquette demandée.")).toBeVisible();
      await tag.check();
      await expect(
        tags.getByText("Étiquettes retenues dans l’aperçu : Découverte."),
      ).toBeVisible();
      expect(
        (
          await previewAs(demo.fixtureMcpToken, "radarr-main", {
            source: "radarr-main",
            ids: [81],
          })
        ).preview.tagPreview,
      ).toEqual({
        ...main.tagPreview,
        state: "selected",
        selected: requestedTags,
      });
      expect(
        (
          await previewAs(demo.fixtureMcpToken, "radarr-main", {
            source: "radarr-main",
            ids: [99],
          })
        ).preview.tagPreview,
      ).toEqual({ ...main.tagPreview, state: "unknown-tag" });
      const duplicate = await callMcp(
        request,
        demo,
        demo.fixtureMcpToken,
        previewTool,
        {
          movieId,
          source: "radarr-main",
          tagChoice: { source: "radarr-main", ids: [81, 81] },
        },
      );
      expect(duplicate.isError).toBe(true);
      expect(duplicate.structuredContent).toBeUndefined();
      expect(main.registration).toEqual({
        state: "registered",
        hasFile: false,
      });
      expect(
        await (await page.request.get(registrationUrl("radarr-main"))).json(),
      ).toEqual(main.registration);
      await destination.selectOption("radarr-west");
      await expect(
        panel.getByText("Film déjà enregistré, sans fichier dans la démo.", {
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        panel.getByText("Film non enregistré dans cette destination de démo.", {
          exact: true,
        }),
      ).toBeVisible();
      expect(
        (await previewAs(demo.fixtureMcpToken, "radarr-west")).preview
          .registration,
      ).toEqual({ state: "not-registered" });

      await expect(tag).toHaveCount(0);
      await expect(
        tags.getByText(
          "Aucune étiquette proposée par cette destination de démo.",
        ),
      ).toBeVisible();
      const misplaced = (
        await previewAs(demo.fixtureMcpToken, "radarr-west", {
          source: "radarr-main",
          ids: [81],
        })
      ).preview;
      expect(misplaced.tagPreview).toEqual({
        state: "wrong-destination",
        options: [],
      });
      expect(misplaced.summary).toEqual({ state: "tag-choice-unresolved" });
      await destination.selectOption("radarr-main");
      await expect(tag).toBeVisible();
      await expect(tag).not.toBeChecked();
      await destination.selectOption("radarr-west");

      await expect(
        tags.getByText(
          "Aucune étiquette proposée par cette destination de démo.",
        ),
      ).toBeVisible();
      const healthUrl = demo.url + "/api/v1/demo/library/health";
      const { refreshToken } = await (await page.request.get(healthUrl)).json();
      async function changeHealth(scenario) {
        const response = await page.request.post(healthUrl, {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": refreshToken },
          data: { scenario },
        });
        expect(response.status()).toBe(204);
      }
      await changeHealth("failure");
      try {
        expect(
          (
            await page.request.get(
              demo.url + "/api/v1/demo/movie-tags?source=radarr-west",
            )
          ).status(),
        ).toBe(503);
        await panel
          .getByRole("button", {
            name: "Revérifier le film dans cette destination",
          })
          .click();
        await expect(
          panel.getByText(
            "Impossible de vérifier si le film est déjà enregistré.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(summary.getByRole("status")).toHaveText(
          "Le contrôle du doublon n’a pas abouti.",
        );
        await expect(
          tags.getByText("Liste des étiquettes indisponible."),
        ).toBeVisible();
        const unavailable = (
          await previewAs(demo.fixtureMcpToken, "radarr-west")
        ).preview;
        expect(unavailable).toEqual({
          state: "destination-unavailable",
          movie: main.movie,
        });
      } finally {
        await changeHealth("restore");
      }
      const [observer] = observerContext.pages();
      const { csrf } = await (await page.request.get(draftApi)).json();
      async function grant(allow) {
        expect(
          (
            await page.request.post(demo.url + "/api/v1/demo/observer-access", {
              headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
              data: { sourceId: "radarr-main", expected: !allow, allow },
            })
          ).status(),
        ).toBe(204);
      }
      expect(
        (await observer.request.get(registrationUrl("radarr-main"))).status(),
      ).toBe(404);
      await grant(true);
      try {
        expect(
          (
            await observer.request.get(
              demo.url + "/api/v1/demo/movie-tags?source=radarr-main",
            )
          ).status(),
        ).toBe(200);
        expect(
          (
            await observer.request.get(
              demo.url + "/api/v1/demo/movie-tags?source=radarr-west",
            )
          ).status(),
        ).toBe(404);
        expect(
          await (
            await observer.request.get(registrationUrl("radarr-main"))
          ).json(),
        ).toEqual(main.registration);
        expect(
          (await previewAs(demo.fixtureObserver.mcpToken, "radarr-main"))
            .preview.registration,
        ).toEqual(main.registration);
        expect(
          (await observer.request.get(registrationUrl("radarr-west"))).status(),
        ).toBe(404);
      } finally {
        await grant(false);
      }
      expect(
        (await observer.request.get(registrationUrl("radarr-main"))).status(),
      ).toBe(404);
      expect(
        (
          await observer.request.get(
            demo.url + "/api/v1/demo/movie-tags?source=radarr-main",
          )
        ).status(),
      ).toBe(404);
      expect(
        (await previewAs(demo.fixtureObserver.mcpToken, "radarr-main")).preview,
      ).toEqual({ state: "destination-unavailable", movie: main.movie });
    });
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }
});
