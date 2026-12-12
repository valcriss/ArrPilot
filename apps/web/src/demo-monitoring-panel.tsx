import {
  demoMonitoringSummaryPath,
  readDemoMonitoringSummary,
  type DemoMonitoringSummary,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { MonitoringEvidence } from "./demo-monitoring-evidence";
import type { Copy, Message } from "./i18n";

export function DemoMonitoringPanel({ t }: { t: Copy }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoMonitoringOpen")}</summary>
      {open && <MonitoringDetails t={t} />}
    </details>
  );
}

const episodeStates = {
  observed: "demoMonitoringEpisodeScope",
  empty: "demoMonitoringEpisodesEmpty",
  partial: "demoMonitoringEpisodesPartial",
  unavailable: "demoMonitoringEpisodesUnavailable",
} satisfies Record<string, Message>;

function MonitoringDetails({ t }: { t: Copy }) {
  const [revision, setRevision] = useState(0);
  const [receipt, setReceipt] = useState<{
    revision: number;
    data: DemoMonitoringSummary | null;
  }>();
  const current = receipt?.revision === revision ? receipt : undefined;
  useEffect(() => {
    const controller = new AbortController();
    const settle = (data: DemoMonitoringSummary | null) => {
      if (!controller.signal.aborted) setReceipt({ revision, data });
    };
    void (async () => {
      const response = await fetch(demoMonitoringSummaryPath, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      return response.ok
        ? readDemoMonitoringSummary(await response.json())
        : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [revision]);

  return (
    <section className="demo-monitoring" aria-label={t("demoMonitoringTitle")}>
      <p>{t("demoMonitoringNote")}</p>
      <button
        type="button"
        className="link"
        onClick={() => setRevision((n) => n + 1)}
      >
        {t("demoMonitoringRefresh")}
      </button>
      {current === undefined ? (
        <p role="status">{t("demoMonitoringLoading")}</p>
      ) : current.data === null ? (
        <p role="alert">{t("demoMonitoringError")}</p>
      ) : current.data.sources.length === 0 ? (
        <p role="status">{t("demoMonitoringNoSources")}</p>
      ) : (
        <div className="demo-monitoring-grid">
          {current.data.sources.map((row) => (
            <article key={row.id} aria-label={row.id}>
              <h4>{row.id}</h4>
              <p>{row.kind === "sonarr" ? "Sonarr" : "Radarr"}</p>
              {row.status === "unavailable" ? (
                <p>{t("demoMonitoringSourceUnavailable")}</p>
              ) : (
                <>
                  {row.contents.monitored + row.contents.unmonitored === 0 && (
                    <p>{t("demoMonitoringSourceEmpty")}</p>
                  )}
                  <dl>
                    <dt>
                      {t(
                        row.kind === "sonarr"
                          ? "demoMonitoringSeriesOn"
                          : "demoMonitoringFilmsOn",
                      )}
                    </dt>
                    <dd>{row.contents.monitored}</dd>
                    <dt>
                      {t(
                        row.kind === "sonarr"
                          ? "demoMonitoringSeriesOff"
                          : "demoMonitoringFilmsOff",
                      )}
                    </dt>
                    <dd>{row.contents.unmonitored}</dd>
                  </dl>
                  {row.kind === "sonarr" && (
                    <>
                      <p>
                        {t(episodeStates[row.episodes.state], {
                          value: row.episodes.seriesWithoutEvidence,
                        })}
                      </p>
                      {row.episodes.counts !== null && (
                        <dl>
                          <dt>{t("demoMonitoringEpisodesObserved")}</dt>
                          <dd>{row.episodes.counts.observed}</dd>
                          <dt>{t("demoMonitoringEpisodesConfigured")}</dt>
                          <dd>{row.episodes.counts.configured}</dd>
                          <dt>{t("demoMonitoringEpisodesEffective")}</dt>
                          <dd>{row.episodes.counts.effective}</dd>
                        </dl>
                      )}
                      <MonitoringEvidence key={row.id} source={row.id} t={t} />
                    </>
                  )}
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
