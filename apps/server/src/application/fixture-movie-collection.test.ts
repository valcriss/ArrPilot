import { describe, expect, it } from "vitest";
import {
  assessFixtureMovieCollection,
  createFixtureMovieCollectionPreparation,
  fixtureMovieCollectionInput,
  fixtureMovieCollectionResult,
  projectFixtureMovieCollection,
} from "./fixture-movie-collection.js";

const member = {
  tmdbId: 10,
  title: "L'Étoile",
  year: 2005,
  status: "released",
};
const sequel = { tmdbId: 11, title: "L'Étoile revient", status: "released" };
const future = {
  tmdbId: 12,
  title: "Le retour",
  year: 2020,
  status: "announced",
};
const noStatus = { tmdbId: 13, title: "Un autre retour", year: 2090 };
const describeCollection = (members: unknown[], memberCount?: number) => [
  {
    ...member,
    collection: { tmdbId: 100, title: "Étoiles", members, memberCount },
  },
  { ...sequel, title: member.title },
];

describe("disposable movie collection", () => {
  it("uses the exact anchor and preserves absence versus unknown metadata", () => {
    expect(
      projectFixtureMovieCollection(10, [{ ...member, collection: null }]),
    ).toEqual({ state: "not-in-collection" });
    for (const payload of [
      null,
      [member],
      describeCollection([sequel]),
      describeCollection([member, { tmdbId: 10 }]),
    ]) {
      expect(projectFixtureMovieCollection(10, payload)).toEqual({
        state: "collection-unconfirmed",
      });
    }
  });

  it("omits ambiguous members and signals incomplete evidence", () => {
    const data = projectFixtureMovieCollection(
      10,
      describeCollection([member, sequel, { tmdbId: 11 }, future], 4),
    );
    expect(data).toMatchObject({
      state: "observed",
      completeness: "partial",
      members: [
        { tmdbId: 10, availability: "released" },
        { tmdbId: 12, availability: "future" },
      ],
    });
    expect(
      projectFixtureMovieCollection(10, describeCollection([member])),
    ).toMatchObject({ completeness: "partial" });
  });

  it("previews only explicit exact IDs and preserves presence independently from release status", () => {
    const metadata = projectFixtureMovieCollection(
      10,
      describeCollection([member, sequel, future, noStatus], 4),
    );
    const catalogue = [{ nativeId: 3, canonicalId: 10 }];
    const observed = assessFixtureMovieCollection(
      "anchor",
      "target",
      "scope",
      "rev",
      metadata,
      catalogue,
    );
    expect(fixtureMovieCollectionResult.safeParse(observed).success).toBe(true);
    expect(observed).toMatchObject({
      collection: {
        completeness: "complete",
        members: [
          { presence: { state: "existing", nativeId: 3 } },
          { presence: { state: "not-observed" } },
          { availability: "future" },
          { availability: "unknown" },
        ],
      },
    });
    if (observed.state !== "collection-observed")
      throw new Error("Missing observation");
    const selection = { revision: observed.revision, ids: [12, 11, 10, 13] };
    const plan = assessFixtureMovieCollection(
      "anchor",
      "target",
      "scope",
      "rev",
      metadata,
      catalogue,
      selection,
    );
    expect(fixtureMovieCollectionResult.safeParse(plan).success).toBe(true);
    expect(plan).toMatchObject({
      state: "selection-preview",
      mode: "preview-only",
      selected: [
        { tmdbId: 12, preparation: "future" },
        { tmdbId: 11, preparation: "eligible" },
        { tmdbId: 10, preparation: "already-present" },
        { tmdbId: 13, preparation: "unconfirmed" },
      ],
    });
    expect(
      assessFixtureMovieCollection(
        "anchor",
        "target",
        "scope",
        "rev",
        metadata,
        catalogue,
        { ...selection, ids: [100] },
      ),
    ).toMatchObject({ state: "selection-invalid" });
    for (const [scope, rev, rows] of [
      ["other", "rev", catalogue],
      ["scope", "new", catalogue],
      ["scope", "rev", []],
    ] as const) {
      expect(
        assessFixtureMovieCollection(
          "anchor",
          "target",
          scope,
          rev,
          metadata,
          [...rows],
          selection,
        ),
      ).toMatchObject({ state: "selection-stale" });
    }
  });

  it("never treats an unavailable, ambiguous or unidentified catalogue as absence", () => {
    const metadata = projectFixtureMovieCollection(
      10,
      describeCollection([member], 1),
    );
    for (const [rows, expected] of [
      [null, "unavailable"],
      [[{ nativeId: 7, canonicalId: null }], "indeterminate"],
      [
        [
          { nativeId: 7, canonicalId: 10 },
          { nativeId: 9, canonicalId: 10 },
        ],
        "conflicting",
      ],
    ] as const) {
      const current = assessFixtureMovieCollection(
        "anchor",
        "target",
        "scope",
        "rev",
        metadata,
        rows ? [...rows] : null,
      );
      expect(current).toMatchObject({
        collection: { members: [{ presence: { state: expected } }] },
      });
    }
  });
});

