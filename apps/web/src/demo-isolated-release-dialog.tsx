import { useEffect, useId, useRef, useState } from "react";
import type { DemoMissingSearchRow } from "@arrpilot/core";
import { readInterruption } from "./demo-read-message";
import type { Copy } from "./i18n";

const scopes = ["film", "episode", "pack"] as const;
const decisions = ["approved", "rejected", "temporary", "unverified"] as const;
type ReleaseRow = {
  rank: number;
  scope: (typeof scopes)[number];
  decision: (typeof decisions)[number];
  qualityId: number | null;
  customFormatScore: number | null;
  sizeBytes: number | null;
  rejectionCount: number | null;
};
const filters = ["all", "compatible", "rejected", "pack"] as const;
type Filter = (typeof filters)[number];
const pageSize = 10;
const sessionPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
type Query = { filter: Filter; page: number; sessionId?: string };
type Result = {
  status: "empty" | "observed" | "partial";
  rows: ReleaseRow[];
  omitted: number;
  total: number;
  sessionId: string;
};

function record(raw: unknown) {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}
function integer(
  raw: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): raw is number {
  return (
    typeof raw === "number" &&
    Number.isSafeInteger(raw) &&
    raw >= min &&
    raw <= max
  );
}
function nullableInt(
  raw: unknown,
  min: number,
  max?: number,
): raw is number | null {
  return raw === null || integer(raw, min, max);
}
function decode(raw: unknown, film: boolean, query: Query): Result | null {
  const x = record(raw);
  if (
    !x ||
    (x.status !== "empty" &&
      x.status !== "observed" &&
      x.status !== "partial") ||
    !Array.isArray(x.rows) ||
    x.feedHealth !== "unverified" ||
    typeof x.sessionId !== "string" ||
    !sessionPattern.test(x.sessionId) ||
    (query.sessionId !== undefined && x.sessionId !== query.sessionId) ||
    x.page !== query.page ||
    x.pageSize !== pageSize ||
    x.filter !== query.filter ||
    !integer(x.total, 0, 120) ||
    !integer(x.omitted, 0, 120) ||
    x.rows.length !==
      Math.max(0, Math.min(pageSize, x.total - (query.page - 1) * pageSize)) ||
    x.total + x.omitted > 120 ||
    (x.status === "empty" && x.total !== 0) ||
    (x.status === "observed" && query.filter === "all" && x.total === 0) ||
    (x.status === "partial") !== x.omitted > 0
  )
    return null;
  const rows: ReleaseRow[] = [];
  let previousRank = 0;
  for (const rawRow of x.rows as unknown[]) {
    const row = record(rawRow);
    const scope = scopes.find((value) => value === row?.scope);
    const decision = decisions.find((value) => value === row?.decision);
    if (
      !row ||
      !scope ||
      (scope === "film") !== film ||
      !decision ||
      !integer(row.rank, previousRank + 1, 120) ||
      !nullableInt(row.qualityId, 1, 2_147_483_647) ||
      !nullableInt(row.customFormatScore, -2_147_483_648, 2_147_483_647) ||
      !nullableInt(row.sizeBytes, 0) ||
      !nullableInt(row.rejectionCount, 0, 32)
    )
      return null;
    previousRank = row.rank;
    rows.push({
      rank: row.rank,
      scope,
      decision,
      qualityId: row.qualityId,
      customFormatScore: row.customFormatScore,
      sizeBytes: row.sizeBytes,
      rejectionCount: row.rejectionCount,
    });
  }
  return {
    status: x.status,
    rows,
    omitted: x.omitted,
    sessionId: x.sessionId,
    total: x.total,
  };
}

export function canCompareIsolatedRelease(row: DemoMissingSearchRow) {
  return (
    (row.source === "radarr-main" && row.season === null) ||
    (row.source === "sonarr-main" &&
      row.season !== null &&
      row.episode !== null)
  );
}

type State =
  | { status: "pending" | "unavailable" }
  | {
      status: "interrupted";
      reason: NonNullable<ReturnType<typeof readInterruption>>;
    }
  | Result;

