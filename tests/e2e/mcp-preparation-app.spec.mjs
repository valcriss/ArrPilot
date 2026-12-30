/* global document, window */
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function fixture(kind) {
  const { makePreparationAppBrowserFixture } =
    await import("../../apps/server/test/mcp-preparation-app-browser-fixture.mjs");
  return makePreparationAppBrowserFixture(kind);
}
async function start(page, f, fr, kind) {
  const network = [],
    errors = [];
  page.on("request", (r) => {
    if (/^https?:\/\//u.test(r.url())) network.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const { client, query } = f,
    name =
      kind === "movie" ? "prepare_movie_addition" : "prepare_series_addition",
    uri = "ui://arrpilot/" + kind + "-preparation.html";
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
  expect(initial._meta["arrpilot/preparationSelection"]).toEqual({
    kind,
    input: query,
  });
  expect(initial.structuredContent.state).toBe("choose-settings");
  await page.goto("about:blank");
  const hostCalls = [];
  await page.exposeBinding("fixtureHostCall", async ({ frame }, params) => {
    if (
      frame !== page.mainFrame() ||
      params.name !== tool.name ||
      params.arguments.source !== query.source ||
      !params.arguments.selection
    )
      throw Error("Only explicit exact consultative preview is allowed");
    hostCalls.push(params.arguments);
    return client.callTool({ name: params.name, arguments: params.arguments });
  });
  await page.evaluate(
    ({ html, query, initial, tool, fr }) => {
      document.body.style.margin = "0";
      const iframe = document.createElement("iframe");
      iframe.id = "view";
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("title", "ArrPilot preparation");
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
  return { frame: page.frameLocator("#view"), network, errors, hostCalls, uri };
}
for (const kind of ["movie", "series"]) {
  test(
    kind +
      " preparation App previews only explicit settings and clears after revocation",
    async ({ page }, testInfo) => {
      const f = await fixture(kind),
        fr = testInfo.project.name === "chromium-mobile";
      try {
        const { frame, network, errors, hostCalls, uri } = await start(
          page,
          f,
          fr,
          kind,
        );
        const preview = frame.getByRole("button", {
          name: fr ? "Prévisualiser sans ajouter" : "Preview without adding",
        });
        await expect(preview).toBeDisabled();
        await frame
          .getByLabel(fr ? "Profil qualité" : "Quality profile")
          .selectOption("11");
        await frame
          .getByLabel(fr ? "Dossier racine" : "Root folder")
          .selectOption("21");
        await frame
          .getByLabel(
            fr
              ? "Mode prévu si ajout ultérieur"
              : "Planned mode if later added",
          )
          .selectOption("monitor-only");
        if (kind === "series") {
          await expect(preview).toBeDisabled();
          await frame
            .getByRole("checkbox", {
              name: fr ? "Spéciales (0)" : "Specials (0)",
              exact: true,
            })
            .check();
          await frame.getByRole("checkbox", { name: "2", exact: true }).check();
          await frame
            .getByRole("checkbox", {
              name: fr ? "Saisons futures" : "Future seasons",
              exact: true,
            })
            .check();
        }
        await expect(preview).toBeEnabled();
        await preview.focus();
        await page.keyboard.press("Enter");
        await expect(frame.getByRole("status")).toContainText(
          fr ? "Prévisualisation obtenue" : "Prepared preview",
        );
        await expect(frame.getByRole("status")).toBeFocused();
        await expect(
          frame.getByRole("heading", {
            name: fr ? "Prévisualisation obtenue" : "Prepared preview",
          }),
        ).toBeVisible();
        expect(hostCalls).toHaveLength(1);
        const expected =
          kind === "movie"
            ? {
                profileId: 11,
                folderId: 21,
                tagIds: [],
                mode: "monitor-only",
                minimumAvailability: "released",
              }
            : {
                profileId: 11,
                folderId: 21,
                tagIds: [],
                mode: "monitor-only",
                seriesType: "standard",
                seasonFolder: true,
                seasonSelection: { kind: "exact", seasons: [0, 2] },
                includeSpecials: true,
                futureSeasons: true,
              };
        expect(hostCalls[0]).toEqual({ ...f.query, selection: expected });
        expect(f.reads()).toEqual([
          f.query,
          { ...f.query, selection: expected },
        ]);
        expect(
          (await f.client.listTools()).tools.some(
            (t) => t.name === "add_movie" || t.name === "add_series",
          ),
        ).toBe(false);
        f.revoke();
        await preview.click();
        await expect(frame.getByRole("status")).toContainText(
          fr ? "Préparation indisponible" : "Preparation unavailable",
        );
        await expect(frame.getByText("Fixture profile")).toHaveCount(0);
        f.dropScope();
        expect(
          (await f.client.listResources()).resources.some((r) => r.uri === uri),
        ).toBe(false);
        expect(network).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await f.close();
      }
    },
  );
  test(
    kind + " preparation App form is accessible and responsive",
    async ({ page }, testInfo) => {
      const f = await fixture(kind),
        fr = testInfo.project.name === "chromium-mobile";
      try {
        const { frame, network, errors, hostCalls } = await start(
          page,
          f,
          fr,
          kind,
        );
        await expect(
          frame.getByRole("heading", { name: "Fixture " + kind + " (2026)" }),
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
