import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  demoCandidateDecisions,
  demoCandidateId,
  demoCandidateReasons,
  demoCandidateTtlMs,
  demoEpisodeScopeKinds,
  demoEpisodeScopeMatches,
  demoFilmResolutions,
  demoReleaseSessionPattern,
  demoSourceIdPattern,
  maxDemoCandidatesPerFilm,
  maxDemoDeclaredEpisodes,
  type DemoEpisodeCandidateScopes,
} from "@arrpilot/core";
import { z } from "zod";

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
const media = z.strictObject({
  id: z.string().regex(demoCandidateId),
  resolution: z.union(demoFilmResolutions.map((v) => z.literal(v))).nullable(),
  customFormatScore: z.int().min(-2147483648).max(2147483647).nullable(),
  decision: z.enum(demoCandidateDecisions),
  reasons: z
    .array(z.enum(demoCandidateReasons))
    .max(demoCandidateReasons.length)
    .nullable(),
});
const candidate = media.extend({
  kind: z.enum(demoEpisodeScopeKinds),
  match: z.enum(demoEpisodeScopeMatches),
  fullSeason: z.boolean().nullable(),
  seasonNumber: ordinal.nullable(),
  episodeNumbers: z.array(ordinal).max(maxDemoDeclaredEpisodes).nullable(),
});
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
    candidates: z.array(candidate).max(maxDemoCandidatesPerFilm),
  }),
]);

export type DemoEpisodeReleaseRequest = z.infer<
  typeof demoEpisodeReleaseRequest
>;
export type DemoEpisodeReleaseResult = z.infer<typeof demoEpisodeReleaseResult>;
type Identity = z.infer<typeof identity>;
type Candidate = z.infer<typeof candidate>;
type Snapshot = {
  identity: Identity;
  tvdbId: number;
  nativeEpisodeId: number;
  revision: string;
  candidates: Candidate[];
};
type Request = DemoEpisodeReleaseRequest;
type Entry = {
  owner: string;
  query: Omit<Request, "page" | "sessionId">;
  expires: number;
  observation: Snapshot | null;
};

export function projectDemoEpisodeReleaseSnapshot(
  scope: DemoEpisodeCandidateScopes,
  tvdbId: number,
  nativeEpisodeId: number,
  raw: unknown,
  revision = "fixture-initial",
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
    candidates.push({ ...row, ...quality });
  }
  const { source, seriesId, season, episode } = scope;
  return {
    identity: { source, seriesId, season, episode },
    tvdbId,
    nativeEpisodeId,
    revision,
    candidates,
  };
}

const compatible = ({ match, decision }: Candidate) =>
  match === "exact" && decision === "approved";

/** Preview only. A ticket is scoped to the current account and exact fixture
 * identity; no native lookup, indexer URL, write, or download is available. */
export function createDemoEpisodeReleasePages(clock = () => performance.now()) {
  const entries = new Map<string, Entry>();
  const unavailable = { status: "unavailable" } as const;
  return function read(
    owner: string,
    request: Request,
    observed: Snapshot | null,
  ): DemoEpisodeReleaseResult {
    const now = clock();
    const { sessionId, page, ...query } = request;
    const { source, seriesId, season, episode, filter, pageSize } = query;
    if (!owner || !Number.isFinite(now)) return unavailable;
    for (const [id, entry] of entries) {
      if (now >= entry.expires + 5 * 60_000) entries.delete(id);
      else if (now >= entry.expires) entry.observation = null;
    }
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
      candidates: filtered.slice(offset, offset + pageSize),
    };
  };
}
