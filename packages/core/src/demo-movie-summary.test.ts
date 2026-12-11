import { expect, test } from "vitest";
import { summarizeDemoMoviePreparation } from "./demo-movie-summary.js";

test("duplicate evidence outranks all choices and missing references", () => {
  const request = { settings: null, intent: true, minimumAvailability: true };
  for (const hasFile of [false, true]) {
    expect(
      summarizeDemoMoviePreparation({
        ...request,
        registration: { state: "registered", hasFile },
      }),
    ).toEqual({ state: "already-registered" });
  }
  expect(
    summarizeDemoMoviePreparation({
      ...request,
      registration: { state: "unverified" },
    }),
  ).toEqual({ state: "registration-unverified" });
  expect(
    summarizeDemoMoviePreparation({
      ...request,
      registration: { state: "not-registered" },
    }),
  ).toEqual({ state: "settings-unavailable" });
});

test("only absent choices are named and a fully specified preview is not permission", () => {
  const registration = { state: "not-registered" } as const;
  expect(
    summarizeDemoMoviePreparation({
      registration,
      settings: { profile: false, folder: false },
      intent: false,
      minimumAvailability: false,
    }),
  ).toEqual({
    state: "missing-choices",
    missing: ["profile", "folder", "intent", "minimumAvailability"],
  });
  expect(
    summarizeDemoMoviePreparation({
      registration,
      settings: { profile: true, folder: false },
      intent: true,
      minimumAvailability: false,
    }),
  ).toEqual({
    state: "missing-choices",
    missing: ["folder", "minimumAvailability"],
  });
  expect(
    summarizeDemoMoviePreparation({
      registration,
      settings: { profile: true, folder: true },
      intent: true,
      minimumAvailability: true,
    }),
  ).toStrictEqual({ state: "consultative-only" });
});