export function DemoIsolatedReleaseDialog({
  row,
  label,
  t,
  close,
}: {
  row: DemoMissingSearchRow;
  label: string;
  t: Copy;
  close: () => void;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [query, setQuery] = useState<Query>({ filter: "all", page: 1 });
  const [result, setResult] = useState<State>({ status: "pending" });
  const [navigating, setNavigating] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => {
      request.current?.abort();
      // Removing an open dialog returns focus to the previous control.
      // Avoid firing an asynchronous close event during StrictMode cleanup.
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    request.current = abort;
    const film = row.season === null;
    const target = film
      ? { kind: "film", movieId: row.mediaId }
      : {
          kind: "episode",
          seriesId: row.mediaId,
          seasonNumber: row.season,
          episodeNumber: row.episode,
        };
    void fetch("/api/v1/demo/library/isolated-release-page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: row.source, target, ...query, pageSize }),
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const value: unknown = await response.json();
        const reason = readInterruption(record(value));
        return reason
          ? { status: "interrupted" as const, reason }
          : decode(value, film, query);
      })
      .then(
        (value) => {
          if (!abort.signal.aborted) {
            setResult(value ?? { status: "unavailable" });
            setNavigating(false);
          }
        },
        () => {
          if (!abort.signal.aborted) {
            setResult({ status: "unavailable" });
            setNavigating(false);
          }
        },
      );
    return () => abort.abort();
  }, [row, query]);
  function navigate(filter: Filter, page: number) {
    if (navigating || !("rows" in result) || page < 1) return;
    if (filter === query.filter && page === query.page) return;
    if (page > 1 && (page - 1) * pageSize >= result.total) return;
    request.current?.abort();
    setNavigating(true);
    setQuery({ filter, page, sessionId: result.sessionId });
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      className="demo-isolated-release-dialog"
      onClose={() => {
        request.current?.abort();
        close();
      }}
    >
      <h3 id={title}>{t("demoIsolatedReleaseHeading", { title: label })}</h3>
      <p>{t("demoIsolatedReleaseNote")}</p>
      <form method="dialog">
        <button>{t("demoIsolatedReleaseClose")}</button>
      </form>
      {"rows" in result && result.status !== "empty" && (
        <>
          <label>
            {t("demoIsolatedReleaseFilter")}
            <select
              value={query.filter}
              aria-disabled={navigating}
              onChange={(event) => {
                const filter = filters.find((f) => f === event.target.value);
                if (filter !== undefined) navigate(filter, 1);
              }}
            >
              {filters
                .filter((f) => f !== "pack" || row.season !== null)
                .map((filter) => (
                  <option key={filter} value={filter}>
                    {t(`demoIsolatedReleaseFilter-${filter}`)}
                  </option>
                ))}
            </select>
          </label>
          {result.total > pageSize && (
            <nav aria-label={t("demoIsolatedReleasePagination")}>
              <button
                type="button"
                aria-disabled={navigating || query.page <= 1}
                onClick={() => navigate(query.filter, query.page - 1)}
              >
                {t("demoIsolatedReleasePrevious")}
              </button>
              <span>
                {t("demoIsolatedReleasePage", {
                  value: query.page,
                  total: Math.ceil(result.total / pageSize),
                })}
              </span>
              <button
                type="button"
                aria-disabled={
                  navigating || query.page * pageSize >= result.total
                }
                onClick={() => navigate(query.filter, query.page + 1)}
              >
                {t("demoIsolatedReleaseNext")}
              </button>
            </nav>
          )}
        </>
      )}
      {navigating || result.status === "pending" ? (
        <p role="status">{t("demoIsolatedReleasePending")}</p>
      ) : result.status === "unavailable" || result.status === "interrupted" ? (
        <p role="alert">{t("demoIsolatedReleaseUnavailable")}</p>
      ) : "rows" in result ? (
        <>
          {result.status === "empty" && (
            <p role="status">{t("demoIsolatedReleaseEmpty")}</p>
          )}
          {result.status === "partial" && (
            <p role="status">
              {t("demoIsolatedReleasePartial", { value: result.omitted })}
            </p>
          )}
          {result.status !== "empty" && result.total === 0 && (
            <p role="status">{t("demoIsolatedReleaseNoMatch")}</p>
          )}
          <ol className="demo-film-copy-grid">
            {result.rows.map((item) => (
              <li key={item.rank}>
                <strong>
                  {t("demoIsolatedReleaseRank", { value: item.rank })} ·{" "}
                  {t(`demoIsolatedReleaseScope-${item.scope}`)}
                </strong>
                <p>{t(`demoIsolatedReleaseDecision-${item.decision}`)}</p>
                <ul>
                  <li>
                    {item.qualityId === null
                      ? t("demoIsolatedReleaseQualityUnknown")
                      : t("demoIsolatedReleaseQuality", {
                          value: item.qualityId,
                        })}
                  </li>
                  <li>
                    {item.customFormatScore === null
                      ? t("demoFilmCandidateScoreUnknown")
                      : t("demoFilmCandidateScore", {
                          value: item.customFormatScore,
                        })}
                  </li>
                  <li>
                    {item.sizeBytes === null
                      ? t("demoFilmCandidateAdvertisedSizeUnknown")
                      : t("demoFilmCandidateBytes", { value: item.sizeBytes })}
                  </li>
                  {item.rejectionCount !== null && item.rejectionCount > 0 && (
                    <li>
                      {t("demoIsolatedReleaseRejections", {
                        value: item.rejectionCount,
                      })}
                    </li>
                  )}
                </ul>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </dialog>
  );
}
