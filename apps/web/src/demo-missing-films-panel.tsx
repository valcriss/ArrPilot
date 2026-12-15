import {
  canCompareIsolatedRelease,
  DemoIsolatedReleaseDialog,
} from "./demo-isolated-release-dialog";
import { Panel } from "@arrpilot/ui";
import {
  demoMissingEpisodesPath,
  demoMissingFilmsPath,
  demoSeasonSorts,
  filterDemoSeasons,
  type DemoSeasonQuery,
  demoMissingEpisodeStates,
  demoMissingDecisionReasons,
  demoMissingFilmStates,
  filterDemoMissingRows,
  demoCandidateFilters,
  defaultDemoCandidateFilter,
  filterDemoFilmCandidates,
  isDemoCandidateFilter,
  isDemoGenre,
  type DemoGenre,
  projectDemoMissingFilms,
  projectDemoMissingEpisodes,
  type DemoMissingSearchQuery,
  type DemoMissingSearchRow,
  readDemoMissingEpisodes,
  readDemoMissingFilms,
  type DemoMissingEpisodes,
  type DemoMissingFilms,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import { DemoEpisodeReleaseComparison } from "./demo-episode-release-comparison";
import { DemoReleasePages } from "./demo-release-pages";
import type { DemoSeriesSelection } from "./demo-series-panel";
import type { Copy } from "./i18n";

type View = "films" | "episodes";
type Row = DemoMissingSearchRow;
type Report = Pick<DemoMissingFilms, "asOf" | "sources"> & {
  rows: Row[];
  seasons?: DemoMissingEpisodes["seasons"];
  seriesStates?: DemoMissingEpisodes["seriesStates"];
  comparisons?: DemoMissingEpisodes["comparisons"];
  candidateScopes?: DemoMissingEpisodes["candidateScopes"];
  collections?: DemoMissingFilms["collections"];
  quality?: DemoMissingFilms["quality"];
  qualitySummary?: DemoMissingFilms["qualitySummary"];
  qualityComparisons?: DemoMissingFilms["qualityComparisons"];
  candidateComparisons?: DemoMissingFilms["candidateComparisons"];
  candidateObservation?: DemoMissingFilms["candidateObservation"];
  works?: DemoMissingFilms["works"];
};

function projectReport(view: View, payload: unknown): Report | null {
  if (view === "films") {
    const data = readDemoMissingFilms(payload);
    return data && { ...data, rows: projectDemoMissingFilms(data) };
  }
  const data = readDemoMissingEpisodes(payload);
  return data && { ...data, rows: projectDemoMissingEpisodes(data) };
}

function rowTitle(row: Row): string {
  return row.season === null
    ? row.title
    : row.title +
        " · S" +
        String(row.season).padStart(2, "0") +
        "E" +
        String(row.episode).padStart(2, "0");
}

export function DemoMissingMediaPanel({
  t,
  view,
  initialSeries,
  compareReleases = false,
}: {
  t: Copy;
  view: View;
  initialSeries?: DemoSeriesSelection | undefined;
  compareReleases?: boolean;
}) {
  const [series, setSeries] = useState(initialSeries);
  const [open, setOpen] = useState(series !== undefined);
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    if (initialSeries !== undefined) summary.current?.focus();
  }, [initialSeries]);

  return (
    <details
      className="demo-works"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={summary}>
        {t(view === "films" ? "demoMissingOpen" : "demoMissingEpisodesOpen")}
      </summary>
      {open && (
        <MissingDetails
          key={series === undefined ? "all" : "series"}
          view={view}
          t={t}
          series={series}
          compareReleases={compareReleases}
          clearSeries={() => {
            summary.current?.focus();
            setSeries(undefined);
          }}
        />
      )}
    </details>
  );
}

function MissingDetails({
  t,
  view,
  series,
  compareReleases,
  clearSeries,
}: {
  t: Copy;
  view: View;
  series: DemoSeriesSelection | undefined;
  compareReleases: boolean;
  clearSeries: () => void;
}) {
  const [state, setState] = useState<Report | "error" | null>(null);
  const title = t(
    view === "films" ? "demoMissingTitle" : "demoMissingEpisodesTitle",
  );
  useEffect(() => {
    const controller = new AbortController();
    const path =
      view === "films" ? demoMissingFilmsPath : demoMissingEpisodesPath;
    void fetch(path, { signal: controller.signal, cache: "no-store" })
      .then(async (response) =>
        response.ok ? projectReport(view, await response.json()) : null,
      )
      .then(
        (result) => {
          if (!controller.signal.aborted) setState(result ?? "error");
        },
        () => {
          if (!controller.signal.aborted) setState("error");
        },
      );
    return () => controller.abort();
  }, [view]);
  const labels = {
    eligible: t("demoMissingEligible"),
    unmonitored: t("demoMissingUnmonitored"),
    upcoming: t("demoMissingUpcoming"),
    unknown: t(
      view === "films" ? "demoMissingUnknown" : "demoMissingAirDateUnknown",
    ),
    "in-progress": t("demoMissingTransferring"),
    "transfer-unknown": t("demoMissingTransferUnknown"),
    special: t("demoMissingSpecial"),
  };
  const scopedSeries =
    state && state !== "error" && series !== undefined
      ? state.seriesStates?.find(
          (entry) =>
            entry.source === series.source &&
            entry.series.id === series.seriesId &&
            entry.episodesObservation !== "unavailable",
        )
      : undefined;
  let report = state;
  if (state && state !== "error" && series !== undefined) {
    // Resolve both identifiers against the newly authorized report. Never
    // broaden a stale selection to every series on that or another source.
    report = scopedSeries
      ? {
          asOf: state.asOf,
          sources: state.sources.filter(({ id }) => id === series.source),
          rows: state.rows.filter(
            (row) =>
              row.source === series.source && row.mediaId === series.seriesId,
          ),
          seasons: (state.seasons ?? []).filter(
            (row) =>
              row.source === series.source && row.series.id === series.seriesId,
          ),
          seriesStates: [scopedSeries],
          candidateScopes: (state.candidateScopes ?? []).filter(
            (row) =>
              row.source === series.source && row.seriesId === series.seriesId,
          ),
        }
      : "error";
  }

  return (
    <Panel title={title} note={t("demoMissingNote")}>
      {series !== undefined && (
        <div className="demo-shortcut-scope">
          {scopedSeries && (
            <strong>
              {scopedSeries.series.title} · {scopedSeries.source} · #
              {scopedSeries.series.id}
            </strong>
          )}
          <button type="button" className="link" onClick={clearSeries}>
            {t("demoMissingSeriesClear")}
          </button>
        </div>
      )}
      {report === null ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : report === "error" ? (
        <p role="alert">
          {t(
            series === undefined
              ? "demoWorksError"
              : "demoMissingSeriesUnavailable",
          )}
        </p>
      ) : (
        <MissingResult
          state={report}
          labels={labels}
          view={view}
          t={t}
          title={title}
          compareReleases={compareReleases}
          series={series}
        />
      )}
    </Panel>
  );
}

