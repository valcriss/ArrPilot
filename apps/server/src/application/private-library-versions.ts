import { z } from "zod";
import {
  createPrivateLibraryGroupRead,
  privateLibraryOverviewInput,
  type LibrarySourceData,
} from "./private-library-overview.js";
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const id = z.int().positive().max(2147483647);
const count = z.int().min(0).max(20000);
const page = z.int().min(1).max(1000);
const kind = z.literal(["film", "series"]);
const instant = z.iso.datetime();
export const privateMediaVersionsInput = z.strictObject({
  sources: privateLibraryOverviewInput.shape.sources,
  kind,
  canonicalId: id,
  page: page.default(1),
});
const copy = z.strictObject({
  source,
  nativeId: id,
  title: z.string().min(1).max(160),
  year: z.int().min(0).max(9999),
  monitored: z.boolean(),
  fileState: z.literal(["reported", "none", "unknown"]),
  resolution: z.literal([480, 576, 720, 1080, 2160]).nullable(),
  declaredBytes: z.int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  declaredEpisodeFiles: z.int().min(0).max(2147483647).nullable(),
  addedAt: instant.nullable(),
});
const entry = z.discriminatedUnion("state", [
  z.strictObject({ source, state: z.literal("unavailable") }),
  z.strictObject({
    source,
    state: z.literal("not-applicable"),
    kind: z.literal(["sonarr", "radarr"]),
    observedAt: instant,
  }),
  z
    .strictObject({
      source,
      state: z.literal("observed"),
      kind: z.literal(["sonarr", "radarr"]),
      observedAt: instant,
      observedCopies: count,
      unknownIdentityCopies: count,
      matchingCopies: count,
    })
    .refine(
      (v) => v.matchingCopies + v.unknownIdentityCopies <= v.observedCopies,
    ),
]);
export const privateMediaVersionsOutput = z
  .strictObject({
    basis: z.literal("exact-external-identity-observed-source-copies"),
    kind,
    canonicalId: id,
    observedAt: instant,
    sources: z.array(entry).min(1).max(2),
    partial: z.boolean(),
    page,
    total: count,
    nextPage: page.nullable(),
    physicalFileEvidence: z.literal("not-checked"),
    physicalStorageTotal: z.null(),
    rows: z.array(copy).max(20),
  })
  .refine((v) => {
    const observed = v.sources.filter((s) => s.state === "observed");
    const unavailable = v.sources.filter((s) => s.state === "unavailable");
    const expectedKind = v.kind === "film" ? "radarr" : "sonarr";
    const from = (v.page - 1) * 20,
      to = from + 20;
    let offset = 0;
    const exactPageCoverage = observed.every((s) => {
      const expected = Math.max(
        0,
        Math.min(to, offset + s.matchingCopies) - Math.max(from, offset),
      );
      offset += s.matchingCopies;
      return v.rows.filter((r) => r.source === s.source).length === expected;
    });
    return (
      unavailable.length < v.sources.length &&
      exactPageCoverage &&
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      v.partial ===
        (unavailable.length > 0 ||
          observed.some((s) => s.unknownIdentityCopies > 0)) &&
      observed.every((s) => s.kind === expectedKind) &&
      v.sources.every(
        (s) => s.state !== "not-applicable" || s.kind !== expectedKind,
      ) &&
      v.total === observed.reduce((n, s) => n + s.matchingCopies, 0) &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      new Set(v.rows.map((r) => r.source + ":" + r.nativeId)).size ===
        v.rows.length &&
      v.rows.every((r, i) => {
        const s = observed.find((s) => s.source === r.source);
        if (!s || s.matchingCopies === 0) return false;
        const before = v.rows[i - 1];
        if (
          before &&
          (v.sources.findIndex((s) => s.source === before.source) >
            v.sources.findIndex((s) => s.source === r.source) ||
            (before.source === r.source && before.nativeId >= r.nativeId))
        )
          return false;
        return v.kind === "film"
          ? r.declaredEpisodeFiles === null &&
              (r.fileState === "reported"
                ? r.declaredBytes === null || r.declaredBytes > 0
                : r.declaredBytes === null && r.resolution === null)
          : r.resolution === null &&
              (r.declaredEpisodeFiles === null
                ? r.fileState === "unknown" && r.declaredBytes === null
                : r.declaredEpisodeFiles === 0
                  ? r.fileState === "none" &&
                    (r.declaredBytes === null || r.declaredBytes === 0)
                  : r.fileState === "reported" &&
                    (r.declaredBytes === null || r.declaredBytes > 0));
      })
    );
  });
