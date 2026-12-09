import { Panel } from "@arrpilot/ui";
import {
  demoMissingEpisodesPath,
  demoMissingFilmsPath,
  readDemoMissingEpisodes,
  readDemoMissingFilms,
  type DemoMissingEpisodes,
  type DemoMissingFilms,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy } from "./i18n";

type View = "films" | "episodes";
type Row = Pick<DemoMissingEpisodes["rows"][number], "source" | "state"> & {
  key: string;
  title: string;
  date: string | null;
};
type Report = Pick<DemoMissingFilms, "asOf" | "sources"> & {
  rows: Row[];
  seasons?: DemoMissingEpisodes["seasons"];
  seriesStates?: DemoMissingEpisodes["seriesStates"];
  collections?: DemoMissingFilms["collections"];
};

function projectReport(view: View, payload: unknown): Report | null {
  if (view === "films") {
    const data = readDemoMissingFilms(payload);
    return (
      data && {
        ...data,
        rows: data.rows.map(({ film, source, state, eligibleOn }) => ({
          key: source + ":" + film.id,
          title: film.title,
          date: eligibleOn,
          source,
          state,
        })),
      }
    );
  }
  const data = readDemoMissingEpisodes(payload);
  return (
    data && {
      ...data,
      rows: data.rows.map(
        ({ series, source, state, season, episode, airedOn }) => ({
          key: source + ":" + series.id + ":" + season + ":" + episode,
          title:
            series.title +
            " · S" +
            String(season).padStart(2, "0") +
            "E" +
            String(episode).padStart(2, "0"),
          date: airedOn,
          source,
          state,
        }),
      ),
    }
  );
}

export function DemoMissingMediaPanel({ t, view }: { t: Copy; view: View }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {t(view === "films" ? "demoMissingOpen" : "demoMissingEpisodesOpen")}
      </summary>
      {open && <MissingDetails view={view} t={t} />}
    </details>
  );
}

function MissingDetails({ t, view }: { t: Copy; view: View }) {
  const [state, setState] = useState<Report | "error" | null>(null);
  const [all, setAll] = useState(false);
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
    special: t("demoMissingSpecial"),
  };
  return (
    <Panel title={title} note={t("demoMissingNote")}>
      {state === null ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : state === "error" ? (
        <p role="alert">{t("demoWorksError")}</p>
      ) : (
        <MissingResult
          state={state}
          labels={labels}
          all={all}
          setAll={setAll}
          t={t}
          title={title}
        />
      )}
    </Panel>
  );
}

function MissingResult({
  state,
  labels,
  all,
  setAll,
  t,
  title,
}: {
  state: Report;
  labels: Record<Row["state"], string>;
  all: boolean;
  setAll: (all: boolean) => void;
  t: Copy;
  title: string;
}) {
  const eligible = state.rows.filter((row) => row.state === "eligible");
  const unavailable = state.sources.filter(
    ({ status }) => status === "unavailable",
  );
  const rows = all ? state.rows : eligible;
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
      <p>{t("demoMissingCount", { value: eligible.length })}</p>
      <label>
        <input
          type="checkbox"
          checked={all}
          onChange={(event) => setAll(event.target.checked)}
        />{" "}
        {t("demoMissingShowAll")}
      </label>
      {rows.length === 0 ? (
        <p>{t("demoMissingEmpty")}</p>
      ) : (
        <ul aria-label={title}>
          {rows.map(({ key, title, source, state, date }) => (
            <li key={key}>
              <strong>{title}</strong>
              {" · "}
              {source}
              {" · "}
              {labels[state]}
              {date !== null && (
                <>
                  {" · "}
                  <time dateTime={date}>{date}</time>
                </>
              )}
            </li>
          ))}
        </ul>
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
        <SeasonCompleteness seasons={state.seasons} t={t} />
      )}
    </div>
  );
}

function SeasonCompleteness({
  seasons,
  t,
}: {
  seasons: DemoMissingEpisodes["seasons"];
  t: Copy;
}) {
  const title = t("demoSeasonCompleteness");
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {seasons.length === 0 ? (
        <p>{t("demoSeasonNoObservations")}</p>
      ) : (
        <ul aria-label={title}>
          {seasons.map((row) => (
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
          </li>
        ))}
      </ul>
    </section>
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
