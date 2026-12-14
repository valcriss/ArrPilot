import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  demoCandidateDecisions,
  demoCandidateId,
  demoCandidateReasons,
  demoCandidateTtlMs,
  demoFileSizeDelta,
  demoEpisodeReviewBlockReasons,
  demoEpisodeScopeKinds,
  demoEpisodeScopeMatches,
  demoFilmResolutions,
  demoReleaseSessionPattern,
  demoSourceIdPattern,
  maxDemoCandidatesPerFilm,
  maxDemoDeclaredEpisodes,
  type DemoEpisodeCandidateScopes,
  type DemoWorkCopy,
} from "@arrpilot/core";
import { z } from "zod";
import {
  demoHistoryWindow,
  type DemoEpisodeHistoryState,
} from "./demo-episode-history.js";

import {
  demoEpisodeFollowupObservation,
  type DemoEpisodeFollowupBinding,
} from "./demo-episode-followup.js";

const ordinal = z.int().min(1).max(9999);
const identity = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  seriesId: z.int().positive(),
  season: ordinal,
  episode: ordinal,
});
const size = z.int().min(1).max(30);
const filters = z.enum(["compatible", "all"]);
const pageNumber = z.int().min(1).max(100);
const ticket = z.string().regex(demoReleaseSessionPattern);
export const demoEpisodeReleaseRequest = identity.extend({
  filter: filters.default("compatible"),
  page: pageNumber.default(1),
  pageSize: size.default(10),
  sessionId: ticket.optional(),
});
const resolution = z.literal(demoFilmResolutions);
const score = z.int().min(-2147483648).max(2147483647);
const bytes = z.int().positive();
const fileView = z.strictObject({
  resolution: resolution.nullable(),
  sizeBytes: bytes.nullable(),
  customFormatScore: score.nullable(),
  qualityId: z.int().positive().nullable(),
  cutoff: z.enum(["at-or-above", "below", "unknown"]),
});
const differences = z.strictObject({
  resolutionDelta: z.int().nullable(),
  sizeDeltaBytes: z.int().nullable(),
  scoreDelta: z.int().nullable(),
});
const media = z.strictObject({
  id: z.string().regex(demoCandidateId),
  resolution: resolution.nullable(),
  customFormatScore: score.nullable(),
  advertisedSizeBytes: bytes.nullable().optional(),
  decision: z.enum(demoCandidateDecisions),
  reasons: z
    .array(z.enum(demoCandidateReasons))
    .max(demoCandidateReasons.length)
    .nullable(),
});
const candidate = media.extend({
  differences: differences.optional(),
  kind: z.enum(demoEpisodeScopeKinds),
  match: z.enum(demoEpisodeScopeMatches),
  fullSeason: z.boolean().nullable(),
  seasonNumber: ordinal.nullable(),
  episodeNumbers: z.array(ordinal).max(maxDemoDeclaredEpisodes).nullable(),
});
export const demoEpisodeReleaseReviewRequest = identity.extend({
  sessionId: ticket,
  candidateId: z.string().regex(demoCandidateId),
  reviewRef: ticket,
});
const reviewRef = candidate.extend({ reviewRef: ticket });
export const demoEpisodeReleaseSimulationRequest =
  demoEpisodeReleaseReviewRequest.extend({
    confirmed: z.literal(true),
    simulationRef: ticket,
    requestId: z.uuidv4(),
  });
export const demoEpisodeReleaseReceiptRequest = identity.extend({
  requestId: z.uuidv4(),
});
const simulated = identity.extend({
  status: z.literal("simulated"),
  mode: z.literal("fixture-only"),
  effect: z.literal("none"),
  requestId: z.uuidv4(),
  receiptId: z.uuidv4(),
  tvdbId: z.int().positive(),
  candidateId: z.string().regex(demoCandidateId),
});
export const demoEpisodeReleaseReceiptResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  simulated,
]);
export const demoEpisodeReleaseFollowupResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  simulated.extend({
    status: z.literal("followup"),
    observation: demoEpisodeFollowupObservation,
  }),
]);
export type DemoEpisodeReleaseFollowupResult = z.infer<
  typeof demoEpisodeReleaseFollowupResult
