import type { DemoSourceResult, DemoWorkCopy } from "@arrpilot/core";
import { expect, test } from "vitest";
import { projectDemoMovieRegistration } from "./demo-movie-registration.js";

const media = {
  id: 32,
  title: "Title is not an identity",
  year: 2000,
  monitored: true,
  hasFile: false,
};
const target = {
  id: "radarr-main",
  kind: "radarr",
  status: "available",
  library: { movies: [media] },
} as const satisfies DemoSourceResult;
const copy = {
  source: target.id,
  kind: "radarr",
  media,
  canonicalId: 900032,
} satisfies DemoWorkCopy;
const read = (
  rows: readonly DemoWorkCopy[],
  source: DemoSourceResult = target,
) => projectDemoMovieRegistration("demo-ciel-papier-2025", source, rows);

test("links only exact fixture identities in the selected destination, independent of title and file", () => {
  expect(read([copy])).toEqual({ state: "registered", hasFile: false });
  expect(
    read([copy], {
      ...target,
      library: { movies: [{ ...media, hasFile: true }] },
    }),
  ).toEqual({ state: "registered", hasFile: true });
  const unrelated = {
    ...copy,
    media: { ...media, title: "Un ciel de papier", year: 2025 },
    canonicalId: 123,
  };
  expect(read([unrelated, { ...copy, source: "radarr-west" }])).toEqual({
    state: "not-registered",
  });
});

test("incomplete or conflicting evidence and an unavailable source cannot prove absence", () => {
  expect(read([])).toEqual({ state: "unverified" });
  expect(read([{ source: copy.source, kind: copy.kind, media }])).toEqual({
    state: "unverified",
  });
  expect(read([copy, { ...copy, canonicalId: 123 }])).toEqual({
    state: "unverified",
  });
  expect(
    read([copy], { id: target.id, kind: "radarr", status: "unavailable" }),
  ).toEqual({ state: "unverified" });
  expect(read([], { ...target, library: { movies: [] } })).toEqual({
    state: "not-registered",
  });
});
