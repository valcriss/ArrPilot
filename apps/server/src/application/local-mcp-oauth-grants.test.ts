import { expect, test } from "vitest";
import { createLocalFixtureOAuthGrants } from "./local-mcp-oauth-grants.js";

const consent = {
  id: "provider-grant",
  accountId: "owner",
  clientId: "local-client",
  sources: ["sonarr-demo", "radarr-demo"],
};

test("lists only owned grants and currently permitted sources without exposing internal credentials", async () => {
  const store = createLocalFixtureOAuthGrants(async (id) =>
    id === "inactive" ? null : new Set(["sonarr-demo"]),
  );
  store.add(consent, "Client Atlas");
  store.add(
    { ...consent, id: "other-provider-grant", accountId: "other" },
    "Client Boréal",
  );
  const rows = await store.list("owner");
  expect(rows).toEqual([
    {
      id: expect.stringMatching(/^[a-f0-9]{32}$/u),
      client: "Client Atlas",
      scope: "library:read",
      sources: ["sonarr-demo"],
    },
  ]);
  const id = rows![0]!.id;
  expect(store.revoke("owner", consent.id)).toBe(false);
  expect(store.revoke("other", id)).toBe(false);
  expect(await store.list("inactive")).toBeNull();
  expect(await store.list("unknown")).toEqual([]);
  expect(store.read(consent.id)).toEqual(consent);
  expect(store.revoke("owner", id)).toBe(true);
  expect(store.read(consent.id)).toBeNull();
  expect(store.revoke("owner", id)).toBe(false);
  expect(await store.list("owner")).toEqual([]);
  expect(await store.list("other")).toHaveLength(1);
});

test("copies mutable seed data and cannot resurrect a retired provider grant", async () => {
  const store = createLocalFixtureOAuthGrants(
    async () => new Set(consent.sources),
  );
  const sources = [...consent.sources];
  store.add({ ...consent, sources }, "Client Atlas");
  sources.push("sonarr-other");
  expect(store.read(consent.id)?.sources).toEqual(consent.sources);
  expect(store.revokeProviderGrant("unknown")).toBe(false);
  expect(store.revokeProviderGrant(consent.id)).toBe(true);
  expect(store.revokeProviderGrant(consent.id)).toBe(false);
  expect(await store.list("owner")).toEqual([]);
  expect(() => store.add(consent, "Client Atlas")).toThrow();
  for (const bad of [[], ["with spaces"], ["sonarr-demo", "sonarr-demo"]])
    expect(() =>
      store.add({ ...consent, id: "fresh", sources: bad }, "Client Atlas"),
    ).toThrow();
});
