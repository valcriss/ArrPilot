import {
  demoSeriesPausePath,
  readDemoSeriesPauseResult,
  validDemoSeriesPauseDays,
  type DemoSeriesPauseRequest,
  type DemoSeriesPauseResult,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy, Message } from "./i18n";

const fields = {
  startsOn: "demoPauseStarts",
  endsOn: "demoPauseEnds",
  simulatedDay: "demoPauseDay",
} as const satisfies Record<string, Message>;
const phaseLabel = {
  before: "demoPauseBefore",
  paused: "demoPauseDuring",
  restored: "demoPauseAfter",
} as const satisfies Record<string, Message>;

export function DemoSeriesMonitoringPause({
  t,
  selection,
  expectedMonitored,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  expectedMonitored: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoPauseOpen")}</summary>
      {open && (
        <PauseForm
          t={t}
          selection={selection}
          expectedMonitored={expectedMonitored}
        />
      )}
    </details>
  );
}

function PauseForm({
  t,
  selection,
  expectedMonitored,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  expectedMonitored: boolean;
}) {
  const [days, setDays] = useState({
    startsOn: "",
    endsOn: "",
    simulatedDay: "",
  });
  const [request, setRequest] = useState<DemoSeriesPauseRequest>();
  const [receipt, setReceipt] = useState<{
    request: DemoSeriesPauseRequest;
    result: DemoSeriesPauseResult | null;
  }>();
  const current =
    request !== undefined && receipt?.request === request ? receipt : undefined;
  const okay = validDemoSeriesPauseDays({ ...days, expectedMonitored });
  useEffect(() => {
    if (request === undefined) return;
    const controller = new AbortController();
    const settle = (result: DemoSeriesPauseResult | null) => {
      if (!controller.signal.aborted) setReceipt({ request, result });
    };
    void (async () => {
      const response = await fetch(demoSeriesPausePath, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      return response.ok
        ? readDemoSeriesPauseResult(await response.json(), request)
        : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [request]);
  const status = (monitored: boolean) =>
    t(monitored ? "sonarrFixtureMonitored" : "sonarrFixtureUnmonitored");
  return (
    <form
      className="demo-monitoring-pause"
      aria-label={t("demoPauseOpen")}
      onSubmit={(event) => {
        event.preventDefault();
        if (okay) setRequest({ ...selection, ...days, expectedMonitored });
      }}
    >
      <p>{t("demoPauseIntro")}</p>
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
                      <p>{t(phaseLabel[current.result.phase])}</p>
                      <p>
                        {t("demoPauseObserved", {
                          title: status(current.result.observedMonitored),
                        })}
                      </p>
                      <p>
                        {t("demoPauseSimulated", {
                          title: status(current.result.simulatedMonitored),
                        })}
                      </p>
                    </>
                  )}
        </div>
      )}
    </form>
  );
}