function MissingResult({
  compareReleases,
  state,
  labels,
  view,
  t,
  title,
  series,
}: {
  state: Report;
  compareReleases: boolean;
  labels: Record<Row["state"], string>;
  view: View;
  t: Copy;
  title: string;
  series: DemoSeriesSelection | undefined;
}) {
  const [all, setAll] = useState(series !== undefined);
  const [source, setSource] = useState(series?.source ?? "");
  const [seriesFilter, setSeriesFilter] = useState(
    series === undefined ? "" : String(series.seriesId),
  );
  const [seasonFilter, setSeasonFilter] = useState("");
  const [selectedState, setSelectedState] = useState("");
  const [year, setYear] = useState("");
  const [selectedGenre, setSelectedGenre] = useState("");
  const [monitoring, setMonitoring] = useState("");
  const [sort, setSort] = useState("");
  const [selectedReason, setSelectedReason] = useState("");
  const [ageFilter, setAgeFilter] = useState("");
  const presentReasons = new Set(state.rows.map((row) => row.reason));
  const reasons = demoMissingDecisionReasons.filter((value) =>
    presentReasons.has(value),
  );
  const reason = reasons.find((value) => value === selectedReason);
  const ageOptions = [0, 7, 30, 90, 365];
  const minAgeDays = ageOptions.find((value) => String(value) === ageFilter);
  const reasonLabels = missingReasonLabels(t);
  const statuses =
    view === "films" ? demoMissingFilmStates : demoMissingEpisodeStates;
  const status = statuses.find((value) => value === selectedState);
  const years = [...new Set(state.rows.map((row) => row.year))].sort(
    (a, b) => b - a,
  );
  const genres = [
    ...new Set(
      state.rows.flatMap((row) =>
        source === "" || row.source === source ? (row.genres ?? []) : [],
      ),
    ),
  ].sort();
  const genre = genres.find((value) => value === selectedGenre);
  const episodeScope = view === "episodes" && source !== "";
  const seriesOptions = episodeScope
    ? (state.seriesStates ?? [])
        .filter((row) => row.source === source)
        .map(({ series }) => series)
    : [];
  const seriesId = seriesOptions.find(
    ({ id }) => String(id) === seriesFilter,
  )?.id;
  const seasonOptions = episodeScope
    ? [
        ...new Set(
          state.rows.flatMap((row) =>
            row.source === source &&
            row.season !== null &&
            (seriesId === undefined || row.mediaId === seriesId)
              ? [row.season]
              : [],
          ),
        ),
      ].sort((a, b) => a - b)
    : [];
  const season = seasonOptions.find((value) => String(value) === seasonFilter);
  const query: DemoMissingSearchQuery = {
    ...(source === "" ? {} : { source }),
    ...(seriesId === undefined ? {} : { seriesId }),
    ...(season === undefined ? {} : { season }),
    ...(year === "" ? {} : { year: Number(year) }),
    ...(genre === undefined ? {} : { genre }),
    ...(reason === undefined ? {} : { reason }),
    ...(minAgeDays === undefined ? {} : { minAgeDays }),
    ...(monitoring === "" ? {} : { monitored: monitoring === "true" }),
    ...(sort === "date-asc" || sort === "date-desc" ? { sort } : {}),
    ...(!all
      ? { state: "eligible" as const }
      : status === undefined
        ? {}
        : { state: status }),
  };
  const rows = filterDemoMissingRows(state.rows, query);
  const eligible = rows.filter((row) => row.state === "eligible");
  const qualityRows = state.quality?.filter(
    (row) => source === "" || row.source === source,
  );
  const qualitySummary = state.qualitySummary?.filter(
    (row) => source === "" || row.source === source,
  );
  const unavailableQueues = state.sources.filter(
    ({ queueObservation }) => queueObservation === "unavailable",
  );
  const emptyCollections = state.sources.filter(
    ({ collectionsObservation }) => collectionsObservation === "empty",
  );
  const unavailableCollections = state.sources.filter(
    ({ collectionsObservation }) => collectionsObservation === "unavailable",
  );
  const unavailable = state.sources.filter(
    ({ status }) => status === "unavailable",
  );
  return (
    <div>
      <p>
        {t("demoMissingAsOf")} <time dateTime={state.asOf}>{state.asOf}</time>
      </p>
      {unavailable.length > 0 && (
        <p role="status">
          {t("demoUnavailableSources")}{" "}
          {unavailable.map(({ id }) => id).join(", ")}
        </p>
      )}
      {unavailableQueues.length > 0 && (
        <p role="status">
          {t("demoMissingQueueUnavailable")}{" "}
          {unavailableQueues.map(({ id }) => id).join(", ")}
        </p>
      )}
      <fieldset className="demo-missing-filters">
        <legend>{t("demoMissingFilters")}</legend>
        <label>
          {t("demoMissingSourceFilter")}{" "}
          <select
            disabled={series !== undefined}
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              setSelectedGenre("");
              setSeriesFilter("");
              setSeasonFilter("");
            }}
          >
            <option value="">{t("demoMissingAny")}</option>
            {state.sources.map(({ id }) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        {view === "episodes" && (
          <>
            <label>
              {t("demoMissingSeriesFilter")}{" "}
              <select
                disabled={
                  series !== undefined ||
                  !episodeScope ||
                  seriesOptions.length === 0
                }
                value={seriesId ?? ""}
                onChange={(event) => {
                  setSeriesFilter(event.target.value);
                  setSeasonFilter("");
                }}
              >
                <option value="">{t("demoMissingAny")}</option>
                {seriesOptions.map(({ id, title }) => (
                  <option value={id} key={id}>
                    {title + " · #" + id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("demoMissingSeasonFilter")}{" "}
              <select
                disabled={!episodeScope || seasonOptions.length === 0}
                value={season ?? ""}
                onChange={(event) => setSeasonFilter(event.target.value)}
              >
                <option value="">{t("demoMissingAny")}</option>
                {seasonOptions.map((value) => (
                  <option value={value} key={value}>
                    {value === 0 ? t("demoMissingSpecial") : value}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          {t("demoMissingStateFilter")}{" "}
          <select
            value={all ? selectedState : "eligible"}
            onChange={(event) => {
              const value = event.target.value;
              setSelectedState(value);
              setAll(value !== "eligible");
            }}
          >
            <option value="">{t("demoMissingAny")}</option>
            {statuses.map((status) => (
              <option value={status} key={status}>
                {labels[status]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("demoMissingYearFilter")}{" "}
          <select
            value={year}
            onChange={(event) => setYear(event.target.value)}
          >
            <option value="">{t("demoMissingAny")}</option>
            {years.map((year) => (
              <option key={year}>{year}</option>
            ))}
          </select>
        </label>
        <label>
          {t("demoMissingGenreFilter")}{" "}
          <select
            value={genre ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setSelectedGenre(isDemoGenre(value) ? value : "");
            }}
          >
            <option value="">{t("demoMissingAny")}</option>
            {genres.map((value) => (
              <option value={value} key={value}>
                {genreLabel(value, t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("demoMissingMonitoringFilter")}{" "}
          <select
            value={monitoring}
            onChange={(event) => setMonitoring(event.target.value)}
          >
            <option value="">{t("demoMissingAny")}</option>
            <option value="true">{t("demoMissingMonitored")}</option>
            <option value="false">{t("demoMissingUnmonitored")}</option>
          </select>
        </label>
        <label>
          {t("demoMissingCauseFilter")}{" "}
          <select
            value={selectedReason}
            onChange={(event) => setSelectedReason(event.target.value)}
          >
            <option value="">{t("demoMissingAny")}</option>
            {reasons.map((value) => (
              <option value={value} key={value}>
                {reasonLabels[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("demoMissingAgeFilter")}{" "}
          <select
            value={ageFilter}
            onChange={(event) => setAgeFilter(event.target.value)}
          >
            <option value="">{t("demoMissingAny")}</option>
            {ageOptions.map((value) => (
              <option value={value} key={value}>
                {value === 0
                  ? t("demoMissingAgeKnown")
                  : t("demoMissingAgeAtLeast", { value })}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("demoMissingSortFilter")}{" "}
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="">{t("demoMissingDefaultSort")}</option>
            <option value="date-asc">{t("demoMissingOldestFirst")}</option>
            <option value="date-desc">{t("demoMissingNewestFirst")}</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={(event) => {
              setAll(event.target.checked);
              setSelectedState("");
            }}
          />{" "}
          {t("demoMissingShowAll")}
        </label>
      </fieldset>
      <p>{t("demoMissingCount", { value: eligible.length })}</p>
      {rows.length === 0 ? (
        <p>{t("demoMissingEmpty")}</p>
      ) : (
        <MissingMediaTable
          compareReleases={compareReleases}
          rows={rows}
          title={title}
          view={view}
          labels={labels}
          t={t}
        />
      )}
      {state.works !== undefined && rows.length > 0 && (
        <MissingFilmWorks
          works={state.works}
          rows={rows}
          labels={labels}
          t={t}
        />
      )}
      {state.comparisons !== undefined && state.comparisons.length > 0 && (
        <EpisodeComparisons comparisons={state.comparisons} rows={rows} t={t} />
      )}
      {state.candidateScopes && (
        <EpisodeCandidateScopes
          scopes={state.candidateScopes}
          rows={rows}
          t={t}
        />
      )}
      {qualitySummary && qualitySummary.length > 0 && (
        <FilmQualitySummary rows={qualitySummary} t={t} />
      )}
      {qualityRows && qualityRows.length > 0 && (
        <FilmQuality rows={qualityRows} t={t} />
      )}
      {state.quality && state.qualityComparisons && (
        <FilmCopyComparison
          comparisons={state.qualityComparisons}
          rows={state.quality}
          source={source}
          t={t}
        />
      )}
      {state.quality &&
        state.candidateComparisons &&
        state.candidateObservation && (
          <FilmCandidateComparison
            comparisons={state.candidateComparisons}
            observation={state.candidateObservation}
            rows={state.quality}
            source={source}
            t={t}
          />
        )}
      <p>
        {t(
          series === undefined
            ? "demoMissingSummariesUnfiltered"
            : "demoMissingSeriesSummaries",
        )}
      </p>
      {unavailableCollections.length > 0 && (
        <p role="status">
          {t("demoMissingCollectionsUnavailable")}{" "}
          {unavailableCollections.map(({ id }) => id).join(", ")}
        </p>
      )}
      {emptyCollections.length > 0 && (
        <p role="status">
          {t("demoMissingCollectionsEmpty")}{" "}
          {emptyCollections.map(({ id }) => id).join(", ")}
        </p>
      )}
      {state.collections !== undefined && state.collections.length > 0 && (
        <FilmCollections
          collections={state.collections}
          labels={labels}
          t={t}
        />
      )}
      {state.seriesStates !== undefined && state.seriesStates.length > 0 && (
        <SeriesLifecycles rows={state.seriesStates} t={t} />
      )}
      {state.seasons !== undefined && (
        <SeasonCompleteness
          seasons={state.seasons}
          scope={{
            ...(source === "" ? {} : { source }),
            ...(seriesId === undefined ? {} : { seriesId }),
            ...(season === undefined ? {} : { season }),
          }}
          t={t}
        />
      )}
    </div>
  );
}

function genreLabel(genre: DemoGenre, t: Copy): string {
  return t(`demoGenre.${genre}`);
}

function missingReasonLabels(t: Copy): Record<Row["reason"], string> {
  return {
    "eligible-date-reached": t("demoReasonDateReached"),
    "file-in-transfer": t("demoReasonFileInTransfer"),
    "transfer-not-verified": t("demoMissingTransferUnknown"),
    "date-not-reached": t("demoReasonDateNotReached"),
    "no-title-monitoring": t("demoReasonTitleNotMonitored"),
    "no-episode-monitoring": t("demoReasonEpisodeNotMonitored"),
    "special-episode": t("demoReasonSpecialEpisode"),
    "no-release-policy": t("demoReasonReleasePolicyUnknown"),
    "no-date-for-policy": t("demoReasonReleaseDateUnknown"),
    "no-broadcast-date": t("demoReasonAirDateUnknown"),
  };
}

function MissingMediaTable({
  compareReleases,
  rows,
  title,
  view,
  labels,
  t,
}: {
  rows: Row[];
  compareReleases: boolean;
  title: string;
  view: View;
  labels: Record<Row["state"], string>;
  t: Copy;
}) {
  const [selectedRelease, selectRelease] = useState<Row | null>(null);
  const reasonLabels = missingReasonLabels(t);
  const dateLabels: Record<Row["dateSources"][number], string> = {
    theatrical: t("demoDateSourceTheatrical"),
    digital: t("demoDateSourceDigital"),
    physical: t("demoDateSourcePhysical"),
    broadcast: t("demoDateSourceBroadcast"),
  };
  return (
    <>
      <p className="demo-missing-table-note">{t("demoMissingAgeNote")}</p>
      <div
        className="demo-missing-table-scroll"
        role="region"
        aria-label={title}
        tabIndex={0}
      >
        <table className="demo-missing-table" aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{t("demoMissingTableTitle")}</th>
              <th scope="col">{t("demoMissingSourceFilter")}</th>
              <th scope="col">{t("demoMissingYearFilter")}</th>
              <th scope="col">{t("demoMissingStateFilter")}</th>
              <th scope="col">{t("demoMissingMonitoringFilter")}</th>
              <th scope="col">
                {t(
                  view === "films"
                    ? "demoMissingEligibilityDate"
                    : "demoMissingAirDate",
                )}
              </th>
              <th scope="col">{t("demoMissingDaysSinceDate")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={
                  row.source +
                  ":" +
                  row.mediaId +
                  ":" +
                  row.season +
                  ":" +
                  row.episode
                }
              >
                <th scope="row">
                  {rowTitle(row)}
                  {compareReleases && canCompareIsolatedRelease(row) && (
                    <small className="demo-missing-evidence">
                      <button
                        type="button"
                        className="link"
                        onClick={() => selectRelease(row)}
                      >
                        {t("demoIsolatedReleaseOpen")}
                      </button>
                    </small>
                  )}
                  <small className="demo-missing-evidence">
                    {row.genres === null
                      ? t("demoMissingGenresUnknown")
                      : row.genres.length === 0
                        ? t("demoMissingGenresEmpty")
                        : row.genres
                            .map((value) => genreLabel(value, t))
                            .join(", ")}
                  </small>
                </th>
                <td>{row.source}</td>
                <td>{row.year}</td>
                <td>
                  {labels[row.state]}
                  <small className="demo-missing-evidence">
                    {reasonLabels[row.reason]}
                  </small>
                </td>
                <td>
                  {t(
                    row.monitored
                      ? "demoMissingMonitored"
                      : "demoMissingUnmonitored",
                  )}
                </td>
                <td>
                  {row.date === null ? (
                    t("demoMissingNoTableDate")
                  ) : (
                    <>
                      <time dateTime={row.date}>{row.date}</time>
                      <small className="demo-missing-evidence">
                        {row.dateSources
                          .map((source) => dateLabels[source])
                          .join(" / ")}
                      </small>
                    </>
                  )}
                </td>
                <td>
                  {row.daysSinceKnownDate === null
                    ? t("demoMissingAgeUnavailable")
                    : row.daysSinceKnownDate}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selectedRelease !== null && (
        <DemoIsolatedReleaseDialog
          row={selectedRelease}
          label={rowTitle(selectedRelease)}
          t={t}
          close={() => selectRelease(null)}
        />
      )}
    </>
  );
}

function SeasonCompleteness({
  seasons,
  scope,
  t,
}: {
  seasons: DemoMissingEpisodes["seasons"];
  scope: DemoSeasonQuery;
  t: Copy;
}) {
  const [sort, setSort] =
    useState<(typeof demoSeasonSorts)[number]>("observed");
  const title = t("demoSeasonCompleteness");
  const visible = filterDemoSeasons(seasons, { ...scope, sort });
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <label>
        {t("demoSeasonSort")}{" "}
        <select
          value={sort}
          onChange={(event) => {
            const value = demoSeasonSorts.find(
              (order) => order === event.target.value,
            );
            if (value !== undefined) setSort(value);
          }}
        >
          {demoSeasonSorts.map((order) => (
            <option value={order} key={order}>
              {t(`demoSeasonSort-${order}`)}
            </option>
          ))}
        </select>
      </label>
      {visible.length === 0 ? (
        <p>{t("demoSeasonNoObservations")}</p>
      ) : (
        <ul aria-label={title}>
          {visible.map((row) => (
            <li key={row.source + ":" + row.series.id + ":" + row.season}>
              <strong>
                {row.series.title} ·{" "}
                {t("demoSeasonNumber", { value: row.season })}
              </strong>
              {" · "}
              {row.source}
              <br />
              {row.aired === 0
                ? t("demoSeasonNoAired")
                : t("demoSeasonAired", {
                    present: row.present,
                    total: row.aired,
                  })}
              {" · "}
              {row.monitoredAired === 0
                ? t("demoSeasonNoMonitoredAired")
                : t("demoSeasonMonitored", {
                    present: row.monitoredPresent,
                    total: row.monitoredAired,
                  })}
              <br />
              {t("demoSeasonDates", {
                upcoming: row.upcoming,
                unknown: row.unknown,
              })}
              {row.holes.length > 0 && (
                <>
                  {" · "}
                  {t("demoSeasonHoles", { episodes: row.holes.join(", ") })}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SeriesLifecycles({
  rows,
  t,
}: {
  rows: DemoMissingEpisodes["seriesStates"];
  t: Copy;
}) {
  const title = t("demoSeriesLifecycle");
  const lifecycle = {
    ended: t("demoSeriesEnded"),
    continuing: t("demoSeriesContinuing"),
    unknown: t("demoSeriesLifecycleUnknown"),
  };
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <ul aria-label={title}>
        {rows.map((row) => (
          <li key={row.source + ":" + row.series.id}>
            <strong>{row.series.title}</strong>
            {" · "}
            {row.source}
            {" · "}
            {row.endedWithKnownGaps
              ? t("demoSeriesEndedWithGaps")
              : lifecycle[row.lifecycle]}
            {row.episodesObservation !== "observed" && (
              <>
                {" · "}
                {t(
                  row.episodesObservation === "empty"
                    ? "demoEpisodeCatalogueEmpty"
                    : "demoEpisodeCatalogueUnavailable",
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EpisodeComparisons({
  comparisons,
  rows,
  t,
}: {
  comparisons: NonNullable<DemoMissingEpisodes["comparisons"]>;
  rows: Row[];
  t: Copy;
}) {
  const title = t("demoEpisodeComparisons");
  const key = (
    source: string,
    id: number,
    season: number | null,
    episode: number | null,
  ) => [source, id, season, episode].join(":");
  const visible = new Map(
    rows.map((row) => [
      key(row.source, row.mediaId, row.season, row.episode),
      row,
    ]),
  );
  const items = comparisons.flatMap((comparison) => {
    const { source, seriesId, season, episode } = comparison;
    const id = key(source, seriesId, season, episode);
    const row = visible.get(id);
    return row === undefined ? [] : [{ id, row, peers: comparison.peers }];
  });
  if (items.length === 0) return null;
  const labels = {
    present: t("demoCollectionPresent"),
    missing: t("demoEpisodePeerMissing"),
    unobserved: t("demoEpisodePeerUnobserved"),
    unavailable: t("demoEpisodeCatalogueUnavailable"),
    "conflicting-dates": t("demoEpisodePeerConflict"),
  };
  return (
    <details>
      <summary>{title}</summary>
      <p>{t("demoEpisodeComparisonScope")}</p>
      <ul aria-label={title}>
        {items.map(({ id, row, peers }) => (
          <li key={id}>
            <strong>{rowTitle(row) + " · " + row.source}</strong>
            <ul>
              {peers.map(({ source, observation }) => (
                <li key={source}>{source + " · " + labels[observation]}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}

function MissingFilmWorks({
  works,
  rows,
  labels,
  t,
}: {
  works: NonNullable<DemoMissingFilms["works"]>;
  rows: Row[];
  labels: Record<Row["state"], string>;
  t: Copy;
}) {
  const title = t("demoMissingWorks");
  const matches = new Map(
    rows.map((row) => [row.source + ":" + row.mediaId, row]),
  );
  return (
    <details>
      <summary>{title}</summary>
      <p>{t("demoMissingWorksScope")}</p>
      <ul aria-label={title}>
        {works.map(({ tmdbId, copies, unresolved }) => {
          const selected = copies.find(({ source, film }) =>
            matches.has(source + ":" + film.id),
          );
          if (selected === undefined) return null;
          return (
            <li key={tmdbId ?? selected.source + ":" + selected.film.id}>
              <strong>{selected.film.title}</strong>
              {unresolved !== null && (
                <>
                  {" · "}
                  {t("demoMissingWorksUnresolved")}
                </>
              )}
              <ul aria-label={selected.film.title}>
                {copies.map(({ source, film, state }) => (
                  <li key={source + ":" + film.id}>
                    {source + " · "}
                    {state === "present"
                      ? t("demoCollectionPresent")
                      : labels[state]}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function FilmCollections({
  collections,
  labels,
  t,
}: {
  collections: DemoMissingFilms["collections"];
  labels: Record<Row["state"], string>;
  t: Copy;
}) {
  const title = t("demoFilmCollections");
  const memberLabels = {
    ...labels,
    eligible: t("demoCollectionMissing"),
    present: t("demoCollectionPresent"),
    unobserved: t("demoCollectionUnobserved"),
    upcoming: t("demoCollectionNotYetEligible"),
  };
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>{t("demoCollectionPartial")}</p>
      {collections.map((collection) => {
        const heading = collection.title + " · " + collection.source;
        const gaps = collection.members.filter(
          (member) => member.state === "eligible",
        ).length;
        return (
          <section
            aria-label={heading}
            key={collection.source + ":" + collection.id}
          >
            <h4>{heading}</h4>
            <p>{t("demoCollectionGaps", { value: gaps })}</p>
            <ul aria-label={heading}>
              {collection.members.map((member) => (
                <li
                  key={
                    member.movieId === null
                      ? "title:" + member.title
                      : "id:" + member.movieId
                  }
                >
                  <strong>{member.title}</strong>
                  {" · "}
                  {memberLabels[member.state]}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

function EpisodeCandidateScopes({
  scopes,
  rows,
  t,
}: {
  scopes: NonNullable<DemoMissingEpisodes["candidateScopes"]>;
  rows: Row[];
  t: Copy;
}) {
  const title = t("demoEpisodeCandidateScopes");
  const visible = scopes.flatMap((scope) => {
    const row = rows.find(
      (row) =>
        row.source === scope.source &&
        row.mediaId === scope.seriesId &&
        row.season === scope.season &&
        row.episode === scope.episode,
    );
    return row === undefined ? [] : [{ scope, row }];
  });
  if (visible.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>{t("demoEpisodeCandidateScopeNote")}</p>
      {visible.map(({ scope, row }) => (
        <section
          key={
            scope.source +
            ":" +
            scope.seriesId +
            ":" +
            scope.season +
            ":" +
            scope.episode
          }
        >
          <h4>
            {rowTitle(row)} · {scope.source}
          </h4>
          <ul className="demo-film-copy-grid">
            {scope.candidates.map((candidate) => (
              <li key={candidate.id}>
                <strong>
                  {t(`demoEpisodeCandidateKind-${candidate.kind}`)}
                </strong>
                <p>{t(`demoEpisodeCandidateMatch-${candidate.match}`)}</p>
                <p>
                  {candidate.seasonNumber === null
                    ? t("demoEpisodeCandidateSeasonUnknown")
                    : t("demoEpisodeCandidateSeason", {
                        value: candidate.seasonNumber,
                      })}
                </p>
                <p>
                  {candidate.episodeNumbers &&
                  candidate.episodeNumbers.length > 0
                    ? t("demoEpisodeCandidateNumbers", {
                        title: candidate.episodeNumbers.join(", "),
                      })
                    : t("demoEpisodeCandidateNumbersUnknown")}
                </p>
              </li>
            ))}
          </ul>
          <DemoEpisodeReleaseComparison
            scope={scope}
            seriesLabel={rowTitle(row)}
            t={t}
          />
        </section>
      ))}
    </section>
  );
}

function formatCandidateSize(t: Copy, bytes: number) {
  const scale = 1024 ** 3;
  return bytes !== 0 && bytes % scale === 0
    ? t("demoFilmCandidateGiB", { value: bytes / scale })
    : t("demoFilmCandidateBytes", { value: bytes });
}

function FilmCandidateComparison({
  comparisons,
  observation,
  rows,
  source,
  t,
}: {
  comparisons: NonNullable<DemoMissingFilms["candidateComparisons"]>;
  observation: NonNullable<DemoMissingFilms["candidateObservation"]>;
  rows: DemoMissingFilms["quality"];
  source: string;
  t: Copy;
}) {
  const [filter, setFilter] = useState(defaultDemoCandidateFilter);
  const { groups, counts } = filterDemoFilmCandidates(
    comparisons,
    filter,
    source || undefined,
  );
  const scoped = observation.sources.filter(
    ({ id }) => !source || id === source,
  );
  if (scoped.length === 0) return null;
  const title = t("demoFilmCandidateComparison");
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>{t("demoFilmCandidateNote")}</p>
      <p>{t("demoFilmCandidateReplacementNote")}</p>
      <p role="status">
        {t(`demoFilmCandidateObservation-${observation.status}`)}
      </p>
      <ul aria-label={t("demoFilmCandidateSources")}>
        {scoped.map(({ id, status, count }) => (
          <li key={id}>
            {id}
            {" · "}
            {status === "observed" && count !== null
              ? count === 0
                ? t("demoFilmCandidateObservedEmpty")
                : t("demoFilmCandidateObservedCount", { value: count })
              : status === "expired"
                ? t("demoFilmCandidateSourceExpired")
                : t("demoFilmCandidateSourceUnavailable")}
          </li>
        ))}
      </ul>
      {scoped.some(({ status }) => status === "observed") && (
        <>
          <label>
            {t("demoFilmCandidateFilter")}{" "}
            <select
              value={filter}
              onChange={(event) => {
                if (isDemoCandidateFilter(event.currentTarget.value))
                  setFilter(event.currentTarget.value);
              }}
            >
              {demoCandidateFilters.map((key) => (
                <option key={key} value={key}>
                  {t(`demoFilmCandidateFilter-${key}`)}
                </option>
              ))}
            </select>
          </label>
          <p>
            {t("demoFilmCandidateCompatibleCount", {
              value: counts.compatible,
            })}
            {" · "}
            {t("demoFilmCandidateRejectedCount", { value: counts.rejected })}
            {" · "}
            {t("demoFilmCandidateUnknownCount", { value: counts.unknown })}
          </p>
          {groups.length === 0 && <p>{t("demoFilmCandidateFilterEmpty")}</p>}
        </>
      )}
      {groups.map((group) => {
        const present = rows.find(
          (row) => row.source === group.source && row.film.id === group.filmId,
        );
        if (!present) return null;
        return (
          <section
            aria-label={present.film.title + " · " + group.source}
            key={group.source + ":" + group.filmId}
          >
            <h4>
              {present.film.title} · {group.source}
            </h4>
            <p>
              {t("demoFilmCandidatePresent")}{" "}
              {present.observed === null
                ? t("demoFilmCandidateUnknown")
                : t("demoFilmQualityObserved", { value: present.observed })}
              {" · "}
              {present.formatScore?.observed == null
                ? t("demoFilmCandidateScoreUnknown")
                : t("demoFilmCandidateScore", {
                    value: present.formatScore.observed,
                  })}
            </p>
            {group.presentSizeBytes !== undefined && (
              <p>
                {group.presentSizeBytes === null
                  ? t("demoFilmCandidatePresentSizeUnknown")
                  : t("demoFilmCandidatePresentSize", {
                      title: formatCandidateSize(t, group.presentSizeBytes),
                    })}
              </p>
            )}
            {filter === "all" && (
              <DemoReleasePages
                source={group.source}
                filmId={group.filmId}
                t={t}
              />
            )}
            <ol className="demo-film-copy-grid">
              {group.candidates.map((candidate) => (
                <li key={candidate.id}>
                  <strong>
                    {t("demoFilmCandidateDecision", {
                      title: t(`demoFilmCandidateState-${candidate.decision}`),
                    })}
                  </strong>
                  <p>
                    {candidate.resolution === null
                      ? t("demoFilmCandidateUnknown")
                      : t("demoFilmCandidateResolution", {
                          value: candidate.resolution,
                        })}
                  </p>
                  <p>
                    {candidate.customFormatScore === null
                      ? t("demoFilmCandidateScoreUnknown")
                      : t("demoFilmCandidateScore", {
                          value: candidate.customFormatScore,
                        })}
                  </p>
                  {candidate.advertisedSizeBytes !== undefined && (
                    <p>
                      {candidate.advertisedSizeBytes === null
                        ? t("demoFilmCandidateAdvertisedSizeUnknown")
                        : t("demoFilmCandidateAdvertisedSize", {
                            title: formatCandidateSize(
                              t,
                              candidate.advertisedSizeBytes,
                            ),
                          })}
                      {candidate.sizeDeltaBytes != null && (
                        <>
                          {" · "}
                          {t("demoFilmCandidateSizeDelta", {
                            title:
                              (candidate.sizeDeltaBytes > 0 ? "+" : "") +
                              formatCandidateSize(t, candidate.sizeDeltaBytes),
                          })}
                        </>
                      )}
                    </p>
                  )}
                  {candidate.audioLanguages && (
                    <div>
                      <p>
                        {t("demoFilmCandidateFileAudio", {
                          title:
                            candidate.audioLanguages.presentReported?.join(
                              ", ",
                            ) ||
                            t(
                              candidate.audioLanguages.presentReported === null
                                ? "demoFilmCandidateAudioUnknown"
                                : "demoFilmCandidateAudioNone",
                            ),
                        })}
                      </p>
                      <p>
                        {t("demoFilmCandidateAdvertisedAudio", {
                          title:
                            candidate.audioLanguages.candidateAdvertised?.join(
                              ", ",
                            ) ||
                            t(
                              candidate.audioLanguages.candidateAdvertised ===
                                null
                                ? "demoFilmCandidateAudioUnknown"
                                : "demoFilmCandidateAudioNone",
                            ),
                        })}
                      </p>
                      {candidate.audioLanguages.sharedReported !== null && (
                        <p>
                          {t("demoFilmCandidateSharedAudio", {
                            title:
                              candidate.audioLanguages.sharedReported.join(
                                ", ",
                              ) || t("demoFilmCandidateAudioNoMatch"),
                          })}
                        </p>
                      )}
                    </div>
                  )}
                  {candidate.reasons && candidate.reasons.length > 0 && (
                    <p>
                      {candidate.reasons
                        .map((reason) => t(`demoFilmCandidateReason-${reason}`))
                        .join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </section>
  );
}

function FilmCopyComparison({
  comparisons,
  rows,
  source,
  t,
}: {
  comparisons: NonNullable<DemoMissingFilms["qualityComparisons"]>;
  rows: DemoMissingFilms["quality"];
  source: string;
  t: Copy;
}) {
  const groups = comparisons.filter(
    (group) => !source || group.copies.some((copy) => copy.source === source),
  );
  if (groups.length === 0) return null;
  const title = t("demoFilmCopyComparison");
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>{t("demoFilmCopyComparisonNote")}</p>
      {groups.map(({ tmdbId, copies }) => {
        const matching = copies.flatMap((copy) =>
          rows.filter(
            (row) => row.source === copy.source && row.film.id === copy.filmId,
          ),
        );
        return (
          <section key={tmdbId}>
            <h4>
              {matching[0]?.film.title} (TMDB {tmdbId})
            </h4>
            <FilmQuality rows={matching} t={t} comparison />
          </section>
        );
      })}
    </section>
  );
}

function FilmQualitySummary({
  rows,
  t,
}: {
  rows: NonNullable<DemoMissingFilms["qualitySummary"]>;
  t: Copy;
}) {
  const title = t("demoFilmQualitySummaryTitle");
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <p>{t("demoFilmQualitySummaryNote")}</p>
      <ul>
        {rows.map(({ source, observations }) => (
          <li key={source}>
            <strong>{source}</strong>
            {" · "}
            {observations === null
              ? t("demoFilmQualitySummaryUnavailable")
              : observations.covered === 0
                ? t("demoFilmQualitySummaryEmpty")
                : t("demoFilmQualitySummaryCount", {
                    value: observations.covered,
                  })}
            {observations !== null && observations.covered > 0 && (
              <ul>
                {(
                  [
                    [
                      "demoFilmQualitySummaryResolution",
                      observations.resolution,
                    ],
                    [
                      "demoFilmQualitySummaryNative",
                      observations.nativeQuality,
                    ],
                    [
                      "demoFilmQualitySummaryMinimum",
                      observations.scoreMinimum,
                    ],
                    ["demoFilmQualitySummaryTarget", observations.scoreTarget],
                  ] as const
                ).map(([label, counts]) => (
                  <li key={label}>
                    {t(label)}
                    {": "}
                    {t("demoFilmQualitySummaryReached", {
                      value: counts.reached,
                    })}
                    {" · "}
                    {t("demoFilmQualitySummaryBelow", { value: counts.below })}
                    {" · "}
                    {"notAllowed" in counts && (
                      <>
                        {t("demoFilmQualitySummaryNotAllowed", {
                          value: counts.notAllowed,
                        })}
                        {" · "}
                      </>
                    )}
                    {t("demoFilmQualitySummaryUnknown", {
                      value: counts.unknown,
                    })}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FilmQuality({
  rows,
  t,
  comparison = false,
}: {
  rows: DemoMissingFilms["quality"];
  t: Copy;
  comparison?: boolean;
}) {
  const title = t("demoFilmQuality");
  const nativeStatus = {
    "meets-cutoff": t("demoFilmNativeMeets"),
    "below-cutoff": t("demoFilmNativeBelow"),
    "not-allowed": t("demoFilmNativeNotAllowed"),
    unknown: t("demoFilmNativeUnknown"),
  };

  const status = {
    "below-target": t("demoFilmQualityBelow"),
    "meets-target": t("demoFilmQualityMeets"),
    unknown: t("demoFilmQualityUnknown"),
  };
  return (
    <section aria-label={comparison ? undefined : title}>
      {!comparison && (
        <>
          <h3>{title}</h3>
          <p>{t("demoFilmQualityNote")}</p>
        </>
      )}
      <ul
        aria-label={comparison ? undefined : title}
        className={comparison ? "demo-film-copy-grid" : undefined}
      >
        {rows.map((row) => (
          <li key={row.source + ":" + row.film.id}>
            <strong>{row.film.title}</strong>
            {" · "}
            {row.source}
            {" · "}
            {status[row.state]}
            <br />
            {t("demoFilmQualityTarget", { value: row.target })}
            {row.observed !== null && (
              <>
                {" · "}
                {t("demoFilmQualityObserved", { value: row.observed })}
              </>
            )}
            {row.nativeProfile !== undefined && (
              <>
                <br />
                {row.nativeProfile === null ? (
                  t("demoFilmNativeProfileUnknown")
                ) : (
                  <>
                    {t("demoFilmNativeProfile", {
                      title: row.nativeProfile.name,
                    })}
                    {" · "}
                    {t("demoFilmNativeCutoff", {
                      title:
                        row.nativeProfile.cutoffName ??
                        "#" + row.nativeProfile.cutoff,
                    })}
                    {" · "}
                    {t(
                      row.nativeProfile.upgradeAllowed
                        ? "demoFilmNativeUpgradesAllowed"
                        : "demoFilmNativeUpgradesOff",
                    )}
                  </>
                )}
              </>
            )}
            {row.nativeQuality !== undefined && (
              <>
                <br />
                {nativeStatus[row.nativeQuality.state]}
              </>
            )}
            {row.mediaInfo !== undefined && (
              <>
                <br />
                {t("demoFilmVideoCodec", {
                  title: row.mediaInfo?.videoCodec ?? t("demoFilmMediaUnknown"),
                })}
                {" · "}
                {t("demoFilmDynamicRange", {
                  title:
                    row.mediaInfo?.videoDynamicRangeType ??
                    t("demoFilmMediaUnknown"),
                })}
                <br />
                {row.mediaInfo?.audioStreams == null
                  ? t("demoFilmAudioUnknown")
                  : row.mediaInfo.audioStreams.length === 0
                    ? t("demoFilmAudioEmpty")
                    : t("demoFilmAudioStreams", {
                        title: row.mediaInfo.audioStreams
                          .map(
                            ({ codec, channels, language }) =>
                              (codec ?? t("demoFilmMediaUnknown")) +
                              " (" +
                              (channels === null
                                ? t("demoFilmChannelsUnknown")
                                : t("demoFilmChannels", { value: channels })) +
                              " · " +
                              (language ?? t("demoFilmLanguageUnknown")) +
                              ")",
                          )
                          .join(", "),
                      })}
                <br />
                {row.mediaInfo?.subtitleStreams == null
                  ? t("demoFilmSubtitlesUnknown")
                  : row.mediaInfo.subtitleStreams.length === 0
                    ? t("demoFilmSubtitlesEmpty")
                    : t("demoFilmSubtitles", {
                        title: row.mediaInfo.subtitleStreams
                          .map((track) =>
                            [
                              track.language ?? t("demoFilmLanguageUnknown"),
                              track.format,
                              track.forced === true
                                ? t("demoFilmSubtitlesForced")
                                : null,
                              track.hearingImpaired === true
                                ? t("demoFilmSubtitlesHearingImpaired")
                                : null,
                            ]
                              .filter((part) => part !== null)
                              .join(" · "),
                          )
                          .join(", "),
                      })}
              </>
            )}
            {row.matchedFormats !== undefined && (
              <>
                <br />
                {row.matchedFormats === null
                  ? t("demoFilmMatchedFormatsUnknown")
                  : row.matchedFormats.length === 0
                    ? t("demoFilmMatchedFormatsEmpty")
                    : t("demoFilmMatchedFormats", {
                        title: row.matchedFormats
                          .map(({ name, configuredPoints }) => {
                            if (configuredPoints === undefined) return name;
                            return configuredPoints === null
                              ? t("demoFilmMatchedFormatPointsUnknown", {
                                  title: name,
                                })
                              : name +
                                  " (" +
                                  t("demoFilmMatchedFormatPoints", {
                                    value: configuredPoints,
                                  }) +
                                  ")";
                          })
                          .join(", "),
                      })}
              </>
            )}
            {row.formatScore !== undefined && (
              <>
                <br />
                {row.formatScore.observed === null
                  ? t("demoFilmFormatScoreUnknown")
                  : t("demoFilmFormatScore", {
                      value: row.formatScore.observed,
                    })}
                {row.nativeProfile && (
                  <>
                    {" · "}
                    {t("demoFilmFormatMinimum", {
                      value: row.nativeProfile.minFormatScore,
                    })}
                    {row.formatScore.meetsMinimum !== null && (
                      <>
                        {" ("}
                        {t(
                          row.formatScore.meetsMinimum
                            ? "demoFilmFormatReached"
                            : "demoFilmFormatBelow",
                        )}
                        {")"}
                      </>
                    )}
                    {" · "}
                    {t("demoFilmFormatTarget", {
                      value: row.nativeProfile.cutoffFormatScore,
                    })}
                    {row.formatScore.meetsTarget !== null && (
                      <>
                        {" ("}
                        {t(
                          row.formatScore.meetsTarget
                            ? "demoFilmFormatReached"
                            : "demoFilmFormatBelow",
                        )}
                        {")"}
                      </>
                    )}
                    {!row.nativeProfile.upgradeAllowed && (
                      <>
                        {" · "}
                        {t("demoFilmFormatMinimumEffective")}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
