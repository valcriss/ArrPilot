import { expect, test } from "vitest";
import {
  acceptLibrary,
  emptyLibraryState,
  nextLibrarySelection,
  rejectLibrary,
  selectLibrary,
} from "./library-model";
const first = "arr-00000000-0000-0000-0000-000000000001",
  second = "arr-00000000-0000-0000-0000-000000000002",
  now = "2026-12-29T11:00:00.000Z";
const q = { sources: [first, second], page: 1, filterKind: "all" };
function observed(page = 1, filterKind = "all") {
  const copies = 21;
  return {
    basis: "selected-source-catalogues-known-external-identities-only",
    observedAt: now,
    sources: [
      {
        source: first,
        kind: "radarr",
        state: "observed",
        observedAt: now,
        copies,
        unknownIdentityCopies: 0,
        statistics: { hidden: "not displayed" },
      },
      { source: second, state: "unavailable" },
    ],
    partial: true,
    observedSources: 1,
    observedCopies: copies,
    knownIdentityCopies: copies,
    unknownIdentityCopies: 0,
    knownDistinctWorks: copies,
    multiSourceDuplicateWorks: 0,
    multiSourceDuplicateCopies: 0,
    physicalStorageTotal: null,
    page,
    filterKind,
    duplicatesOnly: false,
    total: copies,
    nextPage: page === 1 ? 2 : null,
    rows: Array.from({ length: page === 1 ? 20 : 1 }, (_, i) => ({
      kind: "film",
      canonicalId: (page - 1) * 20 + i + 1,
      sourceCount: 1,
      copyCount: 1,
      copies: [
        {
          source: first,
          copyCount: 1,
          titleVariants: [`Synthetic ${i}`],
          otherTitleVariants: 0,
          files: { reported: 1, none: 0, unknown: 0 },
          monitoring: { monitored: 1, unmonitored: 0 },
          resolutions: [1080],
        },
      ],
    })),
    unknownField: "not displayed",
  };
}
const result = (data: unknown) => ({ structuredContent: data });
test("read-only projection requires exact current request, uses proven pages and strips fields not displayed", () => {
  let state = emptyLibraryState();
  expect(nextLibrarySelection(state, "refresh")).toBeNull();
  for (const invalid of [
    { ...q, sources: [first, first] },
    { ...q, sources: ["other"] },
    { ...q, confirmedByUser: true },
    { ...q, page: 0 },
  ])
    expect(selectLibrary(state, invalid).selection).toBeNull();
  state = selectLibrary(state, q);
  expect(nextLibrarySelection(state, "next")).toBeNull();
  state = acceptLibrary(state, result(observed()));
  expect(state.status).toBe("ready");
  expect(state.data?.partial).toBe(true);
  expect(JSON.stringify(state.data)).not.toContain("not displayed");
  expect(nextLibrarySelection(state, "previous")).toBeNull();
  expect(nextLibrarySelection(state, "next")).toEqual({ ...q, page: 2 });
  expect(nextLibrarySelection(state, "film")).toEqual({
    ...q,
    filterKind: "film",
  });
  expect(nextLibrarySelection(state, "all")).toBeNull();
  const loading = selectLibrary(state, nextLibrarySelection(state, "next"));
  expect(loading.data).toBeNull();
  expect(acceptLibrary(loading, result(observed()), state.version)).toBe(
    loading,
  );
  const secondPage = acceptLibrary(loading, result(observed(2)));
  expect(secondPage.status).toBe("ready");
  expect(nextLibrarySelection(secondPage, "next")).toBeNull();
  expect(nextLibrarySelection(secondPage, "previous")).toEqual(q);
  const refused = rejectLibrary(secondPage);
  expect(refused.data).toBeNull();
  expect(nextLibrarySelection(refused, "refresh")).toEqual({ ...q, page: 2 });
  expect(nextLibrarySelection(refused, "previous")).toBeNull();
});
test("invalid data, foreign identities, stale scope and tool error fail closed", () => {
  const state = selectLibrary(emptyLibraryState(), q),
    base = observed();
  const foreign = { ...base, sources: [...base.sources].reverse() };
  for (const value of [
    null,
    {},
    { isError: true, structuredContent: base },
    result(foreign),
    result({ ...base, page: 2 }),
    result({ ...base, filterKind: "series" }),
    result({ ...base, duplicatesOnly: true }),
    result({ ...base, nextPage: 3 }),
    result({ ...base, physicalStorageTotal: 0 }),
    result({ ...base, partial: false }),
    result({ ...base, knownIdentityCopies: 0 }),
    result({
      ...base,
      rows: [{ ...base.rows[0], sourceCount: 2 }, ...base.rows.slice(1)],
    }),
    result({
      ...base,
      rows: [
        {
          ...base.rows[0],
          copies: [{ ...base.rows[0]!.copies[0], source: second }],
        },
        ...base.rows.slice(1),
      ],
    }),
  ]) {
    const out = acceptLibrary(state, value);
    expect(out.status).toBe("unavailable");
    expect(out.data).toBeNull();
  }
});
