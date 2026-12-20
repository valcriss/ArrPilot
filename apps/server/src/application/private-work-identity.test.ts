import { expect, test } from "vitest";
import { indexPrivateWorkKeys } from "./private-work-identity.js";

test("groups editions only in the same canonical namespace, never by title or IMDb alone", () => {
  const one = {
    kind: "radarr",
    canonicalId: 31,
    imdbId: "tt1234567",
    title: "L’Étoile",
  } as const;
  const two = { ...one, title: "The Star", resolution: 2160 };
  const series = { ...one, kind: "sonarr" } as const;
  const otherFilm = {
    kind: "radarr",
    canonicalId: 32,
    title: "L’Étoile",
  } as const;
  const unresolved = { ...one, canonicalId: null };
  const outOfRange = { ...one, canonicalId: 2147483648 };
  const keys = indexPrivateWorkKeys([
    one,
    two,
    series,
    otherFilm,
    unresolved,
    outOfRange,
  ]);
  expect([...keys.values()]).toEqual([
    "radarr:31",
    "radarr:31",
    "sonarr:31",
    "radarr:32",
  ]);
  expect(keys.has(unresolved)).toBe(false);
  expect(keys.has(outOfRange)).toBe(false);
});

test("contradictions across all observed copies stay unresolved before presentation filters", () => {
  const left = {
    kind: "radarr",
    canonicalId: 31,
    imdbId: "tt1234567",
  } as const;
  const conflict = { ...left, imdbId: "tt2345678" };
  const linked = { ...left, canonicalId: 32 };
  const independent = { ...left, canonicalId: 33, imdbId: "invalid" };
  const keys = indexPrivateWorkKeys([left, conflict, linked, independent]);
  expect([...keys]).toEqual([[independent, "radarr:33"]]);
  expect(keys.has(left)).toBe(false);
});
