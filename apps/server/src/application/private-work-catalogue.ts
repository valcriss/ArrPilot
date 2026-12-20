import { z } from "zod";
import { privateCataloguePageInput } from "./local-mcp-private-catalogue-page.js";
import { maxPrivateCatalogueRows } from "./private-arr-catalogue-limits.js";
import { parsePrivateCatalogueIdentity } from "./private-catalogue-identity.js";
import type { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { indexPrivateWorkKeys } from "./private-work-identity.js";

export type PrivateWorkCopy = {
  sourceSlot: number;
  kind: "sonarr" | "radarr";
  canonicalId?: number | null;
  imdbId?: string | null;
  title: string;
  year: number;
  files: "reported" | "none" | "unknown";
  monitored: boolean | null;
  reportedResolution?: z.infer<typeof resolution> | null;
  reportedFileBytes?: number | null;
};

const pageSize = 20;
const maxCopies = 2 * maxPrivateCatalogueRows;
const sourceSlot = z.literal([1, 2]);
const kind = z.literal(["sonarr", "radarr"]);
const fileState = z.literal(["reported", "none", "unknown"]);
const resolution = z.literal([480, 576, 720, 1080, 2160]);
const fileBytes = z.int().positive();
const copiesFilter = z.literal(["multiple", "multiple-sources"]);
const page = z
  .int()
  .min(1)
  .max(Math.ceil(maxCopies / pageSize));
const source = privateCataloguePageInput.shape.source;

export const privateWorkCatalogueRequest = privateCataloguePageInput
  .pick({ title: true, year: true, monitoring: true, fileState: true })
  .extend({
    firstSource: source,
    secondSource: source,
    page: page.default(1),
    includeResolution: z.boolean().optional(),
    includeFileSize: z.boolean().optional(),
    includeObservedAt: z.boolean().optional(),
    includeSourceLimits: z.boolean().optional(),
    includeWorkCounts: z.boolean().optional(),
    copies: copiesFilter.optional(),
    resolution: z.union([resolution, z.literal("unknown")]).optional(),
  })
  .refine(({ firstSource, secondSource }) => firstSource !== secondSource)
  .refine(
    ({ resolution, fileState }) =>
      resolution === undefined ||
      fileState === undefined ||
      fileState === "reported",
  );

export const privateWorkCatalogueOutput = z
  .strictObject({
    state: z.literal(["observed", "partial", "unavailable"]),
    sources: z.tuple([
      z.literal(["observed", "unavailable"]),
      z.literal(["observed", "unavailable"]),
    ]),
    sourceLimits: z
      .tuple([
        z.literal("catalogue-too-large").nullable(),
        z.literal("catalogue-too-large").nullable(),
      ])
      .optional(),
    observedAt: z
      .tuple([z.iso.datetime().nullable(), z.iso.datetime().nullable()])
      .optional(),
    page,
    totalGroups: z.int().min(0).max(maxCopies),
    totalCopies: z.int().min(0).max(maxCopies),
    workCounts: z
      .strictObject({
        fileReported: z.int().min(0).max(maxCopies),
        allMatchingCopiesReportNoFile: z.int().min(0).max(maxCopies),
        insufficientEvidence: z.int().min(0).max(maxCopies),
      })
      .optional(),
    nextPage: page.nullable(),
    rows: z
      .array(
        z.strictObject({
          kind,
          identity: z
            .strictObject({
              service: z.literal(["tvdb", "tmdb"]),
              id: z.int().positive().max(2147483647),
            })
            .nullable(),
          copies: z
            .array(
              z.strictObject({
                sourceSlot,
                title: z.string().min(1).max(160),
                year: z.int().min(0).max(9999),
                files: fileState,
                monitored: z.boolean().nullable(),
                reportedResolution: resolution.nullable().optional(),
                reportedFileBytes: fileBytes.nullable().optional(),
              }),
            )
            .min(1)
            .max(maxCopies),
        }),
      )
      .max(pageSize),
  })
  .refine(
    ({ sources, sourceLimits }) =>
      sourceLimits === undefined ||
      sourceLimits.every(
        (limit, slot) => limit === null || sources[slot] === "unavailable",
      ),
  )
  .refine(
    ({ state, totalGroups, workCounts }) =>
      workCounts === undefined ||
      (state !== "unavailable" &&
        workCounts.fileReported +
          workCounts.allMatchingCopiesReportNoFile +
          workCounts.insufficientEvidence ===
          totalGroups),
  );

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

type Inspection = Awaited<
  ReturnType<ReturnType<typeof createPrivateArrDraftInspection>>
>;
type Observed = Extract<Inspection, { state: "available" }>;
type Selection = Omit<
  z.infer<typeof privateWorkCatalogueRequest>,
  "firstSource" | "secondSource"
>;

export function projectObservedWorkCatalogue(
  selection: Selection,
  first: Observed | null,
  second: Observed | null,
) {
  const sources = [first, second] as const;
  const entries = sources.flatMap((entry, index): PrivateWorkCopy[] => {
    if (entry === null) return [];
    const sourceSlot = index + 1;
    return entry.kind === "sonarr"
      ? entry.library.series.map((row) => {
          const count =
            "reportedEpisodeFiles" in row
              ? row.reportedEpisodeFiles
              : undefined;
          return {
            ...row,
            kind: entry.kind,
            sourceSlot,
            files:
              typeof count !== "number"
                ? "unknown"
                : count === 0
                  ? "none"
                  : "reported",
          };
        })
      : entry.library.movies.map((row) => {
          const value =
            (selection.includeResolution ||
              selection.resolution !== undefined) &&
            row.hasFile &&
            "reportedResolution" in row
              ? resolution.safeParse(row.reportedResolution).data
              : undefined;
          return {
            ...row,
            kind: entry.kind,
            sourceSlot,
            files: row.hasFile ? "reported" : "none",
            reportedResolution: value ?? null,
            reportedFileBytes:
              selection.includeFileSize &&
              row.hasFile &&
              "reportedFileBytes" in row
                ? (fileBytes.safeParse(row.reportedFileBytes).data ?? null)
                : null,
          };
        });
  });
  const title = selection.title ?? "";
  const query = parsePrivateCatalogueIdentity(title);
  const foldedTitle = fold(title);
  return {
    state:
      first && second
        ? "observed"
        : first || second
          ? "partial"
          : "unavailable",
    sources: [
      first ? "observed" : "unavailable",
      second ? "observed" : "unavailable",
    ],
    ...projectPrivateWorkCatalogue(
      entries,
      (copy) =>
        (query.type === "title"
          ? fold(copy.title).includes(foldedTitle)
          : query.type === "identity" &&
            copy.kind === query.kind &&
            copy.canonicalId === query.id) &&
        (selection.year === undefined || copy.year === selection.year) &&
        (selection.monitoring === undefined ||
          copy.monitored === (selection.monitoring === "monitored")) &&
        (selection.fileState === undefined ||
          copy.files === selection.fileState) &&
        (selection.resolution === undefined ||
          (copy.kind === "radarr" &&
            copy.files === "reported" &&
            copy.reportedResolution ===
              (selection.resolution === "unknown"
                ? null
                : selection.resolution))),
      selection.page,
      selection.includeResolution,
      selection.includeFileSize,
      selection.copies,
      selection.includeWorkCounts && (first !== null || second !== null),
    ),
  };
}

/** The caller provides only fresh observations of independently authorized
 * sources. Identify works before applying copy filters and paginate works,
 * not copies. An unresolved row never borrows the title of another copy. */
export function projectPrivateWorkCatalogue(
  entries: readonly PrivateWorkCopy[],
  matches: (copy: PrivateWorkCopy) => boolean,
  page: number,
  includeResolution = false,
  includeFileSize = false,
  copySelection?: z.infer<typeof copiesFilter>,
  includeWorkCounts = false,
) {
  const identities = indexPrivateWorkKeys(entries);
  const groups = new Map<string | PrivateWorkCopy, PrivateWorkCopy[]>();
  for (const copy of entries) {
    if (!matches(copy)) continue;
    const key = identities.get(copy) ?? copy;
    const existing = groups.get(key);
    if (existing === undefined) groups.set(key, [copy]);
    else existing.push(copy);
  }
  const matchingGroups = [...groups.values()].filter((copies) =>
    copySelection === undefined
      ? true
      : copySelection === "multiple"
        ? copies.length > 1
        : copies.some((copy) => copy.sourceSlot !== copies[0]!.sourceSlot),
  );
  const totalCopies = matchingGroups.reduce(
    (total, copies) => total + copies.length,
    0,
  );
  const workCounts = {
    fileReported: 0,
    allMatchingCopiesReportNoFile: 0,
    insufficientEvidence: 0,
  };
  if (includeWorkCounts) {
    for (const copies of matchingGroups) {
      if (copies.some(({ files }) => files === "reported"))
        workCounts.fileReported++;
      else if (copies.every(({ files }) => files === "none"))
        workCounts.allMatchingCopiesReportNoFile++;
      else workCounts.insufficientEvidence++;
    }
  }
  const offset = (page - 1) * pageSize;
  const sortKey = (copy: PrivateWorkCopy) =>
    [fold(copy.title), copy.kind, copy.files, copy.title] as const;
  const sorted = matchingGroups
    .map((copies) => copies.toSorted((a, b) => a.sourceSlot - b.sourceSlot))
    .sort(([a], [b]) => {
      const first = a!;
      const second = b!;
      const [aTitle, aKind, aFiles, aExact] = sortKey(first);
      const [bTitle, bKind, bFiles, bExact] = sortKey(second);
      return (
        compareText(aTitle, bTitle) ||
        first.year - second.year ||
        compareText(aKind, bKind) ||
        (first.canonicalId ?? 0) - (second.canonicalId ?? 0) ||
        first.sourceSlot - second.sourceSlot ||
        compareText(aFiles, bFiles) ||
        compareText(aExact, bExact) ||
        Number(first.monitored) - Number(second.monitored)
      );
    });
  const rows = sorted.slice(offset, offset + pageSize).map((copies) => {
    const first = copies[0]!;
    const identified = identities.has(first);
    return {
      kind: first.kind,
      identity:
        identified && first.canonicalId != null
          ? {
              service: first.kind === "sonarr" ? "tvdb" : "tmdb",
              id: first.canonicalId,
            }
          : null,
      copies: copies.map(
        ({
          sourceSlot,
          title,
          year,
          files,
          monitored,
          kind,
          reportedResolution,
          reportedFileBytes,
        }) => ({
          sourceSlot,
          title,
          year,
          files,
          monitored,
          ...(includeResolution && kind === "radarr" && files === "reported"
            ? { reportedResolution: reportedResolution ?? null }
            : {}),
          ...(includeFileSize && kind === "radarr" && files === "reported"
            ? { reportedFileBytes: reportedFileBytes ?? null }
            : {}),
        }),
      ),
    };
  });
  return {
    page,
    totalGroups: matchingGroups.length,
    totalCopies,
    ...(includeWorkCounts ? { workCounts } : {}),
    nextPage: offset + pageSize < matchingGroups.length ? page + 1 : null,
    rows,
  };
}
