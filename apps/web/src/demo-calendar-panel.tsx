import { Panel } from "@arrpilot/ui";
import {
  demoCalendarKinds,
  demoCalendarPath,
  filterDemoCalendar,
  isDemoCalendarRange,
  readDemoCalendar,
  type DemoCalendar,
  type DemoCalendarKind,
  type DemoCalendarEvent,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy, Locale } from "./i18n";

export function DemoCalendarPanel({ t, locale }: { t: Copy; locale: Locale }) {
  const [report, setReport] = useState<DemoCalendar | "error" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(demoCalendarPath, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (reply) =>
        reply.ok ? readDemoCalendar(await reply.json()) : null,
      )
      .then(
        (result) => {
          if (!controller.signal.aborted) setReport(result ?? "error");
        },
        () => {
          if (!controller.signal.aborted) setReport("error");
        },
      );
    return () => controller.abort();
  }, []);
  return (
    <Panel title={t("demoCalendarTitle")} note={t("demoCalendarNote")}>
      {report === null ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : report === "error" ? (
        <p role="alert">{t("demoWorksError")}</p>
      ) : (
        <Agenda report={report} t={t} locale={locale} />
      )}
    </Panel>
  );
}

function Agenda({
  report,
  t,
  locale,
}: {
  report: DemoCalendar;
  t: Copy;
  locale: Locale;
}) {
  const [source, setSource] = useState("");
  const [kind, setKind] = useState<DemoCalendarKind | undefined>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [includeUnmonitored, setIncludeUnmonitored] = useState(false);
  const valid = isDemoCalendarRange(from || undefined, to || undefined);
  const filtered = valid
    ? filterDemoCalendar(report, {
        source: source || undefined,
        kind,
        from: from || undefined,
        to: to || undefined,
        includeUnmonitored,
      })
    : null;
  const labels = {
    broadcast: t("demoCalendarBroadcast"),
    theatrical: t("demoDateSourceTheatrical"),
    digital: t("demoDateSourceDigital"),
    physical: t("demoDateSourcePhysical"),
    "release-unknown": t("demoCalendarReleaseUnknown"),
  };
  const fullDate = new Intl.DateTimeFormat(
    locale === "fr" ? "fr-FR" : "en-GB",
    {
      dateStyle: "long",
      timeZone: "UTC",
    },
  );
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
      <fieldset className="demo-missing-filters">
        <legend>{t("demoCalendarFilters")}</legend>
        <label>
          {t("demoSource")}{" "}
          <select
            value={source}
            onChange={(event) => setSource(event.currentTarget.value)}
          >
            <option value="">{t("demoAllSources")}</option>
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
        <label>
          {t("demoCalendarFrom")}{" "}
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.currentTarget.value)}
          />
        </label>
        <label>
          {t("demoCalendarTo")}{" "}
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.currentTarget.value)}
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
      {!filtered ? (
        <p role="alert">{t("demoCalendarInvalidRange")}</p>
      ) : (
        <>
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
          {dateGroups.size === 0 && <p>{t("demoCalendarEmpty")}</p>}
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
