import {
  demoInstallationDiagnosticsPath,
  productVersion,
  readDemoInstallationDiagnostics,
  type DemoInstallationDiagnostics,
} from "@arrpilot/core";
import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useEffect, useState } from "react";
import type { Copy, Message } from "./i18n";

type State =
  | { kind: "hidden" | "loading" | "unavailable" }
  | { kind: "ready"; report: DemoInstallationDiagnostics };

const databaseCopy: Record<DemoInstallationDiagnostics["database"], Message> = {
  verified: "installationDatabaseVerified",
  "wal-required": "installationWalRequired",
};
const adminCopy: Record<DemoInstallationDiagnostics["administrator"], Message> =
  {
    unchecked: "installationUnchecked",
    missing: "installationMissing",
    inactive: "installationAdminInactive",
    "password-required": "installationPasswordRequired",
    configured: "installationConfigured",
  };
const factorCopy: Record<DemoInstallationDiagnostics["secondFactor"], Message> =
  {
    unchecked: "installationUnchecked",
    missing: "installationMissing",
    pending: "installationFactorPending",
    confirmed: "installationFactorConfirmed",
  };

export function DemoInstallationDiagnosticsPanel({ t }: { t: Copy }) {
  const [revision, setRevision] = useState(0);
  const [current, setCurrent] = useState<State>({ kind: "hidden" });
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const response = await fetch(demoInstallationDiagnosticsPath, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(response.status))
        return { kind: "hidden" } as const;
      const report = response.ok
        ? readDemoInstallationDiagnostics(await response.json())
        : null;
      return report
        ? ({ kind: "ready", report } as const)
        : ({ kind: "unavailable" } as const);
    }
    void read().then(
      (snapshot) => {
        if (!controller.signal.aborted) setCurrent(snapshot);
      },
      () => {
        if (!controller.signal.aborted) setCurrent({ kind: "unavailable" });
      },
    );
    return () => controller.abort();
  }, [revision]);

  if (current.kind === "hidden") return null;
  return (
    <Panel
      title={t("installationDiagnosticsTitle")}
      note={t("installationDiagnosticsNote")}
      action={
        <Button
          className="installation-refresh"
          aria-label={t("installationDiagnosticsRefresh")}
          disabled={current.kind === "loading"}
          onClick={() => {
            setCurrent({ kind: "loading" });
            setRevision((value) => value + 1);
          }}
        >
          {t("installationDiagnosticsRefreshShort")}
        </Button>
      }
    >
      {current.kind === "loading" && (
        <p role="status">{t("installationDiagnosticsLoading")}</p>
      )}
      {current.kind === "unavailable" && (
        <p role="alert">{t("installationDiagnosticsUnavailable")}</p>
      )}
      {current.kind === "ready" && (
        <dl className="installation-diagnostics" aria-live="polite">
          <div className="line">
            <dt>{t("installationProductVersion")}</dt>
            <dd>{productVersion}</dd>
          </div>
          <div className="line">
            <dt>{t("installationDatabase")}</dt>
            <dd>
              <StatusBadge
                tone={current.report.database === "verified" ? "ok" : "warn"}
              >
                {t(databaseCopy[current.report.database])}
              </StatusBadge>
            </dd>
          </div>
          <div className="line">
            <dt>{t("installationAdministrator")}</dt>
            <dd>
              <StatusBadge
                tone={current.report.administrator === "configured" ? "ok" : ""}
              >
                {t(adminCopy[current.report.administrator])}
              </StatusBadge>
            </dd>
          </div>
          <div className="line">
            <dt>{t("installationSecondFactor")}</dt>
            <dd>
              <StatusBadge
                tone={current.report.secondFactor === "confirmed" ? "ok" : ""}
              >
                {t(factorCopy[current.report.secondFactor])}
              </StatusBadge>
            </dd>
          </div>
          <div className="line">
            <dt>{t("installationReadiness")}</dt>
            <dd>
              <StatusBadge>{t("installationNotAssessed")}</StatusBadge>
            </dd>
          </div>
        </dl>
      )}
    </Panel>
  );
}
