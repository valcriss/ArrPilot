import { expect, test } from "vitest";
import { parseBusinessWatch } from "./private-business-watch";
const target = { kind: "film" as const, canonicalId: 42 };
const entry = { target, status: "unknown", version: 0, updatedAtMs: null };
const raw = {
  state: "watch-read",
  result: { state: "visible", canEdit: true, entry },
};
test("personal watch projections bind exact identity and reject impossible versions, injected fields or unknown status", () => {
  expect(parseBusinessWatch(raw, target)).toEqual({
    status: "unknown",
    version: 0,
    canEdit: true,
  });
  for (const malformed of [
    { ...entry, target: { ...target, canonicalId: 43 } },
    { ...entry, target: { ...target, kind: "series" } },
    { ...entry, status: "watched" },
    { ...entry, version: 1 },
    { ...entry, owner: "other" },
    { ...entry, status: "file-present" },
  ])
    expect(
      parseBusinessWatch(
        { ...raw, result: { ...raw.result, entry: malformed } },
        target,
      ),
    ).toBeNull();
});
test("a save receipt must match exact requested version and status; conflict is not success", () => {
  const write = { status: "watched" as const, expectedVersion: 0 };
  const saved = {
    state: "watch-save",
    result: {
      state: "saved",
      canEdit: true,
      entry: { target, status: "watched", version: 1, updatedAtMs: 1000 },
    },
  };
  expect(parseBusinessWatch(saved, target, write)).toEqual({
    status: "watched",
    version: 1,
    canEdit: true,
  });
  expect(
    parseBusinessWatch(
      { state: "watch-save", result: { state: "conflict" } },
      target,
      write,
    ),
  ).toBe("conflict");
  expect(
    parseBusinessWatch(saved, target, { ...write, expectedVersion: 1 }),
  ).toBeNull();
  expect(
    parseBusinessWatch(saved, target, { ...write, status: "abandoned" }),
  ).toBeNull();
  expect(
    parseBusinessWatch(
      { ...saved, result: { ...saved.result, canEdit: false } },
      target,
      write,
    ),
  ).toBeNull();
  expect(parseBusinessWatch(saved, target)).toBeNull();
});
