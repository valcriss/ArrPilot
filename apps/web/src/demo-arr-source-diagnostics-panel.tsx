import { useEffect, useRef, useState } from "react";
import {
  demoArrSourceDiagnosticsPath,
  readDemoArrDiagnosticReport,
  type DemoArrDiagnosticReport,
} from "@arrpilot/core";
import { Panel, StatusBadge } from "@arrpilot/ui";
import type { Copy, Locale } from "./i18n";

export function DemoArrSourceDiagnosticsPanel({
  t,
  locale,
}: {
  t: Copy;
  locale: Locale;
}) {
  const request = useRef<AbortController | null>(null);
  const [report, setReport] = useState<DemoArrDiagnosticReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );

  async function check() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    setReport(null);
    try {
      const response = await fetch(demoArrSourceDiagnosticsPath, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Unavailable");
      const data = readDemoArrDiagnosticReport(await response.json());
      if (!data) throw new Error("Invalid diagnostic report");
      if (controller.signal.aborted) return;
      setReport(data);
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) setStatus("unavailable");
    }
  }

  useEffect(() => {
    void check();
    return () => request.current?.abort();
  }, []);

  const labels = {
    "auth-rejected": t("sourceDiagnosticAuthRejected"),
    "unexpected-service": t("sourceDiagnosticUnexpectedService"),
    "probe-timeout": t("sourceDiagnosticTimeout"),
    "probe-unavailable": t("sourceDiagnosticNoReply"),
    "version-unverified": t("sourceDiagnosticVersionUnverified"),
    "catalogue-unavailable": t("sourceDiagnosticCatalogueUnavailable"),
  };
  const queue = {
    observed: t("sourceDiagnosticQueueObserved"),
    unavailable: t("sourceDiagnosticQueueUnavailable"),
    unknown: t("sourceDiagnosticQueueUnknown"),
  };
  const clock = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Panel title={t("sourceDiagnosticTitle")} note={t("sourceDiagnosticInfo")}>
      <button
        type="button"
        className="link"
        disabled={status === "loading"}
        onClick={() => void check()}
      >
        {t("sourceDiagnosticCheck")}
      </button>
      {status === "loading" && <p role="status">{t("demoHealthLoading")}</p>}
      {status === "unavailable" && (
        <p role="alert">{t("sourceDiagnosticUnavailable")}</p>
      )}
      {report !== null && (
        <>
          <p>
            {t("sourceDiagnosticCheckedAt")}{" "}
            <time dateTime={report.checkedAt}>
              {clock.format(new Date(report.checkedAt))}
            </time>
          </p>
          {report.sources.length === 0 && (
            <p role="status">{t("demoHealthNone")}</p>
          )}
          {report.sources.map((row) => (
            <div className="line" key={row.id} role="group" aria-label={row.id}>
              <div>
                <strong>{row.id}</strong>
                <p>
                  {t("sourceDiagnosticVersion")}{" "}
                  {row.observedVersion ?? t("sourceDiagnosticNotObserved")}
                </p>
                {row.state === "unavailable" ? (
                  <p>{labels[row.reason]}</p>
                ) : (
                  <>
                    <p>
                      {row.itemCount === 0
                        ? t("sourceDiagnosticEmpty")
                        : t("demoHealthCount", { value: row.itemCount })}
                    </p>
                    <p>{queue[row.queue]}</p>
                  </>
                )}
              </div>
              <StatusBadge tone={row.state === "unavailable" ? "warn" : "ok"}>
                {row.state === "unavailable"
                  ? t("demoHealthUnavailable")
                  : t("sourceDiagnosticCatalogueObserved")}
              </StatusBadge>
            </div>
          ))}
        </>
      )}
    </Panel>
  );
}
