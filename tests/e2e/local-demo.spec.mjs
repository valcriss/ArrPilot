import process from "node:process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

const script = "apps/server/test/local-demo-harness.mjs";
const accept = "application/json, text/event-stream";
const version = "2025-11-25";

test("local login unlocks the same fixture in the browser and MCP", async ({
  page,
  request,
}) => {
  const child = spawn(process.execPath, [script], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  const lines = reader[Symbol.asyncIterator]();
  try {
    const ready = await lines.next();
    expect(ready.done).toBe(false);
    const demo = JSON.parse(ready.value);
    const path = demo.url + "/api/v1/demo/series";
    const libraryPath = demo.url + "/api/v1/demo/library";
    expect((await request.get(libraryPath)).status()).toBe(401);
    const moviesPath = demo.url + "/api/v1/demo/movies";
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(moviesPath)).status()).toBe(401);
    expect((await request.post(demo.mcpUrl, { data: {} })).status()).toBe(401);

    await page.goto(demo.url);
    await expect(
      page.getByRole("heading", { name: "Connexion ArrPilot" }),
    ).toBeVisible();
    await page.getByLabel("Adresse e-mail").fill(demo.email);
    await page.getByLabel("Mot de passe").fill(demo.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    const totp = page.getByLabel("Code de vérification");
    await expect(totp).toBeVisible();
    expect((await page.request.get(path)).status()).toBe(401);
    const code = execFileSync(process.execPath, [script, "--code"], {
      encoding: "utf8",
    }).trim();
    await totp.fill(code);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page).toHaveURL(demo.url + "/");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(5);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Sources indisponibles : sonarr-offline" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "Les Archives de l’Est" }),
    ).toContainText("sonarr-east");
    await expect(
      page.getByRole("row").filter({ hasText: "Latitude Zéro" }),
    ).toContainText("sonarr-main");
    const libraryResponse = await page.request.get(libraryPath);
    expect(libraryResponse.status()).toBe(200);
    const webLibrary = await libraryResponse.json();
    expect(webLibrary.sources).toContainEqual({
      id: "sonarr-offline",
      kind: "sonarr",
      status: "unavailable",
    });
    const webResponse = await page.request.get(path);
    expect(webResponse.status()).toBe(200);
    const web = await webResponse.json();
    expect(web.series.length).toBeGreaterThan(0);
    for (const series of web.series) {
      await expect(page.getByText(series.title, { exact: true })).toBeVisible();
    }

    async function mcp(method, params, id) {
      const response = await request.post(demo.mcpUrl, {
        headers: {
          Accept: accept,
          Authorization: "Bearer " + demo.fixtureMcpToken,
          "MCP-Protocol-Version": version,
        },
        data: { jsonrpc: "2.0", id, method, params },
      });
      expect(response.status()).toBe(200);
      const body = await response.text();
      if (response.headers()["content-type"]?.startsWith("text/event-stream")) {
        const data = body.split("\n").find((line) => line.startsWith("data: "));
        return JSON.parse(data.slice(6));
      }
      return JSON.parse(body);
    }
    const init = await mcp(
      "initialize",
      {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "fixture-e2e", version: "1.0.0" },
      },
      1,
    );
    expect(init.result.protocolVersion).toBe(version);
    const tools = await mcp("tools/list", {}, 2);
    expect(tools.result.tools.map((tool) => tool.name)).toEqual([
      "list_library_series",
      "list_library_movies",
      "list_demo_library_sources",
    ]);
    const data = await mcp(
      "tools/call",
      { name: "list_library_series", arguments: {} },
      3,
    );
    expect(data.result.structuredContent).toEqual(web);
    await page.getByRole("button", { name: "Films", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Films Radarr de démonstration" }),
    ).toBeVisible();
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    const moviesResponse = await page.request.get(moviesPath);
    expect(moviesResponse.status()).toBe(200);
    const webMovies = await moviesResponse.json();
    for (const movie of webMovies.movies) {
      const row = page.getByRole("row").filter({ hasText: movie.title });
      await expect(row).toContainText(movie.hasFile ? "Disponible" : "Absent");
    }
    const movieData = await mcp(
      "tools/call",
      { name: "list_library_movies", arguments: {} },
      4,
    );
    expect(movieData.result.structuredContent).toEqual(webMovies);
    const mixed = await mcp(
      "tools/call",
      { name: "list_demo_library_sources", arguments: {} },
      5,
    );
    expect(mixed.result.structuredContent).toEqual(webLibrary);
    await expect(page.getByText("sonarr-offline")).toHaveCount(0);

    expect((await request.get(path)).status()).toBe(401);
    const cookies = await page.context().cookies();
    expect(cookies.map((cookie) => cookie.name)).toEqual([
      "arrpilot-dev-session",
    ]);
    expect(cookies[0].httpOnly).toBe(true);
  } finally {
    reader.close();
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      await stopped;
    }
  }
});
