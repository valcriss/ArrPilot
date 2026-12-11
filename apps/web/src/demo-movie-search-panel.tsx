import {
  demoFilmMinimums,
  demoHealthPath,
  demoMovieIntents,
  demoMovieRegistrationPath,
  readDemoMovieRegistration,
  type DemoMovieRegistration,
  type DemoMovieSettingsFacts,
  type DemoMoviePreparationField,
  summarizeDemoMoviePreparation,
  demoMovieSearchTitleLimit,
  describeDemoMovieIntent,
  type DemoMovieIntent,
  searchDemoMovies,
  type DemoMovieMatch,
  readDemoHealth,
  type DemoHealthResult,
} from "@arrpilot/core";
import { Button, Panel } from "@arrpilot/ui";
import { useEffect, useId, useState } from "react";
import { DemoMovieTagPreview } from "./demo-movie-tag-preview";
import { DemoDestinationPreview } from "./demo-destination-preview";
import type { Copy, Message } from "./i18n";

export function DemoMovieSearchPanel({ t }: { t: Copy }) {
  const group = useId();
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [matches, setMatches] = useState<readonly DemoMovieMatch[] | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState<string>();
  const selected = matches?.find(({ id }) => id === selectedId);
  function invalidate() {
    setMatches(null);
    setSelectedId(undefined);
  }
  return (
    <Panel title={t("demoMovieSearchTitle")} note={t("demoMovieSearchNote")}>
      <form
        className="selection-controls"
        onSubmit={(event) => {
          event.preventDefault();
          setSelectedId(undefined);
          setMatches(
            searchDemoMovies(title, year === "" ? undefined : Number(year)),
          );
        }}
      >
        <label>
          {t("demoMovieSearchQuery")}
          <input
            type="search"
            autoComplete="off"
            maxLength={demoMovieSearchTitleLimit}
            required
            value={title}
            onChange={(event) => {
              setTitle(event.currentTarget.value);
              invalidate();
            }}
          />
        </label>
        <label>
          {t("demoMovieSearchYear")}
          <input
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            value={year}
            onChange={(event) => {
              setYear(event.currentTarget.value);
              invalidate();
            }}
          />
        </label>
        <Button type="submit" disabled={!title.trim()}>
          {t("demoMovieSearchSubmit")}
        </Button>
      </form>
      <div className="selection">
        {matches?.length === 0 && (
          <p role="status">{t("demoMovieSearchEmpty")}</p>
        )}
        {matches && matches.length > 0 && (
          <fieldset>
            <legend>{t("demoMovieSearchChoose")}</legend>
            {matches.map(({ id, title, year }) => (
              <label className="line" key={id}>
                <input
                  type="radio"
                  name={group}
                  checked={selectedId === id}
                  onChange={() => setSelectedId(id)}
                />
                <span>
                  {title} ({year})
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      {selected && (
        <DemoMoviePreparation key={selected.id} selection={selected} t={t} />
      )}
    </Panel>
  );
}

const intentLabels = {
  "monitor-and-search": "demoFilmMonitorAndSearch",
  "manual-later": "demoFilmManualLater",
  "monitor-only": "demoFilmMonitorOnly",
  unmonitored: "demoFilmUnmonitored",
} as const satisfies Record<DemoMovieIntent, Message>;

const minimumLabels = {
  theatrical: "demoFilmMinimumTheatrical",
  released: "demoFilmMinimumReleased",
} as const satisfies Record<(typeof demoFilmMinimums)[number], Message>;

function DemoMoviePreparation({
  selection,
  t,
}: {
  selection: DemoMovieMatch;
  t: Copy;
}) {
  const [health, setHealth] = useState<DemoHealthResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<DemoMovieIntent>();
  const intent = describeDemoMovieIntent(mode);
  const explanationId = useId();
  const minimumHelpId = useId();
  const [minimum, setMinimum] = useState<(typeof demoFilmMinimums)[number]>();
  useEffect(() => {
    const current = new AbortController();
    async function read() {
      try {
        const response = await fetch(demoHealthPath, {
          cache: "no-store",
          signal: current.signal,
        });
        if (!response.ok) throw new Error("unavailable");
        const snapshot = readDemoHealth(await response.json());
        if (!snapshot) throw new Error("unavailable");
        if (!current.signal.aborted) setHealth(snapshot);
      } catch {
        if (!current.signal.aborted) setFailed(true);
      }
    }
    void read();
    return () => current.abort();
  }, []);
  const title = selection.title + " (" + selection.year + ")";
  return (
    <div className="demo-film-preparation">
      <p role="status">{t("demoMovieSearchSelected", { title })}</p>
      <label className="demo-film-intent">
        {t("demoFilmIntent")}
        <select
          value={mode ?? ""}
          aria-describedby={explanationId}
          onChange={({ currentTarget: { value } }) =>
            setMode(demoMovieIntents.find((candidate) => candidate === value))
          }
        >
          <option value="">{t("demoFilmIntentUnset")}</option>
          {demoMovieIntents.map((intent) => (
            <option key={intent} value={intent}>
              {t(intentLabels[intent])}
            </option>
          ))}
        </select>
      </label>
      <p id={explanationId}>
        {t("demoFilmIntentPreview")}
        {intent?.monitored && !intent.initialSearch
          ? " " + t("demoFilmFutureSearch")
          : ""}
      </p>
      <label className="demo-film-intent">
        {t("demoFilmMinimum")}
        <select
          value={minimum ?? ""}
          aria-describedby={minimumHelpId}
          onChange={({ currentTarget: { value } }) =>
            setMinimum(
              demoFilmMinimums.find((candidate) => candidate === value),
            )
          }
        >
          <option value="">{t("demoFilmIntentUnset")}</option>
          {demoFilmMinimums.map((option) => (
            <option key={option} value={option}>
              {t(minimumLabels[option])}
            </option>
          ))}
        </select>
      </label>
      <p id={minimumHelpId}>{t("demoFilmMinimumHelp")}</p>
      {failed ? (
        <p role="alert">{t("demoMovieSearchSourcesUnavailable")}</p>
      ) : health === null ? (
        <p>{t("demoHealthLoading")}</p>
      ) : (
        <DemoDestinationPreview
          fixedKind="radarr"
          snapshot={health}
          t={t}
          renderSourceDetail={(source, settings) => (
            <>
              <MovieRegistration
                key={source}
                source={source}
                movieId={selection.id}
                settings={settings}
                hasIntent={intent !== null}
                hasMinimum={minimum !== undefined}
                t={t}
              />
              <DemoMovieTagPreview
                key={source + ":tags"}
                source={source}
                t={t}
              />
            </>
          )}
        />
      )}
    </div>
  );
}

const missingChoiceLabels = {
  profile: "demoFilmSummaryProfile",
  folder: "demoFilmSummaryFolder",
  intent: "demoFilmIntent",
  minimumAvailability: "demoFilmMinimum",
} as const satisfies Record<DemoMoviePreparationField, Message>;

function MovieRegistration({
  movieId,
  source,
  settings,
  hasIntent,
  hasMinimum,
  t,
}: {
  movieId: DemoMovieMatch["id"];
  source: string;
  settings: DemoMovieSettingsFacts;
  hasIntent: boolean;
  hasMinimum: boolean;
  t: Copy;
}) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<DemoMovieRegistration | null>(null);
  useEffect(() => {
    const current = new AbortController();
    const query = new URLSearchParams({ movieId, source });
    void fetch(demoMovieRegistrationPath + "?" + query, {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: current.signal,
    })
      .then(async (response) =>
        response.ok ? readDemoMovieRegistration(await response.json()) : null,
      )
      .catch(() => null)
      .then((value) => {
        if (!current.signal.aborted)
          setResult(value ?? { state: "unverified" });
      });
    return () => current.abort();
  }, [movieId, source, revision]);
  const label =
    result === null
      ? "demoFilmRegistrationLoading"
      : result.state === "registered"
        ? result.hasFile
          ? "demoFilmRegisteredWithFile"
          : "demoFilmRegisteredNoFile"
        : result.state === "not-registered"
          ? "demoFilmNotRegistered"
          : "demoFilmRegistrationUnknown";
  const summary =
    result === null
      ? null
      : summarizeDemoMoviePreparation({
          registration: result,
          settings,
          intent: hasIntent,
          minimumAvailability: hasMinimum,
        });
  const summaryLabels = {
    "already-registered": "demoFilmSummaryAlready",
    "registration-unverified": "demoFilmSummaryUnverified",
    "settings-unavailable": "demoFilmSummaryUnavailable",
    "tag-choice-unresolved": "demoFilmTagsUnresolved",
    "missing-choices": "demoFilmSummaryMissing",
    "consultative-only": "demoFilmSummaryConsultative",
  } satisfies Record<NonNullable<typeof summary>["state"], Message>;
  return (
    <div>
      <p role="status">{t(label)}</p>
      {summary && (
        <section aria-label={t("demoFilmSummaryLabel")}>
          <p role="status">{t(summaryLabels[summary.state])}</p>
          {summary.state === "missing-choices" && (
            <ul>
              {summary.missing.map((field) => (
                <li key={field}>{t(missingChoiceLabels[field])}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      <Button
        type="button"
        disabled={result === null}
        onClick={() => {
          setResult(null);
          setRevision((value) => value + 1);
        }}
      >
        {t("demoFilmRegistrationReload")}
      </Button>
    </div>
  );
}
