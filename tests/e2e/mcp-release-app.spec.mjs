/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function fixture() {
  const { makeReleaseAppBrowserFixture } =
    await import("../../apps/server/test/mcp-release-app-browser-fixture.mjs");
  return makeReleaseAppBrowserFixture();
}
async function start(page, f, fr) {
  const network = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) network.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const { client, query } = f;
  const tool = (await client.listTools()).tools.find(
    (t) => t.name === "search_local_arr_release_page",
  );
  expect(tool._meta.ui.resourceUri).toBe(
    "ui://arrpilot/release-observation.html",
  );
  expect(tool.inputSchema.properties).not.toHaveProperty("prepareRank");
  expect(tool.inputSchema.properties).not.toHaveProperty(
    "confirmPreparationRef",
  );
  const resource = await client.readResource({
    uri: tool._meta.ui.resourceUri,
  });
  expect(resource.contents[0]._meta.ui.csp).toEqual({
    connectDomains: [],
    resourceDomains: [],
    frameDomains: [],
    baseUriDomains: [],
  });
  const initial = await client.callTool({ name: tool.name, arguments: query });
  expect(initial._meta["arrpilot/releaseSelection"]).toEqual(query);
  expect(initial.structuredContent.rows).toHaveLength(2);
  await page.goto("about:blank");
  const hostCalls = [];
  await page.exposeBinding("fixtureHostCall", async ({ frame }, params) => {
    if (
      frame !== page.mainFrame() ||
      params.name !== tool.name ||
      params.arguments.sessionId !== initial.structuredContent.sessionId ||
      "prepareRank" in params.arguments ||
      "confirmPreparationRef" in params.arguments ||
      "compareFileRank" in params.arguments
    )
      throw Error("Only exact cached release reads can be proxied");
    hostCalls.push(params.arguments);
    return client.callTool({ name: params.name, arguments: params.arguments });
  });
  await page.evaluate(
    ({ html, query, initial, tool, fr }) => {
      document.body.style.margin = "0";
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("title", "ArrPilot release observations");
      iframe.style.cssText = "width:100%;height:800px;border:0;display:block";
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
                theme: fr ? "dark" : "light",
                locale: fr ? "fr-FR" : "en-GB",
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
    { html: resource.contents[0].text, query, initial, tool, fr },
  );
  return {
    frame: page.frameLocator("#view"),
    network,
    errors,
    hostCalls,
    initial,
  };
}
test("release observation App compares two explicit ranks and paginates without a new search", async ({
  page,
}, testInfo) => {
  const f = await fixture(),
    fr = testInfo.project.name === "chromium-mobile";
  try {
    const { frame, network, errors, hostCalls, initial } = await start(
      page,
      f,
      fr,
    );
    await expect(
      frame.getByRole("heading", { name: /Fixture native release/ }),
    ).toBeVisible();
    await expect(
      frame.getByRole("heading", { name: /Fixture rejected release/ }),
    ).toBeVisible();
    const select = fr ? "Sélectionner pour comparer " : "Select to compare ";
    await frame.getByRole("button", { name: select + "1" }).focus();
    await page.keyboard.press("Enter");
    await frame.getByRole("button", { name: select + "2" }).click();
    await frame
      .getByRole("button", {
        name: fr ? "Comparer deux releases" : "Compare two releases",
      })
      .click();
    await expect(
      frame.getByRole("heading", {
        name: fr
          ? "Comparaison native (seconde moins première)"
          : "Native comparison (second minus first)",
      }),
    ).toBeVisible();
    await expect(frame.getByRole("status")).toBeFocused();
    expect(hostCalls[0]).toEqual({
      ...f.query,
      sessionId: initial.structuredContent.sessionId,
      compareRanks: [1, 2],
    });
    await frame
      .getByRole("button", { name: fr ? "Page suivante" : "Next page" })
      .click();
    await expect(
      frame.getByRole("heading", { name: /Fixture third release/ }),
    ).toBeVisible();
    await expect(
      frame.getByRole("button", { name: fr ? "Page suivante" : "Next page" }),
    ).toBeDisabled();
    await frame
      .getByRole("button", { name: fr ? "Rejetées" : "Rejected" })
      .click();
    await expect(
      frame.getByRole("heading", { name: /Fixture rejected release/ }),
    ).toBeVisible();
    await expect(
      frame.getByText(
        fr ? "Release sur liste de blocage" : "Release is blocklisted",
        { exact: false },
      ),
    ).toBeVisible();
    f.revoke();
    await frame.getByRole("button", { name: fr ? "Toutes" : "All" }).click();
    await expect(frame.getByRole("status")).toContainText(
      fr ? "Observation indisponible" : "Observation unavailable",
    );
    await expect(frame.getByText("Fixture rejected release")).toHaveCount(0);
    f.dropScope();
    expect(
      (await f.client.listTools()).tools.some(
        (t) => t.name === "grab_local_arr_release",
      ),
    ).toBe(false);
    // Local legacy tools may remain discoverable for library-only fixtures, but
    // the production read-only UI resource must disappear with explicit scope.
    expect(
      (await f.client.listResources()).resources.some(
        (r) => r.uri === "ui://arrpilot/release-observation.html",
      ),
    ).toBe(false);
    expect(f.searches()).toBe(1);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("release observation App has accessible controls and bounded native labels", async ({
  page,
}, testInfo) => {
  const f = await fixture(),
    fr = testInfo.project.name === "chromium-mobile";
  try {
    const { frame, network, errors, hostCalls } = await start(page, f, fr);
    await expect(
      frame.getByRole("heading", { name: /Fixture native release/ }),
    ).toBeVisible();
    await expect(frame.getByText("private-fixture-guid")).toHaveCount(0);
    const audit = await new AxeBuilder({ page })
      .include(["#view", "html"])
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      audit.violations.map((r) => ({
        id: r.id,
        targets: r.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
    expect(
      audit.passes.some(
        (rule) =>
          rule.id === "button-name" &&
          rule.nodes.some((node) =>
            JSON.stringify(node.target).includes("#view"),
          ),
      ),
    ).toBe(true);
    expect(
      await frame
        .locator("html")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(hostCalls).toEqual([]);
    expect(f.searches()).toBe(1);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await f.close();
  }
});
