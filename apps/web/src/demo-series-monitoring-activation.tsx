import {
  demoSeriesActivationPath,
  readDemoSeriesActivationResult,
  validDemoSeriesActivationChoice,
  type DemoSeriesActivationRequest,
  type DemoSeriesActivationResult,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useState } from "react";
import type { Copy, Message } from "./i18n";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

const fields = {
  activatesOn: "demoActivationDay",
  simulatedDay: "demoPauseDay",
} as const satisfies Record<string, Message>;

export function DemoSeriesMonitoringActivation({
  t,
  selection,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoActivationOpen")}</summary>
      {open && <ActivationForm t={t} selection={selection} />}
    </details>
  );
}

function ActivationForm({
  t,
  selection,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
}) {
  const [days, setDays] = useState({ activatesOn: "", simulatedDay: "" });
  const { request, setRequest, current } = useDemoMonitoringPreview<
    DemoSeriesActivationRequest,
    DemoSeriesActivationResult
  >(demoSeriesActivationPath, readDemoSeriesActivationResult);
  const choice = { ...days, expectedMonitored: false as const };
  const okay = validDemoSeriesActivationChoice(choice);
  return (
    <form
      className="demo-monitoring-pause"
      aria-label={t("demoActivationOpen")}
      onSubmit={(event) => {
        event.preventDefault();
        if (okay) setRequest({ ...selection, ...choice });
      }}
    >
      <p>{t("demoActivationIntro")}</p>
      {(Object.keys(fields) as (keyof typeof fields)[]).map((field) => (
        <label key={field}>
          {t(fields[field])}
          <input
            type="date"
            required
            value={days[field]}
            onChange={(event) => {
              setRequest(undefined);
              setDays({ ...days, [field]: event.target.value });
            }}
          />
        </label>
      ))}
      <button
        type="submit"
        disabled={!okay || (request !== undefined && current === undefined)}
      >
        {t("demoPauseSubmit")}
      </button>
      {request !== undefined && (
        <div role="status">
          {current === undefined
            ? t("demoMonitoringLoading")
            : current.result === null || current.result.state === "unavailable"
              ? t("demoPauseUnavailable")
              : current.result.state === "conflict"
                ? t("demoPauseConflict")
                : current.result.state === "preview" && (
                    <>
                      <p>
                        {t(
                          current.result.phase === "before"
                            ? "demoActivationBefore"
                            : "demoActivationAfter",
                        )}
                      </p>
                      <p>
                        {t("demoPauseObserved", {
                          title: t("sonarrFixtureUnmonitored"),
                        })}
                      </p>
                      <p>
                        {t("demoPauseSimulated", {
                          title: t(
                            current.result.simulatedMonitored
                              ? "sonarrFixtureMonitored"
                              : "sonarrFixtureUnmonitored",
                          ),
                        })}
                      </p>
                    </>
                  )}
        </div>
      )}
    </form>
  );
}