type Query = z.infer<typeof privateMediaVersionsInput>;
type Output = z.infer<typeof privateMediaVersionsOutput>;
export function matchesMediaVersions(out: Output, q: Query) {
  return (
    out.kind === q.kind &&
    out.canonicalId === q.canonicalId &&
    out.page === q.page &&
    out.sources.length === q.sources.length &&
    out.sources.every((s, i) => s.source === q.sources[i])
  );
}

export function projectMediaVersions(
  q: Query,
  observations: (LibrarySourceData | null)[],
  observedAt: string,
) {
  if (observations.length !== q.sources.length) return null;
  const entries: z.infer<typeof entry>[] = [];
  const rows: z.infer<typeof copy>[] = [];
  let anyObserved = false;
  for (const [i, s] of observations.entries()) {
    const source = q.sources[i]!;
    if (!s) {
      entries.push({ source, state: "unavailable" });
      continue;
    }
    if (
      s.source !== source ||
      !s.versionRows ||
      s.versionRows.length !== s.rows.length ||
      s.versionRows.length > 10000 ||
      new Set(s.versionRows.map((r) => r.nativeId)).size !==
        s.versionRows.length
    )
      return null;
    anyObserved = true;
    if (s.kind !== (q.kind === "film" ? "radarr" : "sonarr")) {
      entries.push({
        source,
        state: "not-applicable",
        kind: s.kind,
        observedAt: s.observedAt,
      });
      continue;
    }
    const matching = s.versionRows
      .filter((r) => r.canonicalId === q.canonicalId)
      .sort((a, b) => a.nativeId - b.nativeId);
    entries.push({
      source,
      state: "observed",
      kind: s.kind,
      observedAt: s.observedAt,
      observedCopies: s.versionRows.length,
      unknownIdentityCopies: s.versionRows.filter((r) => r.canonicalId === null)
        .length,
      matchingCopies: matching.length,
    });
    for (const r of matching) {
      const validated = copy.safeParse({
        source,
        nativeId: r.nativeId,
        title: r.title,
        year: r.year,
        monitored: r.monitored,
        fileState: r.fileState,
        resolution: r.resolution,
        declaredBytes: r.declaredBytes,
        declaredEpisodeFiles: r.declaredEpisodeFiles,
        addedAt: r.addedAt,
      });
      if (!validated.success) return null;
      rows.push(validated.data);
    }
  }
  if (!anyObserved) return null;
  const out = privateMediaVersionsOutput.safeParse({
    basis: "exact-external-identity-observed-source-copies",
    kind: q.kind,
    canonicalId: q.canonicalId,
    observedAt,
    sources: entries,
    partial: entries.some(
      (s) =>
        s.state === "unavailable" ||
        (s.state === "observed" && s.unknownIdentityCopies > 0),
    ),
    page: q.page,
    total: rows.length,
    nextPage: q.page * 20 < rows.length ? q.page + 1 : null,
    physicalFileEvidence: "not-checked",
    physicalStorageTotal: null,
    rows: rows.slice((q.page - 1) * 20, q.page * 20),
  });
  return out.success ? out.data : null;
}
export function createPrivateMediaVersions(
  options: Parameters<typeof createPrivateLibraryGroupRead>[0],
) {
  const read = createPrivateLibraryGroupRead(options);
  return async (
    actor: string,
    input: unknown,
    p: Parameters<ReturnType<typeof createPrivateLibraryGroupRead>>[2],
  ) => {
    const checked = privateMediaVersionsInput.safeParse(input);
    if (!checked.success) return null;
    const q = checked.data;
    return read(
      actor,
      q.sources,
      p,
      (observations, at) => projectMediaVersions(q, observations, at),
      true,
    );
  };
}
