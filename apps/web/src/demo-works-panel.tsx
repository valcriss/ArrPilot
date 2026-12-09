import { Panel } from "@arrpilot/ui";
import type { DemoWorksResult } from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoWorks } from "./demo-series-client";
import type { Copy } from "./i18n";

export function DemoWorksPanel({
  kind,
  t,
}: {
  kind: "sonarr" | "radarr";
  t: Copy;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoOpenWorks")}</summary>
      {open && <WorkDetails kind={kind} t={t} />}
    </details>
  );
}

function WorkDetails({ kind, t }: { kind: "sonarr" | "radarr"; t: Copy }) {
  const [state, setState] = useState<DemoWorksResult | "error" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoWorks(controller.signal).then(
      (snapshot) => {
        if (!controller.signal.aborted) setState(snapshot);
      },
      () => {
        if (!controller.signal.aborted) setState("error");
      },
    );
    return () => controller.abort();
  }, []);
  const works =
    state && state !== "error"
      ? state.works.filter((row) => row.kind === kind)
      : [];
  const unresolved =
    state && state !== "error"
      ? state.unresolved.filter(({ copy }) => copy.kind === kind)
      : [];
  const offline =
    state && state !== "error"
      ? state.sources
          .filter(
            (source) => source.kind === kind && source.status === "unavailable",
          )
          .map(({ id }) => id)
      : [];
  const count = works.reduce(
    (sum, work) => sum + work.copies.length,
    unresolved.length,
  );
  return (
    <Panel title={t("demoWorksTitle")} note={t("demoWorksNote")}>
      {state === null ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : state === "error" ? (
        <p role="alert">{t("demoWorksError")}</p>
      ) : (
        <div className="demo-work-details">
          {offline.length > 0 && (
            <p role="status">
              {t("demoUnavailableSources")} {offline.join(", ")}
            </p>
          )}
          <p>{t("demoConfirmedWorks", { value: works.length })}</p>
          <p>{t("demoObservedCopies", { value: count })}</p>
          <ul>
            {works.map(({ identity, copies }) => (
              <li key={identity.service + ":" + identity.id}>
                <strong>{copies[0]?.media.title}</strong>
                <small>
                  {" "}
                  {identity.service.toUpperCase()} {identity.id}
                </small>
                <ul>
                  {copies.map(({ source, media }) => (
                    <li key={source + ":" + media.id}>
                      {source} · #{media.id}
                      {"hasFile" in media && (
                        <>
                          {" "}
                          ·{" "}
                          {t(
                            media.hasFile
                              ? "radarrFixtureAvailable"
                              : "radarrFixtureMissing",
                          )}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {unresolved.length > 0 && (
            <>
              <h4>{t("demoUnresolvedCopies")}</h4>
              <ul>
                {unresolved.map(({ reason, copy: { source, media } }) => (
                  <li key={source + ":" + media.id}>
                    {media.title} · {source} ·{" "}
                    {t(
                      reason === "missing-id"
                        ? "demoMissingIdentity"
                        : "demoConflictingIdentity",
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
