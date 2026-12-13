import { expect, test, vi } from "vitest";
import {
  createIsolatedArrPublication,
  type IsolatedArrPublicationRecord,
} from "./isolated-arr-publication.js";
import type { DemoLibraryResult } from "@arrpilot/core";

const available: DemoLibraryResult = {
  sources: [
    {
      id: "approved",
      kind: "sonarr",
      status: "available",
      library: { series: [] },
    },
    {
      id: "another",
      kind: "radarr",
      status: "available",
      library: { movies: [] },
    },
  ],
};
const absent = { sources: [] };
const first = "a".repeat(64);

function fixture(
  readFixtureReferences?: Parameters<
    typeof createIsolatedArrPublication
  >[0]["readFixtureReferences"],
  readFixtureRegistration?: Parameters<
    typeof createIsolatedArrPublication
  >[0]["readFixtureRegistration"],
) {
  let record: IsolatedArrPublicationRecord = {
    generation: "initial",
    entry: null,
  };
  let binding = first;
  let validated = false;
  let admin = true;
  let observer = true;
  const readFixture = vi.fn(
    async (): Promise<DemoLibraryResult | null> => available,
  );
  const load = vi.fn(() => record);
  const replace = vi.fn(
    (expected: string, next: IsolatedArrPublicationRecord) => {
      if (expected !== record.generation) return false;
      record = next;
      return true;
    },
  );
  const create = () =>
    createIsolatedArrPublication({
      owner: "admin",
      viewer: "observer",
      kind: "sonarr",
      sourceId: "approved",
      store: { read: load, replace },
      canAdminister: async () => admin,
      canObserve: async () => observer,
      readBinding: async () => binding,
      readValidatedBinding: async () => (validated ? first : null),
      readFixture,
      ...(readFixtureReferences ? { readFixtureReferences } : {}),
      ...(readFixtureRegistration ? { readFixtureRegistration } : {}),
    });
  const gate = create();
  return {
    create,
    gate,
    readFixture,
    load,
    replace,
    validate: () => {
      validated = true;
    },
    rekey: () => {
      binding = "b".repeat(64);
    },
    disableAdmin: () => {
      admin = false;
    },
    disableObserver: () => {
      observer = false;
    },
  };
}

test("publishes only with fresh validation and grants observation explicitly", async () => {
  const x = fixture();
  expect(await x.gate.inspect("observer")).toEqual({ state: "forbidden" });
  expect(await x.gate.change("observer", "publish", "initial")).toEqual({
    state: "forbidden",
  });
  expect(await x.gate.change("admin", "publish", "initial")).toEqual({
    state: "validation-required",
  });
  expect(await x.gate.read("admin")).toEqual(absent);
  expect(x.readFixture).not.toHaveBeenCalled();
  x.validate();
  const published = await x.gate.change("admin", "publish", "initial");
  expect(published).toMatchObject({
    state: "available",
    published: true,
    viewerAllowed: false,
  });
  if (published.state !== "available") throw new Error("expected publication");
  expect(JSON.stringify(published)).not.toContain(first);
  expect(await x.gate.read("observer")).toEqual(absent);
  expect(await x.gate.read("unrelated")).toEqual(absent);
  expect(await x.gate.read("admin")).toEqual({
    sources: [available.sources[0]],
  });
  const grant = await x.gate.change("admin", "grant", published.generation);
  expect(grant).toMatchObject({
    state: "available",
    published: true,
    viewerAllowed: true,
  });
  const reopened = x.create();
  expect(await reopened.read("observer")).toEqual({
    sources: [available.sources[0]],
  });
  expect(
    await reopened.change("admin", "withdraw", published.generation),
  ).toEqual({ state: "stale" });
  x.disableObserver();
  expect(await reopened.read("observer")).toEqual(absent);
  x.disableAdmin();
  expect(await reopened.read("admin")).toEqual(absent);
});

test("conceals in-flight observations when an explicit grant is withdrawn and re-granted", async () => {
  const x = fixture();
  x.validate();
  const published = await x.gate.change("admin", "publish", "initial");
  if (published.state !== "available") throw new Error("expected publication");
  const grant = await x.gate.change("admin", "grant", published.generation);
  if (grant.state !== "available") throw new Error("expected grant");
  x.readFixture.mockImplementationOnce(async () => {
    const revoke = await x.gate.change("admin", "revoke", grant.generation);
    if (revoke.state !== "available") throw new Error("expected revocation");
    expect(
      await x.gate.change("admin", "grant", revoke.generation),
    ).toMatchObject({ state: "available" });
    return available;
  });
  expect(await x.gate.read("observer")).toEqual(absent);
  expect(await x.gate.read("observer")).toEqual({
    sources: [available.sources[0]],
  });
});

