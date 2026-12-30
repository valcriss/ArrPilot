/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function start(page, fixture, fr, kind) {
  const network = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) network.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const { client, query } = fixture;
  const name =
    kind === "radarr"
      ? "search_local_radarr_titles"
      : "search_local_sonarr_titles";
  const uri =
    kind === "radarr"
      ? "ui://arrpilot/movie-lookup.html"
      : "ui://arrpilot/series-lookup.html";
  const tool = (await client.listTools()).tools.find((t) => t.name === name);
  expect(tool._meta.ui.resourceUri).toBe(uri);
  const resource = await client.readResource({ uri });
  expect(resource.contents[0]._meta.ui.csp).toEqual({
    connectDomains: [],
    resourceDomains: [],
    frameDomains: [],
    baseUriDomains: [],
  });
  const initial = await client.callTool({ name, arguments: query });
  expect(initial._meta["arrpilot/lookupSelection"]).toEqual({
    kind,
    input: query,
  });
  await page.goto("about:blank");
  const hostCalls = [];
  await page.exposeBinding("fixtureHostCall", async ({ frame }, params) => {
    if (frame !== page.mainFrame()) throw Error("Unexpected bridge source");
    hostCalls.push(params);
    throw Error("Provider calls require a new explicit conversation request");
  });
  await page.evaluate(
    ({ html, query, initial, tool, fr }) => {
      document.body.style.margin = "0";
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("title", "ArrPilot media metadata");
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
    uri,
  };
}
for (const kind of ["radarr", "sonarr"]) {
  test(
    kind +
      " lookup App shows exact local selection, no provider call or native action",
    async ({ page }, testInfo) => {
      const { makeLookupAppBrowserFixture } =
        await import("../../apps/server/test/mcp-lookup-app-browser-fixture.mjs");
      const f = await makeLookupAppBrowserFixture(kind),
        fr = testInfo.project.name === "chromium-mobile";
      try {
        const { frame, network, errors, hostCalls, initial, uri } = await start(
          page,
          f,
          fr,
          kind,
        );
        await expect(
          frame.getByRole("heading", { name: "Fixture title (2026)" }),
        ).toBeVisible();
        await expect(
          frame.getByRole("heading", { name: "Fixture alternate (2026)" }),
        ).toBeVisible();
        const id = kind === "radarr" ? 42 : 52;
        const button = frame.getByRole("button", {
          name:
            (fr ? "Consulter le détail: " : "View details: ") +
            "Fixture title (" +
            id +
            ")",
        });
        await button.focus();
        await page.keyboard.press("Enter");
        await expect(
          frame.getByRole("heading", { name: "Fixture title", exact: true }),
        ).toBeFocused();
        await expect(
          frame.getByText("<img src=x onerror=alert(1)>", { exact: true }),
        ).toBeVisible();
        await expect(frame.locator("img")).toHaveCount(0);
        if (kind === "sonarr")
          await expect(
            frame.getByText(fr ? "Spéciales (0), 1, 2" : "Specials (0), 1, 2", {
              exact: false,
            }),
          ).toBeVisible();
        await frame
          .getByRole("button", {
            name: fr ? "Retour aux résultats" : "Back to results",
          })
          .click();
        await expect(
          frame.getByRole("heading", { name: "Fixture title (2026)" }),
        ).toBeVisible();
        // A new host query invalidates old results; even an old result delivered
        // again is rejected by the bound metadata.
        await page.evaluate(
          ({ query, initial }) => {
            const target = document.querySelector("#view").contentWindow;
            target.postMessage(
              {
                jsonrpc: "2.0",
                method: "ui/notifications/tool-input",
                params: {
                  arguments: {
                    ...query,
                    query: { ...query.query, title: "Other" },
                  },
                },
              },
              "*",
            );
            target.postMessage(
              {
                jsonrpc: "2.0",
                method: "ui/notifications/tool-result",
                params: initial,
              },
              "*",
            );
          },
          { query: f.query, initial },
        );
        await expect(frame.getByRole("status")).toContainText(
          fr ? "Recherche indisponible" : "Search unavailable",
        );
        await expect(frame.getByText("Fixture title")).toHaveCount(0);
        f.dropScope();
        expect(
          (await f.client.listTools()).tools.some(
            (t) =>
              t.name.startsWith("search_local_") && t.name.endsWith("_titles"),
          ),
        ).toBe(false);
        expect(
          (await f.client.listResources()).resources.some((r) => r.uri === uri),
        ).toBe(false);
        expect(f.reads()).toEqual([{ mode: kind, input: f.query }]);
        expect(hostCalls).toEqual([]);
        expect(network).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await f.close();
      }
    },
  );
  test(
    kind + " lookup App detail is accessible and responsive",
    async ({ page }, testInfo) => {
      const { makeLookupAppBrowserFixture } =
        await import("../../apps/server/test/mcp-lookup-app-browser-fixture.mjs");
      const f = await makeLookupAppBrowserFixture(kind),
        fr = testInfo.project.name === "chromium-mobile";
      try {
        const { frame, network, errors, hostCalls } = await start(
          page,
          f,
          fr,
          kind,
        );
        await frame
          .getByRole("button", {
            name:
              (fr ? "Consulter le détail: " : "View details: ") +
              "Fixture title (" +
              (kind === "radarr" ? 42 : 52) +
              ")",
          })
          .click();
        await expect(
          frame.getByRole("heading", { name: "Fixture title", exact: true }),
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
        expect(hostCalls).toEqual([]);
        expect(network).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await f.close();
      }
    },
  );
}
