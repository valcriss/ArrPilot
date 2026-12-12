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
