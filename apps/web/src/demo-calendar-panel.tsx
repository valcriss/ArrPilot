import { Panel } from "@arrpilot/ui";
import {
  demoCalendarKinds,
  demoCalendarMilestones,
  demoCalendarTimeZones,
  demoBroadcastFormatter,
  demoCalendarPeriods,
  resolveDemoCalendarPeriod,
  maxDemoCalendarPeriodOffset,
  filterDemoCalendar,
  listDemoCalendarSeries,
  isDemoCalendarRange,
  type DemoCalendar,
  type DemoCalendarKind,
  type DemoCalendarMilestone,
  type DemoCalendarTimeZone,
  type DemoCalendarPeriod,
  type DemoCalendarEvent,
} from "@arrpilot/core";
import { useEffect, useMemo, useState } from "react";
import { DemoCalendarExport, fetchDemoCalendar } from "./demo-calendar-export";
import { DemoCalendarFeeds } from "./demo-calendar-feeds";
import { DemoCalendarStatistics } from "./demo-calendar-statistics";
import type { DemoSeriesSelection } from "./demo-series-panel";
import type { Copy, Locale } from "./i18n";

export function DemoCalendarPanel({
  t,
  locale,
  initialSeries,
}: {
  t: Copy;
  locale: Locale;
  initialSeries?: DemoSeriesSelection | undefined;
}) {
  const [report, setReport] = useState<DemoCalendar | "error" | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const result = await fetchDemoCalendar(controller.signal);
        if (!controller.signal.aborted) setReport(result ?? "error");
      } catch {
        if (!controller.signal.aborted) setReport("error");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [revision]);
  return (
    <Panel title={t("demoCalendarTitle")} note={t("demoCalendarNote")}>
      <button
        type="button"
        className="link"
        disabled={loading}
        onClick={() => {
          setLoading(true);
          setRevision((value) => value + 1);
        }}
      >
        {t("demoCalendarRefresh")}
      </button>
      {loading && <p role="status">{t("demoWorksLoading")}</p>}
      {!loading && report === "error" && (
        <p role="alert">{t("demoWorksError")}</p>
      )}
      {report !== null && report !== "error" && (
        <div hidden={loading}>
          {!loading && (
            <DemoCalendarFeeds sources={report.sources} t={t} locale={locale} />
          )}
          <Agenda
            report={report}
            t={t}
            locale={locale}
            initialSeries={initialSeries}
          />
        </div>
      )}
    </Panel>
  );
}

