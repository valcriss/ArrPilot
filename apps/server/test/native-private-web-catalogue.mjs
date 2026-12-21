/** Disposable, loopback-only browser regression for a verified native Radarr. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const { AbortSignal, setTimeout, clearTimeout } = globalThis;
const expect = playwrightExpect.configure({ timeout: 15_000 });
const draftsPath = "/api/v1/demo/instance-drafts";
const cataloguePath = draftsPath + "/private-radarr-page";

export async function rehearseNativeWebCatalogue(radarr, authority) {
  const cleanup = [];
  let server;
  let browser;
  async function stopServer() {
    if (!server || server.exitCode !== null || server.signalCode !== null)
      return;
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    const watchdog = setTimeout(() => server.kill("SIGKILL"), 3000);
    try {
      await exited;
    } finally {
      clearTimeout(watchdog);
    }
  }

  try {
    const f = await localPreviewFixture({ after: (fn) => cleanup.push(fn) });
    const caPath = join(dirname(f.file), "native-web-ca.pem");
    const approvalPath = join(dirname(f.file), "native-web-approval.json");
    await writeFile(caPath, authority, { mode: 0o600, flag: "wx" });

    async function start(approved) {
      server = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL("./packaged-native-read-proof.mjs", import.meta.url),
          ),
          "--fixture-child",
        ],
        {
          env: {
            ...f.env,
            PATH: process.env.PATH,
            ...(approved
              ? {
                  NODE_EXTRA_CA_CERTS: caPath,
                  ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalPath,
                }
              : {}),
          },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const phase = approved ? "approved" : "setup";
      const [buffer] = await Promise.race([
        once(server.stdout, "data", {
          signal: AbortSignal.timeout(8000),
        }).catch((cause) => {
          throw new Error("Packaged Web " + phase + " startup timed out", {
            cause,
          });
        }),
        once(server, "close").then(([status, signal]) => {
          throw new Error(
            "Packaged Web " +
              phase +
              " exited before readiness (" +
              (signal ?? status) +
              ")",
          );
        }),
      ]);
      const origin = buffer.toString().trim();
      assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
      return origin;
    }

    browser = await chromium.launch();
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);

    async function login(origin) {
      await page.goto(origin);
      await page.getByLabel("Adresse e-mail").fill(f.email);
      await page.getByLabel("Mot de passe").fill(f.password);
      await page.getByRole("button", { name: "Continuer" }).click();
      const challenge = page.getByLabel("Code de vérification");
      await challenge.waitFor();
      const step = Math.floor(Date.now() / 30_000);
      await challenge.fill(localPreviewFixtureCode(step));
      await page.getByRole("button", { name: "Continuer" }).click();
      await page.getByRole("link", { name: "Configurer une instance" }).click();
      await expect(
        page.getByRole("heading", { name: "Configurer une instance" }),
      ).toBeVisible();
      return step;
    }

    const initial = await start(false);
    const step = await login(initial);
    const drafts = await (await page.request.get(initial + draftsPath)).json();
    assert.deepEqual(drafts.items, []);
    const saved = await page.request.post(initial + draftsPath, {
      headers: { Origin: initial, "X-ArrPilot-Csrf": drafts.csrf },
      data: {
        kind: "radarr",
        name: "Radarr natif de recette",
        baseUrl: radarr.baseUrl,
        apiKey: radarr.key,
      },
    });
    assert.equal(saved.status(), 201);
    const source = (await saved.json()).id;
    const read = (origin, csrf, pageNumber, title) =>
      page.request.post(origin + cataloguePath, {
        headers: { Origin: origin, "X-ArrPilot-Csrf": csrf },
        data: { source, page: pageNumber, ...(title ? { title } : {}) },
      });
    assert.equal((await read(initial, drafts.csrf, 1)).status(), 404);

    await stopServer();
    await context.clearCookies();
    await writeFile(
      approvalPath,
      JSON.stringify({
        version: 1,
        sources: [
          {
            draftId: source,
            baseUrl: radarr.baseUrl,
            address: radarr.address,
            keySha256: createHash("sha256").update(radarr.key).digest("hex"),
          },
        ],
      }),
      { mode: 0o600, flag: "wx" },
    );
    const wait = (step + 1) * 30_000 + 250 - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const origin = await start(true);
    await login(origin);
    const list = await (await page.request.get(origin + draftsPath)).json();
    assert.equal(list.items.length, 1);
    assert.equal(list.privateReadAvailable, true);

    const row = page.getByRole("listitem").filter({
      hasText: "Radarr natif de recette",
    });
    const section = row.locator("details").filter({
      has: page.getByText("Parcourir le catalogue Radarr", { exact: true }),
    });
    await section
      .getByText("Parcourir le catalogue Radarr", { exact: true })
      .click();
    const search = section.getByRole("button", {
      name: "Rechercher",
      exact: true,
    });
    const rows = section.getByRole("listitem");
    const check = async (label, count) => {
      await expect(section.getByText(label, { exact: true })).toBeVisible();
      await expect(rows).toHaveCount(count);
    };
    await search.click();
    await check("Page 1 · 10000 films", 20);
    const first = await rows.first().textContent();
    await section.getByRole("button", { name: "Page suivante" }).click();
    await check("Page 2 · 10000 films", 20);
    assert.notEqual(await rows.first().textContent(), first);
    const target = section.getByRole("spinbutton", { name: "Numéro de page" });
    await expect(target).toHaveAttribute("max", "500");
    await target.fill("500");
    await section.getByRole("button", { name: "Aller à la page" }).click();
    await check("Page 500 · 10000 films", 20);
    await expect(
      rows
        .first()
        .getByText("Aucun fichier signalé par Radarr", { exact: true }),
    ).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Page suivante" }),
    ).toBeDisabled();

    await section
      .getByRole("searchbox", { name: "Titre ou identifiant TMDB" })
      .fill("tmdb:2000002002");
    await section
      .getByRole("combobox", { name: "Suivi" })
      .selectOption("unmonitored");
    await section
      .getByRole("combobox", { name: "État du fichier" })
      .selectOption("reported");
    await expect(target).toBeDisabled();
    await expect(rows).toHaveCount(0);
    await search.click();
    await check("Page 1 · 1 films", 1);
    await expect(rows.first()).toContainText("Film fictif 2");
    await expect(
      rows.first().getByText("Fichier signalé par Radarr", { exact: true }),
    ).toBeVisible();
    const fileSummary = section.getByText(
      "Fichiers pour l’ensemble des résultats : signalés 1 · non signalés 0 · état inconnu 0",
      { exact: true },
    );
    await expect(fileSummary).toBeVisible();
    await expect(target).toBeDisabled();
    assert.ok(!(await page.content()).includes(radarr.key));

    await context.clearCookies();
    await search.click();
    await expect(fileSummary).toHaveCount(0);
    await expect(rows).toHaveCount(0);
    await expect(
      section.getByText("Accès à vérifier de nouveau.", { exact: true }),
    ).toBeVisible();
    assert.equal((await read(origin, list.csrf, 500)).status(), 401);
    return { webRadarr: "verified", total: 10_000, lastPage: 500, filtered: 1 };
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        await stopServer();
      } finally {
        for (const work of cleanup.reverse()) await work();
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { fixtures, authority, mode } = JSON.parse(readFileSync(0, "utf8"));
  assert.equal(mode, "web");
  const radarr = fixtures.find(({ kind }) => kind === "Radarr");
  assert.ok(radarr, "The isolated Radarr fixture is required");
  process.stdout.write(
    JSON.stringify(await rehearseNativeWebCatalogue(radarr, authority)) + "\n",
  );
}
