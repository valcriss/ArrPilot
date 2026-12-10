import { summarizeDemoCalendar, type DemoCalendar } from "@arrpilot/core";
import type { Copy, Locale } from "./i18n";

export function DemoCalendarStatistics({
  calendar,
  t,
  locale,
}: {
  calendar: DemoCalendar;
  t: Copy;
  locale: Locale;
}) {
  const { coverage, totals, sources } = summarizeDemoCalendar(calendar);
  const number = new Intl.NumberFormat(locale);
  const metrics =
    totals === null
      ? []
      : ([
          [t("demoCalendarStatsEvents"), totals.events],
          [t("demoCalendarStatsCopies"), totals.copies],
          [t("demoCalendarStatsUpcoming"), totals.upcomingEvents],
          [t("demoCalendarStatsUndated"), totals.unknownDateEvents],
          [t("demoCalendarStatsChanged"), totals.changedEvents],
        ] as const);
  return (
    <section
      className="demo-calendar-statistics"
      aria-labelledby="demo-calendar-stats-title"
    >
      <h3 id="demo-calendar-stats-title">{t("demoCalendarStatsTitle")}</h3>
      {coverage === "no-sources" ? (
        <p>{t("demoCalendarStatsNoSources")}</p>
      ) : coverage === "unavailable" ? (
        <p>{t("demoCalendarStatsUnavailable")}</p>
      ) : (
        <>
          {coverage === "partial" && <p>{t("demoCalendarStatsPartial")}</p>}
          <dl>
            {metrics.map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{number.format(count)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {sources.length > 0 && (
        <details>
          <summary>{t("demoCalendarStatsBySource")}</summary>
          <dl>
            {sources.map(({ id, status, counts }) => (
              <div key={id}>
                <dt>{id}</dt>
                <dd>
                  {counts === null
                    ? t("demoUnavailable")
                    : t("demoCalendarStatsCopyValue") +
                      " " +
                      number.format(counts.copies)}
                  {status === "partial" && (
                    <> ({t("demoCalendarPartialSource")})</>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
