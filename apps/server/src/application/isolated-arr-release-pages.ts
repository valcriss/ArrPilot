import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  isolatedReleaseComparisonRequest,
  isolatedReleaseObservation,
  isolatedReleaseRow,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";

export const isolatedReleasePageFilter = z.enum([
  "all",
  "compatible",
  "rejected",
  "pack",
]);

export const isolatedReleasePageRequest =
  isolatedReleaseComparisonRequest.extend({
    filter: isolatedReleasePageFilter.default("all"),
    page: z.int().min(1).max(120).default(1),
    pageSize: z.int().min(1).max(30).default(10),
    sessionId: z.uuidv4().optional(),
  });

export const isolatedReleasePage = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    status: z.enum(["empty", "observed", "partial"]),
    // A native 200 [] is not evidence that the upstream indexer is healthy.
    feedHealth: z.literal("unverified"),
    sessionId: z.uuidv4(),
    filter: isolatedReleasePageFilter,
    page: z.int().min(1).max(120),
    pageSize: z.int().min(1).max(30),
    total: z.int().min(0).max(120),
    omitted: z.int().min(0).max(120),
    rows: z.array(isolatedReleaseRow).max(30),
  }),
]);

export type IsolatedReleasePageRequest = z.infer<
  typeof isolatedReleasePageRequest
>;
export type IsolatedReleasePage = z.infer<typeof isolatedReleasePage>;
type Observation = z.infer<typeof isolatedReleaseObservation>;

type Access = {
  userId: string;
  // Channel-specific, revocable credential binding, never serialized.
  credential: string;
  scopeRevision: number;
  allowed: () => Promise<boolean>;
};

type Fixture = {
  resolve: (
    target: IsolatedReleasePageRequest["target"],
  ) => Promise<IsolatedReleaseTarget>;
  observe: (exact: IsolatedReleaseTarget) => Promise<Observation>;
};

type Entry = {
  owner: string;
  credential: string;
  scopeRevision: number;
  source: IsolatedReleasePageRequest["source"];
  target: IsolatedReleaseTarget;
  expires: number;
  observation: Observation;
};

const unavailable = { status: "unavailable" } as const;
const ttlMs = 15 * 60 * 1000;

function sameTarget(a: IsolatedReleaseTarget, b: IsolatedReleaseTarget) {
  if (a.kind === "film")
    return (
      b.kind === "film" && a.movieId === b.movieId && a.tmdbId === b.tmdbId
    );
  return (
    b.kind === "episode" &&
    a.seriesId === b.seriesId &&
    a.episodeId === b.episodeId &&
    a.seasonNumber === b.seasonNumber &&
    a.episodeNumber === b.episodeNumber
  );
}

function view(
  id: string,
  entry: Entry,
  input: IsolatedReleasePageRequest,
): IsolatedReleasePage {
  const { filter, page, pageSize } = input;
  const { rows, status, omitted } = entry.observation;
  const filtered = rows.filter((row) => {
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
  });
  const start = (page - 1) * pageSize;
  return {
    status,
    feedHealth: "unverified",
    sessionId: id,
    filter,
    page,
    pageSize,
    total: filtered.length,
    omitted,
    rows: filtered.slice(start, start + pageSize),
  };
}

// A bounded, process-local cache of redacted observations for the isolated
// fixture. These session IDs are never accepted as transfer/selection tokens.
export function createIsolatedReleasePages(now = () => performance.now()) {
  const entries = new Map<string, Entry>();
  const sweep = () => {
    const current = now();
    for (const [id, entry] of entries)
      if (entry.expires <= current) entries.delete(id);
  };
  return async (
    input: IsolatedReleasePageRequest,
    access: Access,
    fixture: Fixture,
  ): Promise<IsolatedReleasePage> => {
    try {
      if (
        (input.target.kind === "episode") !==
          (input.source === "sonarr-main") ||
        (!input.sessionId && input.page !== 1) ||
        !(await access.allowed())
      )
        return unavailable;

      sweep();
      if (input.sessionId) {
        const entry = entries.get(input.sessionId);
        if (
          !entry ||
          entry.owner !== access.userId ||
          entry.credential !== access.credential ||
          entry.scopeRevision !== access.scopeRevision ||
          entry.source !== input.source
        )
          return unavailable;
        const latest = await fixture.resolve(input.target);
        if (
          !sameTarget(entry.target, latest) ||
          !(await access.allowed()) ||
          entries.get(input.sessionId) !== entry ||
          entry.expires <= now()
        )
          return unavailable;
        return view(input.sessionId, entry, input);
      }

      const target = await fixture.resolve(input.target);
      const observation = isolatedReleaseObservation.parse(
        await fixture.observe(target),
      );
      if (!(await access.allowed())) return unavailable;
      sweep();
      const owned = Array.from(entries).filter(
        ([, entry]) => entry.owner === access.userId,
      );
      if (owned.length >= 6 && owned[0]) entries.delete(owned[0][0]);
      if (entries.size >= 64) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      const id = randomUUID();
      const entry: Entry = {
        owner: access.userId,
        credential: access.credential,
        scopeRevision: access.scopeRevision,
        source: input.source,
        target,
        expires: now() + ttlMs,
        observation,
      };
      entries.set(id, entry);
      return view(id, entry, input);
    } catch {
      return unavailable;
    }
  };
}
