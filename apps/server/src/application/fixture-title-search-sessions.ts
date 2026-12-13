import { randomUUID } from "node:crypto";
import { z } from "zod";
import { fixtureDiscoveredTitle } from "./fixture-title-discovery.js";
import {
  fixtureTitleDetailInput,
  fixtureTitlePreviewInput,
  fixtureTitleSearchInput,
} from "./fixture-title-discovery-preview.js";

const page = z.int().min(1).max(128);
const pageSize = z.int().min(1).max(30);
const source = fixtureTitleSearchInput.pick({ source: true, kind: true });
export const fixtureTitlePagedSearchInput = fixtureTitleSearchInput.extend({
  pageSize: pageSize.optional(),
});
export const fixtureTitlePageInput = source.extend({
  searchId: z.uuidv4(),
  page,
});
export const fixtureTitleSessionDetailInput = fixtureTitleDetailInput.extend({
  searchId: z.uuidv4(),
});
export const fixtureTitleSessionPreviewInput = fixtureTitlePreviewInput.extend({
  searchId: z.uuidv4(),
});
export const fixtureTitlePagedResult = z.discriminatedUnion("state", [
  source.extend({
    state: z.enum(["unavailable", "expired", "capacity", "no-page"]),
  }),
  source.extend({
    state: z.literal("observed"),
    searchId: z.uuidv4(),
    candidates: z.array(fixtureDiscoveredTitle).max(30),
    page,
    pageSize,
    total: z.int().min(0).max(128),
    pages: page,
    conflicting: z.int().min(0).max(128),
  }),
]);

type Query = z.infer<typeof fixtureTitleSearchInput>;
type Candidate = z.infer<typeof fixtureDiscoveredTitle>;
type Page = z.infer<typeof fixtureTitlePagedResult>;
type Source = z.infer<typeof source>;
type Session = {
  scope: string;
  query: Query;
  revision: string;
  size: number;
  expires: number;
  candidates: Candidate[];
  seen: Set<number>;
  conflicting: number;
};

const ttl = 30 * 60 * 1000;
const cap = 64;
const input = z.strictObject({
  query: fixtureTitleSearchInput,
  candidates: z.array(fixtureDiscoveredTitle).max(128),
  conflicting: z.int().min(0).max(128),
  pageSize,
});
const identity = ({ source, kind }: Source) => ({ source, kind });

/** Bounded server-side observation; callers must supply fresh exact revision
 * and permission. Page numbers never accept, or silently substitute, IDs. */
export function createFixtureTitleSearchSessions(
  clock = () => performance.now(),
) {
  const records = new Map<string, Session>();
  function get(
    scope: string,
    searchId: string,
    target: Source,
    revision: string,
  ): Session | null {
    const current = records.get(searchId);
    if (
      !current ||
      current.scope !== scope ||
      current.query.source !== target.source ||
      current.query.kind !== target.kind
    )
      return null;
    if (current.expires <= clock() || current.revision !== revision) {
      records.delete(searchId);
      return null;
    }
    return current;
  }
  function show(searchId: string, current: Session, index: number): Page {
    const target = identity(current.query);
    const total = current.candidates.length;
    const pages = Math.max(1, Math.ceil(total / current.size));
    if (index > pages) return { ...target, state: "no-page" };
    const candidates = current.candidates.slice(
      (index - 1) * current.size,
      index * current.size,
    );
    for (const candidate of candidates) current.seen.add(candidate.id);
    return {
      ...target,
      state: "observed",
      searchId,
      candidates: structuredClone(candidates),
      page: index,
      pageSize: current.size,
      total,
      pages,
      conflicting: current.conflicting,
    };
  }
  return {
    start(scope: string, revision: string, raw: unknown): Page | null {
      const parsed = input.safeParse(raw);
      const at = clock();
      if (
        !parsed.success ||
        !scope ||
        scope.length > 512 ||
        !revision ||
        !Number.isFinite(at)
      )
        return null;
      const { query, candidates, pageSize, conflicting } = parsed.data;
      if (
        new Set(candidates.map(({ id }) => id)).size !== candidates.length ||
        candidates.some(
          ({ service }) =>
            service !== (query.kind === "sonarr" ? "tvdb" : "tmdb"),
        )
      )
        return null;
      for (const [id, value] of records)
        if (value.expires <= at) records.delete(id);
      if (records.size >= cap) return { ...identity(query), state: "capacity" };
      const searchId = randomUUID();
      const session = {
        scope,
        revision,
        query,
        size: pageSize,
        candidates,
        expires: at + ttl,
        seen: new Set<number>(),
        conflicting,
      };
      records.set(searchId, session);
      return show(searchId, session, 1);
    },
    page(scope: string, revision: string, raw: unknown): Page | null {
      const request = fixtureTitlePageInput.safeParse(raw);
      if (!request.success) return null;
      const { data } = request;
      const current = get(scope, data.searchId, data, revision);
      return current
        ? show(data.searchId, current, data.page)
        : { ...identity(data), state: "expired" };
    },
    canSelect(
      scope: string,
      revision: string,
      searchId: string,
      query: Query,
      candidate: Candidate,
    ) {
      const current = get(scope, searchId, query, revision);
      return (
        current !== null &&
        current.seen.has(candidate.id) &&
        current.query.title === query.title &&
        current.query.year === query.year &&
        current.candidates.some(
          (row) =>
            row.id === candidate.id &&
            JSON.stringify(row) === JSON.stringify(candidate),
        )
      );
    },
  };
}
