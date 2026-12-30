import { expect, test, vi } from "vitest";
import type { ProductionReadGrant } from "@arrpilot/database";
import { createProductionPinnedConsentReader } from "./production-pinned-consent-reader.js";
const grant = {
  id: "id",
  clientId: "client",
  accountId: "actor",
  scope: "library:read",
  additionalScopes: ["diagnostics:read"],
  sources: ["a", "b"],
  expiresAtMs: 1000,
} satisfies ProductionReadGrant;
test("stored observation reads require live exact grant and source pins", async () => {
  const db = vi.fn<() => Promise<ProductionReadGrant | null>>(
    async () => grant,
  );
  const revision = vi.fn(async (_actor: string, source: string) =>
    source === "a" ? "rev" : null,
  );
  const read = createProductionPinnedConsentReader(db, revision);
  expect(await read("id", "client")).toEqual({ ...grant, sources: ["a"] });
  expect(revision.mock.calls).toEqual([
    ["actor", "a"],
    ["actor", "b"],
  ]);
  expect(await read("id")).toBeNull();
  expect(await read("other", "client")).toBeNull();
  expect(await read("id", "foreign")).toBeNull();
  for (const invalid of [
    { ...grant, sources: [] },
    { ...grant, sources: ["a", "a"] },
    { ...grant, sources: ["a", "b", "c"] },
    null,
  ]) {
    db.mockResolvedValueOnce(invalid);
    expect(await read("id", "client")).toBeNull();
  }
  for (const changed of [
    { ...grant, accountId: "other" },
    { ...grant, id: "other" },
    { ...grant, clientId: "other" },
    { ...grant, expiresAtMs: 1001 },
    { ...grant, additionalScopes: ["calendar:read"] as const },
    { ...grant, sources: ["a"] },
    null,
  ]) {
    db.mockResolvedValueOnce(grant).mockResolvedValueOnce(changed);
    expect(await read("id", "client")).toBeNull();
  }
  revision.mockResolvedValue(null);
  expect(await read("id", "client")).toBeNull();
  revision.mockRejectedValueOnce(Error("no read"));
  expect(await read("id", "client")).toBeNull();
});
