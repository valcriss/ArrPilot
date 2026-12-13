import { describe, expect, it } from "vitest";
import {
  assessFixtureMovieCollection,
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
