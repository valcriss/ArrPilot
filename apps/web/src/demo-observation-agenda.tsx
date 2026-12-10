import { demoBroadcastFormatter } from "@arrpilot/core";
import { Panel } from "@arrpilot/ui";
import { useEffect, useState } from "react";
import { resolveDemoObservationAgendaTarget } from "./demo-observation-agenda-target";
import { fetchDemoObservationReadView } from "./demo-observation-read-client";
import type { Copy, Locale } from "./i18n";

export function DemoObservationAgenda({
  id,
  t,
  locale,
  reset,
}: {
  id: string;
  t: Copy;
  locale: Locale;
  reset: () => void;
}) {
  const [result, setResult] = useState<
    ReturnType<typeof resolveDemoObservationAgendaTarget> | undefined
  >();
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const view = await fetchDemoObservationReadView(controller.signal);
        if (!controller.signal.aborted)
          setResult(resolveDemoObservationAgendaTarget(view, id));
      } catch {
        if (!controller.signal.aborted) setResult(null);
      }
    }
    void read();
    return () => controller.abort();
  }, [id]);
  const lang = locale === "fr" ? "fr-FR" : "en-GB";
  const day = new Intl.DateTimeFormat(lang, {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const hour = demoBroadcastFormatter(lang, "Europe/Paris");
  const kindLabels = {
    broadcast: t("demoCalendarBroadcast"),
    theatrical: t("demoDateSourceTheatrical"),
    digital: t("demoDateSourceDigital"),
    physical: t("demoDateSourcePhysical"),
    "release-unknown": t("demoCalendarReleaseUnknown"),
  };
  return (
    <Panel title={t("demoInboxAgendaTitle")} note={t("demoCalendarNote")}>
      {result === undefined ? (
        <p role="status">{t("demoInboxDetailChecking")}</p>
      ) : result === null ? (
        <p role="status">{t("demoInboxAgendaUnavailable")}</p>
      ) : (
        <>
          <h3>{result.copy.title}</h3>
          <p>
            {kindLabels[result.kind]} · {result.copy.source}
            {result.season !== null &&
              result.episode !== null &&
              ` · S${String(result.season).padStart(2, "0")}E${String(result.episode).padStart(2, "0")}`}
          </p>
          <p>
            <time dateTime={result.date}>
              {day.format(new Date(result.date))}
            </time>
            {result.copy.broadcastAt !== null && (
              <>
                {" · "}
                <time dateTime={result.copy.broadcastAt}>
                  {hour.format(new Date(result.copy.broadcastAt))}
                </time>{" "}
                (Europe/Paris)
              </>
            )}
          </p>
        </>
      )}
      <button type="button" className="link" onClick={reset}>
        {t("demoInboxAgendaReset")}
      </button>
    </Panel>
  );
}
