import { DemoEpisodeBatchPick } from "./demo-episode-batch-review";
import {
  demoCandidateDecisions,
  demoCandidateReasons,
  demoCandidateId,
  demoEpisodeScopeKinds,
  demoEpisodeScopeMatches,
  readDemoFileSize,
  demoFileSizeDelta,
  maxDemoCandidatesPerFilm,
  demoEpisodeReleasePagePath,
  demoEpisodeReleaseReviewPath,
  demoEpisodeReviewBlockReasons,
  demoFilmResolutions,
  demoReleaseSessionPattern,
  type DemoEpisodeCandidateScopes,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import { readInterruption, type DemoReadStatus } from "./demo-read-message";
import type { Copy } from "./i18n";
import {
  DemoEpisodeSimulationConfirmation,
  type EpisodeSimulationChoice,
} from "./demo-episode-simulation-confirmation";

type Filter = "compatible" | "all";
type Target = Pick<
  DemoEpisodeCandidateScopes,
  "source" | "seriesId" | "season" | "episode"
> &
  Partial<Pick<DemoEpisodeCandidateScopes, "candidates">>;
type Comparison = {
  resolutionDelta: number | null;
  sizeDeltaBytes: number | null;
  scoreDelta: number | null;
};
type File = {
  resolution: (typeof demoFilmResolutions)[number] | null;
  sizeBytes: number | null;
  customFormatScore: number | null;
  cutoff: "at-or-above" | "below" | "unknown";
};
type Row = {
  id: string;
  reviewRef: string;
  kind: (typeof demoEpisodeScopeKinds)[number];
  match: (typeof demoEpisodeScopeMatches)[number];
  decision: (typeof demoCandidateDecisions)[number];
  reasons: (typeof demoCandidateReasons)[number][] | null;
  resolution: (typeof demoFilmResolutions)[number] | null;
  customFormatScore: number | null;
  advertisedSizeBytes: number | null;
  differences?: Comparison;
};
type Page = {
  status: "available";
  sessionId: string;
  number: number;
  hasNext: boolean;
  counts: {
    compatible: number;
    rejected: number;
    broader: number;
    unconfirmed: number;
  };
  candidates: Row[];
  existingFile?: File;
};
type View =
  | Page
  | { status: "pending" | "unavailable" | "expired" | DemoReadStatus }
  | null;
const pageSize = 2;
type Review =
  | {
      status: "review";
      row: Row;
      potentialReplacement: boolean;
      history: { state: "no-match" | "failed"; from: string; before: string };
      simulation: EpisodeSimulationChoice;
    }
  | {
      status: "blocked";
      reason: (typeof demoEpisodeReviewBlockReasons)[number];
    }
  | { status: "expired" | "unavailable" | "pending" | DemoReadStatus };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readPage(
  raw: unknown,
  scope: Target,
  filter: Filter,
  page: number,
  ticket?: string,
): View {
  const x = record(raw);
  const interruption = readInterruption(x);
  if (interruption) return { status: interruption };
  if (!x || x.status !== "available")
    return { status: x?.status === "expired" ? "expired" : "unavailable" };
  const n = record(x.counts);
  const { source, seriesId, season, episode } = scope;
  if (
    x.source !== source ||
    x.seriesId !== seriesId ||
    x.season !== season ||
    x.episode !== episode ||
    x.provenance !== "synthetic-sonarr-release" ||
    x.filter !== filter ||
    x.page !== page ||
    x.pageSize !== pageSize ||
    typeof x.sessionId !== "string" ||
    !demoReleaseSessionPattern.test(x.sessionId) ||
    (ticket !== undefined && ticket !== x.sessionId) ||
    typeof x.hasNext !== "boolean" ||
    !Array.isArray(x.candidates) ||
    x.candidates.length > pageSize ||
    !n ||
    typeof n.compatible !== "number" ||
    typeof n.rejected !== "number" ||
    typeof n.broader !== "number" ||
    typeof n.unconfirmed !== "number" ||
    [n.compatible, n.rejected, n.broader, n.unconfirmed].some(
      (v) =>
        !Number.isInteger(v) ||
        v < 0 ||
        v > (scope.candidates?.length ?? maxDemoCandidatesPerFilm),
    )
  )
    return { status: "unavailable" };
  const file = record(x.existingFile);
  let existingFile: File | undefined;
  if (scope.candidates === undefined) {
    const resolution = demoFilmResolutions.find(
      (value) => value === file?.resolution,
    );
    const size = readDemoFileSize(file?.sizeBytes);
    const score = file?.customFormatScore;
    const cutoff = file?.cutoff;
    if (
      !file ||
      (file.resolution !== null && resolution === undefined) ||
      (file.sizeBytes !== null && size === null) ||
      (score !== null && !isScore(score)) ||
      (cutoff !== "at-or-above" && cutoff !== "below" && cutoff !== "unknown")
    )
      return { status: "unavailable" };
    existingFile = {
      resolution: resolution ?? null,
      sizeBytes: size,
      customFormatScore: score,
      cutoff,
    };
  } else if (x.existingFile !== undefined) return { status: "unavailable" };
  const candidates: Row[] = [];
  for (const raw of x.candidates as unknown[]) {
    const row = record(raw);
    const id = row?.id;
    const ref = row?.reviewRef;
    const kind = demoEpisodeScopeKinds.find((v) => v === row?.kind);
    const match = demoEpisodeScopeMatches.find((v) => v === row?.match);
    const declared = scope.candidates?.find((item) => item.id === id);
    if (
      !row ||
      typeof id !== "string" ||
      !demoCandidateId.test(id) ||
      typeof ref !== "string" ||
      !demoReleaseSessionPattern.test(ref) ||
      !kind ||
      !match ||
      (scope.candidates !== undefined &&
        (!declared || declared.kind !== kind || declared.match !== match)) ||
      candidates.some((item) => item.id === id)
    )
      return { status: "unavailable" };
    const decision = demoCandidateDecisions.find((d) => d === row.decision);
    const resolution = demoFilmResolutions.find((r) => r === row.resolution);
    const score = row.customFormatScore;
    const reasons = Array.isArray(row.reasons)
      ? row.reasons.map((value: unknown) =>
          demoCandidateReasons.find((reason) => reason === value),
        )
      : null;
    if (
      !decision ||
      (row.resolution !== null && resolution === undefined) ||
      (score !== null && !isScore(score)) ||
      (row.reasons !== null &&
        (reasons === null ||
          reasons.length > demoCandidateReasons.length ||
          reasons.some((reason) => reason === undefined))) ||
      (filter === "compatible" &&
        (decision !== "approved" || match !== "exact"))
    )
      return { status: "unavailable" };
    const size = readDemoFileSize(row.advertisedSizeBytes);
    if (row.advertisedSizeBytes != null && size === null)
      return { status: "unavailable" };
    let differences: Comparison | undefined;
    if (existingFile && match === "exact") {
      const provided = record(row.differences);
      differences = {
        resolutionDelta:
          resolution === undefined || existingFile.resolution === null
            ? null
            : resolution - existingFile.resolution,
        sizeDeltaBytes: demoFileSizeDelta(size, existingFile.sizeBytes),
        scoreDelta:
          score === null || existingFile.customFormatScore === null
            ? null
            : score - existingFile.customFormatScore,
      };
      if (
        !provided ||
        Object.entries(differences).some(([k, v]) => provided[k] !== v)
      )
        return { status: "unavailable" };
    } else if (row.differences !== undefined) return { status: "unavailable" };
    candidates.push({
      id,
      reviewRef: ref,
      kind,
      match,
      advertisedSizeBytes: size,
      ...(differences ? { differences } : {}),
      decision,
      resolution: resolution ?? null,
      customFormatScore: score,
      reasons:
        reasons === null
          ? null
          : reasons.filter((reason) => reason !== undefined),
    });
  }
  return {
    status: "available",
    sessionId: x.sessionId,
    number: page,
    hasNext: x.hasNext,
    counts: {
      compatible: n.compatible,
      rejected: n.rejected,
      broader: n.broader,
      unconfirmed: n.unconfirmed,
    },
    candidates,
    ...(existingFile ? { existingFile } : {}),
  };
}

function isScore(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= -2147483648 &&
    value <= 2147483647
  );
}