>;
type ReadFollowup = (
  binding: DemoEpisodeFollowupBinding,
) => Promise<z.infer<typeof demoEpisodeFollowupObservation> | null>;

const blocked = z.strictObject({
  status: z.literal("blocked"),
  reason: z.enum(demoEpisodeReviewBlockReasons),
});
export const demoEpisodeReleaseSimulationResult = z.discriminatedUnion(
  "status",
  [
    z.strictObject({
      status: z.enum([
        "unavailable",
        "expired",
        "request-conflict",
        "confirmation-used",
        "capacity",
      ]),
    }),
    blocked,
    simulated,
  ],
);
export type DemoEpisodeReleaseSimulationRequest = z.infer<
  typeof demoEpisodeReleaseSimulationRequest
>;
export type DemoEpisodeReleaseReceiptRequest = z.infer<
  typeof demoEpisodeReleaseReceiptRequest
>;
export type DemoEpisodeReleaseReceiptResult = z.infer<
  typeof demoEpisodeReleaseReceiptResult
>;
export type DemoEpisodeReleaseSimulationResult = z.infer<
  typeof demoEpisodeReleaseSimulationResult
>;

export const demoEpisodeReleaseReviewResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.enum(["unavailable", "expired"]) }),
  blocked,
  identity.extend({
    status: z.literal("review"),
    provenance: z.literal("synthetic-sonarr-release"),
    scope: z.literal("exact-episode"),
    effect: z.literal("none"),
    nativeQueue: z.literal("not-checked"),
    fixtureQueue: z.literal("observed-clear"),
    nativeHistory: z.literal("not-checked"),
    fixtureHistory: z.strictObject({
      state: z.enum(["no-match", "failed"]),
      from: z.literal(demoHistoryWindow.from),
      before: z.literal(demoHistoryWindow.before),
    }),
    simulationRef: ticket,
    tvdbId: z.int().positive(),
    candidateId: z.string().regex(demoCandidateId),
    candidate,
    potentialReplacement: z.boolean(),
    existingFile: fileView.optional(),
  }),
]);
export type DemoEpisodeReleaseReviewRequest = z.infer<
  typeof demoEpisodeReleaseReviewRequest
>;
export type DemoEpisodeReleaseReviewResult = z.infer<
  typeof demoEpisodeReleaseReviewResult
>;
const count = z.int().min(0).max(maxDemoCandidatesPerFilm);
export const demoEpisodeReleaseResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.enum(["unavailable", "expired", "no-page"]) }),
  identity.extend({
    status: z.literal("available"),
    provenance: z.literal("synthetic-sonarr-release"),
    tvdbId: z.int().positive(),
    sessionId: ticket,
    filter: filters,
    page: pageNumber,
    pageSize: size,
    total: count,
    counts: z.strictObject({
      compatible: count,
      rejected: count,
      broader: count,
      unconfirmed: count,
    }),
    hasNext: z.boolean(),
    existingFile: fileView.optional(),
    candidates: z.array(reviewRef).max(maxDemoCandidatesPerFilm),
  }),
]);

export type DemoEpisodeReleaseRequest = z.infer<
  typeof demoEpisodeReleaseRequest
>;
export type DemoEpisodeReleaseResult = z.infer<typeof demoEpisodeReleaseResult>;
type Identity = z.infer<typeof identity>;
type Candidate = z.infer<typeof candidate>;
type File = { nativeId: number; view: z.infer<typeof fileView> };
const fileEvidence = fileView
  .pick({ resolution: true, sizeBytes: true, customFormatScore: true })
  .extend({
    episodeId: z.int().positive(),
    fileId: z.int().positive(),
  });
