import {
  demoCalendarTimeZones,
  demoDigestModes,
  demoDigestPreferencePath,
  demoInboxKinds,
  demoSourceIdPattern,
  readDemoDigestPreference,
  type DemoDigestPreference,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy, Locale } from "./i18n";

type Response = {
  csrf: string;
  sources: string[];
  preference: DemoDigestPreference | null;
  selectionUnavailable: boolean;
  simulation: { referenceAt: string; nextAt: string | null } | null;
};
type SimulationResult =
  | { status: "unavailable" | "already-simulated" }
  | { status: "simulated"; total: number };

function readSimulationResult(
  value: unknown,
  expectedAt: string,
): SimulationResult {
  if (typeof value !== "object" || value === null)
    throw new Error("Missing simulation result");
  const { status, at, total } = value as Record<string, unknown>;
  if (status === "unavailable") return { status };
  if (at === expectedAt) {
    if (status === "already-simulated") return { status };
    if (
      status === "simulated" &&
      typeof total === "number" &&
      Number.isSafeInteger(total) &&
      total >= 0
    )
      return { status, total };
  }
  throw new Error("Invalid simulation result");
}

function isoInstant(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

function readSimulation(
  input: unknown,
  preference: DemoDigestPreference | null,
): Response["simulation"] {
  if (input === null) return null;
  if (typeof input !== "object" || input === null || preference === null)
    throw new Error("Invalid simulation");
  const { referenceAt, nextAt } = input as Record<string, unknown>;
  if (
    !isoInstant(referenceAt) ||
    (nextAt !== null &&
      (!isoInstant(nextAt) ||
        nextAt <= referenceAt ||
        preference.cadence === "off"))
  )
    throw new Error("Invalid simulation date");
  return { referenceAt, nextAt };
}

function readResponse(value: unknown): Response {
  if (typeof value !== "object" || value === null)
    throw new Error("Missing preference");
  const { csrf, sources, preference, selectionUnavailable, simulation } =
    value as Record<string, unknown>;
  const parsed = readDemoDigestPreference(preference);
  if (
    typeof csrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(csrf) ||
    !Array.isArray(sources) ||
    !sources.every(
      (id: unknown): id is string =>
        typeof id === "string" && demoSourceIdPattern.test(id),
    ) ||
    typeof selectionUnavailable !== "boolean" ||
    (preference !== null &&
      (parsed === null || !sources.includes(parsed.source))) ||
    (selectionUnavailable && parsed !== null)
  )
    throw new Error("Invalid preference");
  return {
    csrf,
    sources,
    preference: parsed,
    selectionUnavailable,
    simulation: readSimulation(simulation, parsed),
  };
}

const fetchOptions = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;

export function DemoDigestPreferencePanel({
  t,
  locale,
  apply,
}: {
  t: Copy;
  locale: Locale;
  apply: (preference: DemoDigestPreference) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      className="demo-calendar-day"
      aria-labelledby="demo-digest-settings"
    >
      <h3 id="demo-digest-settings">{t("demoDigestSettings")}</h3>
      <p>{t("demoDigestSettingsNote")}</p>
      <button
        type="button"
        className="link"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(open ? "demoDigestSettingsClose" : "demoDigestSettingsOpen")}
      </button>
      {open && <PreferenceForm t={t} locale={locale} apply={apply} />}
    </section>
  );
}

