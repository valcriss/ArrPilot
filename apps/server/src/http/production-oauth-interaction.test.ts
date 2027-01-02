import { createSecretKey } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { expect, test, vi } from "vitest";
import type { createWebBrowserAdmission } from "./web-browser-admission.js";
import type { createLocalPrivateOAuthInteraction } from "./local-private-oauth-interaction.js";
import { createProductionOAuthInteraction } from "./production-oauth-interaction.js";
const origin = "https://arrpilot.example.com",
  uid = "fixture-interaction",
  path = "/private-interaction/" + uid,
  token = "ws1_" + Buffer.alloc(32, 9).toString("base64url"),
  client = "arrpilot-manual-fixture123",
  redirect = "https://claude.ai/api/mcp/auth_callback",
  source = "arr-11111111-1111-4111-8111-111111111111";
test("same real browser actor selects only displayed current revision, one-time consent and no login bypass", async () => {
  let requested = "library:read";
  const details = vi.fn(async () => ({
    uid,
    prompt: { name: "login" },
    params: {
      client_id: client,
      redirect_uri: redirect,
      scope: requested,
      resource: origin + "/mcp",
    },
  }));
  const finished = vi.fn(
    async (
      _req: unknown,
      res: { writeHead: (status: number) => { end: () => void } },
      result: unknown,
    ) => {
      void result;
      res.writeHead(204).end();
    },
  );
  const save = vi.fn(async () => "grant-1"),
    destroy = vi.fn(async () => {}),
    scope = vi.fn();
  const provider = {
    interactionDetails: details,
    interactionFinished: finished,
    Grant: class {
      addResourceScope = scope;
      addOIDCScope = vi.fn();
      save = save;
      destroy = destroy;
    },
  } as unknown as Parameters<
    typeof createLocalPrivateOAuthInteraction
  >[0]["provider"];
  let signedIn = false,
    actor = "owner",
    revision = "a".repeat(64),
    monitoringRevision = "c".repeat(64),
    additionRevision: string | undefined = "e".repeat(64),
    targetRevision = "f".repeat(64),
    admitted = true,
    time = 1000;
  const grabRevision = "b".repeat(64);
  let seriesPolicyRevision = "4".repeat(64),
    seasonPolicyRevision = "5".repeat(64);
  const browser = {
    origin,
    cookies: { read: () => (signedIn ? token : null) },
    mutationClient: () => "203.0.113.1",
  } as unknown as ReturnType<typeof createWebBrowserAdmission>;
  const activate = vi.fn(async () => true),
    revokeGrant = vi.fn(async () => true);
  const runtime = createProductionOAuthInteraction({
    provider,
    browser,
    resource: new URL(origin + "/mcp"),
    transportAdmitted: () => admitted,
    callbackFor: async () => redirect,
    resolveSession: async () => (signedIn ? { userId: actor } : null),
    readSources: async () => [
      {
        id: source,
        name: "<unsafe>",
        revision,
        ...(requested.includes("downloads:write") ||
        requested.includes("release:grab")
          ? {
              commandRevisions: {
                ...(requested.includes("downloads:write")
                  ? { "targeted-search": targetRevision }
                  : {}),
                ...(requested.includes("release:grab")
                  ? { "release-grab": grabRevision }
                  : {}),
              },
            }
          : {}),
        ...(requested.includes("series:policy") ||
        requested.includes("season:policy")
          ? {
              policyRevisions: {
                ...(requested.includes("series:policy")
                  ? { "series-policy": seriesPolicyRevision }
                  : {}),
                ...(requested.includes("season:policy")
                  ? { "season-policy": seasonPolicyRevision }
                  : {}),
              },
            }
          : {}),
        ...(requested.includes("monitoring:write")
          ? { monitoringRevision }
          : {}),
        ...((requested.includes("media:add") ||
          requested.includes("series:add")) &&
        additionRevision !== undefined
          ? { additionRevision }
          : {}),
      },
    ],
    grants: { activate, revokeGrant },
    csrfKey: createSecretKey(Buffer.alloc(32, 2)),
    now: () => time,
    enablePreferenceWrite: true,
    enableMonitoringWrite: true,
    enableAdditionWrite: true,
    enableTargetedSearchWrite: true,
    enableReleaseGrabWrite: true,
    enablePolicyWrite: true,
  });
  const server = createServer(
    (req, res) =>
      void runtime.handle(req, res).catch(() => res.writeHead(503).end()),
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No port");
    const port = address.port;
    function send(
      form?: string,
      headers: Record<string, string> = {},
      target = path,
    ) {
      return new Promise<{
        status: number;
        body: string;
        location?: string | undefined;
      }>((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path: target,
            method: form === undefined ? "GET" : "POST",
            headers: {
              ...(form === undefined
                ? {}
                : {
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Content-Length": String(Buffer.byteLength(form)),
                  }),
              ...headers,
            },
          },
          (res) => {
            const parts: Buffer[] = [];
            res.on("data", (chunk) => parts.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body: Buffer.concat(parts).toString(),
                location: res.headers.location,
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(form);
      });
    }
    admitted = false;
    expect((await send()).status).toBe(403);
    expect(details).not.toHaveBeenCalled();
    admitted = true;
    expect(
      (await send(undefined, { Origin: "https://other.invalid" })).status,
    ).toBe(403);
    expect(
      (
        await send(undefined, {
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "cors",
        })
      ).status,
    ).toBe(403);
    const login = await send();
    expect(login.status).toBe(303);
    expect(login.location).toBe("/login#oauth-resume=" + uid);
    expect((await send("csrf=x")).status).toBe(401);
    signedIn = true;
    const page = await send();
    expect(page.status).toBe(200);
    expect(page.body).toContain("&lt;unsafe&gt;");
    expect(page.body).not.toContain("<unsafe>");
    let csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(page.body)![1]!;
    const form = (value: string, decision = "approve") =>
      new URLSearchParams({ csrf: value, decision, source }).toString();
    expect((await send(form("b".repeat(64)))).status).toBe(403);
    requested = "library:read calendar:read";
    expect((await send(form(csrf))).status).toBe(403);
    expect(activate).not.toHaveBeenCalled();
    requested = "library:read";
    const originalScope = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(originalScope.body)![1]!;
    expect((await send(form(csrf) + "&csrf=" + csrf)).status).toBe(403);
    actor = "other";
    expect((await send(form(csrf))).status).toBe(403);
    actor = "owner";
    revision = "b".repeat(64);
    expect((await send(form(csrf))).status).toBe(204);
    expect(finished).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { error: "access_denied" },
      expect.anything(),
    );
    expect(activate).not.toHaveBeenCalled();
    const refreshed = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(refreshed.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "owner",
        clientId: client,
        grantId: "grant-1",
        sources: [source],
        revisions: { [source]: revision },
      }),
    );
    expect((await send(form(csrf))).status).toBe(403);
    requested = "library:read calendar:read history:read";
    const expanded = await send();
    expect(expanded.body).toContain("calendar:read");
    expect(expanded.body).toContain("history:read");
    expect(expanded.body).not.toContain("downloads:read");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(expanded.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: requested }),
    );
    expect(scope).toHaveBeenLastCalledWith(origin + "/mcp", requested);
    requested = "library:read preferences:read preferences:write";
    const writeConsent = await send();
    expect(writeConsent.body).toContain("lecture et écriture locale limitée");
    expect(writeConsent.body).toContain("preferences:write");
    expect(writeConsent.body).toContain("confirmation explicite");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(writeConsent.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: requested }),
    );
    requested = "library:read monitoring:write";
    const review = await send();
    expect(review.status).toBe(200);
    expect(review.body).toContain("surveillance native");
    expect(review.body).toContain("monitoring:write");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(review.body)![1]!;
    const attempts = activate.mock.calls.length;
    monitoringRevision = "d".repeat(64);
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate.mock.calls.length).toBe(attempts);
    expect(finished).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { error: "access_denied" },
      expect.anything(),
    );
    const currentReview = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(currentReview.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scope: requested,
        revisions: { [source]: revision },
        monitoringRevisions: { [source]: monitoringRevision },
      }),
    );
    requested = "library:read media:search media:add";
    const additionPreview = await send();
    expect(additionPreview.status).toBe(200);
    expect(additionPreview.body).toContain("ajouts natifs");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(
      additionPreview.body,
    )![1]!;
    const prior = activate.mock.calls.length;
    additionRevision = "f".repeat(64);
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate.mock.calls.length).toBe(prior);
    expect(finished).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { error: "access_denied" },
      expect.anything(),
    );
    additionRevision = undefined;
    expect((await send()).status).toBe(403);
    additionRevision = "malformed";
    expect((await send()).status).toBe(403);
    additionRevision = "e".repeat(64);
    const freshAddition = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(freshAddition.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scope: requested,
        additionRevisions: { [source]: additionRevision },
      }),
    );
    requested = "library:read media:search series:add";
    const seriesAddition = await send();
    expect(seriesAddition.body).toContain("series:add");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(seriesAddition.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scope: requested,
        additionRevisions: { [source]: additionRevision },
      }),
    );
    requested =
      "library:read quality:read downloads:read releases:search preferences:read downloads:write release:grab";
    const commandPage = await send();
    expect(commandPage.body).toContain("downloads:write");
    expect(commandPage.body).toContain("release:grab");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(commandPage.body)![1]!;
    targetRevision = "1".repeat(64);
    expect((await send(form(csrf))).status).toBe(204);
    expect(finished).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { error: "access_denied" },
      expect.anything(),
    );
    const newCommandPage = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(newCommandPage.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        commandRevisions: {
          [source]: {
            "targeted-search": targetRevision,
            "release-grab": grabRevision,
          },
        },
      }),
    );
    requested = "library:read series:policy season:policy";
    const policyPage = await send();
    expect(policyPage.status).toBe(200);
    expect(policyPage.body).toContain("series:policy");
    expect(policyPage.body).toContain("season:policy");
    expect(policyPage.body).not.toContain("lecture seule");
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(policyPage.body)![1]!;
    const beforePolicy = activate.mock.calls.length;
    seasonPolicyRevision = "6".repeat(64);
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate.mock.calls.length).toBe(beforePolicy);
    expect(finished).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { error: "access_denied" },
      expect.anything(),
    );
    seriesPolicyRevision = "not-a-revision";
    expect((await send()).status).toBe(403);
    seriesPolicyRevision = "7".repeat(64);
    const freshPolicy = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(freshPolicy.body)![1]!;
    expect((await send(form(csrf))).status).toBe(204);
    expect(activate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scope: requested,
        policyRevisions: {
          [source]: {
            "series-policy": seriesPolicyRevision,
            "season-policy": seasonPolicyRevision,
          },
        },
      }),
    );
    const expired = await send();
    csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(expired.body)![1]!;
    time += 120001;
    expect((await send(form(csrf))).status).toBe(403);
  } finally {
    runtime.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
