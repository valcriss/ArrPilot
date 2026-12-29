/* global document, window */
import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const source = "arr-00000000-0000-0000-0000-000000000001",
  other = "arr-00000000-0000-0000-0000-000000000002";
const q = { sources: [source, other], page: 1, filterKind: "all" };
function observed(page = 1, filterKind = "all") {
  const total = 21,
    now = "2026-12-29T11:00:00.000Z";
  return {
    basis: "selected-source-catalogues-known-external-identities-only",
    observedAt: now,
    sources: [
      {
        source,
        kind: "radarr",
        state: "observed",
        observedAt: now,
        copies: total,
        unknownIdentityCopies: 0,
        statistics: {},
      },
      { source: other, state: "unavailable" },
    ],
    partial: true,
    observedSources: 1,
    observedCopies: total,
    knownIdentityCopies: total,
    unknownIdentityCopies: 0,
    knownDistinctWorks: total,
    multiSourceDuplicateWorks: 0,
    multiSourceDuplicateCopies: 0,
    physicalStorageTotal: null,
    page,
    filterKind,
    duplicatesOnly: false,
    total,
    nextPage: page === 1 ? 2 : null,
    rows: Array.from({ length: page === 1 ? 20 : 1 }, (_, i) => ({
      kind: "film",
      canonicalId: (page - 1) * 20 + i + 1,
      sourceCount: 1,
      copyCount: 1,
      copies: [
        {
          source,
          copyCount: 1,
          titleVariants: [
            page === 1 && i === 0
              ? "<img src=x onerror=alert(1)> fictional"
              : `Synthetic page ${page}, title ${i + 1}`,
          ],
          otherTitleVariants: 0,
          files: { reported: 1, none: 0, unknown: 0 },
          monitoring: { monitored: 1, unmonitored: 0 },
          resolutions: [1080],
        },
      ],
    })),
  };
}
async function checkAppAccessibility(page, label) {
  const result = await new AxeBuilder({ page })
    .include(["#view", "html"])
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  // Check that rules actually ran in the sandbox, not merely the host frame.
  expect(
    result.passes.some(
      (rule) =>
        rule.id === "select-name" &&
        rule.nodes.some((node) =>
          JSON.stringify(node.target).includes("#view"),
        ),
    ),
    label + " expected select name evaluated in the sandbox",
  ).toBe(true);
  expect(
    result.violations.map((rule) => ({
      rule: rule.id,
      targets: rule.nodes.map((node) => node.target),
    })),
    label,
  ).toEqual([]);
}

