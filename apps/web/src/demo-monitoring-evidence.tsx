import {
  demoMonitoringEvidencePath,
  readDemoMonitoringEvidence,
  type DemoMonitoringEvidence,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy } from "./i18n";

export function MonitoringEvidence({ source, t }: { source: string; t: Copy }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoMonitoringEvidenceOpen")}</summary>
      {open && <EvidenceRead source={source} t={t} />}
    </details>
  );
}

function EvidenceRead({ source, t }: { source: string; t: Copy }) {
  const [state, setState] = useState<DemoMonitoringEvidence | null>();
  useEffect(() => {
    const controller = new AbortController();
    const settle = (result: DemoMonitoringEvidence | null) => {
      if (!controller.signal.aborted) setState(result);
    };
    void (async () => {
      const query = new URLSearchParams({ source });
      const response = await fetch(demoMonitoringEvidencePath + "?" + query, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      return response.ok
        ? readDemoMonitoringEvidence(await response.json(), source)
        : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [source]);

  if (state === undefined)
    return <p role="status">{t("demoMonitoringLoading")}</p>;
  if (state === null)
    return <p role="status">{t("demoMonitoringEvidenceUnavailable")}</p>;
  return (
    <div>
      {state.state === "partial" && (
        <p role="status">{t("demoMonitoringEvidencePartial")}</p>
      )}
      {state.state === "unavailable" ? (
        <p role="status">{t("demoMonitoringEvidenceUnavailable")}</p>
      ) : state.rows.length === 0 ? (
        <p>{t("demoMonitoringEvidenceNone")}</p>
      ) : (
        <>
          <p>{t("demoMonitoringEvidenceReason")}</p>
          <ul className="demo-monitoring-evidence">
            {state.rows.map(({ series, positions }) => (
              <li key={series.id}>
                <strong>
                  {series.title} ({series.year}) · #{series.id}
                </strong>
                <span>
                  {positions
                    .map(
                      ({ season, episode }) =>
                        "S" +
                        String(season).padStart(2, "0") +
                        "E" +
                        String(episode).padStart(2, "0"),
                    )
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {state.airedMissing !== undefined && (
        <section aria-label={t("demoMonitoringAiringTitle")}>
          <h5>{t("demoMonitoringAiringTitle")}</h5>
          <p>
            {t("demoMonitoringAiringNote", { title: state.airedMissing.asOf })}
          </p>
          {state.airedMissing.state === "unavailable" ? (
            <p>{t("demoMonitoringAiringUnavailable")}</p>
          ) : (
            <>
              {state.airedMissing.state === "partial" && (
                <p>{t("demoMonitoringAiringPartial")}</p>
              )}
              {state.airedMissing.rows.length === 0 ? (
                <p>{t("demoMonitoringAiringNone")}</p>
              ) : (
                <ul className="demo-monitoring-evidence">
                  {state.airedMissing.rows.map(({ series, positions }) => (
                    <li key={series.id}>
                      <strong>
                        {series.title} ({series.year}) · #{series.id}
                      </strong>
                      {positions.map(({ season, episode, airedOn }) => (
                        <span key={season + ":" + episode}>
                          {"S" +
                            String(season).padStart(2, "0") +
                            "E" +
                            String(episode).padStart(2, "0")}
                          {" · " + airedOn}
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
