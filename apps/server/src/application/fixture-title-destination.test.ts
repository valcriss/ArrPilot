import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createFixtureTitleDestination,
  fixtureTitleDestinationInput,
  fixtureTitleDestinationResult,
} from "./fixture-title-destination.js";

type Selection = z.infer<typeof fixtureTitleDestinationInput>;
const input: Selection = {
  source: "arr-anchor",
  target: "arr-target",
  kind: "sonarr",
  searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
  query: { title: "Test" },
  selected: {
    service: "tvdb",
    id: 8,
    title: "Test",
    year: 2026,
    originalTitle: null,
    seasons: [2],
  },
};
const origin = { source: input.source, kind: input.kind };
const bound = { ...origin, target: input.target, mode: "preview-only" };
const profile = { id: 2, name: "Profil cible" };
const folder = { id: 3, path: "/test-target" };
const evidence = {
  revision: "revision-a",
  references: {
    source: input.target,
    kind: input.kind,
    profiles: { state: "available" as const, rows: [profile] },
    folders: { state: "available" as const, rows: [folder] },
  },
  registration: { source: input.target, kind: input.kind, rows: [] },
};
const revision = async () => evidence.revision;

describe("prepare an explicitly chosen fixture destination", () => {
  it("does not accept an implicit or identical destination", async () => {
    const noTarget = { ...input, target: undefined };
    expect(fixtureTitleDestinationInput.safeParse(noTarget).success).toBe(
      false,
    );
    expect(
      fixtureTitleDestinationInput.safeParse({ ...input, target: input.source })
        .success,
    ).toBe(false);
    const observe = vi.fn(async () => evidence);
    const read = createFixtureTitleDestination();
    expect(
      await read("web", { ...input, target: input.source }, revision, observe),
    ).toBeNull();
    expect(
      await read(
        "web",
        { ...input, selected: { ...input.selected, service: "tmdb" } },
        revision,
        observe,
      ),
    ).toBeNull();
    expect(observe).not.toHaveBeenCalled();
  });

  it("returns only the destination's choices and confirms the exact selection", async () => {
    const read = createFixtureTitleDestination();
    const references = await read("web", input, revision, async () => evidence);
    expect(references).toMatchObject({
      ...bound,
      state: "references",
      references: evidence.references,
    });
    if (references?.state !== "references")
      throw new Error("Missing observation");
    expect(fixtureTitleDestinationResult.safeParse(references).success).toBe(
      true,
    );
    const selected = {
      ...input,
      choice: { proof: references.proof, profile, folder },
    };
    expect(await read("web", selected, revision, async () => evidence)).toEqual(
      {
        ...bound,
        state: "preview",
        destination: {
          source: input.target,
          kind: input.kind,
          state: "confirmed",
          profile: { state: "confirmed", value: profile },
          folder: { state: "confirmed", value: folder },
        },
      },
    );
    const replaced = {
      ...evidence,
      references: {
        ...evidence.references,
        profiles: {
          state: "available" as const,
          rows: [{ ...profile, name: "Renommé" }],
        },
        folders: { state: "available" as const, rows: [] },
      },
    };
    expect(
      await read("web", selected, revision, async () => replaced),
    ).toMatchObject({
      state: "preview",
      destination: {
        state: "needs-review",
        profile: { state: "changed" },
        folder: { state: "missing" },
      },
    });
  });

  it("binds the season intent to the target review and does not resolve an unknown season", async () => {
    const read = createFixtureTitleDestination();
    const observe = vi.fn(async () => evidence);
    const exact: NonNullable<Selection["intent"]> = {
      kind: "sonarr",
      mode: "manual-later",
      seasons: { mode: "exact", numbers: [2, 0] },
      futureSeasons: false,
    };
    expect(
      fixtureTitleDestinationInput.safeParse({
        ...input,
        intent: { kind: "radarr", mode: "manual-later" },
      }).success,
    ).toBe(false);
    const selected = { ...input, intent: exact };
    const refs = await read("web", selected, revision, observe);
    if (refs?.state !== "references") throw new Error("Missing observation");
    const choice = { proof: refs.proof, profile, folder };
    observe.mockClear();
    expect(await read("web", { ...input, choice }, revision, observe)).toEqual({
      ...origin,
      state: "target-changed",
    });
    expect(observe).not.toHaveBeenCalled();
    const result = await read(
      "web",
      { ...selected, choice },
      revision,
      observe,
    );
    expect(fixtureTitleDestinationResult.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      state: "preview",
      intent: { kind: "sonarr", state: "scope-unresolved" },
    });
    expect(result && "intent" in result && result.intent).not.toHaveProperty(
      "numbers",
    );
  });

  it("rejects replay across target, search, client, identity or revision before reading", async () => {
    const read = createFixtureTitleDestination();
    const observed = vi.fn(async () => evidence);
    const report = await read("original", input, revision, observed);
    if (report?.state !== "references") throw new Error("Missing observation");
    observed.mockClear();
    const request = {
      ...input,
      choice: { proof: report.proof, profile, folder },
    };
    for (const [scope, modified, exact] of [
      ["other", request, revision],
      ["original", { ...request, target: "arr-other" }, revision],
      [
        "original",
        { ...request, searchId: "25074e6a-052a-4479-8816-65a0e3c3a1de" },
        revision,
      ],
      [
        "original",
        { ...request, selected: { ...request.selected, id: 9 } },
        revision,
      ],
      ["original", request, async () => "revision-b"],
      [
        "original",
        { ...request, choice: { ...request.choice, proof: "bad" } },
        revision,
      ],
    ] as const) {
      expect(await read(scope, modified, exact, observed)).toEqual({
        ...origin,
        state: "target-changed",
      });
    }
    expect(observed).not.toHaveBeenCalled();
  });

  it("honors target loss during observation, or a revision mismatch", async () => {
    const read = createFixtureTitleDestination();
    expect(
      await read(
        "web",
        input,
        async () => null,
        async () => evidence,
      ),
    ).toBeNull();
    const removed = vi
      .fn()
      .mockResolvedValueOnce(evidence.revision)
      .mockResolvedValueOnce(null);
    expect(await read("web", input, removed, async () => evidence)).toBeNull();
    const changed = vi
      .fn()
      .mockResolvedValueOnce(evidence.revision)
      .mockResolvedValueOnce("new");
    expect(await read("web", input, changed, async () => evidence)).toEqual({
      ...origin,
      state: "target-changed",
    });
    expect(
      await read("web", input, revision, async () => ({
        ...evidence,
        revision: "old",
      })),
    ).toEqual({ ...origin, state: "target-changed" });
  });

  it("does not offer choices when registration is unsafe or the references are misbound", async () => {
    const read = createFixtureTitleDestination();
    for (const [rows, expected] of [
      [[{ nativeId: 10, canonicalId: 8 }], "existing"],
      [[{ nativeId: 10, canonicalId: null }], "indeterminate"],
      [
        [
          { nativeId: 10, canonicalId: 8 },
          { nativeId: 11, canonicalId: 8 },
        ],
        "conflicting",
      ],
      [null, "unavailable"],
    ] as const) {
      const current =
        rows === null ? null : { ...evidence.registration, rows: [...rows] };
      const result = await read("web", input, revision, async () => ({
        ...evidence,
        registration: current,
      }));
      expect(result).toMatchObject({
        ...bound,
        state: "blocked",
        registration: { state: expected },
      });
      expect(result).not.toHaveProperty("references");
    }
    expect(await read("web", input, revision, async () => null)).toEqual({
      ...origin,
      state: "unavailable",
    });
    for (const references of [
      null,
      { ...evidence.references, source: input.source },
      { ...evidence.references, kind: "radarr" as const },
    ]) {
      expect(
        await read("web", input, revision, async () => ({
          ...evidence,
          references,
        })),
      ).toEqual({ ...origin, state: "unavailable" });
    }
  });
});
