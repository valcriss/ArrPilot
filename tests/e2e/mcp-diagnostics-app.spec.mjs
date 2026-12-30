/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const count of [2, 3])
  test(
    "diagnostics App keeps stored findings and independent source grants distinct · " +
      count,
    async ({ page }, testInfo) => {
      const { makeDiagnosticsAppBrowserFixture } =
        await import("../../apps/server/test/mcp-diagnostics-app-browser-fixture.mjs");
      const fixture = await makeDiagnosticsAppBrowserFixture(count);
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
          (t) => t.name === "diagnose_instances",
        );
        expect(tool._meta.ui.resourceUri).toBe(
          "ui://arrpilot/source-diagnostics.html",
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
        expect(initial.structuredContent.observedSources).toBe(count);
        expect(initial.structuredContent.partialSources).toBe(count);
        expect(
          initial.structuredContent.sources[0].result.findings,
        ).toContainEqual(
          expect.objectContaining({
            code: "queue-blocked",
            certainty: "reported",
            count: 1,
          }),
        );
        await page.goto("about:blank");
        await page.exposeBinding(
          "fixtureHostCall",
          async ({ frame }, params) => {
            if (frame !== page.mainFrame() || params.name !== tool.name)
              throw Error("Only the host can proxy this read");
            return client.callTool({
              name: params.name,
              arguments: params.arguments,
            });
          },
        );
        await page.evaluate(
          ({ html, query, initial, tool, fr }) => {
            document.body.style.margin = "0";
            const iframe = document.createElement("iframe");
            iframe.id = "view";
            iframe.setAttribute("sandbox", "allow-scripts");
            iframe.setAttribute("title", "ArrPilot diagnostics");
            iframe.style.cssText =
              "width:100%;height:800px;border:0;display:block";
            const post = (message) =>
              iframe.contentWindow.postMessage(
                { jsonrpc: "2.0", ...message },
                "*",
              );
            window.addEventListener("message", async (e) => {
              if (e.source !== iframe.contentWindow || e.origin !== "null")
                return;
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
                post({
                  method: "ui/notifications/tool-result",
                  params: initial,
                });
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
        const blocked = frame.getByRole("heading", {
          name: fr ? "Entrées bloquées dans la file" : "Blocked queue entries",
        });
        await expect(blocked).toHaveCount(count);
        await expect(frame.getByRole("status")).toContainText(
          count + "/" + count,
        );
        await expect(
          frame
            .getByText(fr ? "Signalé · File" : "Reported · Queue", {
              exact: false,
            })
            .first(),
        ).toBeVisible();
        await expect(
          frame
            .getByText(fr ? "Couverture partielle" : "Partial coverage", {
              exact: true,
            })
            .first(),
        ).toBeVisible();
        expect(fixture.reads()).toEqual([query.sources]);
        const audit = await new AxeBuilder({ page })
          .include(["#view", "html"])
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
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
          audit.violations.map((rule) => ({
            id: rule.id,
            targets: rule.nodes.map((node) => node.target),
          })),
        ).toEqual([]);
        fixture.partial();
        const refresh = frame.getByRole("button", {
          name: fr ? "Relire" : "Refresh",
        });
        await refresh.focus();
        await page.keyboard.press("Enter");
        await expect(blocked).toHaveCount(1);
        await expect(
          frame.getByText(fr ? "Source indisponible" : "Source unavailable", {
            exact: true,
          }),
        ).toHaveCount(count - 1);
        await expect(frame.getByRole("status")).toBeFocused();
        expect(fixture.reads()).toEqual([query.sources, [query.sources[0]]]);
        fixture.revoke();
        await refresh.click();
        await expect(frame.getByRole("status")).toContainText(
          fr
            ? "Lecture indisponible ou non autorisée"
            : "Read unavailable or not authorized",
        );
        await expect(blocked).toHaveCount(0);
        expect(fixture.reads()).toHaveLength(2);
        fixture.dropScope();
        await expect(client.listTools()).rejects.toThrow(
          /Insufficient scope.*library:read/u,
        );
        await expect(
          client.readResource({ uri: tool._meta.ui.resourceUri }),
        ).rejects.toThrow(/Insufficient scope.*library:read/u);
        expect(fixture.reads()).toHaveLength(2);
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
    },
  );
