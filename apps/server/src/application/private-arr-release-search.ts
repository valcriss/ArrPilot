import {
  productionNativeReleaseGroupBinding,
  productionNativeReleaseGroupContext,
  productionNativeReleaseGroupReviewStamp,
  type ProductionNativeReleaseGroupAuthority,
} from "@arrpilot/database";
import {
  completeEmptyNativeDuplicateEvidence,
  withTransientNativeReleaseGrab,
  type NativeReleaseGrabIdentity,
  nativeReleaseGrabPayload,
} from "./private-release-grab-material.js";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  nativeReleaseCollisionRegistry,
  type NativeReleaseCollisionRegistry,
} from "./private-release-cache-collision.js";
import { z } from "zod";
import {
  duplicateEvidence,
  releaseDuplicateKeys,
  type DuplicateKeys,
  type DuplicateEvidence,
} from "./private-arr-release-duplicate.js";
import {
  privateCurrentFile,
  type PrivateCurrentFile,
} from "./private-arr-current-file.js";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
  isolatedReleaseRow,
  projectIsolatedArrReleases,
  type IsolatedReleaseLookup,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";

const id = z.int().positive().max(2_147_483_647);
const position = z.int().min(0).max(2_147_483_647);
const count = z.int().min(0).max(120);
export const privateReleaseSearchTimeoutMs = 90_000;
export const maxPrivateReleaseBytes = 1024 * 1024;
export const privateReleaseFilter = z.enum([
  "compatible",
  "all",
  "rejected",
  "pack",
]);
const rankPair = z
  .tuple([count.min(1), count.min(1)])
  .refine(([a, b]) => a !== b);
const releaseSearchFields = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  target: isolatedReleaseLookup,
  page: z.int().min(1).max(120).default(1),
  pageSize: z.int().min(1).max(30).default(10),
  filter: privateReleaseFilter.default("compatible"),
  sessionId: z.uuidv4().optional(),
  compareRanks: rankPair.optional(),
  compareFileRank: count.min(1).optional(),
  prepareRank: count.min(1).optional(),
  confirmPreparationRef: z.uuidv4().optional(),
});
export const privateReleaseSearchInput = releaseSearchFields.refine(
  (value) =>
    [
      value.compareRanks,
      value.compareFileRank,
      value.prepareRank,
      value.confirmPreparationRef,
    ].filter((v) => v !== undefined).length <= 1 &&
    (value.sessionId !== undefined ||
      (value.page === 1 &&
        value.compareRanks === undefined &&
        value.compareFileRank === undefined &&
        value.prepareRank === undefined &&
        value.confirmPreparationRef === undefined)),
);
// Production release-search consent permits only a new explicit observation,
// cached pagination/comparison and a separately requested file comparison.
// No preparation, confirmation, grab, receipt or command is in this schema.
export const productionReleaseSearchInput = releaseSearchFields
  .omit({ prepareRank: true, confirmPreparationRef: true })
  .refine(
    (value) =>
      !(
        value.compareRanks !== undefined && value.compareFileRank !== undefined
      ) &&
      (value.sessionId !== undefined ||
        (value.page === 1 &&
          value.compareRanks === undefined &&
          value.compareFileRank === undefined)),
  );
export type PrivateReleaseSearchInput = z.infer<
  typeof privateReleaseSearchInput
>;
const safeText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !Array.from(value).some((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 || "<>/\\".includes(ch);
        }) && !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(value),
    );
const resolution = z.literal([480, 576, 720, 1080, 2160]);
// Exact, static messages from the pinned Arr decision specifications. Dynamic
// reasons can include paths, names and credentials; only count those.
const knownRejection = z.enum([
  "Has same torrent hash as a grabbed and imported release",
  "Has same release name as a grabbed and imported release",
  "Release is blocklisted",
  "Full season release rejected. All episodes haven't aired yet.",
  "Multi-season releases are not supported",
  "Sample",
  "Usenet is not enabled for this series",
  "Torrent is not enabled for this series",
  "Usenet is not enabled for this movie",
  "Torrent is not enabled for this movie",
  "Existing file and the Quality profile does not allow upgrades",
  "Raw Bluray/DVD release",
  "Raw DVD release",
  "Raw Bluray release",
]);
const metadata = z.object({
  title: safeText(300).nullable().catch(null),
  indexer: safeText(120).nullable().catch(null),
  protocol: z.enum(["torrent", "usenet"]).nullable().catch(null),
  age: z.int().nonnegative().max(2_147_483_647).nullable().catch(null),
  publishDate: z.iso.datetime({ offset: true }).nullable().catch(null),
  releaseGroup: safeText(120).nullable().catch(null),
  languages: z
    .array(
      z.object({
        id: z.int().nonnegative().max(2_147_483_647),
        name: safeText(80),
      }),
    )
    .max(32)
    .nullable()
    .catch(null),
  quality: z
    .object({
      quality: z.object({
        name: safeText(120).nullable().catch(null),
        resolution: resolution.nullable().catch(null),
        source: safeText(80).nullable().catch(null),
      }),
    })
    .nullable()
    .catch(null),
  customFormats: z
    .array(z.object({ name: safeText(120) }))
    .max(32)
    .nullable()
    .catch(null),
  mappedEpisodeNumbers: z.array(id).max(120).nullable().catch(null),
  fullSeason: z.boolean().nullable().catch(null),
  rejections: z.array(z.unknown()).max(32).nullable().catch(null),
});
const row = isolatedReleaseRow
  .extend({
    title: safeText(300).nullable(),
    indexer: safeText(120).nullable(),
    protocol: z.enum(["torrent", "usenet"]).nullable(),
    ageDays: z.int().nonnegative().max(2_147_483_647).nullable(),
    qualityName: safeText(120).nullable(),
    qualitySource: safeText(80).nullable().optional(),
    publishedAt: z.iso.datetime().nullable().optional(),
    releaseGroup: safeText(120).nullable().optional(),
    languageNames: z.array(safeText(80)).max(32).nullable().optional(),
    knownRejections: z.array(knownRejection).max(32).nullable().optional(),
    reportedResolution: resolution.nullable(),
    customFormatNames: z.array(safeText(120)).max(32).nullable(),
    mappedEpisodeNumbers: z.array(id).max(120).nullable(),
    fullSeason: z.boolean().nullable(),
  })
  .refine(
    (value) =>
      value.knownRejections == null ||
      (value.rejectionCount !== null &&
        value.knownRejections.length <= value.rejectionCount),
  );