test("MCP App renders authorized tool data in a sandbox and pages only through the host tool", async ({
  page,
}) => {
  const html = await readFile(
    new URL("../../apps/mcp-apps/dist/library-overview.html", import.meta.url),
    "utf8",
  );
  const external = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) external.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("about:blank");
  await page.evaluate(
    ({ html, q, first, second, filtered }) => {
      document.body.style.margin = "0";
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("title", "ArrPilot sandbox");
      iframe.style.cssText = "width:100%;height:800px;border:0;display:block";
      globalThis.calls = [];
      let denied = false;
      const post = (message) =>
        iframe.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
      const payload = (data) => ({
        content: [{ type: "text", text: JSON.stringify(data) }],
        structuredContent: data,
      });
      window.addEventListener("message", (e) => {
        if (e.source !== iframe.contentWindow || e.origin !== "null") return;
        const msg = e.data;
        if (msg.method === "ui/initialize")
          post({
            id: msg.id,
            result: {
              protocolVersion: msg.params.protocolVersion,
              hostInfo: { name: "Simulated host", version: "1.0.0" },
              hostCapabilities: { serverTools: {} },
              hostContext: {
                theme: "dark",
                locale: "fr-FR",
                toolInfo: {
                  tool: {
                    name: "get_library_summary",
                    inputSchema: { type: "object" },
                  },
                },
              },
            },
          });
        else if (msg.method === "ui/notifications/initialized") {
          post({
            method: "ui/notifications/tool-input",
            params: { arguments: q },
          });
          post({
            method: "ui/notifications/tool-result",
            params: payload(first),
          });
        } else if (msg.method === "tools/call") {
          globalThis.calls.push({
            name: msg.params.name,
            arguments: msg.params.arguments,
          });
          if (
            msg.params._meta?.progressToken !== undefined &&
            typeof msg.params._meta.progressToken !== "number"
          )
            throw Error("Unexpected progress token");
          if (msg.params.name !== "get_library_summary")
            return post({
              id: msg.id,
              error: { code: -32601, message: "Unexpected tool" },
            });
          if (msg.params.arguments.page === 2) {
            globalThis.completePage = () =>
              post({ id: msg.id, result: payload(second) });
            return;
          }
          if (msg.params.arguments.filterKind === "film")
            return post({ id: msg.id, result: payload(filtered) });
          if (!denied) {
            denied = true;
            return post({
              id: msg.id,
              result: {
                isError: true,
                content: [{ type: "text", text: "Denied" }],
              },
            });
          }
          return post({ id: msg.id, result: payload(first) });
        }
      });
      iframe.srcdoc = html;
      document.body.append(iframe);
    },
    {
      html,
      q,
      first: observed(),
      second: observed(2),
      filtered: observed(1, "film"),
    },
  );
  const frame = page.frameLocator("#view");
  await expect(
    frame.getByRole("heading", { name: "Bibliothèque ArrPilot" }),
  ).toBeVisible();
  await expect(
    frame.getByText("Couverture partielle", { exact: true }),
  ).toBeVisible();
  await expect(
    frame.getByRole("heading", {
      name: "<img src=x onerror=alert(1)> fictional",
    }),
  ).toBeVisible();
  expect(await frame.locator("img").count()).toBe(0);
  expect(await frame.locator("html").getAttribute("data-theme")).toBe("dark");
  await checkAppAccessibility(page, "French dark-mode sandbox");
  expect(await page.evaluate(() => globalThis.calls)).toEqual([]);
  await frame.getByRole("button", { name: "Suivant" }).focus();
  await page.keyboard.press("Enter");
  await expect(frame.getByRole("status")).toContainText(
    "Lecture des sources autorisées",
  );
  await expect(frame.getByRole("status")).toBeFocused();
  await expect(
    frame.getByRole("heading", {
      name: "<img src=x onerror=alert(1)> fictional",
    }),
  ).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => typeof globalThis.completePage))
    .toBe("function");
  await page.evaluate(() => globalThis.completePage());
  await expect(
    frame.getByRole("heading", { name: "Synthetic page 2, title 1" }),
  ).toBeVisible();
  expect(await page.evaluate(() => globalThis.calls)).toEqual([
    { name: "get_library_summary", arguments: { ...q, page: 2 } },
  ]);
  await expect(frame.getByRole("button", { name: "Suivant" })).toBeDisabled();
  await expect(frame.getByRole("status")).toBeFocused();
  await expect(frame.getByRole("status")).toContainText("Page 2");
  await page.keyboard.press("Tab");
  await expect(frame.getByRole("button", { name: "Relire" })).toBeFocused();
  await frame.getByRole("button", { name: "Précédent" }).click();
  await expect(
    frame.getByText(/Lecture indisponible ou non autorisée/u),
  ).toBeVisible();
  await expect(
    frame.getByRole("heading", { name: "Synthetic page 2, title 1" }),
  ).toHaveCount(0);
  await expect(frame.getByRole("status")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(frame.getByRole("button", { name: "Relire" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    frame.getByRole("heading", {
      name: "<img src=x onerror=alert(1)> fictional",
    }),
  ).toBeVisible();
  await frame
    .getByRole("combobox", { name: "Type d’œuvre" })
    .selectOption("film");
  await expect(
    frame.getByRole("combobox", { name: "Type d’œuvre" }),
  ).toHaveValue("film");
  expect(await page.evaluate(() => globalThis.calls)).toEqual([
    { name: "get_library_summary", arguments: { ...q, page: 2 } },
    { name: "get_library_summary", arguments: q },
    { name: "get_library_summary", arguments: q },
    { name: "get_library_summary", arguments: { ...q, filterKind: "film" } },
  ]);
  expect(
    await frame
      .locator("html")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("host without a tool bridge can only display current scoped data; cancellation and stale identities clear it", async ({
  page,
}) => {
  const html = await readFile(
    new URL("../../apps/mcp-apps/dist/library-overview.html", import.meta.url),
    "utf8",
  );
  await page.goto("about:blank");
  await page.evaluate(
    ({ html, q, data }) => {
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.style.cssText = "width:100%;height:800px;border:0";
      globalThis.calls = [];
      globalThis.postToView = (method, params) =>
        iframe.contentWindow.postMessage(
          { jsonrpc: "2.0", method, params },
          "*",
        );
      window.addEventListener("message", (e) => {
        if (e.source !== iframe.contentWindow || e.origin !== "null") return;
        const msg = e.data;
        if (msg.method === "ui/initialize")
          iframe.contentWindow.postMessage(
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                protocolVersion: msg.params.protocolVersion,
                hostInfo: { name: "Fallback host", version: "1.0.0" },
                hostCapabilities: {},
                hostContext: { theme: "light", locale: "en-GB" },
              },
            },
            "*",
          );
        else if (msg.method === "ui/notifications/initialized") {
          globalThis.postToView("ui/notifications/tool-input", {
            arguments: q,
          });
          globalThis.postToView("ui/notifications/tool-result", {
            content: [],
            structuredContent: data,
          });
        } else if (msg.method === "tools/call")
          globalThis.calls.push(msg.params);
      });
      iframe.srcdoc = html;
      document.body.append(iframe);
    },
    { html, q, data: observed() },
  );
  const frame = page.frameLocator("#view");
  const title = frame.getByRole("heading", {
    name: "<img src=x onerror=alert(1)> fictional",
  });
  await expect(title).toBeVisible();
  await expect(frame.getByRole("button", { name: "Next" })).toBeDisabled();
  await expect(frame.getByText(/Use the conversational tools/u)).toBeVisible();
  await checkAppAccessibility(page, "English light-mode fallback sandbox");
  await expect(frame.getByRole("status")).not.toBeFocused();
  await page.evaluate(
    ({ data }) => {
      globalThis.postToView("ui/notifications/tool-input-partial", {
        arguments: { sources: [] },
      });
      globalThis.postToView("ui/notifications/tool-result", {
        content: [],
        structuredContent: data,
      });
    },
    { data: observed() },
  );
  await expect(title).toHaveCount(0);
  await expect(
    frame.getByText(/Waiting for the catalogue selection/u),
  ).toBeVisible();
  await page.evaluate(
    ({ q, data }) => {
      globalThis.postToView("ui/notifications/tool-input", { arguments: q });
      globalThis.postToView("ui/notifications/tool-result", {
        content: [],
        structuredContent: { ...data, sources: [...data.sources].reverse() },
      });
    },
    { q, data: observed() },
  );
  await expect(
    frame.getByText(/Read unavailable or not authorized/u),
  ).toBeVisible();
  await expect(title).toHaveCount(0);
  await page.evaluate(
    ({ q, data }) => {
      globalThis.postToView("ui/notifications/tool-input", { arguments: q });
      globalThis.postToView("ui/notifications/tool-result", {
        content: [],
        structuredContent: data,
      });
    },
    { q, data: observed() },
  );
  await expect(title).toBeVisible();
  await page.evaluate(() => {
    globalThis.postToView("ui/notifications/tool-cancelled", {
      reason: "fixture cancellation",
    });
    globalThis.postToView("ui/notifications/host-context-changed", {
      theme: "dark",
      locale: "fr-FR",
    });
  });
  await expect(
    frame.getByRole("heading", { name: "Bibliothèque ArrPilot" }),
  ).toBeVisible();
  await expect(title).toHaveCount(0);
  await expect(frame.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => globalThis.calls)).toEqual([]);
});

test("simulated host obtains the real SDK resource and revalidates the same scoped tool on every App page", async ({
  page,
}) => {
  const { makeLibraryAppBrowserFixture } =
    await import("../../apps/server/test/mcp-library-app-browser-fixture.mjs");
  const fixture = await makeLibraryAppBrowserFixture();
  const external = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) external.push(r.url());
  });
  try {
    const { client, query } = fixture;
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === "get_library_summary",
    );
    expect(tool._meta.ui.resourceUri).toBe(
      "ui://arrpilot/library-overview.html",
    );
    const resource = await client.readResource({
      uri: tool._meta.ui.resourceUri,
    });
    expect(resource.contents[0].mimeType).toBe("text/html;profile=mcp-app");
    expect(resource.contents[0]._meta.ui.csp.connectDomains).toEqual([]);
    const initial = await client.callTool({
      name: tool.name,
      arguments: query,
    });
    expect(initial.structuredContent.total).toBe(21);
    await page.goto("about:blank");
    await page.exposeBinding("fixtureHostCall", async ({ frame }, params) => {
      if (frame !== page.mainFrame() || params.name !== tool.name)
        throw Error("Only the host can proxy this read-only tool");
      return client.callTool({
        name: params.name,
        arguments: params.arguments,
      });
    });
    await page.evaluate(
      ({ html, query, initial, tool }) => {
        const iframe = document.createElement("iframe");
        iframe.id = "view";
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.style.cssText = "width:100%;height:800px;border:0";
        const post = (message) =>
          iframe.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
        window.addEventListener("message", async (e) => {
          if (e.source !== iframe.contentWindow || e.origin !== "null") return;
          const msg = e.data;
          if (msg.method === "ui/initialize")
            post({
              id: msg.id,
              result: {
                protocolVersion: msg.params.protocolVersion,
                hostInfo: { name: "SDK fixture host", version: "1.0.0" },
                hostCapabilities: { serverTools: {} },
                hostContext: {
                  theme: "light",
                  locale: "en-GB",
                  toolInfo: { tool },
                },
              },
            });
          else if (msg.method === "ui/notifications/initialized") {
            post({
              method: "ui/notifications/tool-input",
              params: { arguments: query },
            });
            post({ method: "ui/notifications/tool-result", params: initial });
          } else if (msg.method === "tools/call") {
            try {
              post({
                id: msg.id,
                result: await globalThis.fixtureHostCall(msg.params),
              });
            } catch {
              post({
                id: msg.id,
                error: { code: -32603, message: "Read unavailable" },
              });
            }
          }
        });
        iframe.srcdoc = html;
        document.body.append(iframe);
      },
      { html: resource.contents[0].text, query, initial, tool },
    );
    const frame = page.frameLocator("#view");
    await expect(
      frame.getByRole("heading", { name: "Fixture SDK title 01" }),
    ).toBeVisible();
    await expect(
      frame.getByText("Partial coverage", { exact: true }),
    ).toBeVisible();
    expect(fixture.reads()).toEqual([query]);
    await frame.getByRole("button", { name: "Next" }).click();
    await expect(
      frame.getByRole("heading", { name: "Fixture SDK title 21" }),
    ).toBeVisible();
    expect(fixture.reads()).toEqual([query, { ...query, page: 2 }]);
    fixture.revoke();
    await frame.getByRole("button", { name: "Previous" }).click();
    await expect(
      frame.getByText(/Read unavailable or not authorized/u),
    ).toBeVisible();
    await expect(
      frame.getByRole("heading", { name: "Fixture SDK title 21" }),
    ).toHaveCount(0);
    expect(fixture.reads()).toEqual([query, { ...query, page: 2 }]);
    expect(external).toEqual([]);
  } finally {
    await fixture.close();
  }
});
