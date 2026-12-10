import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("opt-in SQLite retains comparison summaries, read flags, digest receipts and current calendar feeds after reopening", async ({
  page,
  request,
  browser,
}) => {
  const child = spawn(process.execPath, [script, "--calendar-storage"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const feed = demo.url + "/api/v1/demo/library/calendar-feed.ics";
    const manage = demo.url + "/api/v1/demo/library/calendar-feeds";
    const readPath = demo.url + "/api/v1/demo/library/observation-read-state";
    const historyOf = async (target) => {
      const result = await target.request.get(readPath);
      expect(result.status()).toBe(200);
      return (await result.json()).history;
    };
    const access = (secret) =>
      request.get(feed, {
        headers: { Authorization: "Bearer " + secret },
        maxRedirects: 0,
      });
    async function fixtureCommand(command, acknowledgment) {
      const result = once(child, "message", {
        signal: globalThis.AbortSignal.timeout(3000),
      });
      child.send(command);
      expect(await result).toEqual([acknowledgment]);
    }
    const reopen = () =>
      fixtureCommand(
        "reopen-fixture-calendar-store",
        "fixture-calendar-store-reopened",
      );
    const pauseHistory = (pause) =>
      fixtureCommand(
        pause ? "pause-fixture-history" : "resume-fixture-history",
        "fixture-history-mode-changed",
      );
    async function mcp(tool) {
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + demo.fixtureMcpToken,
          "MCP-Protocol-Version": "2025-11-25",
        },
        data: {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: tool, arguments: {} },
        },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      const payload = (response.headers()["content-type"] ?? "").startsWith(
        "text/event-stream",
      )
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))
            ?.slice(6)
        : body;
      return JSON.parse(payload).result;
    }
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByLabel("Code de vérification").fill(
      execFileSync(process.execPath, [script, "--code"], {
        encoding: "utf8",
      }).trim(),
    );
    await page.getByRole("button", { name: "Continuer" }).click();
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const changes = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url() === demo.url + "/api/v1/demo/library/health",
    );
    await page
      .getByRole("button", {
        name: "Simuler un relevé avec changements",
        exact: true,
      })
      .click();
    expect((await changes).status()).toBe(204);
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    const agenda = page.getByRole("region", { name: "Diffusions et sorties" });
    const changed = agenda
      .getByText("Changement observé :", { exact: true })
      .locator("..");
    await expect(changed).toHaveCount(1);
    await expect(changed).toContainText("12 décembre 2026");
    await expect(changed).toContainText("13 décembre 2026");
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    const inbox = page.getByRole("region", { name: "Observations récentes" });
    await expect(inbox).toContainText("Non lues dans cette vue: 3");
    const savedHistory = await historyOf(page);
    expect(savedHistory).toHaveLength(1);
    expect(savedHistory[0].sources).toContainEqual({
      id: "sonarr-east",
      counts: { changes: 1, files: 1 },
    });
    await inbox
      .getByRole("list", { name: "Changements observés" })
      .getByRole("listitem")
      .filter({ hasText: "Horaire modifié" })
      .getByRole("button", { name: "Voir le détail" })
      .click();
    await inbox
      .getByRole("region", { name: "Détail de l’observation" })
      .getByRole("button", { name: "Voir cette annonce dans l’Agenda" })
      .click();
    const exact = page.getByRole("region", { name: "Annonce de l’Agenda" });
    await expect(exact).toContainText("Les Archives de l’Est");
    await expect(exact).toContainText("S01E02");
    await expect(exact).toContainText("sonarr-east");
    await expect(exact).not.toContainText("sonarr-main");
    await expect(exact.locator("time[datetime='2026-12-13']")).toBeVisible();
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await expect(inbox).toContainText("Non lues dans cette vue: 3");
    await inbox
      .getByRole("combobox", { name: "Source" })
      .selectOption("sonarr-east");
    await inbox
      .getByRole("button", { name: "Marquer les non-lues affichées (2)" })
      .click();
    await expect(inbox).toContainText("Non lues dans cette vue: 0");
    const settings = page.getByRole("region", {
      name: "Préférences du récapitulatif",
    });
    await settings
      .getByRole("button", { name: "Ouvrir les préférences", exact: true })
      .click();
    await settings
      .getByRole("combobox", { name: "Source" })
      .selectOption("sonarr-east");
    await settings
      .getByRole("combobox", { name: "Type d’observation" })
      .selectOption("schedule-changed");
    await settings
      .getByRole("combobox", { name: "Fréquence souhaitée" })
      .selectOption("weekly");
    await settings.getByLabel("Heure souhaitée").fill("07:45");
    await settings
      .getByRole("combobox", { name: "Fuseau des heures" })
      .selectOption("UTC");
    await settings
      .getByRole("button", { name: "Enregistrer les préférences" })
      .click();
    const slot = settings.getByRole("group", {
      name: "Échéance simulée du récapitulatif",
    });
    const simulate = slot.getByRole("button", {
      name: "Simuler l’échéance enregistrée",
    });
    await simulate.click();
    await expect(slot.getByRole("status")).toHaveText(
      "Simulation terminée. Total observé : 1. Rien n’a été envoyé.",
    );
    await reopen();
    await page.reload();
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await expect(inbox).toContainText("Non lues dans cette vue: 1");
    expect(await historyOf(page)).toEqual(savedHistory);
    await pauseHistory(true);
    await inbox
      .getByRole("button", { name: "Relire les observations" })
      .click();
    await expect(
      inbox.getByText("L’historique des comparaisons est indisponible.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(inbox).not.toContainText("Aucun relevé accessible.");
    await expect(inbox).toContainText("Non lues dans cette vue: 1");
    expect((await request.get(readPath)).status()).toBe(401);
    expect(await historyOf(page)).toBeNull();
    expect((await mcp("get_demo_comparison_history")).isError).toBe(true);
    expect(
      (await mcp("get_demo_notifications")).structuredContent.items,
    ).toHaveLength(3);
    await pauseHistory(false);
    await inbox
      .getByRole("button", { name: "Relire les observations" })
      .click();
    await expect(
      inbox.getByText("Historique des comparaisons", { exact: true }),
    ).toBeVisible();
    expect(await historyOf(page)).toEqual(savedHistory);
    expect(
      (await mcp("get_demo_comparison_history")).structuredContent.history,
    ).toEqual(savedHistory);
    await expect(
      inbox.getByRole("button", { name: "Marquer les non-lues affichées (1)" }),
    ).toBeVisible();
    const observer = await browser.newContext();
    try {
      const limited = await observer.newPage();
      await limited.goto(demo.url);
      await limited
        .getByLabel("Adresse e-mail")
        .fill(demo.fixtureObserver.email);
      await limited
        .getByLabel("Mot de passe")
        .fill(demo.fixtureObserver.password);
      await limited.getByRole("button", { name: "Continuer" }).click();
      await limited.getByLabel("Code de vérification").fill(
        execFileSync(process.execPath, [script, "--code"], {
          encoding: "utf8",
        }).trim(),
      );
      await limited.getByRole("button", { name: "Continuer" }).click();
      await limited
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
      await expect(
        limited.getByRole("region", { name: "Observations récentes" }),
      ).toContainText("Non lues dans cette vue: 2");
      expect(await historyOf(limited)).toEqual([
        {
          ...savedHistory[0],
          sources: [{ id: "sonarr-east", counts: { changes: 1, files: 1 } }],
        },
      ]);
      const { csrf } = await (
        await page.request.get(demo.url + "/api/v1/demo/instance-drafts")
      ).json();
      async function changeAccess(allow) {
        const response = await page.request.post(
          demo.url + "/api/v1/demo/observer-access",
          {
            headers: { Origin: demo.url, "X-ArrPilot-Csrf": csrf },
            data: { sourceId: "sonarr-east", expected: !allow, allow },
          },
        );
        expect(response.status()).toBe(204);
      }
      await changeAccess(false);
      await reopen();
      expect(await historyOf(limited)).toEqual([]);
      await changeAccess(true);
      expect(await historyOf(limited)).toEqual([]);
      expect(await historyOf(page)).toEqual(savedHistory);
    } finally {
      await observer.close();
    }
    await settings
      .getByRole("button", { name: "Ouvrir les préférences", exact: true })
      .click();
    await simulate.click();
    await expect(slot.getByRole("status")).toHaveText(
      "Échéance déjà simulée pour ce compte.",
    );
    await page.getByRole("button", { name: "Agenda", exact: true }).click();

    const panel = page.getByRole("region", { name: "Flux iCal de démo" });
    const open = () =>
      panel
        .getByRole("button", { name: "Gérer les flux iCal", exact: true })
        .click();
    const row = panel.getByRole("listitem").filter({ hasText: "sonarr-east" });
    await open();
    await panel
      .getByRole("combobox", { name: "Source" })
      .selectOption("sonarr-east");
    await panel
      .getByRole("combobox", { name: "Horizon (jours)" })
      .selectOption("180");
    await panel.getByRole("spinbutton", { name: "Validité (jours)" }).fill("8");
    await panel.getByRole("button", { name: "Créer le flux" }).click();
    const created = panel.getByRole("group", { name: "Flux créé" });
    await expect(created).toBeVisible();
    const old = await created.locator("code").textContent();
    expect(typeof old === "string" && old.length === 43).toBe(true);
    const saved = (await (await page.request.get(manage)).json()).feeds;
    expect(saved).toHaveLength(1);
    expect(saved[0].selection).toMatchObject({
      horizonDays: 180,
      lifetimeDays: 8,
    });
    await reopen();
    await page.reload();
    await page.getByRole("button", { name: "Agenda", exact: true }).click();
    await open();
    await expect(row).toContainText("Horizon (jours): 180");
    expect((await panel.textContent()).includes(old)).toBe(false);
    expect((await access(old)).status()).toBe(200);
    expect((await (await page.request.get(manage)).json()).feeds).toEqual(
      saved,
    );

    await row
      .getByRole("button", { name: /^Remplacer le secret du flux /u })
      .click();
    await row
      .getByRole("button", { name: "Remplacer le secret", exact: true })
      .click();
    const rotated = panel.getByRole("group", { name: "Secret remplacé" });
    await expect(rotated).toBeVisible();
    const replacement = await rotated.locator("code").textContent();
    expect(
      typeof replacement === "string" &&
        replacement.length === 43 &&
        replacement !== old,
    ).toBe(true);
    await reopen();
    expect((await access(old)).status()).toBe(404);
    await rotated
      .getByRole("button", { name: "Vérifier la lecture locale" })
      .click();
    await expect(rotated).toContainText("Lecture locale confirmée.");
    expect((await (await page.request.get(manage)).json()).feeds).toEqual(
      saved,
    );

    await row.getByRole("button", { name: /^Révoquer le flux /u }).click();
    await expect(panel.getByText("Flux révoqué.")).toBeVisible();
    await reopen();
    await panel
      .getByRole("button", { name: "Fermer la gestion des flux iCal" })
      .click();
    await open();
    await expect(panel.getByText("Aucun flux accessible.")).toBeVisible();
    expect((await access(old)).status()).toBe(404);
    expect((await access(replacement)).status()).toBe(404);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