type Row = z.infer<typeof row>;
const signed = z.int().nullable();
const comparison = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable"), ranks: rankPair }),
  z.strictObject({
    status: z.literal("observed"),
    ranks: rankPair,
    first: row,
    second: row,
    difference: z.strictObject({
      sizeBytes: signed,
      customFormatScore: signed,
      resolution: signed,
    }),
  }),
]);
type Comparison = z.infer<typeof comparison>;
function difference(first: Row, second: Row) {
  function delta(a: number | null, b: number | null) {
    return a === null || b === null || !Number.isSafeInteger(b - a)
      ? null
      : b - a;
  }
  return {
    sizeBytes: delta(first.sizeBytes, second.sizeBytes),
    customFormatScore: delta(first.customFormatScore, second.customFormatScore),
    resolution: delta(first.reportedResolution, second.reportedResolution),
  };
}
function compare(rows: Row[], ranks: z.infer<typeof rankPair>): Comparison {
  const first = rows.find((r) => r.rank === ranks[0]),
    second = rows.find((r) => r.rank === ranks[1]);
  return first && second
    ? {
        status: "observed",
        ranks,
        first,
        second,
        difference: difference(first, second),
      }
    : { status: "unavailable", ranks };
}
function rowMatchesTarget(r: Row, target: IsolatedReleaseTarget) {
  return target.kind === "film"
    ? r.scope === "film" &&
        r.mappedEpisodeNumbers === null &&
        r.fullSeason === null
    : r.scope !== "film" &&
        r.mappedEpisodeNumbers?.includes(target.episodeNumber) === true &&
        new Set(r.mappedEpisodeNumbers).size ===
          r.mappedEpisodeNumbers.length &&
        r.fullSeason !== null &&
        r.scope ===
          (r.fullSeason || r.mappedEpisodeNumbers.length > 1
            ? "pack"
            : "episode");
}
function coherentComparison(
  value: Comparison | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (value === undefined || value.status === "unavailable") return true;
  if (
    value.first.rank !== value.ranks[0] ||
    value.second.rank !== value.ranks[1] ||
    value.first.rank > processed ||
    value.second.rank > processed ||
    !rowMatchesTarget(value.first, target) ||
    !rowMatchesTarget(value.second, target)
  )
    return false;
  const expected = difference(value.first, value.second);
  return (
    Object.keys(expected).every(
      (key) =>
        expected[key as keyof typeof expected] ===
        value.difference[key as keyof typeof expected],
    ) &&
    [value.first, value.second].every((r) => {
      const shown = visible.find((v) => v.rank === r.rank);
      return shown === undefined || JSON.stringify(shown) === JSON.stringify(r);
    })
  );
}

const fileDifference = z.strictObject({
  sizeBytes: signed,
  customFormatScore: signed,
  resolution: signed,
  languagesOnlyInCandidate: z.array(safeText(80)).max(32).nullable(),
  languagesOnlyInFile: z.array(safeText(80)).max(32).nullable(),
});
const fileComparison = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("rank-unavailable"), rank: count.min(1) }),
  z.strictObject({
    status: z.enum([
      "pack",
      "shared-file",
      "no-file",
      "ambiguous",
      "changed",
      "unavailable",
    ]),
    rank: count.min(1),
    candidate: row,
  }),
  z.strictObject({
    status: z.literal("observed"),
    rank: count.min(1),
    candidate: row,
    file: privateCurrentFile,
    observedAt: z.iso.datetime(),
    difference: fileDifference,
  }),
]);
export type PrivateFileComparison = z.infer<typeof fileComparison>;
// The receipt is observation evidence only. A second, independent command
// path must establish write permission and duplicate/confirmation checks.
const preparation = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.enum([
      "rank-unavailable",
      "ineligible",
      "identity-unverified",
      "ambiguous",
      "missing",
      "changed",
      "rejected",
      "unavailable",
    ]),
    rank: count.min(1),
  }),
  z.strictObject({
    status: z.literal("revalidated"),
    rank: count.min(1),
    candidate: row,
    currentRank: count.min(1),
    observedAt: z.iso.datetime(),
    preparationRef: z.uuidv4(),
    expiresAt: z.iso.datetime(),
    duplicateCheck: z.literal("not-proven"),
    execution: z.literal("not-authorized"),
  }),
]);
export type PrivateReleasePreparation = z.infer<typeof preparation>;
const confirmation = z
  .strictObject({
    status: z.enum(["selection-recorded", "blocked-matching-evidence"]),
    preparationRef: z.uuidv4(),
    receiptId: z.uuidv4(),
    rank: count.min(1),
    currentRank: count.min(1),
    candidate: row,
    preparedAt: z.iso.datetime(),
    confirmedAt: z.iso.datetime(),
    duplicateEvidence,
    decision: z.literal("earlier-observation"),
    execution: z.literal("not-authorized"),
    command: z.literal("not-sent"),
  })
  .refine(
    (value) =>
      value.status ===
        (value.duplicateEvidence.result === "matching-evidence"
          ? "blocked-matching-evidence"
          : "selection-recorded") &&
      Date.parse(value.confirmedAt) >= Date.parse(value.preparedAt) &&
      [value.duplicateEvidence.queue, value.duplicateEvidence.history].every(
        (p) =>
          p.state === "unavailable" ||
          (Date.parse(p.observedAt) >= Date.parse(value.preparedAt) &&
            Date.parse(p.observedAt) <= Date.parse(value.confirmedAt)),
      ),
  );
export type PrivateReleaseConfirmation = z.infer<typeof confirmation>;

// The pinned release resources expose Guid and IndexerId; Sonarr additionally
// exposes the exact mapped episode IDs and coordinates in MappedEpisodeInfo.
// Never store a GUID (it can itself contain a URL or credentials) in a
// projected observation or viewing session. A private per-process HMAC
// compares rows within that session. A submitted grab would need its own
// fresh read and a one-use transient callback after separate authorization.
const identitySecret = randomBytes(32);
const nativeIdentity = z.object({
  guid: z.string().min(1).max(8192),
  indexerId: id,
});
const exactEpisodeMapping = z.object({
  mappedEpisodeInfo: z
    .array(
      z.object({
        id,
        seasonNumber: position,
        episodeNumber: id,
      }),
    )
    .length(1),
});
type Identities = {
  keys: Map<number, string>;
  cachePairs: Map<number, string>;
  exact: Set<number>;
  duplicateKeys: Map<number, DuplicateKeys>;
  complete: boolean;
};
const observationIdentities = new WeakMap<
  PrivateReleaseObservation,
  Identities
>();
function collectIdentities(
  target: IsolatedReleaseTarget,
  raw: unknown[],
  observation: PrivateReleaseObservation,
) {
  const keys = new Map<number, string>(),
    cachePairs = new Map<number, string>(),
    exact = new Set<number>(),
    duplicateKeys = new Map<number, DuplicateKeys>();
  for (const [i, value] of raw.slice(0, 120).entries()) {
    const parsed = nativeIdentity.safeParse(value);
    if (!parsed.success || !parsed.data.guid.trim()) continue;
    keys.set(
      i + 1,
      createHmac("sha256", identitySecret)
        .update(
          JSON.stringify([
            "arrpilot-release-identity-v1",
            target,
            parsed.data.indexerId,
            parsed.data.guid,
          ]),
        )
        .digest("hex"),
    );
    cachePairs.set(
      i + 1,
      createHmac("sha256", identitySecret)
        .update(
          JSON.stringify([
            "arrpilot-release-cache-pair-v1",
            parsed.data.indexerId,
            parsed.data.guid,
          ]),
        )
        .digest("hex"),
    );
    duplicateKeys.set(i + 1, releaseDuplicateKeys(target, value));
    const projected = observation.rows.find((r) => r.rank === i + 1);
    if (!projected || projected.scope === "pack") continue;
    if (target.kind === "film") exact.add(i + 1);
    else {
      const mapping = exactEpisodeMapping.safeParse(value);
      const mapped = mapping.success
        ? mapping.data.mappedEpisodeInfo[0]
        : undefined;
      if (
        mapped?.id === target.episodeId &&
        mapped.seasonNumber === target.seasonNumber &&
        mapped.episodeNumber === target.episodeNumber
      )
        exact.add(i + 1);
    }
  }
  observationIdentities.set(observation, {
    keys,
    cachePairs,
    exact,
    duplicateKeys,
    complete: !observation.truncated && keys.size === raw.length,
  });
}
function selectionEligible(candidate: Row) {
  return (
    candidate.scope !== "pack" &&
    candidate.decision === "approved" &&
    candidate.rejectionCount === 0
  );
}
function identityFor(observation: PrivateReleaseObservation, rank: number) {
  const ids = observationIdentities.get(observation);
  const key = ids?.keys.get(rank);
  if (!ids?.complete || !key || !ids.exact.has(rank))
    return { status: "identity-unverified" } as const;
  if ([...ids.keys.values()].filter((v) => v === key).length !== 1)
    return { status: "ambiguous" } as const;
  return { status: "ready", key } as const;
}
function stableEvidence(r: Row) {
  // Native age changes over time; rank can legitimately change after a fresh
  // search. All other projected evidence is compared, not just the title.
  return JSON.stringify({ ...r, rank: 0, ageDays: null });
}

