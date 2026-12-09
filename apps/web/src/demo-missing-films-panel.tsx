import { Panel } from "@arrpilot/ui";
import {
  demoMissingFilmsPath,
  readDemoMissingFilms,
  type DemoMissingFilms,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy } from "./i18n";

export function DemoMissingFilmsPanel({ t }: { t: Copy }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoMissingOpen")}</summary>
      {open && <MissingFilmsDetails t={t} />}
    </details>
  );
}

function MissingFilmsDetails({ t }: { t: Copy }) {
  const [state, setState] = useState<DemoMissingFilms | "error" | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(demoMissingFilmsPath, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) =>
        response.ok ? readDemoMissingFilms(await response.json()) : null,
      )
      .then(
        (result) => {
          if (!controller.signal.aborted) setState(result ?? "error");
        },
        () => {
          if (!controller.signal.aborted) setState("error");
        },
      );
    return () => controller.abort();
  }, []);
  const labels = {
    eligible: t("demoMissingEligible"),
    unmonitored: t("demoMissingUnmonitored"),
    upcoming: t("demoMissingUpcoming"),
    unknown: t("demoMissingUnknown"),
    "in-progress": t("demoMissingTransferring"),
  };
  return (
    <Panel title={t("demoMissingTitle")} note={t("demoMissingNote")}>
      {state === null ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : state === "error" ? (
        <p role="alert">{t("demoWorksError")}</p>
      ) : (
        <MissingFilmsResult
          state={state}
          labels={labels}
          all={all}
          setAll={setAll}
          t={t}
        />
      )}
    </Panel>
  );
}

function MissingFilmsResult({
  state,
  labels,
  all,
  setAll,
  t,
}: {
  state: DemoMissingFilms;
  labels: Record<DemoMissingFilms["rows"][number]["state"], string>;
  all: boolean;
  setAll: (all: boolean) => void;
  t: Copy;
}) {
  const eligible = state.rows.filter((row) => row.state === "eligible");
  const unavailable = state.sources.filter(
    ({ status }) => status === "unavailable",
  );
  const rows = all ? state.rows : eligible;
  return (
    <div>
      <p>
        {t("demoMissingAsOf")} <time dateTime={state.asOf}>{state.asOf}</time>
      </p>
      {unavailable.length > 0 && (
        <p role="status">
          {t("demoUnavailableSources")}{" "}
          {unavailable.map(({ id }) => id).join(", ")}
        </p>
      )}
      <p>{t("demoMissingCount", { value: eligible.length })}</p>
      <label>
        <input
          type="checkbox"
          checked={all}
          onChange={(event) => setAll(event.target.checked)}
        />{" "}
        {t("demoMissingShowAll")}
      </label>
      {rows.length === 0 ? (
        <p>{t("demoMissingEmpty")}</p>
      ) : (
        <ul aria-label={t("demoMissingTitle")}>
          {rows.map(({ source, film, state, eligibleOn }) => (
            <li key={source + ":" + film.id}>
              <strong>{film.title}</strong>
              {" · "}
              {source}
              {" · "}
              {labels[state]}
              {eligibleOn !== null && (
                <>
                  {" · "}
                  <time dateTime={eligibleOn}>{eligibleOn}</time>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
