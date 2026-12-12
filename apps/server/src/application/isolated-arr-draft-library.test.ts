import { expect, test, vi } from "vitest";
import { createIsolatedArrDraftLibrary } from "./isolated-arr-draft-library.js";
import type { DemoLibraryResult } from "@arrpilot/core";

const id = "arr-12345678-1000-1000-1000-123456789abc";
const baseUrl = "http://127.0.0.1:32100/compat";
const valid = { state: "validated", sourceId: "sonarr-fixture" };
const invalid = { state: "not-validated" };
const unavailable = { state: "unavailable" };
const library: DemoLibraryResult = {
  sources: [
    {
      id: "sonarr-fixture",
      kind: "sonarr",
      status: "available",
      library: { series: [] },
    },
    {
      id: "radarr-other",
      kind: "radarr",
      status: "available",
      library: { movies: [] },
    },
  ],
};

function setup() {
  let stamp = {
    id,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  let enabled = true;
  let time = 10;
  const getDraft = vi.fn(async (actor: string) =>
    actor === "admin" && enabled ? stamp : null,
  );
  const probe = vi.fn(async () => true);
  const read = vi.fn(async (): Promise<DemoLibraryResult | null> => library);
  const gate = createIsolatedArrDraftLibrary({
    fixture: {
      draftId: id,
      kind: "sonarr",
      sourceId: "sonarr-fixture",
      expectedBaseUrl: baseUrl,
      probe,
      read,
    },
    readAdminDraft: getDraft,
    now: () => time,
  });
  return {
    gate,
    probe,
    read,
    getDraft,
    updateRevision: (revision: string) => {
      stamp = { ...stamp, revision };
    },
    updateAddress: (url: string) => {
      stamp = { ...stamp, baseUrl: url };
    },
    revoke: () => {
      enabled = false;
    },
    setTime: (next: number) => {
      time = next;
    },
  };
}

test("only the chosen approved draft can bind to its own library", async () => {
  const x = setup();
  expect(await x.gate.read("admin", id)).toEqual(invalid);
  expect(await x.gate.validate("admin", "another")).toEqual(invalid);
  expect(x.getDraft).not.toHaveBeenCalled();
  expect(await x.gate.validate("observer", id)).toEqual(invalid);
  expect(x.probe).not.toHaveBeenCalled();
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  expect(await x.gate.read("observer", id)).toEqual(invalid);
  expect(x.read).not.toHaveBeenCalled();
  expect(await x.gate.read("admin", id)).toEqual({
    state: "available",
    library: { sources: [library.sources[0]] },
  });
});

test("changes to address or credentials invalidate the proof without a fallback", async () => {
  const x = setup();
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  x.updateRevision("b".repeat(64));
  expect(await x.gate.read("admin", id)).toEqual(invalid);
  expect(x.read).not.toHaveBeenCalled();
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  x.updateAddress("https://unsupported.invalid/");
  expect(await x.gate.read("admin", id)).toEqual(invalid);
  expect(await x.gate.validate("admin", id)).toEqual(invalid);
  expect(x.probe).toHaveBeenCalledTimes(2);
});

test("a stopped source does not become an empty library, and proofs expire", async () => {
  const x = setup();
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  x.read.mockResolvedValueOnce(null);
  expect(await x.gate.read("admin", id)).toEqual(unavailable);
  x.setTime(300_009);
  expect((await x.gate.read("admin", id)).state).toBe("available");
  x.setTime(300_010);
  expect(await x.gate.read("admin", id)).toEqual(invalid);
  expect(x.read).toHaveBeenCalledTimes(2);
});

test("drops in-flight results when access or configuration changes", async () => {
  const x = setup();
  x.probe.mockImplementationOnce(async () => {
    x.updateRevision("b".repeat(64));
    return true;
  });
  expect(await x.gate.validate("admin", id)).toEqual(invalid);
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  x.read.mockImplementationOnce(async () => {
    x.revoke();
    return library;
  });
  expect(await x.gate.read("admin", id)).toEqual(invalid);
});

test("failed revalidation clears an older success and conceals raw upstream errors", async () => {
  const x = setup();
  expect(await x.gate.validate("admin", id)).toEqual(valid);
  x.probe.mockRejectedValueOnce(new Error("private diagnostic"));
  expect(await x.gate.validate("admin", id)).toEqual(unavailable);
  expect(await x.gate.read("admin", id)).toEqual(invalid);
});
