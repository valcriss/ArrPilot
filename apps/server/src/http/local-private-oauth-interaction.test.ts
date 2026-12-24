import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateConsent } from "../application/local-mcp-private-consent.js";
import { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import { createLocalPrivateOAuthInteraction } from "./local-private-oauth-interaction.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const accountId = "owner";
const uid = "verified-request";
const clientId = "native-client";
const resource = new URL("http://127.0.0.1:31001/mcp");
const redirectUri = "http://127.0.0.1:31002/callback";
const req = {
  method: "GET",
  url: "/private-interaction/" + uid,
} as IncomingMessage;

function fixture() {
  const end = vi.fn();
  const writeHead = vi.fn(() => ({ end }));
  const res = { writeHead } as unknown as ServerResponse;
  const details = {
    uid,
    prompt: { name: "login" },
    params: {
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "library:read",
      resource: resource.href as string | string[],
    },
  };
  const open = createLocalPrivateWebConsentRequests({
    readScope: async (account) =>
      account === accountId ? new Set([source]) : null,
  });
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (owner, id) =>
      owner === accountId && id === source ? { id, revision: "v1" } : null,
  });
  const save = vi.fn(async () => "grant-v1");
  const destroy = vi.fn(async () => undefined);
  const addResourceScope = vi.fn();
  const provider = {
    interactionDetails: vi.fn(async () => details),
    interactionFinished: vi.fn(),
    Grant: class {
      save = save;
      destroy = destroy;
      addResourceScope = addResourceScope;
    },
  };
  const onPending = vi.fn();
  const handle = createLocalPrivateOAuthInteraction({
    provider,
    pending: open,
    approvals,
    onPending,
    accountId,
    clientId,
    redirectUri,
    resource,
    sourceIds: [source],
  });
  return {
    res,
    writeHead,
    details,
    open,
    approvals,
    save,
    destroy,
    addResourceScope,
    provider,
    onPending,
    handle,
  };
}

test("only the exact native interaction can create a pending decision", async () => {
  const f = fixture();
  for (const changes of [
    { client_id: "different" },
    { redirect_uri: redirectUri + "/different" },
    { scope: "library:read other" },
    { resource: resource.href + "/elsewhere" },
    { resource: [resource.href, resource.href] },
  ]) {
    f.provider.interactionDetails.mockResolvedValueOnce({
      ...f.details,
      params: { ...f.details.params, ...changes },
    });
    await f.handle(req, f.res);
    expect(f.writeHead).toHaveBeenLastCalledWith(403, expect.anything());
  }
  await f.handle({ ...req, url: req.url + "/other" } as IncomingMessage, f.res);
  expect(f.writeHead).toHaveBeenLastCalledWith(403, expect.anything());
  expect(f.onPending).not.toHaveBeenCalled();
  expect(f.save).not.toHaveBeenCalled();
  f.provider.interactionDetails.mockResolvedValueOnce({
    ...f.details,
    params: { ...f.details.params, resource: [resource.href] },
  });
  await f.handle(req, f.res);
  await f.handle(req, f.res);
  expect(f.onPending).toHaveBeenCalledTimes(2);
  expect(f.onPending.mock.calls[0]?.[0]).toBe(f.onPending.mock.calls[1]?.[0]);
});

test("originating Web denial and a failed provider completion do not leave a grant", async () => {
  const denied = fixture();
  await denied.handle(req, denied.res);
  const handle = denied.onPending.mock.calls[0]?.[0] as string;
  assertHandle(handle);
  expect(
    await denied.open.decideBound(
      accountId,
      handle,
      { kind: "deny" },
      async () => true,
      async () => true,
    ),
  ).toBe(true);
  await denied.handle(req, denied.res);
  expect(denied.provider.interactionFinished).toHaveBeenCalledWith(
    req,
    denied.res,
    { error: "access_denied" },
    expect.anything(),
  );
  expect(denied.save).not.toHaveBeenCalled();

  const failed = fixture();
  await failed.handle(req, failed.res);
  const nextHandle = failed.onPending.mock.calls[0]?.[0] as string;
  assertHandle(nextHandle);
  expect(
    await failed.open.decideBound(
      accountId,
      nextHandle,
      { kind: "approve", sources: [source] },
      async () => true,
      async () => true,
    ),
  ).toBe(true);
  failed.provider.interactionFinished.mockRejectedValueOnce(
    new Error("provider left"),
  );
  await expect(failed.handle(req, failed.res)).rejects.toThrow("provider left");
  expect(failed.addResourceScope).toHaveBeenCalledWith(
    resource.href,
    "library:read",
  );
  expect(failed.destroy).toHaveBeenCalledOnce();
  expect(await failed.approvals.read("grant-v1")).toBeNull();
});

function assertHandle(value: unknown): asserts value is string {
  if (typeof value !== "string") throw new Error("Missing consent handle");
}

test("release grab provider interaction needs independent bound decision and grant", async () => {
  const f = fixture();
  f.details.params.scope = "library:read release:grab";
  await f.handle(req, f.res);
  expect(f.writeHead).toHaveBeenLastCalledWith(403, expect.anything());
  expect(f.save).not.toHaveBeenCalled();
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set([source]),
    readReleaseGrabScope: async () => new Set([source]),
    enableReleaseGrab: true,
  });
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (_account, id) => ({ id, revision: "v1" }),
    readReleaseGrabBinding: async (_account, id, d) =>
      d[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: "grant1" }
        : null,
  });
  const handle = createLocalPrivateOAuthInteraction({
    provider: f.provider,
    pending,
    approvals,
    onPending: f.onPending,
    accountId,
    clientId,
    redirectUri,
    resource,
    sourceIds: [source],
    enableReleaseGrab: true,
  });
  await handle(req, f.res);
  const h = f.onPending.mock.calls.at(-1)?.[0];
  expect(typeof h).toBe("string");
  expect(await pending.preview(accountId, h)).toMatchObject({
    scope: "library:read release:grab",
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  expect(
    await pending.decideBound(
      accountId,
      h,
      { kind: "approve", sources: [source] },
      guard,
      guard,
      digest,
    ),
  ).toBe(false);
  expect(
    await pending.decideBound(
      accountId,
      h,
      { kind: "approve", sources: [source], releaseGrab: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  await handle(req, f.res);
  expect(f.addResourceScope).toHaveBeenCalledExactlyOnceWith(
    resource.href,
    "library:read release:grab",
  );
  expect(await approvals.read("grant-v1")).toMatchObject({
    accountId,
    clientId,
    releaseGrab: true,
    sources: [source],
  });
});
