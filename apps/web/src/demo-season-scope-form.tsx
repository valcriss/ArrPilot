import {
  maxDemoSeasonChoice,
  demoFutureSeasonPolicies,
  type DemoFutureSeasonPolicy,
  type DemoSeriesScopeRequest,
  type DemoSonarrIntentRequest,
  readExactDemoSeasonNumbers,
  type DemoSeasonChoice,
  type DemoSeriesSelection,
  type DemoSeriesSeasons,
} from "@arrpilot/core";
import { useState, useEffect } from "react";
import { fetchDemoSeasonScope } from "./demo-series-client";
import {
  DemoSonarrIntentFields,
  DemoSonarrIntentSummary,
} from "./demo-sonarr-intent-fields";
import type { Copy } from "./i18n";

export function DemoSeasonScopeForm({
  t,
  selection,
  onSnapshot,
  canChooseObserved,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  onSnapshot: (snapshot: DemoSeriesSeasons | "hidden") => void;
  canChooseObserved: boolean;
}) {
  const [mode, setMode] = useState<DemoSeasonChoice["mode"] | "">("");
  const [countText, setCountText] = useState("");
  const [numbersText, setNumbersText] = useState("");
  const [specials, setSpecials] = useState(false);
  const [future, setFuture] = useState<DemoFutureSeasonPolicy>();
  const [intent, setIntent] = useState<DemoSonarrIntentRequest>({});
  const [submitted, setSubmitted] = useState<
    DemoSeriesScopeRequest & DemoSonarrIntentRequest
  >();
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof fetchDemoSeasonScope>>>();

  const count = /^[1-9][0-9]?$/.test(countText) ? Number(countText) : 0;
  const numbers = readExactDemoSeasonNumbers(numbersText);
  let choice: DemoSeasonChoice | undefined;
  if (mode === "all") choice = { mode, includeSpecials: specials };
  if (mode === "latest" && count > 0 && count <= maxDemoSeasonChoice)
    choice = { mode, count, includeSpecials: specials };
  if (mode === "exact" && numbers !== null) choice = { mode, numbers };

  const ready =
    (mode === "" || (canChooseObserved && choice !== undefined)) &&
    (choice !== undefined ||
      future !== undefined ||
      intent.monitor !== undefined ||
      intent.search !== undefined);
  useEffect(() => {
    if (submitted === undefined) return;
    const controller = new AbortController();
    void fetchDemoSeasonScope(selection, submitted, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        onSnapshot(result.snapshot);
        setPreview(result);
      },
      () => {
        if (!controller.signal.aborted) onSnapshot("hidden");
      },
    );
    return () => controller.abort();
  }, [selection, submitted, onSnapshot]);

  function clearPreview() {
    setSubmitted(undefined);
    setPreview(undefined);
  }
  const selected = preview?.preview;
  const futureResult = preview?.futurePreview;
  const label = selected?.numbers
    ? selected.numbers.map((n) => "S" + String(n).padStart(2, "0")).join(", ")
    : null;
  return (
    <form
      className="demo-source-filter"
      aria-label={t("demoSeasonScopeHeading")}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setPreview(undefined);
        setSubmitted({ choice, future, ...intent });
      }}
    >
      <label>
        {t("demoSeasonScopeMode")}{" "}
        <select
          value={mode}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value !== "" &&
              value !== "all" &&
              value !== "latest" &&
              value !== "exact"
            )
              return;
            setMode(value);
            setSpecials(false);
            clearPreview();
          }}
        >
          <option value="">{t("demoSeasonScopePlaceholder")}</option>
          <option value="all" disabled={!canChooseObserved}>
            {t("demoSeasonScopeAll")}
          </option>
          <option value="latest" disabled={!canChooseObserved}>
            {t("demoSeasonScopeLatest")}
          </option>
          <option value="exact" disabled={!canChooseObserved}>
            {t("demoSeasonScopeExact")}
          </option>
        </select>
      </label>
      {mode === "latest" && (
        <label>
          {t("demoSeasonScopeCount")}{" "}
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            value={countText}
            onChange={(event) => {
              setCountText(event.target.value);
              clearPreview();
            }}
          />
        </label>
      )}
      {mode === "exact" && (
        <label>
          {t("demoSeasonScopeNumbers")}{" "}
          <input
            type="text"
            maxLength={200}
            value={numbersText}
            onChange={(event) => {
              setNumbersText(event.target.value);
              clearPreview();
            }}
          />
        </label>
      )}
      {(mode === "all" || mode === "latest") && (
        <label>
          <input
            type="checkbox"
            checked={specials}
            onChange={(event) => {
              setSpecials(event.target.checked);
              clearPreview();
            }}
          />{" "}
          {t("demoSeasonScopeSpecials")}
        </label>
      )}
      <label>
        {t("demoFutureScopeLabel")}{" "}
        <select
          value={future ?? ""}
          onChange={(event) => {
            setFuture(
              demoFutureSeasonPolicies.find(
                (candidate) => candidate === event.target.value,
              ),
            );
            clearPreview();
          }}
        >
          <option value="">{t("demoFutureScopeUnspecified")}</option>
          <option value="include">{t("demoFutureScopeInclude")}</option>
          <option value="exclude">{t("demoFutureScopeExclude")}</option>
          <option value="only">{t("demoFutureScopeOnly")}</option>
        </select>
      </label>
      <DemoSonarrIntentFields
        t={t}
        intent={intent}
        onChange={(value) => {
          setIntent(value);
          clearPreview();
        }}
      />
      <button
        type="submit"
        disabled={!ready || (submitted !== undefined && preview === undefined)}
      >
        {t("demoSeasonScopeSubmit")}
      </button>
      {submitted !== undefined && (
        <div role="status">
          {preview === undefined && t("sonarrFixtureLoading")}
          {selected !== undefined && (
            <p>
              {label !== null
                ? t("demoSeasonScopeResolved", { episodes: label })
                : t(
                    selected.state === "unknown-season"
                      ? "demoSeasonScopeUnknown"
                      : selected.state === "not-enough-seasons"
                        ? "demoSeasonScopeTooFew"
                        : selected.state === "unavailable"
                          ? "demoSeriesSeasonsUnavailable"
                          : "demoSeasonScopeNoMatch",
                  )}
            </p>
          )}
          {preview?.intentPreview && (
            <DemoSonarrIntentSummary t={t} preview={preview.intentPreview} />
          )}
          {futureResult !== undefined && (
            <p>
              {futureResult.state === "conflict"
                ? t("demoFutureScopeConflict")
                : futureResult.state === "unavailable"
                  ? t("demoFutureScopeUnavailable")
                  : t("demoFutureScopePreview", {
                      title: t(
                        futureResult.intent === "only"
                          ? "demoFutureScopeOnly"
                          : futureResult.intent === "include"
                            ? "demoFutureScopeInclude"
                            : "demoFutureScopeExclude",
                      ),
                    })}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