export type PrivateReleaseRow = Row;
export const privateReleaseReviewRow = row;
export function compareCurrentFile(
  candidate: Row,
  file: PrivateCurrentFile,
  observedAt: string,
): PrivateFileComparison {
  const values = difference(
    {
      ...candidate,
      sizeBytes: file.sizeBytes,
      customFormatScore: file.customFormatScore,
      reportedResolution: file.reportedResolution,
    },
    candidate,
  );
  const a = candidate.languageNames ?? null,
    b = file.languageNames;
  return {
    status: "observed",
    rank: candidate.rank,
    candidate,
    file,
    observedAt,
    difference: {
      ...values,
      languagesOnlyInCandidate:
        a === null || b === null ? null : a.filter((name) => !b.includes(name)),
      languagesOnlyInFile:
        a === null || b === null ? null : b.filter((name) => !a.includes(name)),
    },
  };
}
function coherentFileComparison(
  c: PrivateFileComparison | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (c === undefined || c.status === "rank-unavailable") return true;
  if (
    c.rank !== c.candidate.rank ||
    c.rank > processed ||
    !rowMatchesTarget(c.candidate, target)
  )
    return false;
  const shown = visible.find((row) => row.rank === c.rank);
  if (shown && JSON.stringify(shown) !== JSON.stringify(c.candidate))
    return false;
  if (c.status === "pack") return c.candidate.scope === "pack";
  if (c.candidate.scope === "pack") return false;
  if (c.status === "shared-file" && target.kind !== "episode") return false;
  if (c.status !== "observed") return true;
  const expected = compareCurrentFile(c.candidate, c.file, c.observedAt);
  return (
    expected.status === "observed" &&
    JSON.stringify(expected.difference) === JSON.stringify(c.difference)
  );
}

export const privateReleaseObservation = z.strictObject({
  status: z.enum(["empty", "observed", "partial"]),
  rows: z.array(row).max(120),
  omitted: count,
  truncated: z.boolean(),
  nativeRows: z.int().min(0).max(1_048_576),
});
export type PrivateReleaseObservation = z.infer<
  typeof privateReleaseObservation
>;
function accepts(row: Row, filter: z.infer<typeof privateReleaseFilter>) {
  switch (filter) {
    case "all":
      return true;
    case "compatible":
      return row.scope !== "pack" && row.decision === "approved";
    case "rejected":
      return row.decision === "rejected" || row.decision === "temporary";
    case "pack":
      return row.scope === "pack";
  }
}
/** Whole bounded observation (not a page), normalized known reasons only.
 * Counts of affected candidates may overlap; repeated strings count once per
 * candidate, and hidden reasons remain counts, never arbitrary native text. */
export const privateReleaseRejectionSummary = z
  .strictObject({
    basis: z.literal("bounded-observation-not-indexer-health"),
    rejectedCandidates: count,
    temporaryCandidates: count,
    reasonCountUnknownCandidates: count,
    noReasonReportedCandidates: count,
    unexposedReasonEntries: z.int().min(0).max(3840),
    known: z
      .array(
        z.strictObject({ reason: knownRejection, candidates: count.min(1) }),
      )
      .max(knownRejection.options.length),
  })
  .refine((v) => {
    const total = v.rejectedCandidates + v.temporaryCandidates;
    return (
      total <= 120 &&
      v.reasonCountUnknownCandidates + v.noReasonReportedCandidates <= total &&
      v.unexposedReasonEntries <=
        32 *
          (total -
            v.reasonCountUnknownCandidates -
            v.noReasonReportedCandidates) &&
      new Set(v.known.map((k) => k.reason)).size === v.known.length &&
      v.known.every(
        (k) =>
          k.candidates <=
          total - v.reasonCountUnknownCandidates - v.noReasonReportedCandidates,
      )
    );
  });