type Series = Extract<DemoWorkCopy, { kind: "sonarr" }>;

/** Compare metadata of one known existing file only, using the order of the
 * native fixture profile (its quality IDs are opaque and unordered). */
export function observeDemoEpisodeReleaseFile(
  copy: Series,
  episode: NonNullable<Series["episodeEvidence"]>[number],
): File | null {
  if (!episode.hasFile) return null;
  const rows = copy.episodeReleaseFiles?.filter(
    (row) => row.episodeId === episode.nativeId,
  );
  if (rows?.length !== 1) return null;
  const parsed = fileEvidence.safeParse(rows[0]);
  if (!parsed.success) return null;
  const { resolution, sizeBytes, customFormatScore, fileId } = parsed.data;
  const profile = copy.episodeQualityProfile;
  const linked = profile?.files.filter(
    (file) => file.episodeId === episode.nativeId,
  );
  const same =
    linked?.length === 1 && linked[0]?.profileId === profile?.id
      ? linked[0]
      : undefined;
  const ranks = profile?.ranks ?? [];
  const qualityId = same?.qualityId ?? null;
  const validRanks =
    ranks.every((id) => Number.isSafeInteger(id) && id > 0) &&
    new Set(ranks).size === ranks.length;
  const cutoffRank = profile && validRanks ? ranks.indexOf(profile.cutoff) : -1;
  const fileRank = qualityId === null ? -1 : ranks.indexOf(qualityId);
  const view = fileView.safeParse({
    resolution,
    sizeBytes,
    customFormatScore,
    qualityId,
    cutoff:
      cutoffRank < 0 || fileRank < 0
        ? "unknown"
        : fileRank < cutoffRank
          ? "below"
          : "at-or-above",
  });
  return view.success ? { nativeId: fileId, view: view.data } : null;
}

function compareFile(file: File, item: z.infer<typeof media>) {
  const current = file.view;
  return {
    resolutionDelta:
      item.resolution === null || current.resolution === null
        ? null
        : item.resolution - current.resolution,
    sizeDeltaBytes: demoFileSizeDelta(
      item.advertisedSizeBytes ?? null,
      current.sizeBytes,
    ),
    scoreDelta:
      item.customFormatScore === null || current.customFormatScore === null
        ? null
        : item.customFormatScore - current.customFormatScore,
  };
}
type Snapshot = {
  identity: Identity;
  tvdbId: number;
  nativeEpisodeId: number;
  revision: string;
  candidates: Candidate[];
  existingFile?: File;
};
type Request = DemoEpisodeReleaseRequest;
type FixtureReadiness =
  | Exclude<FixtureQueueState, "observed-clear">
  | DemoEpisodeHistoryState
  | "history-unavailable";
type ReadFixtureReadiness = (
  target: Identity & {
    tvdbId: number;
    nativeEpisodeId: number;
    candidateId: string;
  },
) => Promise<FixtureReadiness | null>;
type StoredReceipt = {
  owner: string;
  bodyDigest: string;
  confirmation: string;
  nativeEpisodeId: number;
  expires: number;
  outcome: z.infer<typeof simulated>;
};
const receiptTtl = 10 * 60_000;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type FixtureQueueState = "observed-clear" | "active" | "unavailable";

export function classifyDemoEpisodeReviewQueue(
  queue: ReadonlySet<string> | null | undefined,
  seriesId: number,
  nativeEpisodeId: number,
): FixtureQueueState {
  if (
    !queue ||
    ![seriesId, nativeEpisodeId].every(
      (id) => Number.isSafeInteger(id) && id > 0,
    )
  )
    return "unavailable";
  return queue.has(seriesId + ":" + nativeEpisodeId)
    ? "active"
    : "observed-clear";
}
type Entry = {
  owner: string;
  query: Omit<Request, "page" | "sessionId">;
  expires: number;
  observation: Snapshot | null;
  reviews: Map<string, string>;
};

