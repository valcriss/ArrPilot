import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { LookupPresence } from "./private-lookup-presence.js";

// Only interactive lookup observations, no raw provider body, path, key or
// native write capability. Exact query, actor, token/session and source revision
// are required on every cached page. A missing/expired session never triggers a
// replacement provider request.
export const lookupPageFields = {
  sessionId: z.uuidv4().optional(),
  page: z.int().min(1).max(128).optional(),
  pageSize: z.int().min(1).max(30).optional(),
  verifyPresenceId: z.int().positive().max(2147483647).optional(),
};
export const lookupPagination = z.strictObject({
  sessionId: z.uuidv4(),
  page: z.int().min(1).max(128),
  pageSize: z.int().min(1).max(30),
  total: z.int().min(0).max(128),
  nextPage: z.int().min(2).max(128).nullable(),
});
type Pagination = z.infer<typeof lookupPagination>;
type Request = {
  source: string;
  query: unknown;
  sessionId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  verifyPresenceId?: number | undefined;
};
type Observation<T> = {
  state: "observed";
  source: string;
  matching: number;
  conflicting: number;
  truncated: boolean;
  candidates: T[];
  pagination?: Pagination | undefined;
  presenceCheck?: LookupPresence | undefined;
};
export function validLookupPageRequest(input: Request) {
  return input.sessionId === undefined
    ? input.verifyPresenceId === undefined &&
        (input.page === undefined || input.page === 1)
    : input.page !== undefined;
}
export function validLookupObservationPage<T>(value: Observation<T>) {
  const p = value.pagination;
  if (!p)
    return (
      value.matching >= value.candidates.length + value.conflicting &&
      value.truncated ===
        value.matching - value.conflicting > value.candidates.length
    );
  const start = (p.page - 1) * p.pageSize;
  return (
    p.total === value.matching - value.conflicting &&
    (p.total === 0 ? p.page === 1 : start < p.total) &&
    value.candidates.length ===
      Math.min(p.pageSize, Math.max(0, p.total - start)) &&
    value.truncated === p.total > value.candidates.length &&
    p.nextPage === (start + p.pageSize < p.total ? p.page + 1 : null)
  );
}
export function matchesLookupPage<T>(
  value: Observation<T> | { state: string; source: string },
  input: Request,
) {
  if (value.source !== input.source) return false;
  if (value.state !== "observed") return input.sessionId === undefined;
  const observation = value as Observation<T>;
  if (observation.presenceCheck?.candidateId !== input.verifyPresenceId)
    return false;
  const p = observation.pagination;
  // Compatibility with a caller-provided fixture/read against the old contract
  // only for an unpaged first request. A cached page must be explicitly bound.
  if (!p)
    return (
      input.sessionId === undefined &&
      input.page === undefined &&
      input.pageSize === undefined
    );
  return (
    p.page === (input.page ?? 1) &&
    p.pageSize === (input.pageSize ?? 10) &&
    (input.sessionId === undefined || p.sessionId === input.sessionId)
  );
}
export function createPrivateLookupPages<T, O extends Observation<T>>(
  clock = Date.now,
) {
  type Entry = {
    actor: string;
    scope: string;
    revision: string;
    source: string;
    query: string;
    expiresAt: number;
    pageSize: number;
    observation: O;
  };
  const entries = new Map<string, Entry>();
  function sweep() {
    const now = clock();
    for (const [id, entry] of entries)
      if (now >= entry.expiresAt || now < entry.expiresAt - 30 * 60_000)
        entries.delete(id);
  }
  function view(id: string, entry: Entry, page: number): O | null {
    const total = entry.observation.candidates.length,
      start = (page - 1) * entry.pageSize;
    if (total === 0 ? page !== 1 : start >= total) return null;
    const candidates = entry.observation.candidates.slice(
      start,
      start + entry.pageSize,
    );
    return structuredClone({
      ...entry.observation,
      candidates,
      truncated: total > candidates.length,
      pagination: {
        sessionId: id,
        page,
        pageSize: entry.pageSize,
        total,
        nextPage: start + entry.pageSize < total ? page + 1 : null,
      },
    });
  }
  return {
    save(
      input: Request,
      actor: string,
      scope: string,
      revision: string,
      value: O,
    ): O | null {
      sweep();
      if (
        input.sessionId !== undefined ||
        !validLookupPageRequest(input) ||
        value.source !== input.source ||
        value.pagination !== undefined ||
        value.presenceCheck !== undefined ||
        value.truncated ||
        value.candidates.length !== value.matching - value.conflicting ||
        value.candidates.length > 128
      )
        return null;
      const owned = [...entries].filter(([, e]) => e.actor === actor);
      if (owned.length >= 4 && owned[0]) entries.delete(owned[0][0]);
      if (entries.size >= 32) entries.delete(entries.keys().next().value!);
      const id = randomUUID(),
        entry: Entry = {
          actor,
          scope,
          revision,
          source: input.source,
          query: JSON.stringify(input.query),
          expiresAt: clock() + 30 * 60_000,
          pageSize: input.pageSize ?? 10,
          observation: structuredClone(value),
        };
      entries.set(id, entry);
      return view(id, entry, 1);
    },
    read(
      input: Request,
      actor: string,
      scope: string,
      revision: string,
    ): O | null {
      sweep();
      if (!input.sessionId || input.page === undefined) return null;
      const entry = entries.get(input.sessionId);
      if (
        !entry ||
        entry.actor !== actor ||
        entry.scope !== scope ||
        entry.revision !== revision ||
        entry.source !== input.source ||
        entry.query !== JSON.stringify(input.query) ||
        entry.pageSize !== (input.pageSize ?? 10)
      )
        return null;
      return view(input.sessionId, entry, input.page);
    },
  };
}
