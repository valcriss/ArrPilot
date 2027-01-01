import { expect, test } from "vitest";
import {
  parseBusinessCalendar,
  parseBusinessQueue,
  parseBusinessStatistics,
} from "./private-business-views";
const source = {
  id: "arr-11111111-1111-4111-8111-111111111111",
  kind: "radarr" as const,
  name: "Fixture Radarr",
};
const second = {
  id: "arr-22222222-2222-4222-8222-222222222222",
  kind: "sonarr" as const,
  name: "Fixture Sonarr",
};
const foreign = "arr-33333333-3333-4333-8333-333333333333";
const observedAt = "2027-01-01T10:00:00.000Z";
test("statistics only project exact selected source totals and preserve partial coverage", () => {
  const result = {
    basis: "selected-source-catalogues-known-external-identities-only",
    observedAt,
    partial: true,
    physicalStorageTotal: null,
    observedCopies: 12,
    knownIdentityCopies: 10,
    unknownIdentityCopies: 2,
    knownDistinctWorks: 9,
    observedSources: 1,
    sources: [
      {
        source: source.id,
        kind: source.kind,
        state: "observed",
        copies: 12,
        secret: "ignored",
      },
      { source: second.id, state: "unavailable" },
    ],
  };
  expect(
    parseBusinessStatistics({ state: "library-overview", result }, [
      source,
      second,
    ]),
  ).toEqual({
    observedAt,
    partial: true,
    copies: 12,
    distinct: 9,
    unknown: 2,
    sourceCounts: [
      { id: source.id, copies: 12 },
      { id: second.id, copies: null },
    ],
  });
  expect(
    parseBusinessStatistics(
      { state: "library-overview", result: { ...result, observedCopies: 13 } },
      [source, second],
    ),
  ).toBeNull();
  expect(
    parseBusinessStatistics(
      {
        state: "library-overview",
        result: {
          ...result,
          sources: [
            { ...result.sources[0], source: foreign },
            result.sources[1],
          ],
        },
      },
      [source, second],
    ),
  ).toBeNull();
  expect(
    parseBusinessStatistics(
      {
        state: "library-overview",
        result: { ...result, physicalStorageTotal: 100 },
      },
      [source, second],
    ),
  ).toBeNull();
});
test("queue validates source product/page and only retains permitted display fields", () => {
  const result = {
    state: "observed",
    kind: "radarr",
    page: 1,
    totalRecords: 1,
    nextPage: null,
    beyondPageLimit: false,
    observedAt,
    rows: [
      {
        queueId: 7,
        label: "Fictional",
        state: "downloading",
        progress: 42,
        path: "not displayed",
      },
    ],
  };
  expect(parseBusinessQueue(result, source, 1)).toEqual({
    page: 1,
    total: 1,
    nextPage: null,
    beyondPageLimit: false,
    observedAt,
    rows: [{ id: 7, label: "Fictional", state: "downloading", progress: 42 }],
  });
  expect(
    parseBusinessQueue({ ...result, kind: "sonarr" }, source, 1),
  ).toBeNull();
  expect(
    parseBusinessQueue(
      { ...result, rows: [{ ...result.rows[0], progress: 120 }] },
      source,
      1,
    ),
  ).toBeNull();
});
test("calendar projects only eligible copies in exact requested range and kind", () => {
  const copy = {
    source: source.id,
    event: {
      kind: "movie-release",
      title: "Fictional",
      day: "2027-01-02",
      releaseKind: "digitalOn",
      privatePath: "ignored",
    },
  };
  const group = {
    kind: "movie-release",
    day: "2027-01-02",
    dateConsistency: "single-copy",
    copies: [copy],
  };
  const result = {
    basis: "canonical-source-declared-events-only",
    state: "observed",
    page: 1,
    totalMatches: 1,
    totalCopies: 1,
    nextPage: null,
    sources: [
      { source: source.id, kind: source.kind, state: "observed", events: 1 },
    ],
    groups: [group],
  };
  const parse = (r: unknown) =>
    parseBusinessCalendar(
      { state: "grouped-calendar", result: r },
      [source],
      "2027-01-01",
      "2027-01-14",
      1,
    );
  expect(parse(result)).toEqual({
    state: "observed",
    total: 1,
    page: 1,
    nextPage: null,
    unavailable: [],
    groups: [
      {
        day: "2027-01-02",
        differentDates: false,
        copies: [
          {
            source: source.id,
            title: "Fictional",
            description: "",
            day: "2027-01-02",
            episode: false,
            releaseKind: "digitalOn",
          },
        ],
      },
    ],
  });
  expect(
    parse({
      ...result,
      groups: [{ ...group, copies: [{ ...copy, source: foreign }] }],
    }),
  ).toBeNull();
  expect(
    parse({
      ...result,
      groups: [
        {
          ...group,
          copies: [{ ...copy, event: { ...copy.event, day: "2027-02-01" } }],
        },
      ],
    }),
  ).toBeNull();
  expect(
    parse({
      ...result,
      sources: [
        { source: source.id, kind: "sonarr", state: "observed", events: 1 },
      ],
    }),
  ).toBeNull();
});