type ReleaseRejectionSummary = z.infer<typeof privateReleaseRejectionSummary>;
function summarizeReleaseRejections(
  rows: readonly Row[],
): ReleaseRejectionSummary {
  const blocked = rows.filter(
    (r) => r.decision === "rejected" || r.decision === "temporary",
  );
  let unknown = 0,
    empty = 0,
    hidden = 0;
  const counts = new Map<z.infer<typeof knownRejection>, number>();
  for (const candidate of blocked) {
    if (candidate.rejectionCount === null) {
      unknown++;
      continue;
    }
    if (candidate.rejectionCount === 0) {
      empty++;
      continue;
    }
    const reasons = candidate.knownRejections ?? [];
    hidden += candidate.rejectionCount - reasons.length;
    for (const reason of new Set(reasons))
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return {
    basis: "bounded-observation-not-indexer-health",
    rejectedCandidates: blocked.filter((r) => r.decision === "rejected").length,
    temporaryCandidates: blocked.filter((r) => r.decision === "temporary")
      .length,
    reasonCountUnknownCandidates: unknown,
    noReasonReportedCandidates: empty,
    unexposedReasonEntries: hidden,
    known: knownRejection.options
      .filter((reason) => counts.has(reason))
      .map((reason) => ({ reason, candidates: counts.get(reason)! })),
  };
}

function summaryCoversPage(
  summary: ReleaseRejectionSummary,
  rows: readonly Row[],
  total: number,
) {
  const subset = summarizeReleaseRejections(rows);
  return (
    summary.rejectedCandidates >= subset.rejectedCandidates &&
    summary.temporaryCandidates >= subset.temporaryCandidates &&
    summary.reasonCountUnknownCandidates >=
      subset.reasonCountUnknownCandidates &&
    summary.noReasonReportedCandidates >= subset.noReasonReportedCandidates &&
    summary.unexposedReasonEntries >= subset.unexposedReasonEntries &&
    subset.known.every((r) =>
      summary.known.some(
        (s) => s.reason === r.reason && s.candidates >= r.candidates,
      ),
    ) &&
    (total !== rows.length ||
      JSON.stringify(summary) === JSON.stringify(subset))
  );
}
export const privateReleaseRejectionsInput = z.strictObject({
  source: privateReleaseSearchInput.shape.source,
  target: isolatedReleaseLookup,
  sessionId: z.uuidv4(),
});
export const privateReleaseRejectionsOutput = z.strictObject({
  source: privateReleaseSearchInput.shape.source,
  target: isolatedReleaseTarget,
  sessionId: z.uuidv4(),
  observedAt: z.iso.datetime(),
  status: z.enum(["empty", "observed", "partial"]),
  omitted: count,
  truncated: z.boolean(),
  nativeRows: z.int().min(0).max(1_048_576),
  observedRows: count,
  compatible: count,
  summary: privateReleaseRejectionSummary,
  feedHealth: z.literal("unverified"),
  limitations: z.tuple([
    z.literal("known-static-reasons-only"),
    z.literal("no-universal-absence-or-causal-proof"),
    z.literal("no-new-search-or-write"),
  ]),
});
export function releaseRejectionsQuery(
  input: z.infer<typeof privateReleaseRejectionsInput>,
): PrivateReleaseSearchInput {
  return { ...input, filter: "rejected", page: 1, pageSize: 1 };
}
export function projectReleaseRejections(input: unknown, evidence: unknown) {
  const q = privateReleaseRejectionsInput.safeParse(input),
    p = privateReleasePageOutput.safeParse(evidence);
  if (
    !q.success ||
    !p.success ||
    !matchesPrivateReleasePage(p.data, releaseRejectionsQuery(q.data)) ||
    p.data.status === "unavailable" ||
    p.data.status === "busy" ||
    !p.data.rejectionSummary
  )
    return null;
  const {
    source,
    target,
    sessionId,
    observedAt,
    status,
    omitted,
    truncated,
    nativeRows,
    observedRows,
    compatible,
    feedHealth,
    rejectionSummary,
  } = p.data;
  const out = privateReleaseRejectionsOutput.safeParse({
    source,
    target,
    sessionId,
    observedAt,
    status,
    omitted,
    truncated,
    nativeRows,
    observedRows,
    compatible,
    feedHealth,
    summary: rejectionSummary,
    limitations: [
      "known-static-reasons-only",
      "no-universal-absence-or-causal-proof",
      "no-new-search-or-write",
    ],
  });
  return out.success ? out.data : null;
}
const unavailable = { status: "unavailable" } as const;
export const privateReleasePageOutput = z
  .discriminatedUnion("status", [
    z.strictObject({ status: z.literal("unavailable") }),
    z.strictObject({ status: z.literal("busy") }),
    z.strictObject({
      status: z.enum(["empty", "observed", "partial"]),
      source: privateReleaseSearchInput.shape.source,
      target: isolatedReleaseTarget,
      sessionId: z.uuidv4(),
      observedAt: z.iso.datetime(),
      feedHealth: z.literal("unverified"),
      filter: privateReleaseFilter,
      page: z.int().min(1).max(120),
      pageSize: z.int().min(1).max(30),
      nextPage: z.int().min(2).max(120).nullable(),
      total: count,
      compatible: count,
      rejected: count,
      packs: count,
      observedRows: count,
      omitted: count,
      truncated: z.boolean(),
      nativeRows: z.int().min(0).max(1_048_576),
      rows: z.array(row).max(30),
      rejectionSummary: privateReleaseRejectionSummary.optional(),
      comparison: comparison.optional(),
      fileComparison: fileComparison.optional(),
      preparation: preparation.optional(),
      confirmation: confirmation.optional(),
    }),
  ])
  .refine((value) => {
    if (value.status === "busy" || value.status === "unavailable") return true;
    const {
      rows,
      target,
      page,
      pageSize,
      total,
      observedRows,
      omitted,
      nativeRows,
      truncated,
      compatible,
      packs,
      rejected,
      filter,
    } = value;
    const processed = Math.min(nativeRows, 120);
    return (
      truncated === nativeRows > 120 &&
      observedRows + omitted === processed &&
      compatible <= observedRows &&
      rejected <= observedRows &&
      packs <= observedRows &&
      compatible + rejected <= observedRows &&
      compatible + packs <= observedRows &&
      value.status ===
        (nativeRows === 0
          ? "empty"
          : truncated || omitted > 0
            ? "partial"
            : "observed") &&
      value.total ===
        (filter === "all"
          ? observedRows
          : filter === "compatible"
            ? compatible
            : filter === "rejected"
              ? rejected
              : packs) &&
      rows.length ===
        Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)) &&
      value.nextPage === (page * pageSize < total ? page + 1 : null) &&
      rows.every(
        (r, i) =>
          accepts(r, filter) &&
          r.rank <= processed &&
          (i === 0 || rows[i - 1]!.rank < r.rank) &&
          rowMatchesTarget(r, target),
      ) &&
      (value.rejectionSummary === undefined ||
        (filter === "rejected" &&
          value.rejectionSummary.rejectedCandidates +
            value.rejectionSummary.temporaryCandidates ===
            rejected &&
          summaryCoversPage(value.rejectionSummary, rows, total))) &&
      coherentComparison(value.comparison, target, processed, rows) &&
      coherentFileComparison(value.fileComparison, target, processed, rows) &&
      [
        value.comparison,
        value.fileComparison,
        value.preparation,
        value.confirmation,
      ].filter((v) => v !== undefined).length <= 1 &&
      coherentPreparation(value.preparation, target, processed, rows) &&
      coherentConfirmation(value.confirmation, target, processed, rows) &&
      (!value.confirmation ||
        Date.parse(value.confirmation.preparedAt) >=
          Date.parse(value.observedAt)) &&
      (value.preparation?.status !== "revalidated" ||
        (Date.parse(value.preparation.observedAt) >=
          Date.parse(value.observedAt) &&
          Date.parse(value.preparation.expiresAt) -
            Date.parse(value.observedAt) <=
            15 * 60_000 + 100))
    );
  });
function coherentPreparation(
  p: PrivateReleasePreparation | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (!p || p.status !== "revalidated") return true;
  const shown = visible.find((r) => r.rank === p.rank);
  return (
    p.candidate.rank === p.rank &&
    p.rank <= processed &&
    rowMatchesTarget(p.candidate, target) &&
    selectionEligible(p.candidate) &&
    Date.parse(p.expiresAt) > Date.parse(p.observedAt) &&
    Date.parse(p.expiresAt) - Date.parse(p.observedAt) <= 300100 &&
    (!shown || JSON.stringify(shown) === JSON.stringify(p.candidate))
  );
}
function coherentConfirmation(
  c: PrivateReleaseConfirmation | undefined,
  target: IsolatedReleaseTarget,
  processed: number,
  visible: Row[],
) {
  if (!c) return true;
  const shown = visible.find((r) => r.rank === c.rank);
  return (
    c.rank === c.candidate.rank &&
    c.rank <= processed &&
    rowMatchesTarget(c.candidate, target) &&
    selectionEligible(c.candidate) &&
    c.duplicateEvidence.nativeFilter ===
      (target.kind === "film" ? "movie" : "series") &&
    (!shown || JSON.stringify(shown) === JSON.stringify(c.candidate))
  );
}
export type PrivateReleasePageOutput = z.infer<typeof privateReleasePageOutput>;

