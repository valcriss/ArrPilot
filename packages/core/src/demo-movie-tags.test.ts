import { expect, test } from "vitest";
import {
  previewDemoMovieTags,
  readDemoMovieTagCatalogue,
} from "./demo-movie-tags.js";

const source = "radarr-main";
const option = { id: 81, label: "Découverte" };
const catalogue = { source, options: [option] };

test("empty, unavailable and omitted are not an automatic selection", () => {
  expect(
    previewDemoMovieTags(source, { source, options: [] }, undefined),
  ).toEqual({ state: "not-requested", options: [] });
  expect(previewDemoMovieTags(source, null, undefined)).toEqual({
    state: "not-requested",
    options: null,
  });
  expect(previewDemoMovieTags(source, null, { source, ids: [81] })).toEqual({
    state: "catalogue-unavailable",
    options: null,
  });
});

test("labels are resolved only within an explicitly scoped list", () => {
  expect(
    previewDemoMovieTags(source, catalogue, { source, ids: [81] }),
  ).toEqual({ state: "selected", options: [option], selected: [option] });
  expect(
    previewDemoMovieTags(source, catalogue, { source, ids: [81, 81] }).state,
  ).toBe("unknown-tag");
  expect(
    previewDemoMovieTags(source, catalogue, { source, ids: [99] }).state,
  ).toBe("unknown-tag");
  expect(
    previewDemoMovieTags(source, catalogue, {
      source: "radarr-west",
      ids: [81],
    }).state,
  ).toBe("wrong-destination");
  expect(
    previewDemoMovieTags(
      source,
      { ...catalogue, source: "radarr-west" },
      { source, ids: [81] },
    ),
  ).toEqual({ state: "catalogue-unavailable", options: null });
  expect(
    readDemoMovieTagCatalogue({ source, options: [option, option] }),
  ).toBeNull();
});
