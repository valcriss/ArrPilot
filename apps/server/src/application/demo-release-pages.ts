import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  demoCandidateTtlMs,
  demoReleaseSessionPattern,
  demoSourceIdPattern,
  type DemoFilmCandidates,
  type DemoMissingFilms,
} from "@arrpilot/core";

import { z } from "zod";

export const maxDemoReleaseSessions = 64;
export const demoReleasePageDefault = 10;
export const demoReleasePageMaximum = 30;

export const demoFilmReviewInput = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  filmId: z.int().positive(),
  sessionId: z.string().regex(demoReleaseSessionPattern),
  reviewRef: z.string().regex(demoReleaseSessionPattern),
});
export type DemoFilmReviewInput = z.infer<typeof demoFilmReviewInput>;

export type DemoFilmTarget = {
  source: string;
  filmId: number;
  tmdbId: number;
  candidateId: string;
};

export type DemoFilmCopy = {
  tmdbId: number;
  fileId: number;
  grantRevision: number;
  quality: DemoMissingFilms["quality"][number];
};

export const demoFilmReviewEvidence = [
  "clear",
  "active-transfer",
  "queue-unavailable",
  "history-unavailable",
  "requested",
  "imported",
  "failed",
] as const;
export type DemoFilmReviewEvidence = (typeof demoFilmReviewEvidence)[number];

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
  copy: DemoFilmCopy | null;
  references: Map<string, string>;
};

/** In-memory demo only. A reference never grants access or authorizes a write. */
export function createDemoReleasePages(
  clock: () => number = () => performance.now(),
) {
  const entries = new Map<string, Entry>();
  const unavailable = { status: "unavailable" } as const;

  function prune(now: number) {
    for (const [id, entry] of entries)
      if (now >= entry.expires) entries.delete(id);
  }

  function match(
    report: DemoMissingFilms | null,
    source: string,
    filmId: number,
  ) {
    const capture = report?.candidateObservation;
    const groups = report?.candidateComparisons?.filter(
      (row) => row.source === source && row.filmId === filmId,
    );
    const group = groups?.[0];
    return capture &&
      capture.status !== "expired" &&
      groups?.length === 1 &&
      group &&
      capture.sources.some(
        (row) => row.id === source && row.status === "observed",
      )
      ? { capture, group }
      : null;
  }

  function readPage(
    userId: string,
    report: DemoMissingFilms | null,
    input: DemoReleasePageInput,
    copy: DemoFilmCopy | null = null,
  ) {
    const now = clock();
    prune(now);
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

    const current = match(report, source, filmId);
    if (!current) {
      if (sessionId !== undefined) entries.delete(sessionId);
      return unavailable;
    }
    const { capture: observation, group } = current;
    if (sessionId !== undefined && entry) {
      if (
        observation.capturedAt !== entry.capturedAt ||
        !isDeepStrictEqual(group, entry.group) ||
        !isDeepStrictEqual(copy, entry.copy)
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
        copy: structuredClone(copy),
        references: new Map(),
      };
      entries.set(sessionId, entry);
    }
    const candidates = entry.group.candidates;
    const offset = (page - 1) * pageSize;
    if (offset >= candidates.length) return unavailable;
    const shown = candidates.slice(offset, offset + pageSize);
    const reviewRefs = shown.flatMap((candidate) => {
      if (!entry.copy || candidate.decision !== "approved") return [];
      let reviewRef = entry.references.get(candidate.id);
      if (reviewRef === undefined) {
        reviewRef = randomBytes(24).toString("base64url");
        entry.references.set(candidate.id, reviewRef);
      }
      return [{ id: candidate.id, reviewRef }];
    });
    return {
      status: "available" as const,
      sessionId,
      source,
      filmId,
      page,
      pageSize,
      total: candidates.length,
      hasNext: offset + pageSize < candidates.length,
      candidates: shown,
      ...(reviewRefs.length === 0 ? {} : { reviewRefs }),
    };
  }

  function resolve(userId: string, input: DemoFilmReviewInput) {
    prune(clock());
    const entry = entries.get(input.sessionId);
    if (
      !entry ||
      !entry.copy ||
      entry.userId !== userId ||
      entry.group.source !== input.source ||
      entry.group.filmId !== input.filmId
    )
      return null;
    const candidate = entry.group.candidates.find(
      (row) =>
        row.decision === "approved" &&
        entry.references.get(row.id) === input.reviewRef,
    );
    return candidate ? { entry, candidate, copy: entry.copy } : null;
  }

  async function review(
    userId: string,
    input: DemoFilmReviewInput,
    observe: () => Promise<{
      report: DemoMissingFilms | null;
      copy: DemoFilmCopy | null;
    }>,
    readEvidence: (target: DemoFilmTarget) => Promise<DemoFilmReviewEvidence>,
    proof?: (
      target: DemoFilmTarget,
      copy: DemoFilmCopy,
      capturedAt: string,
      evidence: DemoFilmReviewEvidence,
    ) => void,
  ) {
    const selected = resolve(userId, input);
    if (!selected) return unavailable;
    const { entry, candidate, copy } = selected;
    async function stillCurrent() {
      const current = await observe();
      const resolved = resolve(userId, input);
      const snapshot = match(current.report, input.source, input.filmId);
      if (
        resolved?.entry === entry &&
        snapshot &&
        snapshot.capture.capturedAt === entry.capturedAt &&
        isDeepStrictEqual(snapshot.group, entry.group) &&
        isDeepStrictEqual(current.copy, copy)
      )
        return true;
      if (resolved?.entry === entry) entries.delete(input.sessionId);
      return false;
    }
    if (!(await stillCurrent())) return unavailable;
    const target = {
      source: input.source,
      filmId: input.filmId,
      tmdbId: copy.tmdbId,
      candidateId: candidate.id,
    };
    const evidence = await readEvidence(target);
    if (!(await stillCurrent())) return unavailable;
    proof?.(target, copy, entry.capturedAt, evidence);
    return {
      status: "reviewed" as const,
      ...target,
      fileObserved: true as const,
      evidence,
      provenance: "synthetic-release" as const,
    };
  }

  return Object.assign(readPage, { review });
}

export type DemoFilmReview = Awaited<
  ReturnType<ReturnType<typeof createDemoReleasePages>["review"]>
>;

export type DemoReleasePage = ReturnType<
  ReturnType<typeof createDemoReleasePages>
>;
