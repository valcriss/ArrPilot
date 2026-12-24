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
  return JSON.parse(data);
}

async function readMcp(request, demo, token, name, args = {}) {
  const { result } = await callMcp(request, demo, token, name, args);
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

async function exercisePublication({ page, request, browser }, testInfo, mode) {
  const flag =
    mode === "https" ? "--draft-https-publication" : "--draft-publication";
  const child = spawn(process.execPath, [script, flag], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let context;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const api = demo.url + "/api/v1/demo/instance-drafts";
    const path = api + "/library-publication";
    const id = "sonarr-draft-fixture";
    const catalogue = (p, account) => libraryFor(p, request, demo, account);
    const adminCatalogue = () => catalogue(page, demo.fixtureMcpToken);
    const command = async (send, expected) => {
      const received = once(child, "message");
      child.send(send);
      const [value] = await received;
      if (expected !== undefined) expect(value).toEqual(expected);
      return value;
    };

    expect((await request.get(path)).status()).toBe(401);
    await login(page, demo, demo);
    context = await browser.newContext();
    const observer = await context.newPage();
    await login(observer, demo, demo.fixtureObserver);
    const observerCatalogue = () =>
      catalogue(observer, demo.fixtureObserver.mcpToken);
    expect((await observer.request.get(path)).status()).toBe(403);
    const baseAdmin = (await adminCatalogue()).sources;
    const baseObserver = (await observerCatalogue()).sources;
    expect(baseObserver.map((s) => s.id)).not.toContain(id);
    expect(baseAdmin.map((s) => s.id)).not.toContain(id);

    const list = await (await page.request.get(api)).json();
    const original = list.items.find(
      (item) => item.id === list.fixtureDraftPreviewId,
    );
    expect(original.state).toBe("draft");
    expect(original.baseUrl).toMatch(new RegExp("^" + mode + ":"));
    const headers = { Origin: demo.url, "X-ArrPilot-Csrf": list.csrf };
    const data = { action: "publish", expectedGeneration: "initial" };
    expect(
      (
        await page.request.post(path, {
          data,
          headers: { Origin: demo.url },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(path, {
          data: { ...data, recipient: "arbitrary" },
          headers,
        })
      ).status(),
    ).toBe(400);
    const prior = await page.request.post(path, { data, headers });
    expect(prior.status()).toBe(409);
    expect(await prior.json()).toStrictEqual({
      state: "validation-required",
    });

    await page.goto(demo.url + "/configuration/instances");
    await page.evaluate(() =>
      globalThis.localStorage.setItem("arrpilot.preview.locale", "en"),
    );
    await page.reload();
    await expect(
      page.getByRole("region", { name: "Test source in the library" }),
    ).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("button", { name: "Add to the test library" }),
    ).toBeVisible();
    await page.evaluate(() =>
      globalThis.localStorage.setItem("arrpilot.preview.locale", "fr"),
    );
    await page.reload();

    const panel = page.getByRole("region", {
      name: "Source de test dans la bibliothèque",
    });
    const validate = page.getByRole("button", {
      name: "Tester le brouillon et afficher sa bibliothèque",
    });
    const publish = panel.getByRole("button", {
      name: "Ajouter à la bibliothèque de test",
    });
    const grant = panel.getByRole("button", {
      name: "Autoriser la lecture pour l’observateur",
    });
    const revoke = panel.getByRole("button", {
      name: "Retirer l’accès à l’observateur",
    });
    if (mode === "https") {
      await command(
        "distrust-fixture-certificate",
        "fixture-certificate-distrusted",
      );
      await validate.click();
      await expect(
        page.getByText(
          "Bibliothèque de test indisponible. Aucun réglage modifié.",
        ),
      ).toBeVisible();
      expect(await command("count-fixture-https-reads")).toEqual({
        keyReads: 0,
        received: 0,
      });
      expect((await adminCatalogue()).sources).toEqual(baseAdmin);
      expect((await observerCatalogue()).sources).toEqual(baseObserver);
      await command("trust-fixture-certificate", "fixture-certificate-trusted");
    }
    await validate.click();
    await expect(
      page.getByRole("list", { name: "Bibliothèque du brouillon de test" }),
    ).toContainText("Série fictive");
    await publish.click();
    await expect(grant).toBeVisible();
    const published = (await adminCatalogue()).sources.find((s) => s.id === id);
    expect(published).toMatchObject({
      kind: "sonarr",
      status: "available",
      library: { series: [{ id: 21, title: "Série fictive" }] },
    });
    expect((await observerCatalogue()).sources).toEqual(baseObserver);
    expect((await page.request.post(path, { data, headers })).status()).toBe(
      409,
    );
    const mcpMutation = await callMcp(
      request,
      demo,
      demo.fixtureMcpToken,
      "grant_demo_fixture_publication",
    );
    expect(mcpMutation.error).toMatchObject({
      code: expect.any(Number),
      message: expect.stringContaining("grant_demo_fixture_publication"),
    });

    await grant.click();
    await expect(revoke).toBeVisible();
    await testInfo.attach("fixture-source-shared", {
      body: await panel.screenshot(),
      contentType: "image/png",
    });
    expect((await observerCatalogue()).sources).toEqual([
      ...baseObserver,
      published,
    ]);
    await observer.reload();
    await expect(
      observer.getByRole("row").filter({ hasText: "Série fictive" }),
    ).toContainText(id);

    if (mode === "https") {
      const counts = await command("count-fixture-https-reads");
      expect(counts.keyReads).toBeGreaterThan(0);
      expect(counts.received).toBe(counts.keyReads);
      await command(
        "distrust-fixture-certificate",
        "fixture-certificate-distrusted",
      );
      expect((await observerCatalogue()).sources).toEqual([
        ...baseObserver,
        { id, kind: "sonarr", status: "unavailable" },
      ]);
      expect(await command("count-fixture-https-reads")).toEqual(counts);
      await command("trust-fixture-certificate", "fixture-certificate-trusted");
      expect((await observerCatalogue()).sources).toEqual([
        ...baseObserver,
        published,
      ]);
    }
    await command("reopen-fixture-publication", "fixture-publication-reopened");
    expect((await observerCatalogue()).sources).toEqual([
      ...baseObserver,
      published,
    ]);
    await command(
      "change-publication-vendor",
      "fixture-publication-vendor-changed",
    );
    expect((await observerCatalogue()).sources).toEqual([
      ...baseObserver,
      { id, kind: "sonarr", status: "unavailable" },
    ]);
    await command(
      "restore-publication-vendor",
      "fixture-publication-vendor-restored",
    );
    expect((await observerCatalogue()).sources).toEqual([
      ...baseObserver,
      published,
    ]);

    await revoke.click();
    await expect(grant).toBeVisible();
    expect((await observerCatalogue()).sources).toEqual(baseObserver);
    expect((await adminCatalogue()).sources).toEqual([...baseAdmin, published]);
    await grant.click();
    await expect(revoke).toBeVisible();
    const address = await page.request.post(api + "/address", {
      headers,
      data: {
        draftId: original.id,
        expectedBaseUrl: original.baseUrl,
        baseUrl: "https://example.invalid/",
      },
    });
    expect(address.status()).toBe(204);
    expect((await adminCatalogue()).sources).toEqual(baseAdmin);
    expect((await observerCatalogue()).sources).toEqual(baseObserver);
    await panel
      .getByRole("button", { name: "Retirer de la bibliothèque de test" })
      .click();
    await expect(publish).toBeVisible();
    await command("reopen-fixture-publication", "fixture-publication-reopened");
    expect((await adminCatalogue()).sources).toEqual(baseAdmin);
    expect((await observerCatalogue()).sources).toEqual(baseObserver);
  } finally {
    await context?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
}

for (const mode of ["http", "https"]) {
  test(
    "publish an approved " +
      mode.toUpperCase() +
      " fixture and give an observer reversible read access",
    async ({ page, request, browser }, testInfo) =>
      exercisePublication({ page, request, browser }, testInfo, mode),
  );
}

test("two HTTPS drafts keep Web and MCP catalogue rights independent", async ({
  page,
  request,
  browser,
}) => {
  // This long scenario exercises two accounts and serial TLS/SQLite reads.
  // Keep the individual assertions unchanged; allow time for the complete
  // mobile path on a loaded runner instead of disposing its API context.
  test.setTimeout(120_000);
  const child = spawn(
    process.execPath,
    [script, "--dual-draft-https-publication"],
    {
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    },
  );
  const reader = createInterface({ input: child.stdout });
  let context;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const api = demo.url + "/api/v1/demo/instance-drafts";
    const command = async (send, expected) => {
      const received = once(child, "message");
      child.send(send);
      expect(await received).toEqual([expected]);
    };
    await login(page, demo, demo);
    context = await browser.newContext();
    const observer = await context.newPage();
    await login(observer, demo, demo.fixtureObserver);
    const current = async (p, token) =>
      (await libraryFor(p, request, demo, token)).sources.filter(({ id }) =>
        id.endsWith("-draft-fixture"),
      );
    const readsAsAdmin = () => current(page, demo.fixtureMcpToken);
    const readsAsObserver = () =>
      current(observer, demo.fixtureObserver.mcpToken);
    expect(await readsAsAdmin()).toEqual([]);
    expect(await readsAsObserver()).toEqual([]);

    const list = await (await page.request.get(api)).json();
    expect(list.fixtureDraftMemberIds).toHaveLength(2);
    const sonarr = list.items.find(({ kind }) => kind === "sonarr");
    const radarr = list.items.find(({ kind }) => kind === "radarr");
    expect(list.fixtureDraftMemberIds).toEqual([sonarr.id, radarr.id]);
    expect(sonarr.state).toBe("draft");
    expect(radarr.state).toBe("draft");
    expect((await page.request.get(api + "/library-preview")).status()).toBe(
      404,
    );
    const unknown = api + "/arr-98765432-2000-1000-1000-123456789abc";
    expect(
      (await page.request.get(unknown + "/library-preview")).status(),
    ).toBe(404);
    expect(
      (
        await observer.request.get(
          api + "/" + radarr.id + "/library-publication",
        )
      ).status(),
    ).toBe(403);
    const headers = { Origin: demo.url, "X-ArrPilot-Csrf": list.csrf };

    await page.goto(demo.url + "/configuration/instances");
    const byName = (name) =>
      page.locator("#draft-rows > li").filter({ hasText: name });
    const sonarrRow = byName("Sonarr de test isolé");
    const radarrRow = byName("Radarr de test isolé");
    const validate = async (row, title) => {
      await row
        .getByRole("button", {
          name: "Tester le brouillon et afficher sa bibliothèque",
        })
        .click();
      await expect(
        row.getByRole("list", { name: "Bibliothèque du brouillon de test" }),
      ).toContainText(title);
    };
    const publish = (row) =>
      row.getByRole("button", { name: "Ajouter à la bibliothèque de test" });
    const grant = (row) =>
      row.getByRole("button", {
        name: "Autoriser la lecture pour l’observateur",
      });
    const revoke = (row) =>
      row.getByRole("button", { name: "Retirer l’accès à l’observateur" });
    await validate(sonarrRow, "Série fictive");
    let refused = await page.request.post(
      api + "/" + radarr.id + "/library-publication",
      {
        headers,
        data: { action: "publish", expectedGeneration: "initial" },
      },
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toStrictEqual({
      state: "validation-required",
    });
    await publish(sonarrRow).click();
    await expect(grant(sonarrRow)).toBeVisible();
    await grant(sonarrRow).click();
    await expect(revoke(sonarrRow)).toBeVisible();
    await validate(radarrRow, "Film fictif");
    await publish(radarrRow).click();
    await expect(grant(radarrRow)).toBeVisible();

    const [series, movies] = await readsAsAdmin();
    expect(series).toMatchObject({
      id: "sonarr-draft-fixture",
      kind: "sonarr",
      status: "available",
      library: { series: [{ id: 21 }] },
    });
    expect(movies).toMatchObject({
      id: "radarr-draft-fixture",
      kind: "radarr",
      status: "available",
      library: { movies: [{ id: 21 }] },
    });
    expect(await readsAsObserver()).toEqual([series]);
    const refs = (draft) => api + "/" + draft.id + "/destination-references";
    const mcpRefs = (token, source) =>
      callMcp(request, demo, token, "read_demo_source_destination_references", {
        source,
      });
    const checkRefs = async (target, token, draft, source) => {
      const web = await target.request.get(refs(draft));
      expect(web.status()).toBe(200);
      const report = await web.json();
      expect((await mcpRefs(token, source)).result.structuredContent).toEqual(
        report,
      );
      return report;
    };
    expect((await request.get(refs(radarr))).status()).toBe(401);
    expect((await observer.request.get(refs(radarr))).status()).toBe(404);
    expect(
      (await mcpRefs(demo.fixtureObserver.mcpToken, movies.id)).result.isError,
    ).toBe(true);
    expect(
      (await mcpRefs(demo.fixtureMcpToken, "unknown")).result.isError,
    ).toBe(true);
    const referencePanel = (row) =>
      row.getByRole("region", { name: "Références de destination de test" });
    const readReferences = (row) =>
      referencePanel(row)
        .getByRole("button", { name: "Lire les profils et les dossiers" })
        .click();
    const profiles = (row) =>
      referencePanel(row).getByRole("list", { name: "Profils de qualité" });
    const folders = (row) =>
      referencePanel(row).getByRole("list", { name: "Dossiers racines" });
    await readReferences(sonarrRow);
    await expect(profiles(sonarrRow)).toContainText("Sonarr HD recette");
    await expect(folders(sonarrRow)).toContainText("/demo/sonarr-recette");
    await readReferences(radarrRow);
    await expect(profiles(radarrRow)).toContainText("Radarr HD recette");
    await expect(folders(radarrRow)).toContainText("/demo/radarr-recette");
    expect(
      await checkRefs(page, demo.fixtureMcpToken, sonarr, series.id),
    ).toMatchObject({
      kind: "sonarr",
      profiles: {
        state: "available",
        rows: [{ id: 11, name: "Sonarr HD recette" }],
      },
      folders: {
        state: "available",
        rows: [{ id: 31, path: "/demo/sonarr-recette" }],
      },
    });

    const sonarrState = await (
      await page.request.get(api + "/" + sonarr.id + "/library-publication")
    ).json();
    refused = await page.request.post(
      api + "/" + radarr.id + "/library-publication",
      {
        headers,
        data: { action: "grant", expectedGeneration: sonarrState.generation },
      },
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toStrictEqual({ state: "stale" });
    await grant(radarrRow).click();
    await expect(revoke(radarrRow)).toBeVisible();
    expect(await readsAsObserver()).toEqual([series, movies]);
    const expectedRefs = {
      source: movies.id,
      kind: "radarr",
      profiles: {
        state: "available",
        rows: [{ id: 11, name: "Radarr HD recette" }],
      },
      folders: {
        state: "available",
        rows: [{ id: 31, path: "/demo/radarr-recette" }],
      },
    };
    expect(
      await checkRefs(
        observer,
        demo.fixtureObserver.mcpToken,
        radarr,
        movies.id,
      ),
    ).toEqual(expectedRefs);
    const previewPath = (draft) =>
      api + "/" + draft.id + "/destination-preview";
    const mcpPreview = (token, choice) =>
      callMcp(request, demo, token, "preview_demo_source_destination", choice);
    const choice = {
      source: movies.id,
      kind: "radarr",
      profile: expectedRefs.profiles.rows[0],
      folder: expectedRefs.folders.rows[0],
    };
    const checkPreview = async (choice, expected) => {
      const web = await page.request.post(previewPath(radarr), {
        headers,
        data: choice,
      });
      expect(web.status()).toBe(200);
      const report = await web.json();
      expect(report).toMatchObject(expected);
      expect(
        (await mcpPreview(demo.fixtureMcpToken, choice)).result
          .structuredContent,
      ).toEqual(report);
    };
    expect(
      (
        await request.post(previewPath(radarr), { headers, data: choice })
      ).status(),
    ).toBe(401);
    expect(
      (await page.request.post(previewPath(radarr), { data: choice })).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(previewPath(sonarr), { headers, data: choice })
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.post(previewPath(radarr), {
          headers,
          data: { ...choice, kind: "sonarr" },
        })
      ).status(),
    ).toBe(404);
    const destination = referencePanel(radarrRow);
    const previewButton = destination.getByRole("button", {
      name: "Vérifier cette destination",
    });
    const output = destination.getByRole("status");
    await expect(previewButton).toBeDisabled();
    await destination
      .getByRole("combobox", { name: "Profils de qualité" })
      .selectOption({ label: choice.profile.name });
    await expect(previewButton).toBeDisabled();
    await destination
      .getByRole("combobox", { name: "Dossiers racines" })
      .selectOption({ label: choice.folder.path });
    expect(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    ).toBe(true);
    await previewButton.click();
    await expect(output).toContainText(
      "Dossiers racines : Référence confirmée.",
    );
    await checkPreview(choice, {
      state: "confirmed",
      profile: { state: "confirmed", value: choice.profile },
      folder: { state: "confirmed", value: choice.folder },
    });
    const additionPath = (draft) => api + "/" + draft.id + "/addition-preview";
    const mcpAddition = (token, input) =>
      callMcp(request, demo, token, "preview_demo_source_addition", input);
    const addChoice = { ...choice, candidate: { service: "tmdb", id: 401 } };
    const separateWork = { ...choice, candidate: { service: "tmdb", id: 402 } };
    const checkAddition = async (input, expected, draft = radarr) => {
      const web = await page.request.post(additionPath(draft), {
        headers,
        data: input,
      });
      expect(web.status()).toBe(200);
      const report = await web.json();
      expect(report).toMatchObject({ mode: "preview-only", ...expected });
      expect(
        (await mcpAddition(demo.fixtureMcpToken, input)).result
          .structuredContent,
      ).toEqual(report);
    };
    const addButton = destination.getByRole("button", {
      name: "Prévisualiser l’ajout",
    });
    await expect(addButton).toBeDisabled();
    const candidateField = destination.getByRole("combobox", {
      name: "Film ou série de test",
    });
    await candidateField.selectOption({
      label: "Film fictif (2025) · TMDB 401",
    });
    await addButton.click();
    await expect(output).toContainText("Déjà présent sur cette source.");
    await checkAddition(addChoice, {
      registration: { state: "existing", nativeId: 21 },
      destination: { state: "confirmed" },
    });
    await candidateField.selectOption({
      label: "Film fictif (2026) · TMDB 402",
    });
    await addButton.click();
    await expect(output).toContainText(
      "Aucune copie observée sur cette source.",
    );
    await checkAddition(separateWork, {
      registration: { state: "not-observed" },
    });
    await checkAddition(
      {
        source: series.id,
        kind: "sonarr",
        profile: { id: 11, name: "Sonarr HD recette" },
        folder: { id: 31, path: "/demo/sonarr-recette" },
        candidate: { service: "tvdb", id: 401 },
      },
      {
        registration: { state: "existing", nativeId: 21 },
        candidate: { service: "tvdb" },
      },
      sonarr,
    );
    expect(
      (
        await page.request.post(additionPath(sonarr), {
          headers,
          data: addChoice,
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.post(additionPath(radarr), { data: addChoice })
      ).status(),
    ).toBe(403);
    expect(
      (
        await mcpAddition(demo.fixtureMcpToken, {
          ...addChoice,
          candidate: { service: "tvdb", id: 401 },
        })
      ).result.isError,
    ).toBe(true);
    expect(
      (
        await mcpAddition(demo.fixtureMcpToken, {
          ...addChoice,
          candidate: { service: "tmdb", id: 999 },
        })
      ).result.isError,
    ).toBe(true);
    const chooseIntent = (row) =>
      referencePanel(row).getByRole("combobox", {
        name: "Mode de surveillance (facultatif)",
      });
    await chooseIntent(radarrRow).selectOption("manual-later");
    await addButton.click();
    await expect(output).toContainText(
      "Surveiller, recherche manuelle plus tard.",
    );
    await expect(output).toContainText("Rien n’a été lancé.");
    const filmPlan = {
      ...separateWork,
      intent: { kind: "radarr", mode: "manual-later" },
    };
    await checkAddition(filmPlan, {
      intent: {
        kind: "radarr",
        state: "described",
        intent: { monitored: true, initialSearch: false },
      },
    });
    await checkAddition(
      { ...filmPlan, candidate: addChoice.candidate },
      {
        intent: { kind: "radarr", state: "existing-unchanged" },
      },
    );
    await candidateField.selectOption({
      label: "Film fictif (2025) · TMDB 401",
    });
    await expect(chooseIntent(radarrRow)).toHaveValue("");
    await expect(output).toHaveText("");
    expect(
      (
        await mcpAddition(demo.fixtureMcpToken, {
          ...filmPlan,
          intent: {
            kind: "sonarr",
            mode: "unmonitored",
            seasons: null,
            futureSeasons: false,
          },
        })
      ).result.isError,
    ).toBe(true);

    const sonarrPanel = referencePanel(sonarrRow);
    await sonarrPanel
      .getByRole("combobox", { name: "Profils de qualité" })
      .selectOption({ label: "Sonarr HD recette" });
    await sonarrPanel
      .getByRole("combobox", { name: "Dossiers racines" })
      .selectOption({ label: "/demo/sonarr-recette" });
    await sonarrPanel
      .getByRole("combobox", { name: "Film ou série de test" })
      .selectOption({ label: "Série fictive (2026) · TVDB 402" });
    await chooseIntent(sonarrRow).selectOption("monitor-only");
    const scope = sonarrPanel.getByRole("combobox", {
      name: "Saisons à inclure",
    });
    const checkSonarr = sonarrPanel.getByRole("button", {
      name: "Prévisualiser l’ajout",
    });
    const sonarrOutput = sonarrPanel.getByRole("status");
    await scope.selectOption("latest");
    await sonarrPanel
      .getByRole("textbox", { name: "Nombre de saisons" })
      .fill("2");
    await sonarrPanel
      .getByRole("checkbox", {
        name: "Inclure les saisons futures dans le scénario",
      })
      .check();
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText("Saisons retenues : S03, S05.");
    await expect(sonarrOutput).toContainText(
      "Saisons futures : intention seulement.",
    );
    const sonarrPlan = {
      source: series.id,
      kind: "sonarr",
      profile: { id: 11, name: "Sonarr HD recette" },
      folder: { id: 31, path: "/demo/sonarr-recette" },
      candidate: { service: "tvdb", id: 402 },
      intent: {
        kind: "sonarr",
        mode: "monitor-only",
        seasons: { mode: "latest", count: 2, includeSpecials: false },
        futureSeasons: true,
      },
    };
    await checkAddition(
      sonarrPlan,
      {
        intent: {
          kind: "sonarr",
          state: "described",
          numbers: [3, 5],
          futureSeasons: true,
        },
      },
      sonarr,
    );
    await sonarrPanel
      .getByRole("checkbox", { name: "Inclure les épisodes spéciaux (S00)" })
      .check();
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText(
      "Saisons retenues : S00, S03, S05.",
    );
    await scope.selectOption("exact");
    const exact = sonarrPanel.getByRole("textbox", {
      name: "Numéros de saisons, séparés par des virgules",
    });
    await exact.fill("3,3");
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText(
      "Saisis un nombre valide ou des numéros distincts.",
    );
    await exact.fill("2");
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText(
      "Saison non connue dans le catalogue de test.",
    );
    await scope.selectOption("none");
    await chooseIntent(sonarrRow).selectOption("monitor-and-search");
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText(
      "Choisis des saisons déjà connues ou un scénario futur sans recherche initiale.",
    );
    await chooseIntent(sonarrRow).selectOption("unmonitored");
    await checkSonarr.click();
    await expect(sonarrOutput).toContainText(
      "Impossible de sélectionner des saisons sans surveillance.",
    );
    const batchPath = api + "/addition-batch-preview";
    const mcpBatch = (token, items) =>
      callMcp(request, demo, token, "preview_demo_source_addition_batch", {
        items,
      });
    const batchUi = page.getByRole("region", { name: "Lot d’ajouts de test" });
    const runBatch = batchUi.getByRole("button", {
      name: "Prévisualiser le lot",
    });
    const queueFilm = destination.getByRole("button", {
      name: "Ajouter au lot de test",
    });
    const queueSeries = sonarrPanel.getByRole("button", {
      name: "Ajouter au lot de test",
    });
    await expect(runBatch).toBeDisabled();
    await queueFilm.click();
    await queueFilm.click();
    await chooseIntent(sonarrRow).selectOption("monitor-only");
    await scope.selectOption("latest");
    await sonarrPanel
      .getByRole("checkbox", { name: "Inclure les épisodes spéciaux (S00)" })
      .uncheck();
    await queueSeries.click();
    await runBatch.click();
    await expect(
      batchUi.getByText("Demande en double, non prévisualisée.", {
        exact: true,
      }),
    ).toHaveCount(2);
    await expect(
      batchUi.getByText(/Saisons retenues : S03, S05/),
    ).toBeVisible();
    await batchUi.getByRole("button", { name: "Retirer la ligne 2" }).click();
    await expect(
      batchUi.getByText("Demande en double, non prévisualisée.", {
        exact: true,
      }),
    ).toHaveCount(0);
    await runBatch.click();
    await expect(
      batchUi.getByText(/Film fictif .*Déjà présent sur cette source/),
    ).toBeVisible();

    const grouped = [
      addChoice,
      { ...addChoice },
      sonarrPlan,
      { ...filmPlan, source: "unknown" },
    ];
    expect(
      (
        await request.post(batchPath, { headers, data: { items: grouped } })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post(batchPath, { data: { items: grouped } })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(batchPath, {
          headers,
          data: { items: Array.from({ length: 9 }, () => addChoice) },
        })
      ).status(),
    ).toBe(400);
    const groupedWeb = await page.request.post(batchPath, {
      headers,
      data: { items: grouped },
    });
    expect(groupedWeb.status()).toBe(200);
    const groupedReport = await groupedWeb.json();
    expect(groupedReport).toMatchObject({
      mode: "preview-only",
      items: [
        { ordinal: 1, state: "duplicate" },
        { ordinal: 2, state: "duplicate" },
        {
          ordinal: 3,
          state: "preview",
          report: {
            destination: { source: series.id },
            intent: { numbers: [3, 5] },
          },
        },
        { ordinal: 4, state: "unavailable" },
      ],
    });
    expect(
      (await mcpBatch(demo.fixtureMcpToken, grouped)).result.structuredContent,
    ).toEqual(groupedReport);
    for (const [scenario, state] of [
      ["registration-conflict", "conflicting"],
      ["registration-incomplete", "indeterminate"],
      ["registration-refused", "unavailable"],
    ]) {
      await command(
        "fixture-radarr-references-" + scenario,
        "fixture-radarr-references-ready",
      );
      await checkAddition(addChoice, {
        registration: { state },
        destination: { state: "confirmed" },
      });
    }
    await command(
      "fixture-radarr-references-normal",
      "fixture-radarr-references-ready",
    );
    await checkPreview(
      {
        ...choice,
        profile: { id: 11, name: "Sonarr HD recette" },
        folder: { id: 31, path: "/demo/sonarr-recette" },
      },
      {
        state: "needs-review",
        profile: { state: "changed" },
        folder: { state: "changed" },
      },
    );
    await command(
      "fixture-radarr-references-profile-renamed",
      "fixture-radarr-references-ready",
    );
    await previewButton.click();
    await expect(output).toContainText("Référence modifiée depuis la lecture.");
    await checkAddition(filmPlan, {
      intent: { state: "destination-unconfirmed" },
    });
    await checkAddition(addChoice, {
      registration: { state: "existing" },
      destination: { state: "needs-review", profile: { state: "changed" } },
    });
    await checkPreview(choice, {
      state: "needs-review",
      profile: { state: "changed" },
      folder: { state: "confirmed" },
    });
    const afterPreview = (await (await page.request.get(api)).json()).items;
    expect(
      afterPreview.find(({ id }) => id === radarr.id).demoDefaults,
    ).toEqual(radarr.demoDefaults);

    await command(
      "fixture-radarr-references-roots-empty",
      "fixture-radarr-references-ready",
    );
    await checkPreview(choice, {
      state: "needs-review",
      folder: { state: "missing" },
    });
    await readReferences(radarrRow);
    await expect(folders(radarrRow)).toContainText(
      "Aucune référence configurée.",
    );
    expect(
      await checkRefs(
        observer,
        demo.fixtureObserver.mcpToken,
        radarr,
        movies.id,
      ),
    ).toEqual({
      ...expectedRefs,
      folders: { state: "available", rows: [] },
    });
    await command(
      "fixture-radarr-references-profiles-refused",
      "fixture-radarr-references-ready",
    );
    await checkPreview(choice, {
      state: "needs-review",
      profile: { state: "unavailable" },
    });
    await readReferences(radarrRow);
    await expect(profiles(radarrRow)).toContainText("Lecture indisponible.");
    await expect(folders(radarrRow)).toContainText("/demo/radarr-recette");
    expect(
      await checkRefs(
        observer,
        demo.fixtureObserver.mcpToken,
        radarr,
        movies.id,
      ),
    ).toEqual({
      ...expectedRefs,
      profiles: { state: "unavailable" },
    });
    await command(
      "fixture-radarr-references-normal",
      "fixture-radarr-references-ready",
    );

    await command("distrust-fixture-radarr", "fixture-radarr-distrusted");
    expect(await readsAsObserver()).toEqual([
      series,
      {
        id: "radarr-draft-fixture",
        kind: "radarr",
        status: "unavailable",
      },
    ]);
    await command("trust-fixture-radarr", "fixture-radarr-trusted");
    expect(await readsAsObserver()).toEqual([series, movies]);
    await revoke(radarrRow).click();
    await expect(grant(radarrRow)).toBeVisible();
    expect(
      (await mcpPreview(demo.fixtureObserver.mcpToken, choice)).result.isError,
    ).toBe(true);
    expect(
      (await mcpAddition(demo.fixtureObserver.mcpToken, addChoice)).result
        .isError,
    ).toBe(true);
    await expect(
      batchUi.getByText(/Film fictif .*Déjà présent sur cette source/),
    ).toHaveCount(0);
    const observerBatch = (
      await mcpBatch(demo.fixtureObserver.mcpToken, [addChoice, sonarrPlan])
    ).result.structuredContent;
    expect(observerBatch.items[0]).toEqual({
      ordinal: 1,
      state: "unavailable",
    });
    expect(observerBatch.items[1]).toMatchObject({
      ordinal: 2,
      state: "preview",
      report: { destination: { source: series.id } },
    });
    await grant(radarrRow).click();
    await expect(revoke(radarrRow)).toBeVisible();
    await revoke(sonarrRow).click();
    await expect(grant(sonarrRow)).toBeVisible();
    await command("reopen-fixture-publication", "fixture-publication-reopened");
    await command(
      "reopen-fixture-radarr-publication",
      "fixture-radarr-publication-reopened",
    );
    expect(await readsAsObserver()).toEqual([movies]);
    expect((await observer.request.get(refs(sonarr))).status()).toBe(404);
    expect(
      (await mcpRefs(demo.fixtureObserver.mcpToken, series.id)).result.isError,
    ).toBe(true);

    expect(await readsAsAdmin()).toEqual([series, movies]);
    const address = await page.request.post(api + "/address", {
      headers,
      data: {
        draftId: radarr.id,
        expectedBaseUrl: radarr.baseUrl,
        baseUrl: "https://example.invalid/",
      },
    });
    expect(address.status()).toBe(204);
    expect(await readsAsObserver()).toEqual([]);
    expect(await readsAsAdmin()).toEqual([series]);
  } finally {
    await context?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
