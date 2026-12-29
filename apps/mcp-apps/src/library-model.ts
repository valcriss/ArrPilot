import { z } from "zod";

// Deliberately browser-only projection. The server independently validates
// the complete output and consent. The sandbox consumes only the fields
// displayed by this read-only view, never arbitrary host HTML or tool names.
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const page = z.int().min(1).max(1000);
const count = z.int().min(0).max(20000);
const filterKind = z.enum(["all", "film", "series"]);
const input = z.strictObject({
  sources: z
    .array(source)
    .min(1)
    .max(2)
    .refine((a) => new Set(a).size === a.length),
  page: page.default(1),
  filterKind: filterKind.default("all"),
});
export type LibraryInput = z.infer<typeof input>;
const observedSource = z.object({
  source,
  kind: z.enum(["radarr", "sonarr"]),
  state: z.literal("observed"),
  observedAt: z.iso.datetime(),
  copies: count,
  unknownIdentityCopies: count,
});
const absentSource = z.strictObject({
  source,
  state: z.literal("unavailable"),
});
const sourceEntry = z.discriminatedUnion("state", [
  observedSource,
  absentSource,
]);
const copy = z
  .strictObject({
    source,
    copyCount: count.min(1),
    titleVariants: z.array(z.string().min(1).max(160)).min(1).max(3),
    otherTitleVariants: count,
    files: z.strictObject({ reported: count, none: count, unknown: count }),
    monitoring: z.strictObject({ monitored: count, unmonitored: count }),
    resolutions: z.array(z.literal([480, 576, 720, 1080, 2160])).max(5),
  })
  .refine(
    (v) =>
      v.files.reported + v.files.none + v.files.unknown === v.copyCount &&
      v.monitoring.monitored + v.monitoring.unmonitored === v.copyCount &&
      new Set(v.titleVariants).size === v.titleVariants.length &&
      v.titleVariants.length + v.otherTitleVariants <= v.copyCount &&
      new Set(v.resolutions).size === v.resolutions.length,
  );
const group = z
  .strictObject({
    kind: z.enum(["film", "series"]),
    canonicalId: z.int().min(1).max(2147483647),
    copyCount: count.min(1),
    sourceCount: z.int().min(1).max(2),
    copies: z.array(copy).min(1).max(2),
  })
  .refine(
    (v) =>
      v.copies.length === v.sourceCount &&
      v.copies.reduce((sum, c) => sum + c.copyCount, 0) === v.copyCount &&
      new Set(v.copies.map((c) => c.source)).size === v.sourceCount,
  );
const result = z
  .object({
    basis: z.literal(
      "selected-source-catalogues-known-external-identities-only",
    ),
    observedAt: z.iso.datetime(),
    sources: z.array(sourceEntry).min(1).max(2),
    partial: z.boolean(),
    observedSources: z.int().min(1).max(2),
    observedCopies: count,
    knownIdentityCopies: count,
    unknownIdentityCopies: count,
    knownDistinctWorks: count,
    multiSourceDuplicateWorks: count,
    multiSourceDuplicateCopies: count,
    physicalStorageTotal: z.null(),
    page,
    filterKind,
    duplicatesOnly: z.literal(false),
    total: count,
    nextPage: page.nullable(),
    rows: z.array(group).max(20),
  })
  .refine((v) => {
    const good = v.sources.filter((s) => s.state === "observed");
    return (
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      good.length === v.observedSources &&
      v.partial === (good.length !== v.sources.length) &&
      v.observedCopies === good.reduce((a, b) => a + b.copies, 0) &&
      v.unknownIdentityCopies ===
        good.reduce((a, b) => a + b.unknownIdentityCopies, 0) &&
      v.knownIdentityCopies + v.unknownIdentityCopies === v.observedCopies &&
      v.knownDistinctWorks <= v.knownIdentityCopies &&
      v.total <= v.knownDistinctWorks &&
      v.multiSourceDuplicateWorks <= v.knownDistinctWorks &&
      v.multiSourceDuplicateCopies >= 2 * v.multiSourceDuplicateWorks &&
      v.multiSourceDuplicateCopies <= v.knownIdentityCopies &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      good.every((s) => s.unknownIdentityCopies <= s.copies) &&
      new Set(v.rows.map((r) => `${r.kind}:${r.canonicalId}`)).size ===
        v.rows.length &&
      v.rows.every(
        (r) =>
          (v.filterKind === "all" || v.filterKind === r.kind) &&
          r.copies.every((c) =>
            good.some(
              (s) =>
                s.source === c.source &&
                s.kind === (r.kind === "film" ? "radarr" : "sonarr"),
            ),
          ),
      )
    );
  });
export type LibraryPage = z.infer<typeof result>;
export type LibraryState = {
  selection: LibraryInput | null;
  data: LibraryPage | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyLibraryState = (): LibraryState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectLibrary(state: LibraryState, raw: unknown): LibraryState {
  const p = input.safeParse(raw);
  return {
    selection: p.success ? p.data : null,
    data: null,
    status: p.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectLibrary(
  state: LibraryState,
  version = state.version,
): LibraryState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptLibrary(
  state: LibraryState,
  raw: unknown,
  version = state.version,
): LibraryState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectLibrary(state);
  const p = result.safeParse(raw.structuredContent),
    q = state.selection;
  if (
    !p.success ||
    p.data.page !== q.page ||
    p.data.filterKind !== q.filterKind ||
    p.data.sources.length !== q.sources.length ||
    p.data.sources.some((s, i) => s.source !== q.sources[i])
  )
    return rejectLibrary(state);
  return { ...state, data: p.data, status: "ready" };
}
export type LocalAction =
  "previous" | "next" | "refresh" | "all" | "film" | "series";
/** The sandbox can initiate only another read of the currently chosen source
 * set. It must not infer a new source from titles or result data. */
export function nextLibrarySelection(
  state: LibraryState,
  action: LocalAction,
): LibraryInput | null {
  const q = state.selection;
  if (!q || state.status === "loading" || state.status === "awaiting")
    return null;
  if (action === "refresh") return { ...q };
  if (state.status !== "ready" || !state.data) return null;
  if (action === "previous")
    return q.page > 1 ? { ...q, page: q.page - 1 } : null;
  if (action === "next")
    return state.data.nextPage !== null
      ? { ...q, page: state.data.nextPage }
      : null;
  return action === q.filterKind ? null : { ...q, filterKind: action, page: 1 };
}