/** Resolve exact observed coordinates before issuing the interactive GET. No
 * string lookup, inferred media, or arbitrary path. */
export function resolvePrivateReleaseTarget(
  kind: "Sonarr" | "Radarr",
  lookup: IsolatedReleaseLookup,
  raw: unknown,
): IsolatedReleaseTarget | null {
  if (kind === "Radarr" && lookup.kind === "film") {
    const parsed = z.object({ id, tmdbId: id }).safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.id !== lookup.movieId ||
      (lookup.tmdbId !== undefined && lookup.tmdbId !== parsed.data.tmdbId)
    )
      return null;
    return {
      kind: "film",
      movieId: parsed.data.id,
      tmdbId: parsed.data.tmdbId,
    };
  }
  if (
    kind !== "Sonarr" ||
    lookup.kind !== "episode" ||
    !Array.isArray(raw) ||
    raw.length > 1500
  )
    return null;
  const parsed = z
    .array(
      z.object({
        id,
        seriesId: id,
        seasonNumber: position,
        episodeNumber: position,
      }),
    )
    .safeParse(raw);
  if (!parsed.success) return null;
  const ids = new Set<number>(),
    positions = new Set<string>();
  let found: IsolatedReleaseTarget | null = null;
  for (const entry of parsed.data) {
    const key = entry.seasonNumber + ":" + entry.episodeNumber;
    if (
      entry.seriesId !== lookup.seriesId ||
      ids.has(entry.id) ||
      positions.has(key)
    )
      return null;
    ids.add(entry.id);
    positions.add(key);
    if (
      entry.seasonNumber === lookup.seasonNumber &&
      entry.episodeNumber === lookup.episodeNumber
    ) {
      if (lookup.episodeId !== undefined && lookup.episodeId !== entry.id)
        return null;
      found = {
        kind: "episode",
        episodeId: entry.id,
        seriesId: entry.seriesId,
        seasonNumber: entry.seasonNumber,
        episodeNumber: entry.episodeNumber,
      };
    }
  }
  return found;
}

/** Keep native row order and decisions; labels are allowlisted text only.
 * No URLs, GUIDs, raw reasons, credentials, or selection/grab capabilities. */
export function projectPrivateReleaseObservation(
  target: IsolatedReleaseTarget,
  raw: unknown,
): PrivateReleaseObservation | null {
  if (!Array.isArray(raw) || raw.length > 1_048_576) return null;
  const bounded = raw.slice(0, 120),
    projected = projectIsolatedArrReleases(target, bounded);
  if (!projected) return null;
  const rows: Row[] = [];
  let omitted = projected.omitted;
  for (const entry of projected.rows) {
    const data = metadata.safeParse(bounded[entry.rank - 1]);
    if (!data.success) {
      omitted++;
      continue;
    }
    const m = data.data;
    if (
      target.kind === "episode" &&
      (!m.mappedEpisodeNumbers ||
        new Set(m.mappedEpisodeNumbers).size !==
          m.mappedEpisodeNumbers.length ||
        !m.mappedEpisodeNumbers.includes(target.episodeNumber) ||
        m.fullSeason === null)
    ) {
      omitted++;
      continue;
    }
    rows.push({
      ...entry,
      title: m.title,
      indexer: m.indexer,
      protocol: m.protocol,
      ageDays: m.age,
      qualityName: m.quality?.quality.name ?? null,
      qualitySource: m.quality?.quality.source ?? null,
      publishedAt:
        m.publishDate &&
        Number.isFinite(Date.parse(m.publishDate)) &&
        new Date(m.publishDate).getUTCFullYear() >= 1970
          ? new Date(m.publishDate).toISOString()
          : null,
      releaseGroup: m.releaseGroup,
      knownRejections:
        m.rejections === null
          ? null
          : m.rejections.flatMap((reason) => {
              const parsed = knownRejection.safeParse(reason);
              return parsed.success ? [parsed.data] : [];
            }),
      languageNames:
        m.languages === null
          ? null
          : [...new Set(m.languages.map((lang) => lang.name))],
      reportedResolution: m.quality?.quality.resolution ?? null,
      customFormatNames: m.customFormats?.map((f) => f.name) ?? null,
      mappedEpisodeNumbers:
        target.kind === "episode" ? m.mappedEpisodeNumbers : null,
      fullSeason: target.kind === "episode" ? m.fullSeason : null,
    });
  }
  const truncated = raw.length > 120;
  const observation: PrivateReleaseObservation = {
    status:
      raw.length === 0
        ? "empty"
        : truncated || omitted > 0
          ? "partial"
          : "observed",
    rows,
    omitted,
    truncated,
    nativeRows: raw.length,
  };
  collectIdentities(target, raw, observation);
  return observation;
}
export function matchesReleaseLookup(
  target: IsolatedReleaseTarget,
  lookup: IsolatedReleaseLookup,
) {
  return target.kind === "film"
    ? lookup.kind === "film" &&
        target.movieId === lookup.movieId &&
        (lookup.tmdbId === undefined || target.tmdbId === lookup.tmdbId)
    : lookup.kind === "episode" &&
        target.seriesId === lookup.seriesId &&
        target.seasonNumber === lookup.seasonNumber &&
        target.episodeNumber === lookup.episodeNumber &&
        (lookup.episodeId === undefined ||
          target.episodeId === lookup.episodeId);
}
export function matchesPrivateReleasePage(
  value: PrivateReleasePageOutput,
  input: PrivateReleaseSearchInput,
) {
  return (
    value.status === "unavailable" ||
    value.status === "busy" ||
    (value.source === input.source &&
      matchesReleaseLookup(value.target, input.target) &&
      value.page === input.page &&
      value.pageSize === input.pageSize &&
      value.filter === input.filter &&
      (input.compareRanks === undefined
        ? value.comparison === undefined
        : value.comparison?.ranks[0] === input.compareRanks[0] &&
          value.comparison.ranks[1] === input.compareRanks[1]) &&
      (input.compareFileRank === undefined
        ? value.fileComparison === undefined
        : value.fileComparison?.rank === input.compareFileRank) &&
      (input.prepareRank === undefined
        ? value.preparation === undefined
        : value.preparation?.rank === input.prepareRank) &&
      (input.confirmPreparationRef === undefined
        ? value.confirmation === undefined
        : value.confirmation?.preparationRef === input.confirmPreparationRef) &&
      (input.sessionId === undefined || value.sessionId === input.sessionId))
  );
}
type Entry = {
  actor: string;
  scope: string;
  source: string;
  revision: string;
  target: IsolatedReleaseTarget;
  observedAt: string;
  expires: number;
  observation: PrivateReleaseObservation;
  preparations: Map<number, Prepared>;
};
type Prepared = {
  ref: string;
  rank: number;
  currentRank: number;
  candidate: Row;
  identity: string;
  duplicateKeys: DuplicateKeys;
  observedAt: string;
  expires: number;
  expiresAt: string;
  running: boolean;
  receipt?: PrivateReleaseConfirmation;
  grabOperationId?: string;
};
const activeActors = new Map<string, number>(),
  activeSources = new Map<string, number>();
const activeGrabSources = new Map<
  string,
  Readonly<{ actor: string; source: string }>