test("does not substitute another source or expose rows after config change", async () => {
  const x = fixture();
  x.validate();
  const published = await x.gate.change("admin", "publish", "initial");
  if (published.state !== "available") throw new Error("expected publication");
  x.readFixture.mockResolvedValueOnce({ sources: available.sources.slice(1) });
  expect(await x.gate.read("admin")).toEqual({
    sources: [{ id: "approved", kind: "sonarr", status: "unavailable" }],
  });
  x.rekey();
  expect(await x.gate.read("admin")).toEqual(absent);
  expect(await x.gate.change("admin", "grant", published.generation)).toEqual({
    state: "validation-required",
  });
  expect(
    await x.gate.change("admin", "withdraw", published.generation),
  ).toMatchObject({ state: "available", published: false });
  x.load.mockImplementationOnce(() => {
    throw new Error("fixture store failure");
  });
  expect(await x.gate.read("admin")).toBeNull();
});

test("test references use the exact published grant and discard in-flight revoked reads", async () => {
  const values = {
    profiles: { state: "available", rows: [] },
    folders: { state: "unavailable" },
  } as const;
  const readReferences = vi.fn(async () => ({
    ...values,
    profiles: { ...values.profiles, rows: [] },
  }));
  const x = fixture(readReferences);
  expect(await x.gate.readReferences("observer")).toBeNull();
  expect(readReferences).not.toHaveBeenCalled();
  x.validate();
  const published = await x.gate.change("admin", "publish", "initial");
  if (published.state !== "available") throw new Error("expected publication");
  expect(await x.gate.readReferences("observer")).toBeNull();
  expect(await x.gate.readReferences("admin")).toEqual({
    ...values,
    source: "approved",
    kind: "sonarr",
  });
  const granted = await x.gate.change("admin", "grant", published.generation);
  if (granted.state !== "available") throw new Error("expected grant");
  readReferences.mockImplementationOnce(async () => {
    await x.gate.change("admin", "revoke", granted.generation);
    return { ...values, profiles: { ...values.profiles, rows: [] } };
  });
  expect(await x.gate.readReferences("observer")).toBeNull();
  readReferences.mockRejectedValueOnce(new Error("fixture unverified"));
  expect(await x.gate.readReferences("admin")).toBeNull();
});

test("combines fixture registration and references only while the same grant holds", async () => {
  const values = {
    profiles: { state: "available" as const, rows: [] },
    folders: { state: "unavailable" as const },
  };
  const readReferences = vi.fn(async () => values);
  const rows = [{ nativeId: 21, canonicalId: 401 }];
  const readRegistration = vi.fn(async (): Promise<typeof rows | null> => rows);
  const x = fixture(readReferences, readRegistration);
  expect(await fixture().gate.canReadAdditionEvidence("admin")).toBe(false);
  expect(await x.gate.canReadAdditionEvidence("observer")).toBe(false);
  expect(await fixture().gate.readAdditionEvidence("admin")).toBeNull();
  expect(await x.gate.readAdditionEvidence("observer")).toBeNull();
  expect(readRegistration).not.toHaveBeenCalled();
  x.validate();
  const published = await x.gate.change("admin", "publish", "initial");
  if (published.state !== "available") throw new Error("expected publication");
  const granted = await x.gate.change("admin", "grant", published.generation);
  if (granted.state !== "available") throw new Error("expected grant");
  expect(await x.gate.canReadAdditionEvidence("observer")).toBe(true);
  expect(await x.gate.readAdditionEvidence("observer")).toEqual({
    references: { source: "approved", kind: "sonarr", ...values },
    registration: { source: "approved", kind: "sonarr", rows },
  });
  readRegistration.mockResolvedValueOnce(null);
  expect(await x.gate.readAdditionEvidence("admin")).toMatchObject({
    registration: null,
  });
  readReferences.mockImplementationOnce(async () => {
    await x.gate.change("admin", "revoke", granted.generation);
    return values;
  });
  expect(await x.gate.readAdditionEvidence("observer")).toBeNull();
  expect(await x.gate.readAdditionEvidence("observer")).toBeNull();
  expect(await x.gate.canReadAdditionEvidence("observer")).toBe(false);
  readRegistration.mockRejectedValueOnce(new Error("unavailable"));
  expect(await x.gate.readAdditionEvidence("admin")).toBeNull();
});
