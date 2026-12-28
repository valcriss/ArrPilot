import { demoSourceIdPattern } from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";

const fixturePrefix = "/api/v1/demo/mcp/oauth-consent/";
const privatePrefix = "/api/v1/local-mcp/consent/";
const sameOrigin = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;
type Preview = {
  client: string;
  sources: string[];
  csrf: string;
  renewalAvailable: boolean;
  preferencesRead: boolean;
  preferencesWrite: boolean;
  targetedSearch: boolean;
  supervisionRead: boolean;
  mediaSearch: boolean;
  mediaAdd: boolean;
  seriesAdd: boolean;
  seriesMonitor: boolean;
  seriesPolicy: boolean;
  seasonPolicy: boolean;
  movieMonitor: boolean;
  releaseGrab: boolean;
};

export function readDemoOAuthConsentHandle(): string | null {
  return (
    /^#oauth-consent=([a-f0-9]{32})$/u.exec(window.location.hash)?.[1] ?? null
  );
}

function readPreview(input: unknown): Preview {
  if (
    typeof input !== "object" ||
    input === null ||
    !("client" in input) ||
    typeof input.client !== "string" ||
    !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(input.client) ||
    !("scope" in input) ||
    (input.scope !== "library:read" &&
      input.scope !== "library:read supervision:read" &&
      input.scope !== "library:read media:search" &&
      input.scope !== "library:read media:add media:search" &&
      input.scope !== "library:read media:search series:add" &&
      input.scope !== "library:read series:monitor" &&
      input.scope !== "library:read series:policy" &&
      input.scope !== "library:read season:policy" &&
      input.scope !== "library:read movie:monitor" &&
      input.scope !== "library:read release:grab" &&
      input.scope !== "library:read preferences:read" &&
      input.scope !== "library:read preferences:read preferences:write" &&
      input.scope !==
        "downloads:write library:read preferences:read releases:search") ||
    !("csrf" in input) ||
    typeof input.csrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(input.csrf) ||
    !("sources" in input) ||
    !Array.isArray(input.sources) ||
    input.sources.length > 32 ||
    !input.sources.every(
      (source: unknown): source is string =>
        typeof source === "string" && demoSourceIdPattern.test(source),
    )
  )
    throw new Error("Invalid consent preview");
  return {
    client: input.client,
    sources: input.sources,
    csrf: input.csrf,
    preferencesRead:
      input.scope !== "library:read" &&
      input.scope !== "library:read supervision:read" &&
      input.scope !== "library:read media:search" &&
      input.scope !== "library:read media:add media:search" &&
      input.scope !== "library:read media:search series:add" &&
      input.scope !== "library:read series:monitor" &&
      input.scope !== "library:read series:policy" &&
      input.scope !== "library:read season:policy" &&
      input.scope !== "library:read movie:monitor" &&
      input.scope !== "library:read release:grab",
    supervisionRead: input.scope === "library:read supervision:read",
    mediaSearch:
      input.scope === "library:read media:search" ||
      input.scope === "library:read media:add media:search" ||
      input.scope === "library:read media:search series:add",
    mediaAdd: input.scope === "library:read media:add media:search",
    seriesAdd: input.scope === "library:read media:search series:add",
    seriesMonitor: input.scope === "library:read series:monitor",
    seriesPolicy: input.scope === "library:read series:policy",
    seasonPolicy: input.scope === "library:read season:policy",
    movieMonitor: input.scope === "library:read movie:monitor",
    releaseGrab: input.scope === "library:read release:grab",
    preferencesWrite:
      input.scope === "library:read preferences:read preferences:write",
    targetedSearch:
      input.scope ===
      "downloads:write library:read preferences:read releases:search",
    renewalAvailable:
      "renewalAvailable" in input && input.renewalAvailable === true,
  };
}

