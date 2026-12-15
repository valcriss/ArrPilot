import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

async function signIn(page, demo, account) {
  await page.goto(demo.url);
  await page.getByLabel("Adresse e-mail").fill(account.email);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Continuer" }).click();
  const totp = page.getByLabel("Code de vérification");
  await expect(totp).toBeVisible();
  await totp.fill(
    execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim(),
  );
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(demo.url + "/");
}

test("fictional monitoring history previews a reversal or refuses it without applying a change", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--observer"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const base = demo.url + "/api/v1/demo/library";
    const historyPath = base + "/monitoring-history";
    const undoPath = base + "/monitoring-undo-preview";
    async function mcp(name, args, token = demo.fixtureMcpToken) {
      const r = await request.post(demo.mcpUrl, {
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": "2025-11-25",
        },
        data: {
          jsonrpc: "2.0",
          id: 501,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      expect(r.status()).toBe(200);
      const body = await r.text();
      const raw = r.headers()["content-type"]?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      return JSON.parse(raw).result.structuredContent;
    }
    const post = (context, eventId, origin = demo.url) =>
      context.post(undoPath, {
        headers: { Origin: origin },
        data: { eventId },
      });
    const panelFor = (viewer) =>
      viewer.getByRole("region", { name: "Ouvrir le journal de suivi fictif" });
    const open = (viewer) =>
      viewer
        .getByText("Ouvrir le journal de suivi fictif", { exact: true })
        .click();
    const entryFor = (panel, value) =>
      panel.getByRole("listitem").filter({ hasText: value });
    const preview = (row) =>
      row.getByRole("button", { name: "Prévisualiser l’annulation" }).click();

    expect((await request.get(historyPath)).status()).toBe(401);
    expect((await post(request, "mh-series-current")).status()).toBe(401);
    await signIn(page, demo, demo);
    await open(page);
    const panel = panelFor(page);
    const current = entryFor(panel, "2026-12-11 09:00 UTC");
    await expect(current).toContainText("Opérateur de démo · WEB");
    await expect(current).toContainText("Avant : Suivie · Après : Non suivie");
    await expect(panel.getByRole("status")).toHaveCount(0);
    await preview(current);
    await expect(current.getByRole("status")).toContainText(
      "Suivi observé : Non suivie",
    );
    await expect(current.getByRole("status")).toContainText(
      "Suivi simulé : Suivie",
    );
    const undo = await post(page.request, "mh-series-current");
    expect(undo.status()).toBe(200);
    expect(undo.headers()["cache-control"]).toBe("no-store");
    const simulated = await undo.json();
    expect(simulated).toEqual({
      state: "preview",
      eventId: "mh-series-current",
      observedMonitored: false,
      simulatedMonitored: true,
    });
    expect(
      await mcp("preview_demo_monitoring_undo", {
        eventId: "mh-series-current",
      }),
    ).toEqual(simulated);
    expect(
      (
        await post(page.request, "mh-series-current", "http://localhost:331")
      ).status(),
    ).toBe(403);

    for (const [label, expected, state, id] of [
      [
        "Un ciel de papier",
        "Délai de 30 jours dépassé.",
        "expired",
        "mh-film-expired",
      ],
      [
        "2026-12-10 09:00 UTC",
        "un changement plus récent existe.",
        "conflict",
        "mh-series-superseded",
      ],
      [
        "Les Archives de l’Est",
        "Le suivi observé ne correspond plus",
        "conflict",
        "mh-series-conflict",
      ],
      [
        "Série de test hors ligne",
        "Impossible de vérifier le suivi actuel",
        "no-observation",
        "mh-source-offline",
      ],
    ]) {
      const row = entryFor(panel, label);
      await preview(row);
      await expect(row.getByRole("status")).toContainText(expected);
      await expect(row.getByRole("status")).not.toContainText("Suivi simulé");
      expect(
        await mcp("preview_demo_monitoring_undo", { eventId: id }),
      ).toEqual({ state });
    }
    const history = await (await page.request.get(historyPath)).json();
    expect(history.events).toHaveLength(6);
    expect(await mcp("get_demo_monitoring_history", {})).toEqual(history);
    expect(
      await (await post(page.request, "mh-series-current")).json(),
    ).toEqual(simulated);

    observerContext = await browser.newContext();
    const viewer = await observerContext.newPage();
    await signIn(viewer, demo, demo.fixtureObserver);
    await open(viewer);
    const restricted = panelFor(viewer);
    const selected = entryFor(restricted, "2026-12-11 09:00 UTC");
    await expect(selected).toBeVisible();
    await expect(restricted).not.toContainText("L’Écho des dunes");
    const limited = await mcp(
      "get_demo_monitoring_history",
      {},
      demo.fixtureObserver.mcpToken,
    );
    expect(limited.events).toHaveLength(3);
    expect(limited.events.every(({ source }) => source === "sonarr-east")).toBe(
      true,
    );
    await page.goto(demo.url + "/configuration/instances");
    const { csrf } = await (
      await page.request.get(demo.url + "/api/v1/demo/instance-drafts")
    ).json();
    expect(
      (
        await page.request.post(demo.url + "/api/v1/demo/observer-access", {
          headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: "sonarr-east", expected: true, allow: false },
        })
      ).status(),
    ).toBe(204);
    await preview(selected);
    await expect(restricted.getByRole("status")).toContainText(
      "Journal ou demande indisponible",
    );
    await expect(restricted.getByRole("listitem")).toHaveCount(0);
    const gone = await (await post(viewer.request, "mh-series-current")).json();
    expect(gone).toEqual({ state: "unavailable" });
    expect(
      await mcp(
        "preview_demo_monitoring_undo",
        { eventId: "mh-series-current" },
        demo.fixtureObserver.mcpToken,
      ),
    ).toEqual(gone);
    await restricted
      .getByRole("button", { name: "Actualiser le journal fictif" })
      .click();
    await expect(restricted).toContainText(
      "Aucun changement fictif visible avec les droits actuels.",
    );
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});

