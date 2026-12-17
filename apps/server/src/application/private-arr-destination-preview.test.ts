import { expect, it, vi } from "vitest";
import { createPrivateArrDestinationPreview } from "./private-arr-destination-preview.js";
import type { createPrivateArrDraftDestinationEvidence } from "./private-arr-draft-inspection.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const target = {
  source,
  kind: "radarr",
  candidate: { service: "tmdb", id: 401 },
} as const;
const profile = { id: 12, name: "HD de test" };
const folder = { id: 44, path: "/fictif" };
const permission = {
  signal: new AbortController().signal,
  stillSignedIn: async () => true,
};
const evidence = {
  revision: "r1",
  registration: { source, kind: "radarr" as const, rows: [] },
  references: {
    source,
    kind: "radarr" as const,
    profiles: { state: "available" as const, rows: [profile] },
    folders: { state: "available" as const, rows: [folder] },
  },
};
function setup() {
  type Read = ReturnType<typeof createPrivateArrDraftDestinationEvidence>;
  const observe = vi
    .fn<Read>()
    .mockResolvedValue({ state: "available", value: evidence });
  const revision = vi
    .fn<() => Promise<string | null>>()
    .mockResolvedValue("r1");
  const preview = createPrivateArrDestinationPreview(observe, revision);
  return {
    observe,
    revision,
    run: (input: unknown = target, session = "session-a") =>
      preview("admin", session, input, permission),
  };
}

it("validates the input, session and source revision before contacting Arr", async () => {
  const { run, revision, observe } = setup();
  expect(
    await run({ ...target, candidate: { service: "tvdb", id: 401 } }),
  ).toBeNull();
  expect(await run(target, "")).toBeNull();
  expect(revision).not.toHaveBeenCalled();
  revision.mockResolvedValueOnce(null);
  expect(await run()).toBeNull();
  expect(observe).not.toHaveBeenCalled();
});

it("binds the choice to the session, exact ID and source revision", async () => {
  const { run, revision, observe } = setup();
  const result = await run();
  if (result?.state !== "references") throw new Error("Missing references");
  const input = { ...target, choice: { profile, folder, proof: result.proof } };
  expect(await run(input, "another-session")).toMatchObject({
    state: "selection-changed",
  });
  expect(
    await run({ ...input, candidate: { service: "tmdb", id: 402 } }),
  ).toMatchObject({ state: "selection-changed" });
  revision.mockResolvedValue("r2");
  expect(await run(input)).toMatchObject({ state: "selection-changed" });
  expect(observe).toHaveBeenCalledTimes(1);
});

it("confirms both references from the same observation and requires review if a label changed", async () => {
  const { run, observe } = setup();
  const result = await run();
  if (result?.state !== "references") throw new Error("Missing references");
  const input = { ...target, choice: { profile, folder, proof: result.proof } };
  expect(await run(input)).toMatchObject({
    state: "preview",
    mode: "read-only",
    destination: { state: "confirmed" },
    registration: { state: "not-observed" },
  });
  observe.mockResolvedValueOnce({
    state: "available",
    value: {
      ...evidence,
      references: {
        ...evidence.references,
        profiles: {
          state: "available",
          rows: [{ ...profile, name: "Nouveau nom" }],
        },
      },
    },
  });
  expect(await run(input)).toMatchObject({
    state: "preview",
    destination: { state: "needs-review", profile: { state: "changed" } },
  });
});

it("hides observations after withdrawal, and distinguishes changed and unavailable sources", async () => {
  const { run, revision, observe } = setup();
  revision.mockResolvedValueOnce("r1").mockResolvedValueOnce(null);
  expect(await run()).toBeNull();
  revision.mockResolvedValueOnce("r1").mockResolvedValueOnce("r2");
  expect(await run()).toMatchObject({ state: "selection-changed" });
  observe.mockResolvedValueOnce({
    state: "available",
    value: { ...evidence, revision: "r2" },
  });
  expect(await run()).toMatchObject({ state: "selection-changed" });
  observe.mockResolvedValueOnce({ state: "unavailable" });
  expect(await run()).toMatchObject({ state: "unavailable" });
  observe.mockResolvedValueOnce({ state: "not-approved" });
  expect(await run()).toBeNull();
});

it("blocks existing and indeterminate registration and rejects foreign references", async () => {
  const { run, observe } = setup();
  for (const [canonicalId, state] of [
    [401, "existing"],
    [null, "indeterminate"],
  ] as const) {
    observe.mockResolvedValueOnce({
      state: "available",
      value: {
        ...evidence,
        registration: {
          ...evidence.registration,
          rows: [{ nativeId: 7, canonicalId }],
        },
      },
    });
    const output = await run();
    expect(output).toMatchObject({ state: "blocked", registration: { state } });
    expect(output).not.toHaveProperty("references");
  }
  observe.mockResolvedValueOnce({
    state: "available",
    value: { ...evidence, registration: null },
  });
  expect(await run()).toMatchObject({
    state: "blocked",
    registration: { state: "unavailable" },
  });
  for (const references of [
    null,
    { ...evidence.references, source: "another-source" },
    { ...evidence.references, kind: "sonarr" as const },
  ]) {
    observe.mockResolvedValueOnce({
      state: "available",
      value: { ...evidence, references },
    });
    expect(await run()).toMatchObject({ state: "unavailable" });
  }
});
