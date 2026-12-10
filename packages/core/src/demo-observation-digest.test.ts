import { expect, test } from "vitest";
import type { DemoObservationInbox } from "./demo-observation-inbox.js";
import {
  maxDemoDigestExamples,
  summarizeDemoObservationDigest,
} from "./demo-observation-digest.js";

const east = {
  id: "sonarr-east",
  kind: "sonarr",
  status: "available",
  compared: true,
} as const;
const west = {
  id: "radarr-west",
  kind: "radarr",
  status: "partial",
  compared: false,
} as const;
const file = {
  source: east.id,
  kind: "file-appeared",
  title: "L’Archive",
  mediaId: 21,
  nativeEpisodeId: 102,
  season: 1,
  episode: 2,
} satisfies DemoObservationInbox["items"][number];
const change = {
  ...file,
  kind: "schedule-changed",
  eventKind: "broadcast",
  before: { date: "2026-12-11", broadcastAt: null },
  after: { date: "2026-12-13", broadcastAt: null },
} satisfies DemoObservationInbox["items"][number];

test("keeps all authorized counts while budgeting examples across types and sources", () => {
  const inbox: DemoObservationInbox = {
    coverage: "partial",
    sources: [east, west],
    items: [
      file,
      { ...file, mediaId: 22 },
      change,
      { ...file, source: west.id },
    ],
  };
  expect(summarizeDemoObservationDigest(inbox)).toEqual({
    basis: "latest-comparable-pair",
    coverage: "partial",
    sources: inbox.sources,
    total: 3,
    omittedExamples: 1,
    groups: [
      {
        source: east.id,
        kind: "schedule-changed",
        count: 1,
        examples: [change],
      },
      { source: east.id, kind: "file-appeared", count: 2, examples: [file] },
    ],
  });
  const countsOnly = summarizeDemoObservationDigest(inbox, 0);
  expect(countsOnly.total).toBe(3);
  expect(countsOnly.omittedExamples).toBe(3);
  expect(countsOnly.groups.every(({ examples }) => examples.length === 0)).toBe(
    true,
  );
  const larger = {
    ...inbox,
    items: Array.from({ length: 10 }, (_, mediaId) => ({
      ...file,
      mediaId: mediaId + 1,
    })),
  };
  expect(
    summarizeDemoObservationDigest(larger, 99).groups[0]?.examples,
  ).toHaveLength(maxDemoDigestExamples);
});

test("distinguishes no comparison and scoped zero without inventing a historical period", () => {
  for (const coverage of ["pending", "no-sources", "unavailable"] as const) {
    expect(
      summarizeDemoObservationDigest({ coverage, sources: [], items: [file] }),
    ).toEqual({
      basis: "latest-comparable-pair",
      coverage,
      sources: [],
      total: null,
      omittedExamples: 0,
      groups: [],
    });
  }
  expect(
    summarizeDemoObservationDigest({
      coverage: "complete",
      sources: [east],
      items: [],
    }),
  ).toMatchObject({
    basis: "latest-comparable-pair",
    total: 0,
    omittedExamples: 0,
    groups: [],
  });
});
