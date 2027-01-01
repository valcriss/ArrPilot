import { expect, test } from "vitest";
import { parseBusinessTaste } from "./private-business-taste";
const source = "arr-11111111-1111-4111-8111-111111111111";
const preference = {
  likedGenres: ["fantasy"],
  excludedGenres: ["horror"],
  minimumRatingTenths: 75,
  endedSeriesOnly: true,
};
const result = {
  state: "visible",
  source,
  preference: { ...preference, version: 1, updatedAtMs: 1000 },
  canEdit: true,
  effect: "own-account-local-only",
};
test("taste profile is bound to the exact source, closed vocabulary and coherent private-only data", () => {
  expect(parseBusinessTaste({ state: "taste-read", result }, source)).toEqual({
    preference,
    version: 1,
    canEdit: true,
  });
  for (const row of [
    { ...result, source: "foreign" },
    { ...result, effect: "native" },
    { ...result, actor: "foreign" },
    {
      ...result,
      preference: { ...result.preference, likedGenres: ["horror"] },
    },
    {
      ...result,
      preference: { ...result.preference, likedGenres: ["fantasy", "fantasy"] },
    },
    {
      ...result,
      preference: { ...result.preference, likedGenres: ["injected"] },
    },
    {
      ...result,
      preference: { ...result.preference, minimumRatingTenths: 101 },
    },
    { ...result, preference: { ...result.preference, updatedAtMs: null } },
    {
      ...result,
      preference: { ...result.preference, version: 0, updatedAtMs: null },
    },
  ])
    expect(
      parseBusinessTaste({ state: "taste-read", result: row }, source),
    ).toBeNull();
});
test("save receipt matches exactly the reviewed personal taste values and expected version", () => {
  const write = {
    preference: {
      likedGenres: ["fantasy" as const],
      excludedGenres: ["horror" as const],
      minimumRatingTenths: 75,
      endedSeriesOnly: true,
    },
    expectedVersion: 0,
  };
  const saved = { state: "taste-save", result: { ...result, state: "saved" } };
  expect(parseBusinessTaste(saved, source, write)).toEqual({
    preference,
    version: 1,
    canEdit: true,
  });
  expect(
    parseBusinessTaste(saved, source, { ...write, expectedVersion: 1 }),
  ).toBeNull();
  expect(
    parseBusinessTaste(saved, source, {
      ...write,
      preference: { ...write.preference, endedSeriesOnly: false },
    }),
  ).toBeNull();
  expect(
    parseBusinessTaste(
      { state: "taste-save", result: { state: "conflict" } },
      source,
      write,
    ),
  ).toBe("conflict");
  expect(parseBusinessTaste(saved, source)).toBeNull();
});