test("confirms a private monitoring simulation and previews its reversal in Web and MCP after reopening SQLite", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--monitoring-journal"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  let observerContext;
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const base = demo.url + "/api/v1/demo/library";
    const path = base + "/monitoring-simulations";
    const undo = base + "/monitoring-simulation-undo-preview";
    async function mcp(name, args, token = demo.fixtureMcpToken) {
      const r = await request.post(demo.mcpUrl, {
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": "2025-11-25",
        },
        data: {
          jsonrpc: "2.0",
          id: 502,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      expect(r.status()).toBe(200);
      const body = await r.text();
      const raw = r.headers()["content-type"]?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      return JSON.parse(raw).result.structuredContent;
    }
    const change = {
      items: [
        {
          kind: "series",
          source: "sonarr-east",
          seriesId: 44,
          title: "Latitude Zéro",
          year: 2022,
          expectedMonitored: false,
        },
      ],
      targetMonitored: true,
    };
    expect((await request.get(path)).status()).toBe(401);
    await signIn(page, demo, demo);
    const header = { Origin: demo.url };
    expect(
      (
        await page.request.post(path, { headers: header, data: change })
      ).status(),
    ).toBe(400);
    expect(
      (
        await page.request.post(path, {
          headers: { Origin: "http://localhost:331" },
          data: { ...change, confirmed: true },
        })
      ).status(),
    ).toBe(403);
    await page.getByRole("textbox", { name: "Année de la série" }).fill("2022");
    await page
      .getByRole("button", {
        name: /Voir les saisons de Latitude Zéro.*sonarr-east/,
      })
      .click();
    await page.getByRole("button", { name: "Ajouter au suivi groupé" }).click();
    const group = page.getByRole("region", { name: "Aperçu du suivi groupé" });
    const confirm = group.getByRole("button", {
      name: "Confirmer et enregistrer la simulation",
    });
    await expect(confirm).toHaveCount(0);
    await group
      .getByRole("combobox", { name: "Suivi demandé" })
      .selectOption("enable");
    await group
      .getByRole("button", { name: "Prévisualiser le suivi groupé" })
      .click();
    await expect(confirm).toBeVisible();
    expect((await (await page.request.get(path)).json()).events).toEqual([]);
    const confirmationBodies = [];
    let savedBeforeLostReply;
    await page.route(path, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      confirmationBodies.push(route.request().postDataJSON());
      if (confirmationBodies.length !== 1) return route.continue();
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      savedBeforeLostReply = await committed.json();
      await route.abort("connectionreset");
    });
    await confirm.click();
    const retry = group.getByRole("button", {
      name: "Vérifier cette confirmation",
    });
    await expect(retry).toBeVisible();
    expect(savedBeforeLostReply?.state).toBe("recorded");
    expect(confirmationBodies).toHaveLength(1);
    const reopened = once(child, "message");
    child.send("reopen-fixture-monitoring-store");
    expect(await reopened).toEqual(["fixture-monitoring-store-reopened"]);
    await retry.click();
    await expect(
      group.getByText(
        "Simulation enregistrée. Rien n’a changé dans Sonarr ou Radarr.",
      ),
    ).toBeVisible();
    await expect(confirm).toBeDisabled();
    expect(confirmationBodies).toHaveLength(2);
    expect(confirmationBodies[1]).toEqual(confirmationBodies[0]);
    const state = await (await page.request.get(path)).json();
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({
      title: "Latitude Zéro",
      channel: "web",
      before: false,
      after: true,
    });
    const id = state.events[0].id;
    expect(savedBeforeLostReply.eventIds).toEqual([id]);
    const historyFromMcp = await mcp("get_demo_monitoring_simulations", {});
    expect(historyFromMcp.events).toEqual(state.events);
    const receiptButton = group.getByRole("button", {
      name: "Retrouver les entrées de ce reçu",
    });
    await receiptButton.click();
    await expect(
      page.getByText("Journal privé des simulations", {
        exact: true,
      }),
    ).toBeFocused();
    const journal = page.getByRole("region", {
      name: "Journal privé des simulations",
    });
    await expect(
      journal.getByRole("checkbox", {
        name: "Sélectionner Latitude Zéro",
      }),
    ).toBeChecked();
    await expect(journal).toContainText("1 sur 8 entrées sélectionnées.");
    await expect(journal).not.toContainText("Rien n’a été annulé.");
    await journal
      .getByRole("button", { name: "Prévisualiser l’annulation" })
      .click();
    await expect(journal).toContainText("Le suivi réel reste inchangé.");
    const preview = {
      state: "preview",
      simulatedFrom: true,
      simulatedTo: false,
      observedMonitored: false,
    };
    expect(
      await mcp("preview_demo_monitoring_simulation_undo", { eventId: id }),
    ).toEqual(preview);
    expect(
      await (
        await page.request.post(undo, {
          headers: header,
          data: { eventId: id },
        })
      ).json(),
    ).toEqual(preview);

    const batchUndoPath = base + "/monitoring-simulation-undo-batch-preview";
    const toolBatchUndo = "preview_demo_monitoring_simulation_undo_batch";
    const newer = await mcp("record_demo_monitoring_simulation", {
      ...change,
      confirmed: true,
    });
    expect(newer.state).toBe("recorded");
    const newerId = newer.eventIds[0];
    const requestBatch = { eventIds: [newerId, id, "mh-missing"] };
    const expectedBatch = {
      rows: [preview, { state: "superseded" }, { state: "unavailable" }],
    };
    expect(await mcp(toolBatchUndo, requestBatch)).toEqual(expectedBatch);
    expect(
      await (
        await page.request.post(batchUndoPath, {
          headers: header,
          data: requestBatch,
        })
      ).json(),
    ).toEqual(expectedBatch);
    expect(
      (
        await page.request.post(batchUndoPath, {
          headers: header,
          data: { eventIds: [id, id] },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await page.request.post(batchUndoPath, {
          headers: { Origin: "http://localhost:331" },
          data: requestBatch,
        })
      ).status(),
    ).toBe(403);
    await receiptButton.click();
    const selections = journal.getByRole("checkbox", {
      name: "Sélectionner Latitude Zéro",
    });
    await expect(selections).toHaveCount(2);
    await expect(selections.nth(0)).not.toBeChecked();
    await expect(selections.nth(1)).toBeChecked();
    const requestForReceipt = page.waitForRequest(
      (req) => req.url() === batchUndoPath && req.method() === "POST",
    );
    await journal
      .getByRole("button", { name: "Prévisualiser la sélection (8 maximum)" })
      .click();
    expect((await requestForReceipt).postDataJSON()).toEqual({
      eventIds: [id],
    });
    await expect(journal).toContainText(
      "Une simulation plus récente existe pour cet élément.",
    );
    await journal.getByRole("button", { name: /Actualiser/ }).click();
    await expect(selections).toHaveCount(2);
    await selections.nth(0).check();
    await selections.nth(1).check();
    await journal
      .getByRole("button", { name: "Prévisualiser la sélection (8 maximum)" })
      .click();
    await expect(journal).toContainText(
      "Une simulation plus récente existe pour cet élément.",
    );
    await expect(journal).toContainText("2 sur 8 entrées sélectionnées.");
    await expect(journal).toContainText(
      "1 sur 2 entrées prévisualisables. Rien n’a été annulé.",
    );
    await expect(journal).toContainText("Le suivi réel reste inchangé.");
    await selections.nth(1).uncheck();
    await expect(journal).not.toContainText(
      "Une simulation plus récente existe pour cet élément.",
    );
    const historyAfterBatch = await (await page.request.get(path)).json();
    expect(historyAfterBatch.events.map((event) => event.id)).toEqual([
      newerId,
      id,
    ]);
    const otherToken = demo.fixtureObserver.mcpToken;
    expect(
      (await mcp("get_demo_monitoring_simulations", {}, otherToken)).events,
    ).toEqual([]);
    expect(
      await mcp(
        "preview_demo_monitoring_simulation_undo",
        { eventId: id },
        otherToken,
      ),
    ).toEqual({ state: "unavailable" });
    const mcpConfirmation = {
      ...change,
      confirmed: true,
      retry: {
        nonce: "0123456789abcdef0123456789abcdef",
        issuedAt: new Date().toISOString(),
      },
    };
    const recorded = await mcp(
      "record_demo_monitoring_simulation",
      mcpConfirmation,
      otherToken,
    );
    expect(recorded.state).toBe("recorded");
    expect(
      await mcp(
        "record_demo_monitoring_simulation",
        mcpConfirmation,
        otherToken,
      ),
    ).toEqual(recorded);
    observerContext = await browser.newContext();
    const observer = await observerContext.newPage();
    await signIn(observer, demo, demo.fixtureObserver);
    expect(
      (await (await observer.request.get(path)).json()).events.map(
        (event) => event.id,
      ),
    ).toEqual(recorded.eventIds);
    await observer
      .getByText("Journal privé des simulations", { exact: true })
      .click();
    const observerJournal = observer.getByRole("region", {
      name: "Journal privé des simulations",
    });
    await observerJournal
      .getByRole("checkbox", {
        name: "Sélectionner Latitude Zéro",
      })
      .check();
    const csrf = (
      await (
        await page.request.get(demo.url + "/api/v1/demo/instance-drafts")
      ).json()
    ).csrf;
    expect(
      (
        await page.request.post(demo.url + "/api/v1/demo/observer-access", {
          headers: { ...header, "X-ArrPilot-Csrf": csrf },
          data: { sourceId: "sonarr-east", expected: true, allow: false },
        })
      ).status(),
    ).toBe(204);
    expect(
      await mcp(
        "record_demo_monitoring_simulation",
        mcpConfirmation,
        otherToken,
      ),
    ).toEqual({ state: "stale" });
    expect(
      (await mcp("get_demo_monitoring_simulations", {}, otherToken)).events,
    ).toEqual([]);
    expect(
      await mcp(
        "preview_demo_monitoring_simulation_undo",
        { eventId: recorded.eventIds[0] },
        otherToken,
      ),
    ).toEqual({ state: "unavailable" });
    await observerJournal
      .getByRole("button", { name: "Prévisualiser la sélection (8 maximum)" })
      .click();
    await expect(observerJournal.getByRole("status")).toContainText(
      "Actualise le journal pour revoir les entrées accessibles.",
    );
    await expect(observerJournal).not.toContainText("Latitude Zéro");
    await expect(observerJournal.getByRole("checkbox")).toHaveCount(0);
    await observerJournal.getByRole("button", { name: /Actualiser/ }).click();
    await expect(observerJournal).toContainText(
      "Aucun changement fictif visible avec les droits actuels.",
    );
    expect((await (await page.request.get(path)).json()).events).toEqual(
      historyAfterBatch.events,
    );
  } finally {
    await observerContext?.close();
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});
