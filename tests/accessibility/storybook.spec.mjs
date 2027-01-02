import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { once } from "node:events";

const root = fileURLToPath(
  new URL("../../packages/ui/dist/storybook/", import.meta.url),
);
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
let server, origin;

test.beforeAll(async () => {
  // A static catalogue only: no API, credentials, fixtures service or proxy.
  await readFile(resolve(root, "index.json"));
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      const file = resolve(root, "." + decodeURIComponent(url.pathname));
      if (
        request.method !== "GET" ||
        !file.startsWith(resolve(root) + sep) ||
        !mime[extname(file)]
      ) {
        response.writeHead(404).end();
        return;
      }
      const bytes = await readFile(file);
      response.writeHead(200, {
        "Content-Type": mime[extname(file)],
        "Cache-Control": "no-store",
      });
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
async function open(page, id) {
  const unexpected = [];
  page.on("pageerror", (e) => unexpected.push(e.name));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith("/api/"))
      return route.continue();
    if (url.protocol === "data:" || url.protocol === "blob:")
      return route.continue();
    unexpected.push("non-static request");
    return route.abort();
  });
  // The built-in Storybook addon runs axe after rendering. This test owns
  // its independent, awaited WCAG run; let the preview addon use manual
  // mode only in this test iframe to avoid concurrent scans of one document.
  // Normal interactive Storybook keeps its automatic accessibility test.
  await page.goto(
    origin +
      "/iframe.html?id=" +
      id +
      "&viewMode=story&globals=a11y.manual:!true",
  );
  await expect(page.locator("#storybook-root .arr-panel")).toBeVisible();
  // Assert that Storybook actually parsed and applied the boolean URL
  // override rather than hiding a race with a string or an arbitrary delay.
  await page.waitForFunction(
    () =>
      globalThis.__STORYBOOK_PREVIEW__?.storyStoreValue?.userGlobals?.get()
        ?.a11y?.manual === true,
  );
  return unexpected;
}
async function check(page, unexpected, label) {
  const result = await new AxeBuilder({ page })
    .include("#storybook-root")
    .withTags(tags)
    .analyze();
  expect(
    result.violations.map(({ id, nodes }) => ({
      rule: id,
      targets: nodes.map((n) => n.target),
    })),
    label,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
    label + " viewport",
  ).toBe(true);
  expect(unexpected, label + " unexpected reads/errors").toEqual([]);
}
for (const id of [
  "operational-read-states--french-light",
  "operational-read-states--english-dark",
  "operational-notifications--health",
  "operational-notifications--calendar",
  "operational-notifications--empty",
  "media-series-intent-fixture--incomplete",
  "media-series-intent-fixture--conflict",
  "media-series-intent-fixture--resolved-preview",
  "media-series-intent-fixture--unavailable",
  "media-rows-fixture--queue",
  "media-rows-fixture--empty",
  "media-rows-fixture--partial",
]) {
  test("static story: " + id, async ({ page }) => {
    const unexpected = await open(page, id);
    await check(page, unexpected, id);
  });
}
test("local media filter updates empty state without network", async ({
  page,
}) => {
  const unexpected = await open(page, "media-rows-fixture--library");
  const input = page.getByRole("searchbox");
  await input.focus();
  await input.pressSequentially("no-synthetic-match");
  await expect(page.getByRole("status")).toContainText(
    "Aucun film correspondant.",
  );
  await input.fill("");
  await expect(page.getByRole("table")).toBeVisible();
  await check(page, unexpected, "filtered");
});
test("MCP selection remains keyboard accessible in both scenarios", async ({
  page,
}) => {
  const unexpected = await open(page, "mcp-selection-fixture--english-dark");
  const choice = page.getByRole("combobox");
  await choice.focus();
  await choice.selectOption("expired");
  await expect(page.getByRole("radio")).toHaveCount(0);
  const refresh = page.getByRole("button", {
    name: "Refresh the simulated search",
  });
  await refresh.focus();
  await page.keyboard.press("Enter");
  await expect(choice).toBeFocused();
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByRole("radio").first().focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("radio").first()).toBeChecked();
  await check(page, unexpected, "MCP selection");
});

test("series intention explains conflict and resolves it locally", async ({
  page,
}) => {
  const unexpected = await open(page, "media-series-intent-fixture--conflict");
  await expect(page.getByRole("status")).toContainText("Choix incompatibles");
  await page
    .getByRole("combobox", { name: "Recherche demandée" })
    .selectOption("none");
  await expect(page.getByRole("status")).toContainText("Aucune action lancée");
  await check(page, unexpected, "series intent");
});