describe("collection preparation simulation", () => {
  const profile = { id: 5, name: "Profil local" };
  const folder = { id: 8, path: "/test-films" };
  const confirmedRefs = {
    source: "target",
    kind: "radarr",
    profiles: { state: "available", rows: [profile] },
    folders: { state: "available", rows: [folder] },
  };
  const readReferences = async () => confirmedRefs;
  const meta = projectFixtureMovieCollection(
    10,
    describeCollection([member, sequel, future, noStatus], 4),
  );
  const catalogue = [{ nativeId: 3, canonicalId: 10 }];
  const observe = () => {
    const seen = assessFixtureMovieCollection(
      "anchor",
      "target",
      "scope",
      "rev",
      meta,
      catalogue,
    );
    if (seen.state !== "collection-observed")
      throw new Error("Missing observation");
    return { revision: seen.revision, ids: [11, 12, 10, 13] };
  };
  const preview = (choice = observe()) => {
    const result = assessFixtureMovieCollection(
      "anchor",
      "target",
      "scope",
      "rev",
      meta,
      catalogue,
      choice,
    );
    if (result.state !== "selection-preview")
      throw new Error("Missing selection");
    return result;
  };

  it("uses the reviewed destination and preserves blocked film states", async () => {
    const run = createFixtureMovieCollectionPreparation();
    const selection = observe();
    const input = preview(selection);
    expect(
      await run(
        "scope",
        input,
        selection,
        { stage: "references" },
        readReferences,
      ),
    ).toMatchObject({
      state: "destination-references",
      references: confirmedRefs,
    });
    const checked = await run(
      "scope",
      input,
      selection,
      { stage: "review", profile, folder },
      readReferences,
    );
    if (checked.state !== "destination-review" || !checked.proof)
      throw new Error("Missing review proof");
    const simulate = {
      stage: "simulate",
      confirmed: true,
      profile,
      folder,
      proof: checked.proof,
    } as const;
    const result = await run(
      "scope",
      input,
      selection,
      simulate,
      readReferences,
    );
    expect(fixtureMovieCollectionResult.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      state: "collection-simulated",
      mode: "simulation-only",
      selected: [
        { tmdbId: 11, preparation: "simulated" },
        { tmdbId: 12, preparation: "future" },
        { tmdbId: 10, preparation: "already-present" },
        { tmdbId: 13, preparation: "unconfirmed" },
      ],
    });
    expect(
      await run("scope", input, selection, simulate, readReferences),
    ).toEqual(result);
    expect(
      await run("separate", input, selection, simulate, readReferences),
    ).toMatchObject({ state: "review-stale" });
    const reordered = { ...selection, ids: [10, 11] };
    expect(
      await run(
        "scope",
        preview(reordered),
        reordered,
        simulate,
        readReferences,
      ),
    ).toMatchObject({ state: "review-stale" });
    const otherProfile = { id: 6, name: "Autre profil local" };
    expect(
      await run(
        "scope",
        input,
        selection,
        { ...simulate, profile: otherProfile },
        async () => ({
          ...confirmedRefs,
          profiles: { state: "available", rows: [profile, otherProfile] },
        }),
      ),
    ).toMatchObject({ state: "review-stale" });
    expect(
      await run("scope", input, selection, simulate, async () => ({
        ...confirmedRefs,
        folders: { state: "available", rows: [{ ...folder, path: "/moved" }] },
      })),
    ).toMatchObject({ state: "review-stale" });
  });

  it("never confirms absent settings or retrieves settings without any eligible film", async () => {
    const run = createFixtureMovieCollectionPreparation();
    const selection = observe();
    const input = preview(selection);
    const review = { stage: "review", profile, folder } as const;
    for (const refs of [
      null,
      { ...confirmedRefs, source: "other" },
      { ...confirmedRefs, kind: "sonarr" },
    ]) {
      expect(
        await run("scope", input, selection, review, async () => refs),
      ).toMatchObject({ state: "destination-unavailable" });
    }
    const unavailable = await run(
      "scope",
      input,
      selection,
      review,
      async () => ({
        ...confirmedRefs,
        profiles: { state: "unavailable" },
      }),
    );
    expect(unavailable).toMatchObject({
      state: "destination-review",
      proof: null,
      destination: {
        state: "needs-review",
        profile: { state: "unavailable" },
      },
    });
    const blocked = { ...selection, ids: [10, 12] };
    const notEligible = preview(blocked);
    const forbiddenRead = async () => {
      throw new Error("must not read any references");
    };
    expect(
      await run(
        "scope",
        notEligible,
        blocked,
        { stage: "references" },
        forbiddenRead,
      ),
    ).toEqual(notEligible);
    expect(
      await run(
        "scope",
        notEligible,
        blocked,
        {
          stage: "simulate",
          confirmed: true,
          proof: "a".repeat(43),
          profile,
          folder,
        },
        forbiddenRead,
      ),
    ).toMatchObject({ state: "review-stale" });
  });

  it("requires explicit confirmation and a syntactically valid proof at the transport schema", () => {
    const base = {
      source: "anchor",
      kind: "radarr",
      target: "target",
      query: { title: "L'Étoile" },
      searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
      selected: {
        service: "tmdb",
        id: 10,
        title: member.title,
        originalTitle: null,
        year: 2005,
        seasons: null,
      },
      selection: observe(),
    };
    const simulate = {
      stage: "simulate",
      confirmed: true,
      proof: "a".repeat(43),
      profile,
      folder,
    };
    expect(
      fixtureMovieCollectionInput.safeParse({ ...base, preparation: simulate })
        .success,
    ).toBe(true);
    for (const altered of [
      { ...simulate, confirmed: false },
      { ...simulate, confirmed: undefined },
      { ...simulate, proof: "invalid" },
      { ...simulate, monitor: true },
    ]) {
      expect(
        fixtureMovieCollectionInput.safeParse({ ...base, preparation: altered })
          .success,
      ).toBe(false);
    }
  });
});
