import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  demoCandidateTtlMs,
  type DemoFilmCandidates,
  type DemoMissingFilms,
} from "@arrpilot/core";

export const maxDemoReleaseSessions = 64;
export const demoReleasePageDefault = 10;
export const demoReleasePageMaximum = 30;

export type DemoReleasePageInput = {
  source: string;
  filmId: number;
  page: number;
  pageSize: number;
  sessionId?: string | undefined;
};

type Entry = {
  userId: string;
  group: DemoFilmCandidates;
  capturedAt: string;
  expires: number;
  pageSize: number;
};

/** In-memory demo only. A reference never grants access or authorizes a write. */
export function createDemoReleasePages(
  clock: () => number = () => performance.now(),
) {
  const entries = new Map<string, Entry>();
  return function readPage(
    userId: string,
    report: DemoMissingFilms | null,
    input: DemoReleasePageInput,
  ) {
    const now = clock();
    for (const [id, entry] of entries)
      if (now >= entry.expires) entries.delete(id);
    const unavailable = { status: "unavailable" } as const;
    const { source, filmId, page, pageSize } = input;
    let sessionId = input.sessionId;
    let entry = sessionId === undefined ? undefined : entries.get(sessionId);
    if (
      sessionId !== undefined &&
      (!entry ||
        entry.userId !== userId ||
        entry.group.source !== source ||
        entry.group.filmId !== filmId ||
        entry.pageSize !== pageSize)
    )
      return unavailable;

    const observation = report?.candidateObservation;
    const group = report?.candidateComparisons?.find(
      (row) => row.source === source && row.filmId === filmId,
    );
    if (
      !observation ||
      observation.status === "expired" ||
      !group ||
      !observation.sources.some(
        (row) => row.id === source && row.status === "observed",
      )
    ) {
      if (sessionId !== undefined) entries.delete(sessionId);
      return unavailable;
    }
    if (sessionId !== undefined && entry) {
      if (
        observation.capturedAt !== entry.capturedAt ||
        !isDeepStrictEqual(group, entry.group)
      ) {
        entries.delete(sessionId);
        return unavailable;
      }
    } else {
      if (
        page !== 1 ||
        entries.size >= maxDemoReleaseSessions ||
        [...entries.values()].filter((item) => item.userId === userId).length >=
          8
      )
        return unavailable;
      const age =
        Date.parse(observation.checkedAt) - Date.parse(observation.capturedAt);
      if (!Number.isFinite(age) || age < 0 || age >= demoCandidateTtlMs)
        return unavailable;
      sessionId = randomBytes(24).toString("base64url");
      entry = {
        userId,
        group: structuredClone(group),
        capturedAt: observation.capturedAt,
        expires: now + demoCandidateTtlMs - age,
        pageSize,
      };
      entries.set(sessionId, entry);
    }
    const candidates = entry.group.candidates;
    const offset = (page - 1) * pageSize;
    if (offset >= candidates.length) return unavailable;
    return {
      status: "available" as const,
      sessionId,
      source,
      filmId,
      page,
      pageSize,
      total: candidates.length,
      hasNext: offset + pageSize < candidates.length,
      candidates: candidates.slice(offset, offset + pageSize),
    };
  };
}

export type DemoReleasePage = ReturnType<
  ReturnType<typeof createDemoReleasePages>
>;
