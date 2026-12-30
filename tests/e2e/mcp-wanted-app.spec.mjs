/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("wanted App preserves exact source, list, filters, page and revocation without external network", async ({
  page,
}, testInfo) => {
  const { makeWantedAppBrowserFixture } =
    await import("../../apps/server/test/mcp-wanted-app-browser-fixture.mjs");
  const fixture = await makeWantedAppBrowserFixture();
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
      (t) => t.name === "read_local_arr_wanted_page",
    );
    expect(tool._meta.ui.resourceUri).toBe("ui://arrpilot/wanted-media.html");
    const resource = await client.readResource({
      uri: tool._meta.ui.resourceUri,
    });
    expect(resource.contents[0]._meta.ui.csp).toEqual({
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });
    const initial = await client.callTool({
      name: tool.name,
      arguments: query,
    });
    expect(initial._meta["arrpilot/wantedSelection"]).toEqual(query);
    expect(initial.structuredContent.rows[0].media.title).toBe(
      "<script>fixture</script>",
    );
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
        iframe.setAttribute("title", "ArrPilot wanted media");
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
    const frame = page.frameLocator("#view");
    await expect(
      frame.getByRole("heading", { name: "<script>fixture</script>" }),
    ).toBeVisible();
    await expect(
      frame.getByText(
        fr
          ? "File native: File indisponible"
          : "Native queue: Queue unavailable",
      ),
    ).toHaveCount(25);
    expect(fixture.reads()).toEqual([query]);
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
    const next = frame.getByRole("button", {
      name: fr ? "Page suivante" : "Next page",
    });
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(
      frame.getByRole("heading", { name: "Second page" }),
    ).toBeVisible();
    await expect(frame.getByRole("status")).toBeFocused();
    expect(fixture.reads()).toEqual([query, { ...query, page: 2 }]);
    fixture.revoke();
    await frame
      .getByRole("button", { name: fr ? "Relire" : "Refresh" })
      .click();
    await expect(frame.getByRole("status")).toContainText(
      fr
        ? "Lecture indisponible ou non autorisée"
        : "Read unavailable or not authorized",
    );
    await expect(
      frame.getByRole("heading", { name: "Second page" }),
    ).toHaveCount(0);
    expect(fixture.reads()).toHaveLength(2);
    fixture.dropScope();
    await expect(client.listTools()).rejects.toThrow(
      /Insufficient scope.*library:read/u,
    );
    await expect(
      client.readResource({ uri: tool._meta.ui.resourceUri }),
    ).rejects.toThrow(/Insufficient scope.*library:read/u);
    expect(network).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await fixture.close();
  }
});