function declaredSize(t: Copy, bytes: number | null, delta = false) {
  if (bytes === null)
    return t(
      delta ? "demoEpisodeFileSizeDeltaUnknown" : "demoEpisodeFileSizeUnknown",
    );
  const unit = 1024 ** 3;
  const gib = bytes % unit === 0;
  const value = gib ? bytes / unit : bytes;
  if (delta)
    return t(
      gib ? "demoEpisodeFileSizeDeltaGiB" : "demoEpisodeFileSizeDeltaBytes",
      {
        title: value > 0 ? "+" + value : String(value),
      },
    );
  return t(gib ? "demoEpisodeFileSizeGiB" : "demoEpisodeFileSizeBytes", {
    value,
  });
}

export function DemoEpisodeReleaseComparison({
  scope,
  seriesLabel,
  t,
}: {
  scope: Target;
  seriesLabel?: string;
  t: Copy;
}) {
  const compareFile = scope.candidates === undefined;
  const episode =
    "S" +
    String(scope.season).padStart(2, "0") +
    "E" +
    String(scope.episode).padStart(2, "0");
  const [result, setResult] = useState<View>(null);
  const [filter, setFilter] = useState<Filter>("compatible");
  const pending = useRef<AbortController | null>(null);
  const reviewPending = useRef<AbortController | null>(null);
  const [recap, setRecap] = useState<Review | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      reviewPending.current?.abort();
    },
    [],
  );
  async function load(mode: Filter, page: number, sessionId?: string) {
    pending.current?.abort();
    reviewPending.current?.abort();
    setRecap(null);
    const controller = new AbortController();
    pending.current = controller;
    setFilter(mode);
    setResult({ status: "pending" });
    try {
      const { source, seriesId, season, episode } = scope;
      const response = await fetch(demoEpisodeReleasePagePath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          source,
          seriesId,
          season,
          episode,
          filter: mode,
          page,
          pageSize,
          sessionId,
        }),
      });
      if (!response.ok) throw new Error("Page unavailable");
      const payload: unknown = await response.json();
      if (!controller.signal.aborted)
        setResult(readPage(payload, scope, mode, page, sessionId));
    } catch {
      if (!controller.signal.aborted) setResult({ status: "unavailable" });
    }
  }

  async function review(page: Page, row: Row) {
    reviewPending.current?.abort();
    const controller = new AbortController();
    reviewPending.current = controller;
    setRecap({ status: "pending" });
    try {
      const { source, seriesId, season, episode } = scope;
      const response = await fetch(demoEpisodeReleaseReviewPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          source,
          seriesId,
          season,
          episode,
          sessionId: page.sessionId,
          candidateId: row.id,
          reviewRef: row.reviewRef,
        }),
      });
      if (!response.ok) throw new Error("Review unavailable");
      const data = record(await response.json());
      if (controller.signal.aborted) return;
      const interruption = readInterruption(data);
      if (interruption) {
        setRecap({ status: interruption });
        return;
      }
      if (data?.status === "expired") {
        setRecap({ status: "expired" });
        return;
      }
      if (data?.status === "blocked") {
        const reason = demoEpisodeReviewBlockReasons.find(
          (item) => item === data.reason,
        );
        if (reason) {
          setRecap({ status: "blocked", reason });
          return;
        }
      }
      const checked = record(data?.candidate);
      const history = record(data?.fixtureHistory);
      const iso = /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/u;
      if (
        data?.status !== "review" ||
        data.provenance !== "synthetic-sonarr-release" ||
        data.effect !== "none" ||
        data.nativeQueue !== "not-checked" ||
        data.fixtureQueue !== "observed-clear" ||
        data.nativeHistory !== "not-checked" ||
        (history?.state !== "no-match" && history?.state !== "failed") ||
        typeof history.from !== "string" ||
        typeof history.before !== "string" ||
        !iso.test(history.from) ||
        !iso.test(history.before) ||
        Date.parse(history.before) - Date.parse(history.from) !== 86_400_000 ||
        typeof data.simulationRef !== "string" ||
        !demoReleaseSessionPattern.test(data.simulationRef) ||
        data.source !== source ||
        data.seriesId !== seriesId ||
        data.season !== season ||
        data.episode !== episode ||
        data.candidateId !== row.id ||
        data.scope !== "exact-episode" ||
        checked?.id !== row.id ||
        checked.match !== "exact" ||
        checked.decision !== "approved" ||
        checked.resolution !== row.resolution ||
        checked.customFormatScore !== row.customFormatScore ||
        data.potentialReplacement !== (page.existingFile !== undefined)
      )
        throw new Error("Invalid review");
      setRecap({
        status: "review",
        row,
        potentialReplacement: data.potentialReplacement,
        history: {
          state: history.state,
          from: history.from,
          before: history.before,
        },
        simulation: {
          source,
          seriesId,
          season,
          episode,
          sessionId: page.sessionId,
          candidateId: row.id,
          reviewRef: row.reviewRef,
          simulationRef: data.simulationRef,
        },
      });
    } catch {
      if (!controller.signal.aborted) setRecap({ status: "unavailable" });
    }
  }

  return (
    <section
      aria-label={
        compareFile
          ? t("demoEpisodeFileComparison", { episode })
          : t("demoEpisodeReleaseComparison")
      }
    >
      {result === null ||
      result.status === "expired" ||
      result.status === "unavailable" ||
      result.status === "limited" ||
      result.status === "timed-out" ||
      result.status === "cancelled" ? (
        <button type="button" onClick={() => void load(filter, 1)}>
          {compareFile
            ? t("demoEpisodeFileOpen", { episode })
            : t("demoEpisodeReleaseOpen")}
        </button>
      ) : null}
      {result?.status === "pending" ? (
        <>
          <p role="status">{t("demoWorksLoading")}</p>
          <button
            type="button"
            onClick={() => {
              pending.current?.abort();
              setResult({ status: "cancelled" });
            }}
          >
            {t("demoReadCancel")}
          </button>
        </>
      ) : null}
      {(result?.status === "limited" ||
        result?.status === "timed-out" ||
        result?.status === "cancelled") && (
        <p role="alert">{t(`demoRead-${result.status}`)}</p>
      )}
      {result?.status === "expired" ? (
        <p role="alert">{t("demoEpisodeReleaseExpired")}</p>
      ) : null}
      {result?.status === "unavailable" ? (
        <p role="alert">{t("demoEpisodeReleaseUnavailable")}</p>
      ) : null}
      {result?.status === "available" ? (
        <>
          {result.existingFile && (
            <div className="demo-source-filter">
              <strong>{t("demoEpisodeFileCurrent")}</strong>
              <p>{t(`demoEpisodeFileCutoff-${result.existingFile.cutoff}`)}</p>
              <p>
                {result.existingFile.resolution === null
                  ? t("demoEpisodeFileResolutionUnknown")
                  : t("demoEpisodeFileResolution", {
                      value: result.existingFile.resolution,
                    })}
              </p>
              <p>{declaredSize(t, result.existingFile.sizeBytes)}</p>
              <p>
                {result.existingFile.customFormatScore === null
                  ? t("demoEpisodeReleaseScoreUnknown")
                  : t("demoEpisodeReleaseScore", {
                      value: result.existingFile.customFormatScore,
                    })}
              </p>
              <p>{t("demoEpisodeFileNote")}</p>
            </div>
          )}
          <fieldset>
            <legend>{t("demoEpisodeReleaseFilter")}</legend>
            <button
              type="button"
              aria-pressed={filter === "compatible"}
              onClick={() => {
                if (filter !== "compatible") void load("compatible", 1);
              }}
            >
              {t("demoEpisodeReleaseCompatible")}
            </button>{" "}
            <button
              type="button"
              aria-pressed={filter === "all"}
              onClick={() => {
                if (filter !== "all") void load("all", 1);
              }}
            >
              {t("demoEpisodeReleaseAll")}
            </button>
          </fieldset>
          <p role="status">
            {t("demoEpisodeReleaseCounts", {
              compatible: result.counts.compatible,
              rejected: result.counts.rejected,
              broader: result.counts.broader,
              unconfirmed: result.counts.unconfirmed,
            })}
          </p>
          {result.candidates.length === 0 ? (
            <p>{t("demoEpisodeReleaseEmpty")}</p>
          ) : (
            <ul className="demo-film-copy-grid">
              {result.candidates.map((row) => (
                <li key={row.id}>
                  <strong>
                    {row.id} · {t(`demoEpisodeCandidateKind-${row.kind}`)}
                  </strong>
                  <p>{t(`demoEpisodeCandidateMatch-${row.match}`)}</p>
                  <p>{t(`demoFilmCandidateState-${row.decision}`)}</p>
                  <p>
                    {row.resolution === null
                      ? t("demoEpisodeReleaseResolutionUnknown")
                      : t("demoEpisodeReleaseResolution", {
                          value: row.resolution,
                        })}
                  </p>
                  <p>
                    {row.customFormatScore === null
                      ? t("demoEpisodeReleaseScoreUnknown")
                      : t("demoEpisodeReleaseScore", {
                          value: row.customFormatScore,
                        })}
                  </p>
                  {compareFile && (
                    <>
                      <p>{declaredSize(t, row.advertisedSizeBytes)}</p>
                      {row.differences ? (
                        <>
                          <p>
                            {row.differences.resolutionDelta === null
                              ? t("demoEpisodeFileResolutionDeltaUnknown")
                              : t("demoEpisodeFileResolutionDelta", {
                                  title:
                                    (row.differences.resolutionDelta > 0
                                      ? "+"
                                      : "") + row.differences.resolutionDelta,
                                })}
                          </p>
                          <p>
                            {declaredSize(
                              t,
                              row.differences.sizeDeltaBytes,
                              true,
                            )}
                          </p>
                          <p>
                            {row.differences.scoreDelta === null
                              ? t("demoEpisodeFileScoreDeltaUnknown")
                              : t("demoEpisodeFileScoreDelta", {
                                  title:
                                    (row.differences.scoreDelta > 0
                                      ? "+"
                                      : "") + row.differences.scoreDelta,
                                })}
                          </p>
                        </>
                      ) : (
                        <p>{t("demoEpisodeFileNoExactDifference")}</p>
                      )}
                    </>
                  )}
                  {row.reasons?.map((reason) => (
                    <p key={reason}>{t(`demoFilmCandidateReason-${reason}`)}</p>
                  ))}
                  <button
                    type="button"
                    onClick={() => void review(result, row)}
                  >
                    {t("demoEpisodeReviewButton", { title: row.id })}
                  </button>
                  <DemoEpisodeBatchPick
                    t={t}
                    slot={{
                      label: `${scope.source} · ${seriesLabel ?? t("demoEpisodeBatchSeries", { number: scope.seriesId })} · ${episode} · ${row.id}`,
                      choice: {
                        source: scope.source,
                        seriesId: scope.seriesId,
                        season: scope.season,
                        episode: scope.episode,
                        sessionId: result.sessionId,
                        candidateId: row.id,
                        reviewRef: row.reviewRef,
                      },
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {recap && (
            <section
              aria-label={t("demoEpisodeReviewTitle")}
              className="demo-source-filter"
            >
              {recap.status === "review" ? (
                <div role="status">
                  <strong>
                    {t("demoEpisodeReviewReady", {
                      title: recap.row.id,
                      episode,
                    })}
                  </strong>
                  <p>{t("demoEpisodeReviewNoAction")}</p>
                  <p>
                    {t(
                      recap.history.state === "failed"
                        ? "demoEpisodeReviewHistoryFailed"
                        : "demoEpisodeReviewHistoryNoMatch",
                      {
                        historyFrom: recap.history.from.slice(0, 10),
                        historyBefore: recap.history.before.slice(0, 10),
                      },
                    )}
                  </p>
                  {recap.potentialReplacement && (
                    <p>{t("demoEpisodeReviewReplacement")}</p>
                  )}
                  <DemoEpisodeSimulationConfirmation
                    choice={recap.simulation}
                    t={t}
                  />
                </div>
              ) : recap.status === "blocked" ? (
                <p role="alert">
                  {t(`demoEpisodeReviewBlocked-${recap.reason}`)}
                </p>
              ) : recap.status === "pending" ? (
                <>
                  <p role="status">{t("demoWorksLoading")}</p>
                  <button
                    type="button"
                    onClick={() => {
                      reviewPending.current?.abort();
                      setRecap({ status: "cancelled" });
                    }}
                  >
                    {t("demoReadCancel")}
                  </button>
                </>
              ) : recap.status === "limited" ||
                recap.status === "timed-out" ||
                recap.status === "cancelled" ? (
                <p role="alert">{t(`demoRead-${recap.status}`)}</p>
              ) : (
                <p role="alert">
                  {t(
                    recap.status === "expired"
                      ? "demoEpisodeReviewExpired"
                      : "demoEpisodeReviewUnavailable",
                  )}
                </p>
              )}
              {recap.status === "expired" || recap.status === "unavailable" ? (
                <button type="button" onClick={() => void load(filter, 1)}>
                  {t("demoEpisodeReviewRestart")}
                </button>
              ) : null}
            </section>
          )}
          <p role="status">
            {t("demoReleasePageNumber", { value: result.number })}
          </p>
          <button
            type="button"
            disabled={result.number === 1}
            onClick={() =>
              void load(filter, result.number - 1, result.sessionId)
            }
          >
            {t("demoReleasePagePrevious")}
          </button>{" "}
          <button
            type="button"
            disabled={!result.hasNext}
            onClick={() =>
              void load(filter, result.number + 1, result.sessionId)
            }
          >
            {t("demoReleasePageNext")}
          </button>
        </>
      ) : null}
    </section>
  );
}
