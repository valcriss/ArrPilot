import { useEffect, useRef, useState } from "react";
import {
  demoHealthPath,
  readDemoHealth,
  selectDemoHealthSource,
  type DemoHealthResult,
} from "@arrpilot/core";
import { Panel, StatusBadge } from "@arrpilot/ui";
import type { Copy, Locale } from "./i18n";
import { DemoDestinationPreview } from "./demo-destination-preview";

export function DemoHealthPanel({
  t,
  locale,
  calendarFixture,
}: {
  t: Copy;
  locale: Locale;
  calendarFixture: boolean;
}) {
  const [snapshot, setSnapshot] = useState<DemoHealthResult | null>(null);
  const [source, setSource] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);

  async function load(refreshToken?: string, scenario = "restore") {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setBusy(true);
    setFailed(false);
    try {
      if (refreshToken !== undefined) {
        const refresh = await fetch(demoHealthPath, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": refreshToken,
          },
          body: JSON.stringify({ scenario }),
          signal: current.signal,
        });
        if (!refresh.ok) throw new Error("unavailable");
      }
      const response = await fetch(demoHealthPath, {
        cache: "no-store",
        signal: current.signal,
      });
      if (!response.ok) throw new Error("unavailable");
      const data: unknown = await response.json();
      const next = readDemoHealth(data);
      if (!next) throw new Error("unavailable");
      if (current.signal.aborted) return;
      setSnapshot(next);
      setToken(
        typeof data === "object" &&
          data !== null &&
          "refreshToken" in data &&
          typeof data.refreshToken === "string" &&
          /^[A-Za-z0-9_-]{43}$/u.test(data.refreshToken)
          ? data.refreshToken
          : null,
      );
    } catch {
      if (!current.signal.aborted) {
        setSnapshot(null);
        setToken(null);
        setFailed(true);
      }
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, []);

  const visible =
    snapshot && selectDemoHealthSource(snapshot, source || undefined);
  const selectionMissing = Boolean(source && visible?.sources.length === 0);
  const labels = {
    unknown: t("demoHealthUnknown"),
    available: t("demoHealthAvailable"),
    unavailable: t("demoHealthUnavailable"),
  };
  const timestamp = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <Panel title={t("demoHealthTitle")} note={t("demoHealthInfo")}>
      <button
        type="button"
        className="link"
        disabled={busy}
        onClick={() => void load()}
      >
        {t("demoHealthRead")}
      </button>
      {token !== null && (
        <>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void load(token)}
          >
            {t("demoHealthRefresh")}
          </button>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void load(token, "failure")}
          >
            {t("demoHealthSimulateFailure")}
          </button>
          {calendarFixture && (
            <>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => void load(token, "calendar-shift")}
              >
                {t("demoHealthSimulateCalendarShift")}
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => void load(token, "file-appearance")}
              >
                {t("demoHealthSimulateFileAppearance")}
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => void load(token, "calendar-inbox")}
              >
                {t("demoInboxSimulate")}
              </button>
            </>
          )}
        </>
      )}
      {busy && <p role="status">{t("demoHealthLoading")}</p>}
      {failed && <p role="alert">{t("demoHealthError")}</p>}
      {snapshot !== null && (snapshot.sources.length > 0 || source !== "") && (
        <label>
          {t("demoHealthSource")}
          <select
            value={selectionMissing ? ":hidden" : source}
            disabled={busy}
            onChange={(event) => setSource(event.currentTarget.value)}
          >
            <option value="">{t("demoHealthAllSources")}</option>
            {selectionMissing && (
              <option value=":hidden" disabled>
                {t("demoHealthSourceNotVisible")}
              </option>
            )}
            {snapshot.sources.map(({ id }) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
      )}
      {!busy && selectionMissing ? (
        <p role="status">{t("demoHealthSourceNotVisible")}</p>
      ) : (
        !busy &&
        snapshot?.sources.length === 0 && (
          <p role="status">{t("demoHealthNone")}</p>
        )
      )}
      <DemoDestinationPreview t={t} snapshot={busy ? null : snapshot} />
      {visible?.sources.map(
        ({ id, state, checkedAt, itemCount, changes, diagnostic }) => (
          <div className="line" key={id} role="group" aria-label={id}>
            <div>
              <strong>{id}</strong>
              {checkedAt !== null && (
                <p>
                  <time dateTime={checkedAt}>
                    {timestamp.format(new Date(checkedAt))}
                  </time>
                </p>
              )}
              {itemCount !== null && (
                <p>
                  {itemCount === 0
                    ? t("demoHealthZero")
                    : t("demoHealthCount", { value: itemCount })}
                </p>
              )}
              {diagnostic === "indexer-degraded" && (
                <p className="notice">{t("demoHealthIndexer")}</p>
              )}
              {diagnostic === "unobserved" && (
                <p>{t("demoHealthNoDiagnostic")}</p>
              )}
              {changes.length > 0 && (
                <details>
                  <summary>{t("demoHealthChanges")}</summary>
                  <ul>
                    {changes.map(({ at, from, to }, index) => (
                      <li key={at + ":" + index}>
                        <time dateTime={at}>
                          {timestamp.format(new Date(at))}
                        </time>
                        {" · "}
                        {from === null ? t("demoHealthFirst") : labels[from]}
                        {" → "}
                        {labels[to]}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            <StatusBadge
              tone={
                state === "available" && diagnostic === "clear" ? "ok" : "warn"
              }
            >
              {labels[state]}
            </StatusBadge>
          </div>
        ),
      )}
    </Panel>
  );
}
