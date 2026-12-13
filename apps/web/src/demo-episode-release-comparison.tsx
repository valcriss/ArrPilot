import {
  demoCandidateDecisions,
  demoCandidateReasons,
  demoEpisodeReleasePagePath,
  demoFilmResolutions,
  demoReleaseSessionPattern,
  type DemoEpisodeCandidateScopes,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";

type Filter = "compatible" | "all";
type Row = DemoEpisodeCandidateScopes["candidates"][number] & {
  decision: (typeof demoCandidateDecisions)[number];
  reasons: (typeof demoCandidateReasons)[number][] | null;
  resolution: (typeof demoFilmResolutions)[number] | null;
  customFormatScore: number | null;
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
};
type View = Page | { status: "pending" | "unavailable" | "expired" } | null;
const pageSize = 2;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readPage(
  raw: unknown,
  scope: DemoEpisodeCandidateScopes,
  filter: Filter,
  page: number,
  ticket?: string,
): View {
  const x = record(raw);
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
      (v) => !Number.isInteger(v) || v < 0 || v > scope.candidates.length,
    )
  )
    return { status: "unavailable" };
  const candidates: Row[] = [];
  for (const raw of x.candidates as unknown[]) {
    const row = record(raw);
    const declared = scope.candidates.find(({ id }) => id === row?.id);
    if (
      !row ||
      !declared ||
      declared.kind !== row.kind ||
      declared.match !== row.match ||
      candidates.some(({ id }) => id === declared.id)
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
      (score !== null &&
        (typeof score !== "number" ||
          !Number.isInteger(score) ||
          score < -2147483648 ||
          score > 2147483647)) ||
      (row.reasons !== null &&
        (reasons === null ||
          reasons.length > demoCandidateReasons.length ||
          reasons.some((reason) => reason === undefined))) ||
      (filter === "compatible" &&
        (decision !== "approved" || declared.match !== "exact"))
    )
      return { status: "unavailable" };
    candidates.push({
      ...declared,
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
  };
}

export function DemoEpisodeReleaseComparison({
  scope,
  t,
}: {
  scope: DemoEpisodeCandidateScopes;
  t: Copy;
}) {
  const [result, setResult] = useState<View>(null);
  const [filter, setFilter] = useState<Filter>("compatible");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load(mode: Filter, page: number, sessionId?: string) {
    pending.current?.abort();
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

  return (
    <section aria-label={t("demoEpisodeReleaseComparison")}>
      {result === null ||
      result.status === "expired" ||
      result.status === "unavailable" ? (
        <button type="button" onClick={() => void load(filter, 1)}>
          {t("demoEpisodeReleaseOpen")}
        </button>
      ) : null}
      {result?.status === "pending" ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : null}
      {result?.status === "expired" ? (
        <p role="alert">{t("demoEpisodeReleaseExpired")}</p>
      ) : null}
      {result?.status === "unavailable" ? (
        <p role="alert">{t("demoEpisodeReleaseUnavailable")}</p>
      ) : null}
      {result?.status === "available" ? (
        <>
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
                  {row.reasons?.map((reason) => (
                    <p key={reason}>{t(`demoFilmCandidateReason-${reason}`)}</p>
                  ))}
                </li>
              ))}
            </ul>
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
