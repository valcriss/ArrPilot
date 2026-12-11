import {
  maxDemoSeasonChoice,
  readExactDemoSeasonNumbers,
  type DemoSeasonChoice,
  type DemoSeasonScope,
  type DemoSeriesSelection,
  type DemoSeriesSeasons,
} from "@arrpilot/core";
import { useState, useEffect } from "react";
import { fetchDemoSeasonScope } from "./demo-series-client";
import type { Copy } from "./i18n";

export function DemoSeasonScopeForm({
  t,
  selection,
  onSnapshot,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  onSnapshot: (snapshot: DemoSeriesSeasons | "hidden") => void;
}) {
  const [mode, setMode] = useState<DemoSeasonChoice["mode"] | "">("");
  const [countText, setCountText] = useState("");
  const [numbersText, setNumbersText] = useState("");
  const [specials, setSpecials] = useState(false);
  const [submitted, setSubmitted] = useState<DemoSeasonChoice>();
  const [preview, setPreview] = useState<DemoSeasonScope>();

  const count = /^[1-9][0-9]?$/.test(countText) ? Number(countText) : 0;
  const numbers = readExactDemoSeasonNumbers(numbersText);
  let choice: DemoSeasonChoice | undefined;
  if (mode === "all") choice = { mode, includeSpecials: specials };
  if (mode === "latest" && count > 0 && count <= maxDemoSeasonChoice)
    choice = { mode, count, includeSpecials: specials };
  if (mode === "exact" && numbers !== null) choice = { mode, numbers };

  useEffect(() => {
    if (submitted === undefined) return;
    const controller = new AbortController();
    void fetchDemoSeasonScope(selection, submitted, controller.signal).then(
      ({ snapshot, preview }) => {
        if (controller.signal.aborted) return;
        onSnapshot(snapshot);
        setPreview(preview);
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
  const label =
    typeof preview?.numbers === "object" && preview.numbers !== null
      ? preview.numbers.map((n) => "S" + String(n).padStart(2, "0")).join(", ")
      : null;
  return (
    <form
      className="demo-source-filter"
      aria-label={t("demoSeasonScopeHeading")}
      onSubmit={(event) => {
        event.preventDefault();
        if (choice === undefined) return;
        setPreview(undefined);
        setSubmitted(choice);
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
          <option value="all">{t("demoSeasonScopeAll")}</option>
          <option value="latest">{t("demoSeasonScopeLatest")}</option>
          <option value="exact">{t("demoSeasonScopeExact")}</option>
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
      <button
        type="submit"
        disabled={
          choice === undefined ||
          (submitted !== undefined && preview === undefined)
        }
      >
        {t("demoSeasonScopeSubmit")}
      </button>
      {submitted !== undefined && (
        <p role="status">
          {preview === undefined
            ? t("sonarrFixtureLoading")
            : label !== null
              ? t("demoSeasonScopeResolved", { episodes: label })
              : t(
                  preview.state === "unknown-season"
                    ? "demoSeasonScopeUnknown"
                    : preview.state === "not-enough-seasons"
                      ? "demoSeasonScopeTooFew"
                      : preview.state === "unavailable"
                        ? "demoSeriesSeasonsUnavailable"
                        : "demoSeasonScopeNoMatch",
                )}
        </p>
      )}
    </form>
  );
}