export function DemoOAuthConsentPanel({
  handle,
  t,
  privateCatalogue = false,
}: {
  handle: string;
  t: Copy;
  privateCatalogue?: boolean;
}) {
  const prefix = privateCatalogue ? privatePrefix : fixturePrefix;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [renew, setRenew] = useState(false);
  const [preferencesRead, setPreferencesRead] = useState(false);
  const [preferencesWrite, setPreferencesWrite] = useState(false);
  const [targetedSearch, setTargetedSearch] = useState(false);
  const [supervisionRead, setSupervisionRead] = useState(false);
  const [mediaSearch, setMediaSearch] = useState(false);
  const [mediaAdd, setMediaAdd] = useState(false);
  const [seriesAdd, setSeriesAdd] = useState(false);
  const [seriesMonitor, setSeriesMonitor] = useState(false);
  const [seriesPolicy, setSeriesPolicy] = useState(false);
  const [seasonPolicy, setSeasonPolicy] = useState(false);
  const [movieMonitor, setMovieMonitor] = useState(false);
  const [releaseGrab, setReleaseGrab] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [state, setState] = useState<
    "loading" | "ready" | "approved" | "denied" | "error"
  >("loading");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void fetch(prefix + handle, { ...sameOrigin, signal: controller.signal })
      .then(async (reply) => {
        if (!reply.ok) throw new Error("Consent unavailable");
        const data = readPreview(await reply.json());
        if (!controller.signal.aborted) {
          if (
            (data.preferencesRead ||
              data.supervisionRead ||
              data.mediaSearch ||
              data.seriesMonitor ||
              data.seriesPolicy ||
              data.seasonPolicy ||
              data.movieMonitor ||
              data.releaseGrab) &&
            !privateCatalogue
          )
            throw new Error("Invalid private preference scope");
          if (
            privateCatalogue &&
            (data.renewalAvailable || data.sources.length > 2)
          )
            throw new Error("Invalid private consent preview");
          setSelected([]);
          setRenew(false);
          setPreferencesRead(false);
          setPreferencesWrite(false);
          setTargetedSearch(false);
          setSupervisionRead(false);
          setMediaSearch(false);
          setMediaAdd(false);
          setSeriesAdd(false);
          setSeriesMonitor(false);
          setSeriesPolicy(false);
          setSeasonPolicy(false);
          setMovieMonitor(false);
          setReleaseGrab(false);
          setPreview(data);
          setState("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("error");
      })
      .finally(() => {
        if (active.current === controller) active.current = null;
      });
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [handle, prefix, privateCatalogue]);

  function decide(kind: "approve" | "deny") {
    if (
      active.current ||
      !preview ||
      state !== "ready" ||
      (kind === "approve" &&
        (selected.length === 0 ||
          (preview.preferencesRead && !preferencesRead) ||
          (preview.preferencesWrite && !preferencesWrite) ||
          (preview.targetedSearch && !targetedSearch) ||
          (preview.supervisionRead && !supervisionRead) ||
          (preview.mediaSearch && !mediaSearch) ||
          (preview.mediaAdd && !mediaAdd) ||
          (preview.seriesAdd && !seriesAdd) ||
          (preview.seriesMonitor && !seriesMonitor) ||
          (preview.seriesPolicy && !seriesPolicy) ||
          (preview.seasonPolicy && !seasonPolicy) ||
          (preview.movieMonitor && !movieMonitor) ||
          (preview.releaseGrab && !releaseGrab)))
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setPreview(null);
    setState("loading");
    void fetch(prefix + handle, {
      ...sameOrigin,
      signal: controller.signal,
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-arrpilot-csrf": preview.csrf,
      },
      body: JSON.stringify(
        kind === "approve"
          ? {
              kind,
              sources: selected,
              ...(preview.renewalAvailable && renew ? { renew: true } : {}),
              ...(preview.preferencesRead && preferencesRead
                ? { preferencesRead: true }
                : {}),
              ...(preview.mediaSearch && mediaSearch
                ? { mediaSearch: true }
                : {}),
              ...(preview.mediaAdd && mediaAdd ? { mediaAdd: true } : {}),
              ...(preview.seriesAdd && seriesAdd ? { seriesAdd: true } : {}),
              ...(preview.seriesMonitor && seriesMonitor
                ? { seriesMonitor: true }
                : {}),
              ...(preview.seriesPolicy && seriesPolicy
                ? { seriesPolicy: true }
                : {}),
              ...(preview.seasonPolicy && seasonPolicy
                ? { seasonPolicy: true }
                : {}),
              ...(preview.releaseGrab && releaseGrab
                ? { releaseGrab: true }
                : {}),
              ...(preview.movieMonitor && movieMonitor
                ? { movieMonitor: true }
                : {}),
              ...(preview.supervisionRead && supervisionRead
                ? { supervisionRead: true }
                : {}),
              ...(preview.targetedSearch && targetedSearch
                ? { targetedSearch: true }
                : {}),
              ...(preview.preferencesWrite && preferencesWrite
                ? { preferencesWrite: true }
                : {}),
            }
          : { kind },
      ),
    })
      .then((reply) => {
        if (!controller.signal.aborted)
          setState(
            reply.status === 204
              ? kind === "approve"
                ? "approved"
                : "denied"
              : "error",
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("error");
      })
      .finally(() => {
        if (active.current === controller) active.current = null;
      });
  }

  return (
    <section
      className="arr-panel demo-oauth-grants"
      aria-labelledby="demo-consent-heading"
    >
      <div className="arr-panel-head">
        <div>
          <h2 id="demo-consent-heading">{t("demoConsentTitle")}</h2>
          <p>
            {t(
              privateCatalogue
                ? preview?.releaseGrab
                  ? "privateReleaseGrabNote"
                  : preview?.movieMonitor
                    ? "privateMovieMonitorNote"
                    : preview?.seasonPolicy
                      ? "privateSeasonPolicyNote"
                      : preview?.seriesPolicy
                        ? "privateSeriesPolicyNote"
                        : preview?.seriesMonitor
                          ? "privateSeriesMonitorNote"
                          : preview?.seriesAdd
                            ? "privateSeriesAddNote"
                            : preview?.mediaAdd
                              ? "privateMediaAddNote"
                              : preview?.mediaSearch
                                ? "privateMediaSearchNote"
                                : preview?.supervisionRead
                                  ? "privateSupervisionNote"
                                  : preview?.targetedSearch
                                    ? "privateConsentTargetedSearchNote"
                                    : preview?.preferencesWrite
                                      ? "privateConsentWriteNote"
                                      : "privateConsentNote"
                : "demoConsentNote",
            )}
          </p>
        </div>
      </div>
      {state === "loading" && (
        <p className="notice" role="status">
          {t("demoOAuthLoading")}
        </p>
      )}
      {state === "error" && (
        <p className="notice" role="alert">
          {t("demoConsentUnavailable")}
        </p>
      )}
      {state === "approved" && (
        <p className="notice" role="status">
          {t(
            privateCatalogue ? "privateConsentApproved" : "demoConsentApproved",
          )}
        </p>
      )}
      {state === "denied" && (
        <p className="notice" role="status">
          {t(privateCatalogue ? "privateConsentDenied" : "demoConsentDenied")}
        </p>
      )}
      {preview && (
        <div className="notice">
          <strong>{preview.client}</strong>
          <p>{t("demoOAuthRead")}</p>
          <fieldset>
            <legend>{t("demoConsentSources")}</legend>
            {preview.sources.length === 0 && <p>{t("demoOAuthNoSources")}</p>}
            {preview.sources.map((source) => (
              <label key={source}>
                <input
                  type="checkbox"
                  checked={selected.includes(source)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelected((before) =>
                      checked
                        ? [...before, source]
                        : before.filter((id) => id !== source),
                    );
                  }}
                />{" "}
                {source}
              </label>
            ))}
          </fieldset>
          {preview.preferencesRead && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={preferencesRead}
                  onChange={(event) => setPreferencesRead(event.target.checked)}
                />{" "}
                {t("privatePreferenceConsent")}
              </label>
            </p>
          )}
          {preview.preferencesWrite && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={preferencesWrite}
                  onChange={(event) =>
                    setPreferencesWrite(event.target.checked)
                  }
                />{" "}
                {t("privatePreferenceWriteConsent")}
              </label>
            </p>
          )}
          {preview.targetedSearch && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={targetedSearch}
                  onChange={(event) => setTargetedSearch(event.target.checked)}
                />{" "}
                {t("privateTargetedSearchConsent")}
              </label>
            </p>
          )}
          {preview.mediaSearch && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={mediaSearch}
                  onChange={(event) => setMediaSearch(event.target.checked)}
                />{" "}
                {t("privateMediaSearchConsent")}
              </label>
            </p>
          )}
          {preview.mediaAdd && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={mediaAdd}
                  onChange={(event) => setMediaAdd(event.target.checked)}
                />{" "}
                {t("privateMediaAddConsent")}
              </label>
            </p>
          )}
          {preview.seriesAdd && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={seriesAdd}
                  onChange={(event) => setSeriesAdd(event.target.checked)}
                />{" "}
                {t("privateSeriesAddConsent")}
              </label>
            </p>
          )}
          {preview.seriesMonitor && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={seriesMonitor}
                  onChange={(event) => setSeriesMonitor(event.target.checked)}
                />{" "}
                {t("privateSeriesMonitorConsent")}
              </label>
            </p>
          )}
          {preview.seriesPolicy && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={seriesPolicy}
                  onChange={(event) => setSeriesPolicy(event.target.checked)}
                />{" "}
                {t("privateSeriesPolicyConsent")}
              </label>
            </p>
          )}
          {preview.seasonPolicy && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={seasonPolicy}
                  onChange={(event) => setSeasonPolicy(event.target.checked)}
                />{" "}
                {t("privateSeasonPolicyConsent")}
              </label>
            </p>
          )}
          {preview.releaseGrab && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={releaseGrab}
                  onChange={(event) => setReleaseGrab(event.target.checked)}
                />{" "}
                {t("privateReleaseGrabConsent")}
              </label>
            </p>
          )}
          {preview.movieMonitor && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={movieMonitor}
                  onChange={(event) => setMovieMonitor(event.target.checked)}
                />{" "}
                {t("privateMovieMonitorConsent")}
              </label>
            </p>
          )}
          {preview.supervisionRead && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={supervisionRead}
                  onChange={(event) => setSupervisionRead(event.target.checked)}
                />{" "}
                {t("privateSupervisionConsent")}
              </label>
            </p>
          )}
          {preview.renewalAvailable && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={renew}
                  onChange={(event) => setRenew(event.target.checked)}
                />{" "}
                {t("demoConsentRenew")}
              </label>
            </p>
          )}
          <p>
            <button
              type="button"
              disabled={
                !selected.length ||
                (preview.preferencesRead && !preferencesRead) ||
                (preview.preferencesWrite && !preferencesWrite) ||
                (preview.targetedSearch && !targetedSearch) ||
                (preview.supervisionRead && !supervisionRead) ||
                (preview.mediaSearch && !mediaSearch) ||
                (preview.mediaAdd && !mediaAdd) ||
                (preview.seriesAdd && !seriesAdd) ||
                (preview.seriesMonitor && !seriesMonitor) ||
                (preview.seriesPolicy && !seriesPolicy) ||
                (preview.seasonPolicy && !seasonPolicy) ||
                (preview.movieMonitor && !movieMonitor) ||
                (preview.releaseGrab && !releaseGrab)
              }
              onClick={() => decide("approve")}
            >
              {t("demoConsentApprove")}
            </button>{" "}
            <button type="button" onClick={() => decide("deny")}>
              {t("demoConsentDeny")}
            </button>
          </p>
        </div>
      )}
    </section>
  );
}
