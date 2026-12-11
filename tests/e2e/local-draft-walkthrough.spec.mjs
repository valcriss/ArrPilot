import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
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

async function libraryFor(page, request, demo, token) {
  const web = await page.request.get(demo.url + "/api/v1/demo/library");
  expect(web.status()).toBe(200);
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
      params: { name: "list_demo_library_sources", arguments: {} },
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
  const webLibrary = await web.json();
  expect(JSON.parse(data).result.structuredContent).toEqual(webLibrary);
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