function PreferenceForm({
  t,
  locale,
  apply,
}: {
  t: Copy;
  locale: Locale;
  apply: (preference: DemoDigestPreference) => void;
}) {
  const [data, setData] = useState<Response | null>(null);
  const [editable, setEditable] = useState<DemoDigestPreference>({
    source: "",
    kind: "all",
    cadence: "off",
    time: "09:00",
    zone: "Europe/Paris",
  });
  const [message, setMessage] = useState<"saved" | "error" | null>(null);
  const [outcome, setOutcome] = useState<SimulationResult | null>(null);
  const [busy, setBusy] = useState(true);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(demoDigestPreferencePath, {
          ...fetchOptions,
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Preferences unavailable");
        const result = readResponse(await response.json());
        if (!controller.signal.aborted) {
          setData(result);
          if (result.preference !== null) setEditable(result.preference);
        }
      } catch {
        if (!controller.signal.aborted) setMessage("error");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void read();
    return () => {
      controller.abort();
      active.current?.abort();
      active.current = null;
    };
  }, []);
  const parsed = readDemoDigestPreference(editable);
  async function simulate() {
    const at = data?.simulation?.nextAt;
    if (
      busy ||
      active.current !== null ||
      data?.preference == null ||
      at == null
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage(null);
    setOutcome(null);
    try {
      const response = await fetch(demoDigestPreferencePath, {
        ...fetchOptions,
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": data.csrf,
        },
        body: JSON.stringify({
          action: "simulate",
          at,
          expected: data.preference,
        }),
      });
      if (!response.ok) throw new Error("Simulation unavailable");
      const result = readSimulationResult(await response.json(), at);
      if (!controller.signal.aborted) setOutcome(result);
    } catch {
      if (!controller.signal.aborted) setOutcome({ status: "unavailable" });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  async function save() {
    if (busy || active.current !== null || data === null || parsed === null)
      return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage(null);
    setOutcome(null);
    try {
      const response = await fetch(demoDigestPreferencePath, {
        ...fetchOptions,
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": data.csrf,
        },
        body: JSON.stringify(parsed),
      });
      if (!response.ok) throw new Error("Save unavailable");
      const result = readResponse(await response.json());
      if (result.preference === null) throw new Error("Save not confirmed");
      if (!controller.signal.aborted) {
        setData(result);
        setEditable(result.preference);
        setMessage("saved");
      }
    } catch {
      if (!controller.signal.aborted) setMessage("error");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  const modes = {
    off: t("demoDigestOff"),
    daily: t("demoDigestDaily"),
    weekly: t("demoDigestWeekly"),
  };
  const labels = {
    all: t("demoMissingAny"),
    "schedule-changed": t("demoInboxSchedule"),
    "file-appeared": t("demoInboxFile"),
  };
  const projection = data?.simulation;
  const zone = data?.preference?.zone;
  const format =
    zone === undefined
      ? null
      : new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", {
          timeZone: zone,
          dateStyle: "long",
          timeStyle: "short",
        });
  return (
    <>
      {projection != null && format !== null && (
        <div role="group" aria-label={t("demoDigestProjection")}>
          <p>
            {t("demoDigestReference")}{" "}
            <time dateTime={projection.referenceAt}>
              {format.format(new Date(projection.referenceAt))}
            </time>{" "}
            ({zone})
          </p>
          <p>
            {projection.nextAt === null ? (
              t("demoDigestNoOccurrence")
            ) : (
              <>
                {t("demoDigestNextOccurrence")}{" "}
                <time dateTime={projection.nextAt}>
                  {format.format(new Date(projection.nextAt))}
                </time>{" "}
                ({zone})
              </>
            )}
          </p>
          {projection.nextAt !== null && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => void simulate()}
            >
              {t("demoDigestSimulate")}
            </button>
          )}
          {outcome !== null && (
            <p role="status">
              {outcome.status === "simulated"
                ? t("demoDigestSimulated", { total: outcome.total })
                : t(
                    outcome.status === "already-simulated"
                      ? "demoDigestAlreadySimulated"
                      : "demoDigestSimulationUnavailable",
                  )}
            </p>
          )}
        </div>
      )}
      {busy && <p role="status">{t("demoWorksLoading")}</p>}
      {message === "error" && (
        <p role="alert">{t("demoDigestSettingsError")}</p>
      )}
      {message === "saved" && (
        <p role="status">{t("demoDigestSettingsSaved")}</p>
      )}
      {data?.selectionUnavailable && (
        <p role="status">{t("demoDigestSourceLost")}</p>
      )}
      {data !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset className="demo-missing-filters" disabled={busy}>
            <legend>{t("demoDigestSavedSelection")}</legend>
            <label>
              {t("demoSource")}
              <select
                value={editable.source}
                required
                onChange={(event) =>
                  setEditable({
                    ...editable,
                    source: event.currentTarget.value,
                  })
                }
              >
                <option value="">{t("demoDigestChooseSource")}</option>
                {data.sources.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              {t("demoInboxType")}
              <select
                value={editable.kind}
                onChange={(event) => {
                  const kind = (["all", ...demoInboxKinds] as const).find(
                    (value) => value === event.currentTarget.value,
                  );
                  if (kind !== undefined) setEditable({ ...editable, kind });
                }}
              >
                {(["all", ...demoInboxKinds] as const).map((value) => (
                  <option key={value} value={value}>
                    {labels[value]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("demoDigestCadence")}
              <select
                value={editable.cadence}
                onChange={(event) => {
                  const cadence = demoDigestModes.find(
                    (value) => value === event.currentTarget.value,
                  );
                  if (cadence !== undefined)
                    setEditable({ ...editable, cadence });
                }}
              >
                {demoDigestModes.map((value) => (
                  <option key={value} value={value}>
                    {modes[value]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("demoDigestHour")}
              <input
                type="time"
                required
                value={editable.time}
                onChange={(event) =>
                  setEditable({ ...editable, time: event.currentTarget.value })
                }
              />
            </label>
            <label>
              {t("demoCalendarClockZone")}
              <select
                value={editable.zone}
                onChange={(event) => {
                  const zone = demoCalendarTimeZones.find(
                    (value) => value === event.currentTarget.value,
                  );
                  if (zone !== undefined) setEditable({ ...editable, zone });
                }}
              >
                {demoCalendarTimeZones.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="link" disabled={parsed === null}>
              {t("demoDigestSave")}
            </button>
            <button
              type="button"
              className="link"
              disabled={data.preference === null}
              onClick={() => {
                if (data.preference !== null) apply(data.preference);
              }}
            >
              {t("demoDigestUseSaved")}
            </button>
          </fieldset>
        </form>
      )}
    </>
  );
}
