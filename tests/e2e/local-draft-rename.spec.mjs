import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("an administrator can edit a local draft without changing unrelated settings", async ({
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
    const renamePath = draftApi + "/rename";
    async function login(target, user) {
      await target.goto(demo.url);
      await target.getByLabel("Adresse e-mail").fill(user.email);
      await target.getByLabel("Mot de passe").fill(user.password);
      await target.getByRole("button", { name: "Continuer" }).click();
      const totp = target.getByLabel("Code de vérification");
      await expect(totp).toBeVisible();
      await totp.fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await target.getByRole("button", { name: "Continuer" }).click();
      await expect(target).toHaveURL(demo.url + "/");
    }
    await login(page, demo);
    const { csrf } = await (await page.request.get(draftApi)).json();
    const headers = { Origin: demo.url, "X-ArrPilot-Csrf": csrf };
    const draftName = "Films de recette";
    const created = await page.request.post(draftApi, {
      headers,
      data: {
        kind: "radarr",
        name: draftName,
        apiKey: "fixture-not-a-real-key",
        baseUrl: "https://radarr.example.invalid/arr/",
      },
    });
    expect(created.status()).toBe(201);
    const { id: draftId } = await created.json();
    const saved = await page.request.post(draftApi + "/test-connection", {
      headers,
      data: { draftId, kind: "radarr", profileId: 21, folderId: 42 },
    });
    expect(saved.status()).toBe(200);
    const before = await (await page.request.get(draftApi)).json();
    const renameData = {
      draftId,
      expectedName: draftName,
      name: "Films famille",
    };
    expect(
      (await request.post(renamePath, { data: renameData })).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(renamePath, {
          headers: { Origin: demo.url },
          data: renameData,
        })
      ).status(),
    ).toBe(403);
    await page.goto(demo.url + "/configuration/instances");
    const edit = page.getByRole("button", { name: "Renommer : " + draftName });
    await edit.click();
    await page.getByLabel("Nouveau nom").fill("Ne pas enregistrer");
    await page
      .locator("#draft-rows")
      .getByRole("button", { name: "Annuler" })
      .click();
    await expect(edit).toBeVisible();
    await expect(page.locator("#draft-rows .draft-next-step")).toHaveText(
      "Prochaine étape : Vérifier le profil et le dossier sur le serveur de test.",
    );
    await edit.click();
    await page.getByLabel("Nouveau nom").fill(" Films famille ");
    await page.getByRole("button", { name: "Enregistrer le nom" }).click();
    await expect(page.getByText("Nom du brouillon mis à jour.")).toBeVisible();
    expect(
      (
        await page.request.post(renamePath, {
          headers,
          data: { ...renameData, apiKey: "not-allowed" },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await page.request.post(renamePath, {
          headers,
          data: { ...renameData, name: "Nom obsolète" },
        })
      ).status(),
    ).toBe(409);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Renommer : Films famille" }),
    ).toBeVisible();
    const renamed = await (await page.request.get(draftApi)).json();
    expect(renamed.items).toStrictEqual([
      { ...before.items[0], name: "Films famille" },
    ]);
    const addressPath = draftApi + "/address";
    const changeAddress = {
      draftId,
      expectedBaseUrl: renamed.items[0].baseUrl,
      baseUrl: "https://radarr-new.example.invalid/",
    };
    expect(
      (await request.post(addressPath, { data: changeAddress })).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(addressPath, {
          headers: { Origin: demo.url },
          data: changeAddress,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(addressPath, {
          headers,
          data: { ...changeAddress, apiKey: "not-allowed" },
        })
      ).status(),
    ).toBe(400);
    const change = page.getByRole("button", {
      name: "Modifier l’adresse : Films famille",
    });
    await change.click();
    await expect(
      page.getByText(
        "Si l’adresse change, la clé enregistrée sera retirée. Aucune connexion ne sera lancée.",
      ),
    ).toBeVisible();
    await page
      .getByLabel("Nouvelle adresse")
      .fill("https://unused.example.invalid/");
    await page
      .locator("#draft-rows")
      .getByRole("button", { name: "Annuler" })
      .click();
    await change.click();
    await expect(page.getByLabel("Nouvelle adresse")).toHaveValue(
      changeAddress.expectedBaseUrl,
    );
    await page.getByLabel("Nouvelle adresse").fill(changeAddress.baseUrl);
    await page.getByRole("button", { name: "Enregistrer l’adresse" }).click();
    await expect(
      page.getByText("Adresse du brouillon enregistrée."),
    ).toBeVisible();
    expect(
      (
        await page.request.post(addressPath, {
          headers,
          data: {
            ...changeAddress,
            baseUrl: "https://stale.example.invalid/",
          },
        })
      ).status(),
    ).toBe(409);
    await page.reload();
    await expect(page.locator("#draft-rows")).toContainText(
      changeAddress.baseUrl,
    );
    await expect(page.locator("#draft-rows")).not.toContainText(
      "Clé enregistrée",
    );
    expect(
      (await (await page.request.get(draftApi)).json()).items,
    ).toStrictEqual([
      { ...renamed.items[0], baseUrl: changeAddress.baseUrl, hasApiKey: false },
    ]);
    const keyPath = draftApi + "/key";
    const keyData = {
      draftId,
      expectedBaseUrl: changeAddress.baseUrl,
      apiKey: "new-browser-fixture-key",
    };
    expect((await request.post(keyPath, { data: keyData })).status()).toBe(401);
    expect(
      (
        await page.request.post(keyPath, {
          headers: { Origin: demo.url },
          data: keyData,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(keyPath, {
          headers,
          data: { ...keyData, expectedBaseUrl: changeAddress.expectedBaseUrl },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await page.request.post(keyPath, {
          headers,
          data: { ...keyData, apiKey: "not a valid key" },
        })
      ).status(),
    ).toBe(400);
    const addKey = page.getByRole("button", {
      name: "Ajouter une clé : Films famille",
    });
    await addKey.click();
    await expect(
      page.getByText("Adresse du brouillon : " + changeAddress.baseUrl, {
        exact: false,
      }),
    ).toBeVisible();
    const keyInput = page.getByLabel("Nouvelle clé de test");
    await expect(keyInput).toHaveAttribute("type", "password");
    await keyInput.fill("cancelled-key");
    await page
      .locator("#draft-rows")
      .getByRole("button", { name: "Annuler" })
      .click();
    await addKey.click();
    await expect(keyInput).toHaveValue("");
    await keyInput.fill(keyData.apiKey);
    const receipt = page.waitForResponse(keyPath);
    await page.getByRole("button", { name: "Enregistrer la clé" }).click();
    const response = await receipt;
    expect(response.status()).toBe(204);
    expect(await response.text()).toBe("");
    await expect(page.getByText("Clé de brouillon enregistrée.")).toBeVisible();
    await expect(addKey).toHaveCount(0);
    expect(
      (
        await page.request.post(keyPath, {
          headers,
          data: { ...keyData, apiKey: "stale-key" },
        })
      ).status(),
    ).toBe(409);
    await page.reload();
    await expect(page.locator("#draft-rows")).toContainText("Clé enregistrée");
    const reloaded = await (await page.request.get(draftApi)).json();
    expect(reloaded.items).toStrictEqual([
      { ...renamed.items[0], baseUrl: changeAddress.baseUrl, hasApiKey: true },
    ]);
    const emptyDraft = await page.request.post(draftApi, {
      headers,
      data: { kind: "radarr", name: "Autre brouillon" },
    });
    expect(emptyDraft.status()).toBe(201);
    const { id: emptyId } = await emptyDraft.json();
    await page.reload();
    const emptyRow = page
      .locator("#draft-rows > li")
      .filter({ hasText: "Autre brouillon · Radarr" });
    const next = emptyRow.locator(".draft-next-step");
    await expect(next).toHaveText(
      "Prochaine étape : Renseigner l’adresse du brouillon.",
    );
    const secondUrl = "https://other.example.invalid/";
    expect(
      (
        await page.request.post(addressPath, {
          headers,
          data: { draftId: emptyId, expectedBaseUrl: null, baseUrl: secondUrl },
        })
      ).status(),
    ).toBe(204);
    await page.reload();
    await expect(next).toHaveText(
      "Prochaine étape : Ajouter une clé de test pour cette adresse.",
    );
    expect(
      (
        await page.request.post(keyPath, {
          headers,
          data: {
            draftId: emptyId,
            expectedBaseUrl: secondUrl,
            apiKey: "other-fixture-key",
          },
        })
      ).status(),
    ).toBe(204);
    await page.reload();
    await expect(next).toHaveText(
      "Prochaine étape : Choisir un profil et un dossier avec le test de démonstration.",
    );
    expect(
      (
        await page.request.post(draftApi + "/test-connection", {
          headers,
          data: {
            draftId: emptyId,
            kind: "radarr",
            profileId: 21,
            folderId: 42,
          },
        })
      ).status(),
    ).toBe(200);
    await page.reload();
    await expect(next).toHaveText(
      "Prochaine étape : Vérifier le profil et le dossier sur le serveur de test.",
    );
    await expect(emptyRow).toContainText(
      "Réglages de démonstration à vérifier.",
    );
    await emptyRow
      .getByRole("button", {
        name: "Vérifier la préparation : Autre brouillon",
      })
      .click();
    await expect(emptyRow.getByRole("status")).toHaveText(
      "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
    );
    await expect(next).toBeHidden();
    await page.reload();
    await expect(next).toBeVisible();
    await expect(emptyRow.getByRole("status")).toHaveText(
      "Réglages de démonstration à vérifier.",
    );
    const sonarrDraft = await page.request.post(draftApi, {
      headers,
      data: {
        kind: "sonarr",
        name: "Séries guidées",
        baseUrl: "https://series.example.invalid/",
        apiKey: "sonarr-guide-test-key",
      },
    });
    expect(sonarrDraft.status()).toBe(201);
    await page.reload();
    const probe = page.getByRole("button", {
      name: "Tester la connexion de démonstration",
    });
    const creationKind = page.getByLabel("Type", { exact: true });
    const destination = page.getByLabel("Brouillon de destination");
    const saveGuide = page.getByRole("button", {
      name: "Enregistrer les réglages de démonstration",
    });
    const calls = [];
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        req.url() === draftApi + "/test-connection"
      )
        calls.push(req.postDataJSON());
    });
    await emptyRow
      .getByRole("button", { name: "Préparer les réglages : Autre brouillon" })
      .click();
    await expect(page.locator("#guided-draft")).toHaveText(
      "Réglages pour : Autre brouillon (Radarr).",
    );
    await expect(creationKind).toHaveValue("sonarr");
    await expect(probe).toBeFocused();
    expect(calls).toStrictEqual([]);
    await probe.click();
    await expect(destination).toHaveValue(emptyId);
    await expect(destination).toBeDisabled();
    await expect(destination.locator("option")).toHaveCount(2);
    expect(calls).toStrictEqual([{ kind: "radarr" }]);
    await page.getByLabel("Profil de qualité de test").selectOption("21");
    await page.getByLabel("Dossier racine de test").selectOption("42");
    await saveGuide.click();
    await expect(
      page.getByText("Réglages de démonstration enregistrés sur le brouillon."),
    ).toBeVisible();
    expect(calls.at(-1)).toStrictEqual({
      kind: "radarr",
      profileId: 21,
      folderId: 42,
      draftId: emptyId,
    });
    const afterGuide = await (await page.request.get(draftApi)).json();
    expect(
      afterGuide.items.find((item) => item.name === "Séries guidées")
        .demoDefaults,
    ).toBeUndefined();
    await page
      .getByRole("button", { name: "Préparer les réglages : Séries guidées" })
      .click();
    await expect(page.locator("#guided-draft")).toHaveText(
      "Réglages pour : Séries guidées (Sonarr).",
    );
    expect(calls).toHaveLength(2);
    await probe.click();
    const series = afterGuide.items.find(
      (item) => item.name === "Séries guidées",
    );
    await expect(destination).toHaveValue(series.id);
    expect(calls.at(-1)).toStrictEqual({ kind: "sonarr" });
    expect(
      (
        await page.request.post(addressPath, {
          headers,
          data: {
            draftId: series.id,
            expectedBaseUrl: series.baseUrl,
            baseUrl: "https://new-series.example.invalid/",
          },
        })
      ).status(),
    ).toBe(204);
    await emptyRow
      .getByRole("button", { name: "Renommer : Autre brouillon" })
      .click();
    await emptyRow.getByLabel("Nouveau nom").fill("Brouillon renommé");
    await emptyRow.getByRole("button", { name: "Enregistrer le nom" }).click();
    await expect(page.locator("#guided-draft")).toHaveText(
      "Ce brouillon n’est plus disponible pour les réglages. Choisis-en un autre.",
    );
    await expect(probe).toBeDisabled();
    await expect(saveGuide).toBeDisabled();
    await expect(destination).toHaveValue("");
    expect(calls).toHaveLength(3);
    await page.getByRole("button", { name: "Quitter ce brouillon" }).click();
    await expect(probe).toBeEnabled();
    await expect(page.locator("#guided-draft")).toBeHidden();
    observerContext = await browser.newContext();
    const observer = await observerContext.newPage();
    await login(observer, demo.fixtureObserver);
    expect(
      (
        await observer.request.post(renamePath, { headers, data: renameData })
      ).status(),
    ).toBe(403);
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