export function projectDemoEpisodeReleaseSnapshot(
  scope: DemoEpisodeCandidateScopes,
  tvdbId: number,
  nativeEpisodeId: number,
  raw: unknown,
  revision = "fixture-initial",
  existingFile?: File,
): Snapshot | null {
  const qualities = z.array(media).max(maxDemoCandidatesPerFilm).safeParse(raw);
  if (
    !qualities.success ||
    !Number.isSafeInteger(tvdbId) ||
    tvdbId < 1 ||
    !Number.isSafeInteger(nativeEpisodeId) ||
    nativeEpisodeId < 1
  )
    return null;
  const byId = new Map(qualities.data.map((item) => [item.id, item]));
  if (
    byId.size !== qualities.data.length ||
    byId.size !== scope.candidates.length
  )
    return null;
  const candidates: Candidate[] = [];
  for (const row of scope.candidates) {
    const quality = byId.get(row.id);
    if (!quality) return null;
    candidates.push({
      ...row,
      ...quality,
      ...(existingFile && row.match === "exact"
        ? { differences: compareFile(existingFile, quality) }
        : {}),
    });
  }
  const { source, seriesId, season, episode } = scope;
  return {
    identity: { source, seriesId, season, episode },
    tvdbId,
    nativeEpisodeId,
    revision,
    candidates,
    ...(existingFile ? { existingFile } : {}),
  };
}

const compatible = ({ match, decision }: Candidate) =>
  match === "exact" && decision === "approved";

/** Preview only. A ticket is scoped to the current account and exact fixture
 * identity; no native lookup, indexer URL, write, or download is available. */
