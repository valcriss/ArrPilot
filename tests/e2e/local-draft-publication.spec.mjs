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
