import {
  demoSeriesPausePath,
  demoEpisodePositionKey,
  validDemoPauseEpisodeSelection,
  type DemoEpisodePosition,
  readDemoSeriesPauseResult,
  validDemoSeriesPauseDays,
  type DemoSeriesPauseRequest,
  type DemoSeriesPauseResult,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";
import { fetchDemoSeriesEpisodes } from "./demo-series-client";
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
  "waiting-for-files": "demoPauseWaitingForFiles",
  "waiting-for-quality": "demoPauseWaitingForQuality",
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
  const [requiresFiles, setRequiresFiles] = useState(false);
  const [requiresQuality, setRequiresQuality] = useState(false);
  const [catalogue, setCatalogue] = useState<DemoEpisodePosition[] | null>();
  const [chosen, setChosen] = useState<DemoEpisodePosition[]>([]);
  useEffect(() => {
    if (!requiresFiles) return;
    const controller = new AbortController();
    const settle = (result: DemoEpisodePosition[] | null) => {
      if (!controller.signal.aborted) setCatalogue(result);
    };
    void fetchDemoSeriesEpisodes(selection, controller.signal).then(
      (result) => settle(result.episodes),
      () => settle(null),
    );
    return () => controller.abort();
  }, [requiresFiles, selection]);
  const { request, setRequest, current } = useDemoMonitoringPreview<
    DemoSeriesPauseRequest,
    DemoSeriesPauseResult
  >(demoSeriesPausePath, readDemoSeriesPauseResult);
  const okay =
    validDemoSeriesPauseDays({ ...days, expectedMonitored }) &&
    (!requiresFiles || validDemoPauseEpisodeSelection(chosen));
  const status = (monitored: boolean) =>
    t(monitored ? "sonarrFixtureMonitored" : "sonarrFixtureUnmonitored");
  return (
    <form
      className="demo-monitoring-pause"
      aria-label={t("demoPauseOpen")}
      onSubmit={(event) => {
        event.preventDefault();
        if (okay)
          setRequest({
            ...selection,
            ...days,
            expectedMonitored,
            ...(requiresFiles ? { restoreWhenFilesPresent: chosen } : {}),
            ...(requiresFiles && requiresQuality
              ? { restoreAtProfileCutoff: true }
              : {}),
          });
      }}
    >
      <p>{t("demoPauseIntro")}</p>
      {(Object.keys(fields) as (keyof typeof fields)[]).map((field) => (
        <label key={field}>
          {t(
            field === "endsOn" && requiresFiles
              ? "demoPauseEarliestReview"
              : fields[field],
          )}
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
      <label>
        <input
          type="checkbox"
          checked={requiresFiles}
          onChange={(event) => {
            setRequest(undefined);
            setChosen([]);
            setRequiresQuality(false);
            setCatalogue(undefined);
            setRequiresFiles(event.target.checked);
          }}
        />
        {t("demoPauseRequireFiles")}
      </label>
      {requiresFiles && (
        <fieldset>
          <legend>{t("demoPauseChooseEpisodes")}</legend>
          <p>
            {t(
              requiresQuality ? "demoPauseQualityScope" : "demoPauseFileScope",
            )}
          </p>
          <label>
            <input
              type="checkbox"
              checked={requiresQuality}
              onChange={(event) => {
                setRequest(undefined);
                setRequiresQuality(event.target.checked);
              }}
            />
            {t("demoPauseRequireQuality")}
          </label>
          {catalogue === undefined ? (
            <p>{t("demoMonitoringLoading")}</p>
          ) : !catalogue?.length ? (
            <p>{t("demoPauseNoEpisodes")}</p>
          ) : (
            catalogue.map((position) => {
              const key = demoEpisodePositionKey(position);
              const checked = chosen.some(
                (row) => demoEpisodePositionKey(row) === key,
              );
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      setRequest(undefined);
                      setChosen(
                        event.target.checked
                          ? [...chosen, position]
                          : chosen.filter(
                              (row) => demoEpisodePositionKey(row) !== key,
                            ),
                      );
                    }}
                  />
                  {`S${String(position.season).padStart(2, "0")}E${String(position.episode).padStart(2, "0")}`}
                </label>
              );
            })
          )}
        </fieldset>
      )}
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
              : current.result.state === "unknown-episode"
                ? t("demoPauseEpisodesChanged")
                : current.result.state === "unknown-quality"
                  ? t("demoPauseQualityUnknown")
                  : current.result.state === "conflict"
                    ? t("demoPauseConflict")
                    : current.result.state === "preview" && (
                        <>
                          <p>
                            {t(
                              current.result.phase === "restored" &&
                                request.restoreWhenFilesPresent
                                ? request.restoreAtProfileCutoff
                                  ? "demoPauseQualityReached"
                                  : "demoPauseFilesPresent"
                                : phaseLabel[current.result.phase],
                            )}
                          </p>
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