export function createDemoEpisodeReleasePages(clock = () => performance.now()) {
  const entries = new Map<string, Entry>();
  const receipts = new Map<string, StoredReceipt>();
  const secret = randomBytes(32);
  function simulationRef(
    owner: string,
    request: DemoEpisodeReleaseReviewRequest,
  ) {
    const {
      source,
      seriesId,
      season,
      episode,
      sessionId,
      candidateId,
      reviewRef,
    } = request;
    return createHmac("sha256", secret)
      .update(
        JSON.stringify([
          owner,
          source,
          seriesId,
          season,
          episode,
          sessionId,
          candidateId,
          reviewRef,
        ]),
      )
      .digest()
      .subarray(0, 24)
      .toString("base64url");
  }
  function sameReceipt(
    owner: string,
    request: DemoEpisodeReleaseReceiptRequest,
    stored: StoredReceipt,
    observed: Snapshot | null,
    now: number,
  ) {
    const { source, seriesId, season, episode, requestId } = request;
    return (
      Number.isFinite(now) &&
      now < stored.expires &&
      stored.owner === owner &&
      stored.outcome.requestId === requestId &&
      stored.outcome.source === source &&
      stored.outcome.seriesId === seriesId &&
      stored.outcome.season === season &&
      stored.outcome.episode === episode &&
      observed !== null &&
      isDeepStrictEqual(observed.identity, {
        source,
        seriesId,
        season,
        episode,
      }) &&
      observed.tvdbId === stored.outcome.tvdbId &&
      observed.nativeEpisodeId === stored.nativeEpisodeId
    );
  }
  function readReceipt(
    owner: string,
    request: DemoEpisodeReleaseReceiptRequest,
    observed: Snapshot | null,
  ): DemoEpisodeReleaseReceiptResult {
    const entry = receipts.get(digest([owner, request.requestId]));
    return entry && sameReceipt(owner, request, entry, observed, clock())
      ? entry.outcome
      : { status: "unavailable" };
  }
  async function readFollowup(
    owner: string,
    request: DemoEpisodeReleaseReceiptRequest,
    observed: Snapshot | null,
    readFixture: ReadFollowup,
  ): Promise<DemoEpisodeReleaseFollowupResult> {
    const key = digest([owner, request.requestId]);
    const entry = receipts.get(key);
    const started = clock();
    if (!entry || !sameReceipt(owner, request, entry, observed, started))
      return unavailable;
    const { source, seriesId, tvdbId, candidateId, receiptId } = entry.outcome;
    const checked = await Promise.resolve()
      .then(() =>
        readFixture({
          source,
          seriesId,
          tvdbId,
          candidateId,
          receiptId,
          nativeEpisodeId: entry.nativeEpisodeId,
        }),
      )
      .catch(() => null);
    const finished = clock();
    if (
      checked === null ||
      receipts.get(key) !== entry ||
      finished < started ||
      !sameReceipt(owner, request, entry, observed, finished)
    )
      return unavailable;
    return { ...entry.outcome, status: "followup", observation: checked };
  }
  const unavailable = { status: "unavailable" } as const;
  function sweep(now: number) {
    for (const [id, entry] of entries) {
      if (now >= entry.expires + 5 * 60_000) entries.delete(id);
      else if (now >= entry.expires) {
        entry.observation = null;
        entry.reviews.clear();
      }
    }
  }

  function read(
    owner: string,
    request: Request,
    observed: Snapshot | null,
  ): DemoEpisodeReleaseResult {
    const now = clock();
    const { sessionId, page, ...query } = request;
    const { source, seriesId, season, episode, filter, pageSize } = query;
    if (!owner || !Number.isFinite(now)) return unavailable;
    sweep(now);
    const identity = { source, seriesId, season, episode };
    const previous =
      sessionId === undefined ? undefined : entries.get(sessionId);
    if (
      sessionId !== undefined &&
      (!previous ||
        previous.owner !== owner ||
        !isDeepStrictEqual(query, previous.query))
    )
      return unavailable;
    if (!observed || !isDeepStrictEqual(observed.identity, identity)) {
      if (previous && sessionId !== undefined) entries.delete(sessionId);
      return unavailable;
    }
    if (previous && previous.observation === null) return { status: "expired" };
    if (previous && !isDeepStrictEqual(previous.observation, observed)) {
      if (sessionId !== undefined) entries.delete(sessionId);
      return unavailable;
    }
    if (sessionId === undefined && page !== 1) return { status: "no-page" };
    const reused =
      sessionId === undefined
        ? [...entries].find(
            ([, item]) =>
              item.owner === owner &&
              isDeepStrictEqual(item.query, query) &&
              isDeepStrictEqual(item.observation, observed),
          )?.[0]
        : undefined;
    if (
      sessionId === undefined &&
      reused === undefined &&
      (entries.size >= 64 ||
        [...entries.values()].filter(
          (item) => item.owner === owner && item.observation !== null,
        ).length >= 8)
    )
      return { status: "no-page" };
    const id = sessionId ?? reused ?? randomBytes(24).toString("base64url");
    const rows = observed.candidates;
    const exact = rows.filter(compatible);
    const filtered = filter === "compatible" ? exact : rows;
    const offset = (page - 1) * pageSize;
    if (page > 1 && offset >= filtered.length) return { status: "no-page" };
    if (sessionId === undefined && reused === undefined)
      entries.set(id, {
        owner,
        query,
        expires: now + demoCandidateTtlMs,
        observation: structuredClone(observed),
        reviews: new Map(),
      });
    const recorded = entries.get(id);
    if (!recorded) return unavailable;
    const visible = filtered.slice(offset, offset + pageSize).map((current) => {
      let ref = recorded.reviews.get(current.id);
      if (ref === undefined) {
        ref = randomBytes(24).toString("base64url");
        recorded.reviews.set(current.id, ref);
      }
      return { ...current, reviewRef: ref };
    });
    return {
      ...identity,
      tvdbId: observed.tvdbId,
      status: "available",
      provenance: "synthetic-sonarr-release",
      sessionId: id,
      filter,
      page,
      pageSize,
      total: filtered.length,
      counts: {
        compatible: exact.length,
        rejected: rows.filter(
          ({ decision }) =>
            decision === "rejected" || decision === "temporarily-rejected",
        ).length,
        broader: rows.filter(({ match }) => match === "broader").length,
        unconfirmed: rows.filter(({ match }) => match === "unconfirmed").length,
      },
      hasNext: offset + pageSize < filtered.length,
      ...(observed.existingFile
        ? { existingFile: observed.existingFile.view }
        : {}),
      candidates: visible,
    };
  }

  function referenceState(
    owner: string,
    request: DemoEpisodeReleaseReviewRequest,
    observed: Snapshot | null,
  ): "current" | "expired" | "unavailable" {
    const entry = entries.get(request.sessionId);
    const now = clock();
    if (
      !entry ||
      !Number.isFinite(now) ||
      entry.owner !== owner ||
      entry.query.source !== request.source ||
      entry.query.seriesId !== request.seriesId ||
      entry.query.season !== request.season ||
      entry.query.episode !== request.episode ||
      entry.reviews.get(request.candidateId) !== request.reviewRef ||
      observed === null
    )
      return "unavailable";
    if (entry.observation === null || entry.expires <= now) return "expired";
    return isDeepStrictEqual(entry.observation, observed)
      ? "current"
      : "unavailable";
  }

  async function review(
    owner: string,
    request: DemoEpisodeReleaseReviewRequest,
    observed: Snapshot | null,
    readFixtureReadiness?: ReadFixtureReadiness,
  ): Promise<DemoEpisodeReleaseReviewResult> {
    const now = clock();
    if (!owner || !Number.isFinite(now)) return unavailable;
    sweep(now);
    const {
      source,
      seriesId,
      season,
      episode,
      sessionId,
      candidateId,
      reviewRef: ref,
    } = request;
    const entry = entries.get(sessionId);
    if (
      !entry ||
      entry.owner !== owner ||
      entry.query.source !== source ||
      entry.query.seriesId !== seriesId ||
      entry.query.season !== season ||
      entry.query.episode !== episode
    )
      return unavailable;
    const identity = { source, seriesId, season, episode };
    if (!observed || !isDeepStrictEqual(observed.identity, identity)) {
      entries.delete(sessionId);
      return unavailable;
    }
    if (entry.observation === null) return { status: "expired" };
    if (!isDeepStrictEqual(entry.observation, observed)) {
      entries.delete(sessionId);
      return unavailable;
    }
    if (entry.reviews.get(candidateId) !== ref) return unavailable;
    const selected = observed.candidates.find(({ id }) => id === candidateId);
    if (!selected) return unavailable;
    if (
      selected.decision === "rejected" ||
      selected.decision === "temporarily-rejected"
    )
      return { status: "blocked", reason: "rejected" };
    if (selected.match !== "exact")
      return {
        status: "blocked",
        reason:
          selected.match === "broader" ? "scope-broader" : "scope-unknown",
      };
    if (selected.decision !== "approved")
      return { status: "blocked", reason: "decision-unverified" };
    // Authorize and validate the selection before reading even a fixture queue.
    // The adapter returns null if the authorization/observation was lost during
    // the read. A timeout or unusable queue is not evidence of no transfer.
    const readiness = readFixtureReadiness
      ? await Promise.resolve()
          .then(() =>
            readFixtureReadiness({
              ...identity,
              nativeEpisodeId: observed.nativeEpisodeId,
              tvdbId: observed.tvdbId,
              candidateId,
            }),
          )
          .catch((): FixtureReadiness => "unavailable")
      : "unavailable";
    if (readiness === null || entries.get(sessionId) !== entry)
      return unavailable;
    const finishedAt = clock();
    if (!Number.isFinite(finishedAt) || finishedAt < now) return unavailable;
    if (entry.expires <= finishedAt || entry.observation === null)
      return { status: "expired" };
    if (readiness !== "failed" && readiness !== "no-match") {
      const reasons = {
        active: "fixture-transfer-active",
        unavailable: "fixture-queue-unavailable",
        requested: "fixture-history-requested",
        imported: "fixture-history-imported",
        "history-unavailable": "fixture-history-unavailable",
      } as const;
      return { status: "blocked", reason: reasons[readiness] };
    }
    return {
      ...identity,
      tvdbId: observed.tvdbId,
      status: "review",
      provenance: "synthetic-sonarr-release",
      scope: "exact-episode",
      effect: "none",
      nativeQueue: "not-checked",
      fixtureQueue: "observed-clear",
      nativeHistory: "not-checked",
      fixtureHistory: { state: readiness, ...demoHistoryWindow },
      simulationRef: simulationRef(owner, request),
      candidateId,
      candidate: selected,
      potentialReplacement: observed.existingFile !== undefined,
      ...(observed.existingFile
        ? { existingFile: observed.existingFile.view }
        : {}),
    };
  }

  async function simulate(
    owner: string,
    raw: DemoEpisodeReleaseSimulationRequest,
    observed: Snapshot | null,
    readFixtureReadiness?: ReadFixtureReadiness,
  ): Promise<DemoEpisodeReleaseSimulationResult> {
    const parsed = demoEpisodeReleaseSimulationRequest.safeParse(raw);
    if (!parsed.success || !owner || observed === null) return unavailable;
    const {
      source,
      seriesId,
      season,
      episode,
      sessionId,
      candidateId,
      reviewRef,
      simulationRef: supplied,
      requestId,
    } = parsed.data;
    const choice = {
      source,
      seriesId,
      season,
      episode,
      sessionId,
      candidateId,
      reviewRef,
    };
    const key = digest([owner, requestId]);
    const bodyDigest = digest([choice, supplied]);
    const replay = (
      existing: StoredReceipt,
      now: number,
    ): DemoEpisodeReleaseSimulationResult => {
      if (!sameReceipt(owner, parsed.data, existing, observed, now))
        return unavailable;
      return existing.bodyDigest === bodyDigest
        ? existing.outcome
        : { status: "request-conflict" };
    };
    const cleanupReceipts = (now: number) => {
      for (const [id, entry] of receipts)
        if (now >= entry.expires) receipts.delete(id);
    };
    const now = clock();
    if (!Number.isFinite(now)) return unavailable;
    cleanupReceipts(now);
    let existing = receipts.get(key);
    if (existing) return replay(existing, now);
    const expected = simulationRef(owner, choice);
    if (!timingSafeEqual(Buffer.from(supplied), Buffer.from(expected)))
      return unavailable;
    const reviewed = await review(
      owner,
      choice,
      observed,
      readFixtureReadiness,
    );
    if (reviewed.status !== "review") return reviewed;
    // Linearization point: no await between the second lookup and the insert.
    // If two requests were checked concurrently, the second returns that receipt.
    const committedAt = clock();
    if (!Number.isFinite(committedAt) || committedAt < now) return unavailable;
    cleanupReceipts(committedAt);
    existing = receipts.get(key);
    if (existing) return replay(existing, committedAt);
    const ownerEntries = [...receipts.values()].filter(
      (row) => row.owner === owner,
    );
    if (ownerEntries.some((row) => row.confirmation === supplied))
      return { status: "confirmation-used" };
    if (receipts.size >= 64 || ownerEntries.length >= 8)
      return { status: "capacity" };
    const outcome = {
      ...observed.identity,
      status: "simulated" as const,
      mode: "fixture-only" as const,
      effect: "none" as const,
      requestId,
      receiptId: randomUUID(),
      tvdbId: reviewed.tvdbId,
      candidateId: reviewed.candidateId,
    };
    receipts.set(key, {
      owner,
      bodyDigest,
      confirmation: supplied,
      nativeEpisodeId: observed.nativeEpisodeId,
      expires: committedAt + receiptTtl,
      outcome,
    });
    return outcome;
  }

  return Object.assign(read, {
    review,
    referenceState,
    simulate,
    readReceipt,
    readFollowup,
  });
}
