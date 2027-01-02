import { createSecretKey } from "node:crypto";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import {
  createBoundedProductionMcpRecorder,
  createProductionMcpIdentityProjection,
} from "./production-mcp-telemetry.js";
const key = createSecretKey(Buffer.alloc(32, 2));
const auth: AuthInfo = {
  token: "test-access-token",
  clientId: "https://chatgpt.com/oauth/client.json",
  scopes: ["library:read"],
  extra: { accountId: "account-a", consentId: "grant-a" },
};

test("production identities are stable, separated, installation-local and exclude raw identifiers or token", () => {
  const project = createProductionMcpIdentityProjection(key);
  const a = project(auth);
  expect(a.actor).toMatch(/^actor-[a-f0-9]{64}$/);
  expect(a.client).toMatch(/^client-[a-f0-9]{64}$/);
  expect(
    project({
      ...auth,
      token: "another-token",
      extra: { ...auth.extra, consentId: "new-grant" },
    }),
  ).toEqual(a);
  expect(
    project({ ...auth, extra: { accountId: "account-b" } }).actor,
  ).not.toBe(a.actor);
  expect(
    project({ ...auth, clientId: "arrpilot-manual-12345678" }).client,
  ).not.toBe(a.client);
  expect(
    createProductionMcpIdentityProjection(createSecretKey(Buffer.alloc(32, 3)))(
      auth,
    ),
  ).not.toEqual(a);
  expect(
    project({
      ...auth,
      clientId: "unverified-client",
      extra: { accountId: "someone@example.com" },
    }),
  ).toEqual({ actor: "unknown", client: "unknown" });
  expect(
    project({ ...auth, clientId: "https://unverified.example.com/client.json" })
      .client,
  ).toBe("unknown");
  expect(JSON.stringify(a)).not.toMatch(
    /account-a|chatgpt|test-access-token|grant-a/,
  );
  expect(() =>
    createProductionMcpIdentityProjection(createSecretKey(Buffer.alloc(31))),
  ).toThrow();
});

test("bounded production recorder does not queue, retry or propagate telemetry failures", async () => {
  let closing = false;
  const releases: Array<(value: boolean) => void> = [];
  const record = vi.fn(
    () => new Promise<boolean>((resolve) => releases.push(resolve)),
  );
  const run = createBoundedProductionMcpRecorder(record, () => closing);
  const item = {
    tool: "list_instances",
    actor: "actor-" + "a".repeat(64),
    client: "client-" + "b".repeat(64),
    outcome: "success" as const,
    latencyMs: 5,
  };
  const pending = Array.from({ length: 4 }, () => run(item));
  expect(await run(item)).toBe(false);
  expect(record).toHaveBeenCalledTimes(4);
  for (const release of releases) release(true);
  expect(await Promise.all(pending)).toEqual([true, true, true, true]);
  record.mockRejectedValueOnce(new Error("fixture"));
  expect(await run(item)).toBe(false);
  closing = true;
  expect(await run(item)).toBe(false);
  expect(record).toHaveBeenCalledTimes(5);
});
