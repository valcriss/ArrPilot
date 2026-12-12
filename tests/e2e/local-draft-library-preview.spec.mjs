import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";

test("isolated Web validation permits only a read-only MCP catalogue preview", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script, "--draft-preview"], {
    stdio: ["ignore", "pipe", "ignore", "ipc"],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const ready = await reader[Symbol.asyncIterator]().next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const drafts = demo.url + "/api/v1/demo/instance-drafts";
    const preview = drafts + "/library-preview";
    async function readMcp(token = demo.fixtureMcpToken) {
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": "2025-11-25",
        },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "read_demo_validated_draft_library", arguments: {} },
        },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      const contentType = response.headers()["content-type"];
      return JSON.parse(
        contentType?.startsWith("text/event-stream")
          ? body
              .split("\n")
              .find((line) => line.startsWith("data: "))
              ?.slice(6)
          : body,
      );
    }
    expect((await request.get(preview)).status()).toBe(401);
    expect((await request.post(preview, { data: {} })).status()).toBe(401);
    expect((await readMcp()).result.isError).toBe(true);
    await page.goto(demo.url);
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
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
    const list = await (await page.request.get(drafts)).json();
    const draft = list.items.find(
      ({ id }) => id === list.fixtureDraftPreviewId,
    );
    expect(draft).toMatchObject({
      name: "Sonarr de test isolé",
      state: "draft",
    });
    expect((await (await page.request.get(preview)).json()).state).toBe(
      "not-validated",
    );
    expect(
      (
        await page.request.post(preview, {
          headers: { Origin: demo.url },
          data: {},
        })
      ).status(),
    ).toBe(403);
    const headers = { Origin: demo.url, "X-ArrPilot-Csrf": list.csrf };
    expect(
      (
        await page.request.post(preview, {
          headers,
          data: { url: "https://not-approved.invalid/" },
        })
      ).status(),
    ).toBe(413);
    expect(
      (
        await page.request.post(preview, {
          headers,
          data: { url: "example" },
        })
      ).status(),
    ).toBe(400);
    await page.goto(demo.url + "/configuration/instances");
    await page
      .getByRole("button", {
        name: "Tester le brouillon et afficher sa bibliothèque",
      })
      .click();
    await expect(
      page.getByRole("list", { name: "Bibliothèque du brouillon de test" }),
    ).toContainText("Série fictive (2024)");
    await expect(
      page.getByText(
        "Aperçu disponible en lecture seule. Le brouillon reste désactivé.",
      ),
    ).toBeVisible();
    const read = await page.request.get(preview);
    expect(read.status()).toBe(200);
    expect(read.headers()["cache-control"]).toContain("no-store");
    const snapshot = await read.json();
    expect(snapshot).toEqual({
      state: "available",
      library: {
        sources: [
          {
            id: "sonarr-draft-fixture",
            kind: "sonarr",
            status: "available",
            library: {
              series: [
                { id: 21, title: "Série fictive", year: 2024, monitored: true },
              ],
            },
          },
        ],
      },
    });
    expect((await readMcp()).result.structuredContent).toEqual(
      snapshot.library,
    );
    const observer = await readMcp(demo.fixtureObserver.mcpToken);
    expect(observer.result?.structuredContent).toBeUndefined();
    const mutation = await page.request.post(drafts + "/address", {
      headers,
      data: {
        draftId: draft.id,
        expectedBaseUrl: draft.baseUrl,
        baseUrl: "https://not-approved.invalid/",
      },
    });
    expect(mutation.status()).toBe(204);
    expect(await (await page.request.get(preview)).json()).toEqual({
      state: "not-validated",
    });
    expect((await readMcp()).result.isError).toBe(true);
    await page.reload();
    await page
      .getByRole("button", {
        name: "Tester le brouillon et afficher sa bibliothèque",
      })
      .click();
    await expect(
      page.getByText(
        "Ce brouillon ne correspond plus à la connexion de test approuvée.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Bibliothèque du brouillon de test" }),
    ).toHaveCount(0);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      expect((await stopped)[0]).toBe(0);
    }
  }
});