>();
/** Serializes the final fresh release search, duplicate check and admitted POST
 * against other ArrPilot interactive searches for the same source. External
 * clients are not under this lock; the native cache remains authoritative.
 * Only caller-held exact lease identity is accepted by dormant staging. */
export function acquirePrivateReleaseGrab(actor: string, source: string) {
  const a = activeActors.get(actor) ?? 0;
  if (
    a >= 2 ||
    activeGrabSources.has(source) ||
    (activeSources.get(source) ?? 0) > 0
  )
    return null;
  const lease = Object.freeze({ actor, source });
  activeGrabSources.set(source, lease);
  activeActors.set(actor, a + 1);
  let released = false;
  return {
    lease,
    release: () => {
      if (released) return;
      released = true;
      if (activeGrabSources.get(source) === lease)
        activeGrabSources.delete(source);
      const n = (activeActors.get(actor) ?? 1) - 1;
      if (n === 0) activeActors.delete(actor);
      else activeActors.set(actor, n);
    },
  };
}

/** Runtime-local quota. An already returned page is not a new search. */
export function acquirePrivateReleaseSearch(actor: string, source: string) {
  const a = activeActors.get(actor) ?? 0,
    s = activeSources.get(source) ?? 0;
  if (a >= 2 || s >= 3 || activeGrabSources.has(source)) return null;
  activeActors.set(actor, a + 1);
  activeSources.set(source, s + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const [map, key] of [
      [activeActors, actor],
      [activeSources, source],
    ] as const) {
      const n = (map.get(key) ?? 1) - 1;
      if (n === 0) map.delete(key);
      else map.set(key, n);
    }
  };
}
/** Redacted, revocable viewing sessions and selection-only receipts. No execution capability. */
export function createPrivateReleasePages(
  clock: () => number = () => performance.now(),
  collisions: NativeReleaseCollisionRegistry = nativeReleaseCollisionRegistry,
  releaseGroupOnly = false,
) {
  const entries = new Map<string, Entry>();
  function noteNativeObservation(
    source: string,
    revision: string,
    target: IsolatedReleaseTarget,
    observation: PrivateReleaseObservation,
  ) {
    const pairs = observationIdentities.get(observation)?.cachePairs;
    if (pairs) collisions.observe(source, revision, target, pairs.values());
  }
  function allowsRecordedPair(entry: Entry, rank: number) {
    return collisions.permitsKnownPair(
      entry.source,
      entry.revision,
      entry.target,
      observationIdentities.get(entry.observation)?.cachePairs.get(rank),
    );
  }
  const sweep = () => {
    const now = clock();
    for (const [id, entry] of entries)
      if (entry.expires <= now) entries.delete(id);
      else
        for (const [rank, p] of entry.preparations)
          if (p.expires <= now) entry.preparations.delete(rank);
  };
  function view(
    sessionId: string,
    e: Entry,
    input: PrivateReleaseSearchInput,
  ): PrivateReleasePageOutput {
    const { rows, status, omitted, truncated, nativeRows } = e.observation,
      filtered = rows.filter((r) => accepts(r, input.filter)),
      start = (input.page - 1) * input.pageSize;
    return {
      status,
      source: e.source,
      target: e.target,
      observedAt: e.observedAt,
      feedHealth: "unverified",
      sessionId,
      filter: input.filter,
      page: input.page,
      pageSize: input.pageSize,
      nextPage:
        start + input.pageSize < filtered.length ? input.page + 1 : null,
      total: filtered.length,
      compatible: rows.filter((r) => accepts(r, "compatible")).length,
      rejected: rows.filter((r) => accepts(r, "rejected")).length,
      packs: rows.filter((r) => accepts(r, "pack")).length,
      observedRows: rows.length,
      omitted,
      truncated,
      nativeRows,
      rows: filtered.slice(start, start + input.pageSize),
      ...(input.filter === "rejected"
        ? { rejectionSummary: summarizeReleaseRejections(rows) }
        : {}),
      ...(input.compareRanks === undefined
        ? {}
        : { comparison: compare(rows, input.compareRanks) }),
    };
  }
  function find(
    input: PrivateReleaseSearchInput,
    actor: string,
    scope: string,
    revision: string,
  ) {
    sweep();
    if (input.sessionId === undefined) return null;
    const e = entries.get(input.sessionId);
    return e &&
      e.actor === actor &&
      e.scope === scope &&
      e.source === input.source &&
      e.revision === revision &&
      matchesReleaseLookup(e.target, input.target)
      ? e
      : null;
  }
  function groupContext(
    credential: ProductionNativeReleaseGroupAuthority,
    actor: string,
    scope: string,
    revision: string,
    source: string,
  ) {
    const binding = productionNativeReleaseGroupBinding(credential),
      context = productionNativeReleaseGroupContext(credential),
      stamp = productionNativeReleaseGroupReviewStamp(credential);
    return releaseGroupOnly &&
      binding?.actor === actor &&
      binding.source === source &&
      binding.revision === revision &&
      stamp &&
      scope === "production-native-release-group:" + stamp
      ? context
      : null;
  }
  const exactGroupTarget = (
    a: IsolatedReleaseTarget,
    b: IsolatedReleaseTarget,
  ) =>
    a.kind === "film"
      ? b.kind === "film" && a.movieId === b.movieId && a.tmdbId === b.tmdbId
      : b.kind === "episode" &&
        a.seriesId === b.seriesId &&
        a.episodeId === b.episodeId &&
        a.seasonNumber === b.seasonNumber &&
        a.episodeNumber === b.episodeNumber;
  return {
    noteNativeObservation,
    /** Cached, opaque group review proof. It is not a native payload or
     * submission, and it is never available to a singleton/consultative cache. */
    readGroupSelection(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      credential: ProductionNativeReleaseGroupAuthority,
      selection: {
        target: IsolatedReleaseTarget;
        sessionId: string;
        preparationRef: string;
        rank: number;
      },
    ) {
      const c = groupContext(credential, actor, scope, revision, input.source);
      if (
        !c ||
        c.stage === "receipt" ||
        input.sessionId !== selection.sessionId ||
        input.confirmPreparationRef !== selection.preparationRef ||
        (c.stage === "child" &&
          (c.selection.sessionId !== selection.sessionId ||
            c.selection.preparationRef !== selection.preparationRef ||
            c.selection.rank !== selection.rank ||
            !exactGroupTarget(c.selection.target, selection.target)))
      )
        return null;
      const e = find(input, actor, scope, revision),
        p = e
          ? [...e.preparations.values()].find(
              (x) => x.ref === selection.preparationRef,
            )
          : undefined;
      if (
        !e ||
        !p ||
        p.rank !== selection.rank ||
        !exactGroupTarget(e.target, selection.target) ||
        p.running ||
        p.grabOperationId ||
        p.receipt?.status !== "selection-recorded" ||
        !selectionEligible(p.candidate) ||
        !allowsRecordedPair(e, p.rank)
      )
        return null;
      const native = identityFor(e.observation, p.rank),
        pair = observationIdentities.get(e.observation)?.cachePairs.get(p.rank);
      if (
        native.status !== "ready" ||
        native.key !== p.identity ||
        !pair ||
        e.observation.rows.find((r) => r.rank === p.rank) !== p.candidate
      )
        return null;
      const duplicate = p.receipt.duplicateEvidence;
      const after =
        duplicate.queue.state === "observed" &&
        duplicate.history.state === "observed"
          ? Math.min(
              Date.parse(duplicate.queue.observedAt),
              Date.parse(duplicate.history.observedAt),
            )
          : NaN;
      if (
        (e.target.kind === "episode" &&
          duplicate.historyFilter !== "episode") ||
        !completeEmptyNativeDuplicateEvidence(
          duplicate,
          e.target,
          after,
          Date.parse(p.receipt.confirmedAt),
        )
      )
        return null;
      return Object.freeze({
        selection: Object.freeze({
          ...selection,
          target: Object.freeze({ ...selection.target }),
        }),
        expiresAt: p.expiresAt,
        evidenceDigest: createHmac("sha256", identitySecret)
          .update(
            JSON.stringify([
              "arrpilot-release-group-evidence-v1",
              p.identity,
              stableEvidence(p.candidate),
              p.receipt,
            ]),
          )
          .digest("hex"),
        releaseIdentityDigest: pair,
        candidate: p.candidate,
      });
    },
    permitsGrabSelection(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision);
      if (!e) return false;
      const prepared = [...e.preparations.values()].find(
        (p) => p.ref === input.confirmPreparationRef,
      );
      return prepared !== undefined && allowsRecordedPair(e, prepared.rank);
    },
    read(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ): PrivateReleasePageOutput {
      const e = find(input, actor, scope, revision);
      return e && input.sessionId !== undefined
        ? view(input.sessionId, e, input)
        : unavailable;
    },
    readFileCandidate(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision);
      if (
        !e ||
        input.sessionId === undefined ||
        input.compareFileRank === undefined
      )
        return null;
      return {
        page: view(input.sessionId, e, input),
        target: e.target,
        candidate: e.observation.rows.find(
          (r) => r.rank === input.compareFileRank,
        ),
      };
    },
    readPreparation(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision),
        rank = input.prepareRank;
      if (!e || rank === undefined || input.sessionId === undefined)
        return null;
      const page = view(input.sessionId, e, input);
      const candidate = e.observation.rows.find((r) => r.rank === rank);
      if (!candidate)
        return { page, target: e.target, status: "rank-unavailable" } as const;
      if (!selectionEligible(candidate))
        return { page, target: e.target, status: "ineligible" } as const;
      const identity = identityFor(e.observation, rank);
      if (identity.status !== "ready")
        return { page, target: e.target, status: identity.status } as const;
      return { page, target: e.target, status: "ready", candidate } as const;
    },
    invalidatePreparation(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision);
      if (!e || input.prepareRank === undefined) return false;
      e.preparations.delete(input.prepareRank);
      return true;
    },
    completePreparation(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      candidate: Row,
      fresh: PrivateReleaseObservation,
    ): PrivateReleasePageOutput {
      const e = find(input, actor, scope, revision),
        rank = input.prepareRank;
      if (
        !e ||
        rank === undefined ||
        input.sessionId === undefined ||
        e.observation.rows.find((r) => r.rank === rank) !== candidate
      )
        return unavailable;
      noteNativeObservation(e.source, revision, e.target, fresh);
      const page = view(input.sessionId, e, input),
        original = identityFor(e.observation, rank);
      // A new explicit preparation supersedes any previous reference for this rank, including a failed fresh search.
      e.preparations.delete(rank);
      if (page.status === "busy" || page.status === "unavailable")
        return unavailable;
      if (original.status !== "ready")
        return { ...page, preparation: { status: original.status, rank } };
      const ids = observationIdentities.get(fresh);
      if (!ids?.complete)
        return {
          ...page,
          preparation: { status: "identity-unverified", rank },
        };
      const matches = [...ids.keys].filter(([, key]) => key === original.key);
      if (matches.length > 1)
        return { ...page, preparation: { status: "ambiguous", rank } };
      const currentRank = matches[0]?.[0];
      if (currentRank === undefined)
        return { ...page, preparation: { status: "missing", rank } };
      const current = fresh.rows.find((r) => r.rank === currentRank);
      if (!current || !ids.exact.has(currentRank))
        return { ...page, preparation: { status: "changed", rank } };
      if (!selectionEligible(current))
        return { ...page, preparation: { status: "rejected", rank } };
      if (stableEvidence(candidate) !== stableEvidence(current))
        return { ...page, preparation: { status: "changed", rank } };
      const originalDuplicate =
        observationIdentities.get(e.observation)?.duplicateKeys.get(rank) ?? {};
      const currentDuplicate = ids.duplicateKeys.get(currentRank) ?? {};
      if (
        JSON.stringify(originalDuplicate) !== JSON.stringify(currentDuplicate)
      )
        return { ...page, preparation: { status: "changed", rank } };
      const now = clock(),
        lifetime = Math.min(5 * 60_000, e.expires - now);
      if (lifetime <= 0) return unavailable;
      const prepared: Prepared = {
        ref: randomUUID(),
        rank,
        currentRank,
        candidate,
        identity: original.key,
        duplicateKeys: currentDuplicate,
        observedAt: new Date().toISOString(),
        expires: now + lifetime,
        expiresAt: new Date(Date.now() + lifetime).toISOString(),
        running: false,
      };
      if (e.preparations.size >= 10) {
        const oldest = e.preparations.keys().next().value;
        if (oldest !== undefined) e.preparations.delete(oldest);
      }
      e.preparations.set(rank, prepared);

      return {
        ...page,
        preparation: {
          status: "revalidated",
          rank,
          candidate,
          currentRank,
          observedAt: prepared.observedAt,
          preparationRef: prepared.ref,
          expiresAt: prepared.expiresAt,
          duplicateCheck: "not-proven",
          execution: "not-authorized",
        },
      };
    },
    readConfirmation(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
    ) {
      const e = find(input, actor, scope, revision),
        ref = input.confirmPreparationRef;
      if (!e || !ref || !input.sessionId) return null;
      const prepared = [...e.preparations.values()].find((p) => p.ref === ref);
      if (!prepared) return null;
      const identity = identityFor(e.observation, prepared.rank);
      if (
        identity.status !== "ready" ||
        identity.key !== prepared.identity ||
        e.observation.rows.find((r) => r.rank === prepared.rank) !==
          prepared.candidate
      )
        return null;
      return {
        page: view(input.sessionId, e, input),
        target: e.target,
        prepared,
      };
    },
    /** Internal, unexposed execution staging. Requires a separate explicit
     * grab confirmation (the previous selection receipt is read-only), fresh
     * native response over the exact authorized binding, and clear duplicate
     * evidence after that search. No native payload is stored in this session;
     * the trusted callback must reserve/admit the durable grab-specific grant. */
    async withFreshNativeGrab<T>(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      evidence: {
        confirmedByUser: boolean;
        freshRaw: unknown;
        lease: Readonly<{ actor: string; source: string }>;
        freshObservedAt: number;
        duplicate: unknown;
        groupAuthority?: ProductionNativeReleaseGroupAuthority;
      },
      execute: (
        cap: Readonly<NativeReleaseGrabIdentity>,
        stillCurrent: () => boolean,
      ) => Promise<T>,
    ): Promise<
      | { state: "not-qualified" }
      | { state: "already-staged"; operationId: string }
      | { state: "staged"; operationId: string; outcome: T | null }
    > {
      const e = find(input, actor, scope, revision),
        ref = input.confirmPreparationRef;
      if (
        !e ||
        !input.sessionId ||
        !ref ||
        evidence.confirmedByUser !== true ||
        evidence.lease?.actor !== actor ||
        evidence.lease?.source !== e.source ||
        activeGrabSources.get(e.source) !== evidence.lease
      )
        return { state: "not-qualified" };
      const prepared = [...e.preparations.values()].find((p) => p.ref === ref);
      if (
        !prepared ||
        prepared.running ||
        prepared.receipt?.status !== "selection-recorded"
      )
        return { state: "not-qualified" };
      const grouped =
        evidence.groupAuthority === undefined
          ? null
          : groupContext(
              evidence.groupAuthority,
              actor,
              scope,
              revision,
              e.source,
            );
      if (
        releaseGroupOnly !== (grouped !== null) ||
        (evidence.groupAuthority !== undefined &&
          (!grouped || grouped.stage !== "child")) ||
        (grouped?.stage === "child" &&
          (grouped.selection.sessionId !== input.sessionId ||
            grouped.selection.preparationRef !== ref ||
            grouped.selection.rank !== prepared.rank ||
            !exactGroupTarget(grouped.selection.target, e.target)))
      )
        return { state: "not-qualified" };
      if (prepared.grabOperationId)
        return grouped?.stage === "child" &&
          prepared.grabOperationId !== grouped.childId
          ? { state: "not-qualified" }
          : {
              state: "already-staged",
              operationId: prepared.grabOperationId,
            };
      const currentRank = prepared.rank;
      const original = identityFor(e.observation, currentRank);
      if (
        original.status !== "ready" ||
        original.key !== prepared.identity ||
        !allowsRecordedPair(e, currentRank) ||
        e.observation.rows.find((r) => r.rank === currentRank) !==
          prepared.candidate ||
        !completeEmptyNativeDuplicateEvidence(
          evidence.duplicate,
          e.target,
          evidence.freshObservedAt,
          Date.now(),
        ) ||
        evidence.freshObservedAt < Date.parse(prepared.receipt.confirmedAt) ||
        !Array.isArray(evidence.freshRaw)
      )
        return { state: "not-qualified" };
      const fresh = projectPrivateReleaseObservation(
        e.target,
        evidence.freshRaw,
      );
      if (fresh) noteNativeObservation(e.source, revision, e.target, fresh);
      const ids = fresh ? observationIdentities.get(fresh) : undefined;
      if (!fresh || !ids?.complete || !allowsRecordedPair(e, currentRank))
        return { state: "not-qualified" };
      const matches = [...ids.keys].filter(
        ([, key]) => key === prepared.identity,
      );
      const freshRank = matches[0]?.[0];
      if (
        matches.length !== 1 ||
        freshRank === undefined ||
        !ids.exact.has(freshRank)
      )
        return { state: "not-qualified" };
      const chosen = fresh.rows.find((r) => r.rank === freshRank);
      const keys = ids.duplicateKeys.get(freshRank) ?? {};
      if (
        !chosen ||
        !selectionEligible(chosen) ||
        stableEvidence(chosen) !== stableEvidence(prepared.candidate) ||
        JSON.stringify(keys) !== JSON.stringify(prepared.duplicateKeys) ||
        (!keys.reference && !keys.torrent)
      )
        return { state: "not-qualified" };
      const row = nativeIdentity.safeParse(evidence.freshRaw[freshRank - 1]);
      const payload = row.success
        ? nativeReleaseGrabPayload.safeParse({
            guid: row.data.guid,
            indexerId: row.data.indexerId,
          })
        : null;
      if (!payload?.success) return { state: "not-qualified" };
      const operationId =
        grouped?.stage === "child" ? grouped.childId : randomUUID();
      prepared.grabOperationId = operationId;
      // Do not retain native material on the prepared entry. No retry through
      // this reference even if the durable submission later becomes unknown.
      const stillCurrent = () =>
        find(input, actor, scope, revision) === e &&
        e.preparations.get(currentRank) === prepared &&
        prepared.grabOperationId === operationId &&
        allowsRecordedPair(e, currentRank) &&
        activeGrabSources.get(e.source) === evidence.lease &&
        Date.now() - evidence.freshObservedAt >= 0 &&
        Date.now() - evidence.freshObservedAt <= 30000;
      let outcome: T | null = null;
      try {
        outcome = await withTransientNativeReleaseGrab(
          { sourceId: e.source, operationId, target: e.target },
          payload.data,
          (cap) => execute(cap, stillCurrent),
          evidence.freshRaw[freshRank - 1],
        );
      } catch {
        // Never leak native GUID or an untrusted adapter exception; the
        // caller must reconcile its own operation receipt, not retry.
      }
      return { state: "staged", operationId, outcome };
    },
    completeConfirmation(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      prepared: Prepared,
      evidence: DuplicateEvidence,
    ): PrivateReleasePageOutput {
      const e = find(input, actor, scope, revision);
      if (
        !e ||
        !input.sessionId ||
        e.preparations.get(prepared.rank) !== prepared ||
        prepared.ref !== input.confirmPreparationRef ||
        !prepared.running
      )
        return unavailable;
      const page = view(input.sessionId, e, input);
      if (page.status === "busy" || page.status === "unavailable")
        return unavailable;
      if (!prepared.receipt) {
        const checked = confirmation.safeParse({
          status:
            evidence.result === "matching-evidence"
              ? "blocked-matching-evidence"
              : "selection-recorded",
          preparationRef: prepared.ref,
          receiptId: randomUUID(),
          rank: prepared.rank,
          currentRank: prepared.currentRank,
          candidate: prepared.candidate,
          preparedAt: prepared.observedAt,
          confirmedAt: new Date().toISOString(),
          duplicateEvidence: evidence,
          decision: "earlier-observation",
          execution: "not-authorized",
          command: "not-sent",
        });
        if (
          !checked.success ||
          checked.data.duplicateEvidence.nativeFilter !==
            (e.target.kind === "film" ? "movie" : "series")
        )
          return unavailable;
        prepared.receipt = checked.data;
      }
      return { ...page, confirmation: prepared.receipt };
    },
    save(
      input: PrivateReleaseSearchInput,
      actor: string,
      scope: string,
      revision: string,
      target: IsolatedReleaseTarget,
      result: PrivateReleaseObservation,
    ): PrivateReleasePageOutput {
      sweep();
      noteNativeObservation(input.source, revision, target, result);
      const owned = [...entries].filter(([, e]) => e.actor === actor);
      if (owned.length >= (releaseGroupOnly ? 10 : 6) && owned[0])
        entries.delete(owned[0][0]);
      if (entries.size >= 64) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      const sessionId = randomUUID(),
        e = {
          actor,
          scope,
          source: input.source,
          revision,
          target,
          observedAt: new Date().toISOString(),
          expires: clock() + 15 * 60_000,
          observation: result,
          preparations: new Map<number, Prepared>(),
        };
      entries.set(sessionId, e);
      return view(sessionId, e, input);
    },
  };
}
