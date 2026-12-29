/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("calendar App preserves conflicting dates and uses only its live scoped SDK read", async ({
  page,
}, testInfo) => {
  const { makeCalendarAppBrowserFixture } =
    await import("../../apps/server/test/mcp-calendar-app-browser-fixture.mjs");
  const fixture = await makeCalendarAppBrowserFixture();
  const network = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) network.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const fr = testInfo.project.name === "chromium-mobile";
  try {
    const { client, query } = fixture;
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === "get_grouped_calendar",
    );
    expect(tool._meta.ui.resourceUri).toBe(
      "ui://arrpilot/grouped-calendar.html",
    );
    const resource = await client.readResource({
      uri: tool._meta.ui.resourceUri,
    });
    expect(resource.contents[0].mimeType).toBe("text/html;profile=mcp-app");
    expect(resource.contents[0]._meta.ui.csp).toEqual({
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });
    expect(resource.contents[0]._meta.ui.permissions).toEqual({});
    const initial = await client.callTool({
      name: tool.name,
      arguments: query,
    });
    expect(initial.structuredContent.totalMatches).toBe(21);
    expect(initial.structuredContent.totalCopies).toBe(22);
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
        iframe.setAttribute("title", "ArrPilot calendar");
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
    const frame = page.frameLocator("#view"),
      title = frame.getByRole("heading", {
        name: "<img src=x onerror=alert(1)> fixture",
      });
    await expect(title).toBeVisible();
    await expect(
      frame.getByText(fr ? "Dates divergentes" : "Conflicting dates", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(frame.getByText("2027-01-01", { exact: true })).toBeVisible();
    await expect(frame.getByText("2026-12-29", { exact: true })).toBeVisible();
    await expect(frame.locator("img")).toHaveCount(0);
    expect(fixture.reads()).toEqual([query]);
    const audit = await new AxeBuilder({ page })
      .include(["#view", "html"])
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      audit.passes.some(
        (rule) =>
          rule.id === "select-name" &&
          rule.nodes.some((node) =>
            JSON.stringify(node.target).includes("#view"),
          ),
      ),
    ).toBe(true);
    expect(
      audit.violations.map((rule) => ({
        id: rule.id,
        targets: rule.nodes.map((node) => node.target),
      })),
    ).toEqual([]);
    const next = frame.getByRole("button", { name: fr ? "Suivant" : "Next" });
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(
      frame.getByRole("heading", { name: "Fixture calendar 21" }),
    ).toBeVisible();
    await expect(frame.getByRole("status")).toBeFocused();
    expect(fixture.reads()).toEqual([query, { ...query, page: 2 }]);
    fixture.partial();
    await frame
      .getByRole("button", { name: fr ? "Précédent" : "Previous" })
      .click();
    await expect(title).toBeVisible();
    await expect(
      frame.getByText(fr ? "Couverture partielle" : "Partial coverage", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      frame.getByText(fr ? "Dates divergentes" : "Conflicting dates", {
        exact: true,
      }),
    ).toHaveCount(0);
    await frame
      .getByRole("combobox", { name: fr ? "Type d’événement" : "Event type" })
      .selectOption("episode");
    await expect(
      frame.getByText(
        fr
          ? "Aucun événement déclaré pour cette page et ce filtre."
          : "No declared event for this page and filter.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(fixture.reads()).toEqual([
      query,
      { ...query, page: 2 },
      query,
      { ...query, eventKind: "episode" },
    ]);
    fixture.revoke();
    await frame
      .getByRole("button", { name: fr ? "Relire" : "Refresh" })
      .click();
    await expect(frame.getByRole("status")).toContainText(
      fr
        ? "Lecture indisponible ou non autorisée"
        : "Read unavailable or not authorized",
    );
    await expect(frame.getByRole("heading", { name: "Sources" })).toHaveCount(
      0,
    );
    expect(fixture.reads()).toHaveLength(4);
    fixture.dropScope();
    await expect(client.listTools()).rejects.toThrow(
      /Insufficient scope.*library:read/u,
    );
    await expect(client.listResources()).rejects.toThrow(
      /Insufficient scope.*library:read/u,
    );
    await expect(
      client.readResource({ uri: tool._meta.ui.resourceUri }),
    ).rejects.toThrow(/Insufficient scope.*library:read/u);
    expect(fixture.reads()).toHaveLength(4);
    expect(
      await frame
        .locator("html")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await fixture.close();
  }
});
