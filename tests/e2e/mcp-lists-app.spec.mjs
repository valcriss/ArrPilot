/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function start(page, fixture, fr) {
  const network = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) network.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const { client, query } = fixture;
  const tool = (await client.listTools()).tools.find(
    (t) => t.name === "read_personal_lists",
  );
  expect(tool._meta.ui.resourceUri).toBe("ui://arrpilot/personal-lists.html");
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
  expect(initial._meta["arrpilot/listsSelection"]).toEqual(query);
  await page.goto("about:blank");
  await page.exposeBinding("fixtureHostCall", async ({ frame }, params) => {
    if (frame !== page.mainFrame() || params.name !== tool.name)
      throw Error("Only the host can proxy this read");
    return client.callTool({
      name: params.name,
      arguments: params.arguments,
    });
  });
  await page.evaluate(
    ({ html, query, initial, tool, fr }) => {
      document.body.style.margin = "0";
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("title", "ArrPilot personal lists");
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
  return { frame: page.frameLocator("#view"), network, errors };
}
async function fixture() {
  const { makeListsAppBrowserFixture } =
    await import("../../apps/server/test/mcp-lists-app-browser-fixture.mjs");
  return makeListsAppBrowserFixture();
}
test("personal lists App opens exact visible list, paginates, and keeps labels inert", async ({
  page,
}, testInfo) => {
  const f = await fixture(),
    fr = testInfo.project.name === "chromium-mobile";
  try {
    const { frame, network, errors } = await start(page, f, fr);
    await expect(
      frame.getByRole("heading", { name: "Example personal list" }),
    ).toBeVisible();
    await expect(
      frame.getByRole("heading", { name: "Example shared list" }),
    ).toBeVisible();
    const select = frame.getByRole("button", {
      name:
        (fr ? "Consulter la liste: " : "View list: ") + "Example personal list",
    });
    await select.focus();
    await page.keyboard.press("Enter");
    await expect(
      frame.getByText("<img src=x onerror=alert(1)>", { exact: false }),
    ).toBeVisible();
    await expect(frame.locator("img")).toHaveCount(0);
    await expect(frame.getByText("private-fixture-recipient")).toHaveCount(0);
    await expect(frame.getByRole("status")).toBeFocused();
    await frame
      .getByRole("button", { name: fr ? "Page suivante" : "Next page" })
      .click();
    await expect(
      frame.getByText("Fixture title 21", { exact: false }),
    ).toBeVisible();
    await expect(
      frame.getByRole("button", { name: fr ? "Page suivante" : "Next page" }),
    ).toBeDisabled();
    expect(f.reads()).toEqual([
      f.query,
      {
        source: f.query.source,
        operation: { action: "read", listId: f.listId, page: 1 },
      },
      {
        source: f.query.source,
        operation: { action: "read", listId: f.listId, page: 2 },
      },
    ]);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("personal lists App detail is accessible and responsive in the SDK sandbox", async ({
  page,
}, testInfo) => {
  const f = await fixture(),
    fr = testInfo.project.name === "chromium-mobile";
  try {
    const { frame, network, errors } = await start(page, f, fr);
    await frame
      .getByRole("button", {
        name:
          (fr ? "Consulter la liste: " : "View list: ") +
          "Example personal list",
      })
      .click();
    await expect(
      frame.getByText("<img src=x onerror=alert(1)>", { exact: false }),
    ).toBeVisible();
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
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("personal lists App returns to lists and clears data after revocation", async ({
  page,
}, testInfo) => {
  const f = await fixture(),
    fr = testInfo.project.name === "chromium-mobile";
  try {
    const { frame, network, errors } = await start(page, f, fr);
    await frame
      .getByRole("button", {
        name:
          (fr ? "Consulter la liste: " : "View list: ") + "Example shared list",
      })
      .click();
    await expect(
      frame.getByText(
        fr ? "Aucun élément sur cette page." : "No items on this page.",
      ),
    ).toBeVisible();
    await frame
      .getByRole("button", { name: fr ? "Retour aux listes" : "Back to lists" })
      .click();
    await expect(
      frame.getByRole("heading", { name: "Example personal list" }),
    ).toBeVisible();
    f.revoke();
    await frame
      .getByRole("button", { name: fr ? "Relire" : "Refresh" })
      .click();
    await expect(frame.getByRole("status")).toContainText(
      fr ? "Lecture indisponible" : "Read unavailable",
    );
    await expect(frame.getByText("Example personal list")).toHaveCount(0);
    expect(
      (await f.client.listTools()).tools.some(
        (t) => t.name === "update_personal_list",
      ),
    ).toBe(false);
    f.dropScope();
    expect(
      (await f.client.listTools()).tools.some(
        (t) => t.name === "read_personal_lists",
      ),
    ).toBe(false);
    expect(
      (await f.client.listResources()).resources.some(
        (r) => r.uri === "ui://arrpilot/personal-lists.html",
      ),
    ).toBe(false);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await f.close();
  }
});