function Agenda({
  report,
  t,
  locale,
  initialSeries,
}: {
  report: DemoCalendar;
  t: Copy;
  locale: Locale;
  initialSeries: DemoSeriesSelection | undefined;
}) {
  const [source, setSource] = useState("");
  const [series, setSeries] = useState<
    { source: string; mediaId: number } | undefined
  >(
    initialSeries === undefined
      ? undefined
      : { source: initialSeries.source, mediaId: initialSeries.seriesId },
  );
  const seriesCatalog = useMemo(() => listDemoCalendarSeries(report), [report]);
  const [timeZone, setTimeZone] =
    useState<DemoCalendarTimeZone>("Europe/Paris");
  const [kind, setKind] = useState<DemoCalendarKind | undefined>();
  const [milestone, setMilestone] = useState<
    DemoCalendarMilestone | undefined
  >();
  type Mode = "all" | DemoCalendarPeriod | "custom";
  const [mode, setMode] = useState<Mode>("all");
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [includeUnmonitored, setIncludeUnmonitored] = useState(false);
  const preset = mode === "all" || mode === "custom" ? undefined : mode;
  const calendarPeriod =
    preset === undefined
      ? null
      : resolveDemoCalendarPeriod(report.asOf, preset, offset);
  const { from, to } =
    calendarPeriod ?? (mode === "custom" ? custom : { from: "", to: "" });
  const invalidRange = !isDemoCalendarRange(from || undefined, to || undefined);
  const missingDates = mode === "custom" && from === "" && to === "";
  const seriesOptions = seriesCatalog.filter(
    (option) =>
      (source === "" || option.source === source) &&
      (includeUnmonitored || option.monitored),
  );
  const seriesKey = (option: { source: string; mediaId: number }) =>
    option.source + ":" + option.mediaId;
  const selectedSeries = series === undefined ? "" : seriesKey(series);
  const selection = {
    source: series?.source ?? (source || undefined),
    seriesId: series?.mediaId,
    kind,
    milestone,
    from: from || undefined,
    to: to || undefined,
    includeUnmonitored,
  };
  const filtered =
    !invalidRange &&
    !missingDates &&
    (preset === undefined || calendarPeriod !== null)
      ? filterDemoCalendar(report, selection)
      : null;
  function select(mode: Mode) {
    if (mode === "custom") setCustom({ from, to });
    setMode(mode);
    setOffset(0);
  }
  const periodNames = {
    all: t("demoCalendarAllDates"),
    today: t("demoCalendarPeriodToday"),
    tomorrow: t("demoCalendarPeriodTomorrow"),
    week: t("demoCalendarPeriodWeek"),
    month: t("demoCalendarPeriodMonth"),
    custom: t("demoCalendarPeriodCustom"),
  };
  const labels = {
    broadcast: t("demoCalendarBroadcast"),
    theatrical: t("demoDateSourceTheatrical"),
    digital: t("demoDateSourceDigital"),
    physical: t("demoDateSourcePhysical"),
    "release-unknown": t("demoCalendarReleaseUnknown"),
  };
  const milestoneLabels = {
    premiere: t("demoCalendarPremiere"),
    midseason: t("demoCalendarMidseasonFinale"),
    season: t("demoCalendarSeasonFinale"),
    series: t("demoCalendarSeriesFinale"),
  };
  const seasonFileLabels = {
    complete: t("demoCalendarCompleteSeason"),
    missing: t("demoCalendarMissingSeasonFiles"),
    unconfirmed: t("demoCalendarUnconfirmedSeasonFiles"),
  };
  const displayLocale = locale === "fr" ? "fr-FR" : "en-GB";
  const fullDate = new Intl.DateTimeFormat(displayLocale, {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const broadcastTime = demoBroadcastFormatter(displayLocale, timeZone);
  const dateGroups = new Map<string | null, DemoCalendarEvent[]>();
  for (const event of filtered?.events ?? []) {
    const day = dateGroups.get(event.date);
    if (day === undefined) dateGroups.set(event.date, [event]);
    else day.push(event);
  }
  return (
    <>
      <p>
        {t("demoMissingAsOf")}{" "}
        <time dateTime={report.asOf}>
          {fullDate.format(new Date(report.asOf))}
        </time>
      </p>
      <div className="demo-calendar-clock">
        <label>
          {t("demoCalendarClockZone")}{" "}
          <select
            value={timeZone}
            onChange={(event) => {
              const value = event.currentTarget.value;
              const selected = demoCalendarTimeZones.find(
                (zone) => zone === value,
              );
              if (selected !== undefined) setTimeZone(selected);
            }}
          >
            {demoCalendarTimeZones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </label>
        <p>{t("demoCalendarClockNote")}</p>
      </div>
      <fieldset className="demo-calendar-period">
        <legend>{t("demoCalendarPeriod")}</legend>
        <div className="demo-calendar-period-buttons">
          {(["all", ...demoCalendarPeriods, "custom"] as const).map((range) => (
            <button
              type="button"
              key={range}
              aria-pressed={
                mode === range &&
                (offset === 0 || (range !== "today" && range !== "tomorrow"))
              }
              onClick={() => select(range)}
            >
              {periodNames[range]}
            </button>
          ))}
        </div>
        {preset !== undefined && (
          <div className="demo-calendar-period-buttons">
            <button
              type="button"
              disabled={
                offset <= -maxDemoCalendarPeriodOffset ||
                resolveDemoCalendarPeriod(report.asOf, preset, offset - 1) ===
                  null
              }
              onClick={() => setOffset((current) => current - 1)}
            >
              {t("demoCalendarPreviousPeriod")}
            </button>
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(0)}
            >
              {t("demoCalendarResetPeriod")}
            </button>
            <button
              type="button"
              disabled={
                offset >= maxDemoCalendarPeriodOffset ||
                resolveDemoCalendarPeriod(report.asOf, preset, offset + 1) ===
                  null
              }
              onClick={() => setOffset((current) => current + 1)}
            >
              {t("demoCalendarNextPeriod")}
            </button>
          </div>
        )}
        {calendarPeriod !== null && (
          <p role="status" className="demo-calendar-period-description">
            <time dateTime={from}>{fullDate.format(new Date(from))}</time>
            {from !== to && (
              <>
                {" → "}
                <time dateTime={to}>{fullDate.format(new Date(to))}</time>
              </>
            )}
          </p>
        )}
      </fieldset>
      <fieldset className="demo-missing-filters">
        <legend>{t("demoCalendarFilters")}</legend>
        <label>
          {t("demoSource")}{" "}
          <select
            value={source}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setSource(next);
              if (series !== undefined && next !== "" && next !== series.source)
                setSeries(undefined);
            }}
          >
            <option value="">{t("demoAllSources")}</option>
            {source !== "" &&
              !report.sources.some(({ id }) => id === source) && (
                <option value={source}>
                  {t("demoInboxSourceUnavailable")}
                </option>
              )}
            {report.sources.map(({ id }) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        <label>
          {t("demoCalendarType")}{" "}
          <select
            value={kind ?? ""}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setKind(demoCalendarKinds.find((item) => item === value));
              if (value !== "" && value !== "broadcast") setSeries(undefined);
            }}
          >
            <option value="">{t("demoMissingAny")}</option>
            {demoCalendarKinds.map((value) => (
              <option value={value} key={value}>
                {labels[value]}
              </option>
            ))}
          </select>
        </label>
        {(kind === undefined || kind === "broadcast") && (
          <label>
            {t("demoCalendarSeries")}{" "}
            <select
              value={selectedSeries}
              onChange={(event) => {
                const id = event.currentTarget.value;
                const found = seriesOptions.find(
                  (option) => seriesKey(option) === id,
                );
                setSeries(
                  found === undefined
                    ? undefined
                    : { source: found.source, mediaId: found.mediaId },
                );
              }}
            >
              <option value="">{t("demoCalendarAllSeries")}</option>
              {selectedSeries !== "" &&
                !seriesOptions.some(
                  (option) => seriesKey(option) === selectedSeries,
                ) && (
                  <option value={selectedSeries}>
                    {t("demoCalendarSeriesUnavailable")}
                  </option>
                )}
              {seriesOptions.map((option) => (
                <option key={seriesKey(option)} value={seriesKey(option)}>
                  {option.title} ({option.source} · #{option.mediaId})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t("demoCalendarMilestone")}{" "}
          <select
            value={milestone ?? ""}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setMilestone(
                demoCalendarMilestones.find((item) => item === value),
              );
            }}
          >
            <option value="">{t("demoMissingAny")}</option>
            {demoCalendarMilestones.map((value) => (
              <option value={value} key={value}>
                {milestoneLabels[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("demoCalendarFrom")}{" "}
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setCustom({ from: event.currentTarget.value, to });
              setMode("custom");
            }}
          />
        </label>
        <label>
          {t("demoCalendarTo")}{" "}
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setCustom({ from, to: event.currentTarget.value });
              setMode("custom");
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeUnmonitored}
            onChange={(event) =>
              setIncludeUnmonitored(event.currentTarget.checked)
            }
          />{" "}
          {t("demoCalendarShowUnmonitored")}
        </label>
      </fieldset>
      <DemoCalendarExport
        t={t}
        labels={labels}
        selection={selection}
        enabled={filtered?.events.some(({ date }) => date !== null) === true}
      />
      {!filtered ? (
        <p role={missingDates ? "status" : "alert"}>
          {t(
            missingDates
              ? "demoCalendarNeedBounds"
              : "demoCalendarInvalidRange",
          )}
        </p>
      ) : (
        <>
          <DemoCalendarStatistics calendar={filtered} t={t} locale={locale} />
          {filtered.newFiles !== undefined && (
            <section
              className="demo-calendar-day"
              aria-labelledby="demo-calendar-new-files"
            >
              <h3 id="demo-calendar-new-files">{t("demoCalendarNewFiles")}</h3>
              <p>{t("demoCalendarNewFilesNote")}</p>
              <ul>
                {filtered.newFiles.map(
                  ({ title, source, kind, mediaId, season, episode }) => (
                    <li
                      key={[source, kind, mediaId, season, episode].join(":")}
                    >
                      <strong>{title}</strong>
                      {season !== null &&
                        episode !== null &&
                        " · S" +
                          String(season).padStart(2, "0") +
                          "E" +
                          String(episode).padStart(2, "0")}
                      {" · "}
                      {source} · #{mediaId}
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}
          {filtered.sources.some(({ status }) => status !== "available") && (
            <p role="status">
              {t("demoCalendarPartial")}{" "}
              {filtered.sources
                .filter(({ status }) => status !== "available")
                .map(
                  ({ id, status }) =>
                    id +
                    " (" +
                    t(
                      status === "partial"
                        ? "demoCalendarPartialSource"
                        : "demoUnavailable",
                    ) +
                    ")",
                )
                .join(", ")}
            </p>
          )}
          {dateGroups.size === 0 &&
            filtered.sources.some(({ status }) => status !== "unavailable") && (
              <p>{t("demoCalendarEmpty")}</p>
            )}
          {[...dateGroups].map(([date, events]) => (
            <section key={date ?? "unknown"} className="demo-calendar-day">
              <h3>
                {date === null ? (
                  t("demoCalendarDateUnknown")
                ) : (
                  <time dateTime={date}>{fullDate.format(new Date(date))}</time>
                )}
              </h3>
              <ul>
                {events.map((event) => (
                  <li key={event.id}>
                    <strong>
                      {event.copies[0]?.title}
                      {event.season !== null && event.episode !== null
                        ? " · S" +
                          String(event.season).padStart(2, "0") +
                          "E" +
                          String(event.episode).padStart(2, "0")
                        : ""}
                    </strong>
                    {" · "}
                    {labels[event.kind]}
                    {event.date !== null ? (
                      <>
                        {" · "}
                        {t(
                          event.date > report.asOf
                            ? "demoCalendarUpcoming"
                            : event.date < report.asOf
                              ? "demoCalendarPast"
                              : "demoCalendarToday",
                        )}
                      </>
                    ) : null}
                    <ul>
                      {event.copies.map((copy) => (
                        <li key={copy.source}>
                          {copy.source} · #{copy.mediaId} ·{" "}
                          {t(
                            copy.hasFile
                              ? "demoCalendarFilePresent"
                              : "demoCalendarFileAbsent",
                          )}
                          {event.kind === "broadcast" && (
                            <>
                              {" · "}
                              {copy.broadcastAt === null ? (
                                t("demoCalendarNoClock")
                              ) : (
                                <>
                                  {t("demoCalendarBroadcastClock")}{" "}
                                  <time dateTime={copy.broadcastAt}>
                                    {broadcastTime.format(
                                      new Date(copy.broadcastAt),
                                    )}
                                  </time>
                                </>
                              )}
                            </>
                          )}
                          {copy.seasonPremiere === true && (
                            <>
                              {" · "}
                              {milestoneLabels.premiere}
                            </>
                          )}
                          {copy.finaleType !== undefined && (
                            <>
                              {" · "}
                              {milestoneLabels[copy.finaleType]}
                            </>
                          )}
                          {copy.seasonFiles !== undefined && (
                            <>
                              {" · "}
                              {seasonFileLabels[copy.seasonFiles]}
                            </>
                          )}
                          {copy.previousSchedule !== undefined &&
                            event.date !== null && (
                              <p>
                                <strong>
                                  {t("demoCalendarScheduleChanged")}
                                </strong>{" "}
                                <time dateTime={copy.previousSchedule.date}>
                                  {fullDate.format(
                                    new Date(copy.previousSchedule.date),
                                  )}
                                </time>
                                {copy.previousSchedule.broadcastAt !== null && (
                                  <>
                                    {" "}
                                    ·{" "}
                                    <time
                                      dateTime={
                                        copy.previousSchedule.broadcastAt
                                      }
                                    >
                                      {broadcastTime.format(
                                        new Date(
                                          copy.previousSchedule.broadcastAt,
                                        ),
                                      )}
                                    </time>
                                  </>
                                )}
                                {" → "}
                                <time dateTime={event.date}>
                                  {fullDate.format(new Date(event.date))}
                                </time>
                                {copy.broadcastAt !== null && (
                                  <>
                                    {" "}
                                    ·{" "}
                                    <time dateTime={copy.broadcastAt}>
                                      {broadcastTime.format(
                                        new Date(copy.broadcastAt),
                                      )}
                                    </time>
                                  </>
                                )}
                              </p>
                            )}
                          {!copy.monitored && (
                            <>
                              {" · "}
                              {t("demoMissingUnmonitored")}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}
