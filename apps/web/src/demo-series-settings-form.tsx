import {
  demoSeriesTypes,
  type DemoSeriesBatchItem,
  demoFutureSeasonPolicies,
  type DemoFutureSeasonPolicy,
  type DemoSonarrIntentRequest,
  readExactDemoSeasonNumbers,
  type DemoSeriesReviewField,
  type DemoSeriesType,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
  type DemoSeriesSelection,
  type DemoDestinationCatalog,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoSeriesSettings } from "./demo-series-client";
import {
  DemoSonarrIntentFields,
  DemoSonarrIntentSummary,
} from "./demo-sonarr-intent-fields";
import type { Copy, Message } from "./i18n";

const typeLabels = {
  standard: "demoSeriesSettingsStandard",
  anime: "demoSeriesSettingsAnime",
  daily: "demoSeriesSettingsDaily",
} satisfies Record<DemoSeriesType, Message>;

const missingLabels = {
  seasons: "demoSeriesReviewMissingSeasons",
  type: "demoSeriesSettingsType",
  profile: "demoDestinationSettingProfile",
  folder: "demoDestinationSettingFolder",
  future: "demoFutureScopeLabel",
  monitor: "demoSonarrIntentMonitor",
  search: "demoSonarrIntentSearch",
} satisfies Record<DemoSeriesReviewField, Message>;

export const demoSeriesReviewStateMessage = {
  consultative: "demoSeriesReviewConsultative",
  "needs-input": "demoSeriesReviewNeedsInput",
  conflict: "demoSonarrIntentConflict",
  "not-observed": "demoSeriesReviewNotObserved",
  unavailable: "demoSeriesReviewUnavailable",
} satisfies Record<
  NonNullable<DemoSeriesSettingsPreview["review"]>["state"],
  Message
>;

const futureLabels = {
  only: "demoFutureScopeOnly",
  include: "demoFutureScopeInclude",
  exclude: "demoFutureScopeExclude",
} satisfies Record<DemoFutureSeasonPolicy, Message>;
const searchLabels = {
  now: "demoSonarrIntentNow",
  later: "demoSonarrIntentLater",
  none: "demoSonarrIntentNoSearch",
} as const;

export function DemoSeriesSettingsForm({
  t,
  selection,
  onHidden,
  onQueueReview,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  onHidden: () => void;
  onQueueReview: (item: DemoSeriesBatchItem) => void;
}) {
  const [seriesType, setType] = useState<DemoSeriesType>();
  const [profileId, setProfile] = useState<number>();
  const [folderId, setFolder] = useState<number>();
  const [reviewRequested, setReviewRequested] = useState(false);
  const [rawSeasons, setRawSeasons] = useState("");
  const [future, setFuture] = useState<DemoFutureSeasonPolicy>();
  const [intent, setIntent] = useState<DemoSonarrIntentRequest>({});
  const [request, setRequest] = useState<DemoSeriesSettingsChoice>({});
  const [record, setRecord] = useState<{
    request: DemoSeriesSettingsChoice;
    value: DemoSeriesSettingsPreview;
  }>();
  const [showPreview, setShowPreview] = useState(false);
  const pending = record?.request !== request;
  const catalogue = record?.value.catalogue;
  const reviewSeasons =
    rawSeasons.trim() === "" ? [] : readExactDemoSeasonNumbers(rawSeasons);
  const choiceReady = reviewRequested
    ? reviewSeasons !== null
    : seriesType !== undefined ||
      profileId !== undefined ||
      folderId !== undefined;
  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoSeriesSettings(selection, controller.signal, request).then(
      (value) => {
        if (!controller.signal.aborted) setRecord({ request, value });
      },
      () => {
        if (!controller.signal.aborted) onHidden();
      },
    );
    return () => controller.abort();
  }, [selection, onHidden, request]);
  function setting(
    label: Message,
    options: DemoDestinationCatalog["profiles"] | undefined,
    value: number | undefined,
    change: (next: number | undefined) => void,
  ) {
    return (
      <label>
        {t(label)}{" "}
        <select
          value={value ?? ""}
          disabled={pending || !options?.length}
          onChange={(event) => {
            change(
              event.target.value === ""
                ? undefined
                : Number(event.target.value),
            );
            setShowPreview(false);
          }}
        >
          <option value="">{t("demoDestinationUnspecified")}</option>
          {options?.map(({ id, label }) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const value = record?.value;
  return (
    <form
      className="demo-source-filter"
      aria-label={t("demoSeriesSettingsForm")}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || !choiceReady) return;
        setShowPreview(true);
        setRequest({
          seriesType,
          profileId,
          folderId,
          reviewSeasons: reviewRequested
            ? (reviewSeasons ?? undefined)
            : undefined,
          ...(reviewRequested ? { future, ...intent } : {}),
        });
      }}
    >
      <p>{t("demoSeriesSettingsObserved")}</p>
      <label>
        {t("demoSeriesSettingsType")}{" "}
        <select
          value={seriesType ?? ""}
          disabled={pending}
          onChange={(event) => {
            setType(
              demoSeriesTypes.find((type) => type === event.target.value),
            );
            setShowPreview(false);
          }}
        >
          <option value="">{t("demoDestinationUnspecified")}</option>
          {demoSeriesTypes.map((type) => (
            <option value={type} key={type}>
              {t(typeLabels[type])}
            </option>
          ))}
        </select>
      </label>
      {setting(
        "demoDestinationSettingProfile",
        catalogue?.profiles,
        profileId,
        setProfile,
      )}
      {setting(
        "demoDestinationSettingFolder",
        catalogue?.folders,
        folderId,
        setFolder,
      )}
      <label>
        <input
          type="checkbox"
          checked={reviewRequested}
          disabled={pending}
          onChange={(event) => {
            setReviewRequested(event.target.checked);
            setShowPreview(false);
          }}
        />{" "}
        {t("demoSeriesReviewToggle")}
      </label>
      {reviewRequested && (
        <fieldset disabled={pending}>
          <legend>{t("demoSeriesReviewToggle")}</legend>
          <label>
            {t("demoSeriesReviewSeasonInput")}{" "}
            <input
              value={rawSeasons}
              disabled={pending}
              placeholder="1, 2"
              maxLength={200}
              aria-invalid={reviewSeasons === null}
              onChange={(event) => {
                setRawSeasons(event.target.value);
                setShowPreview(false);
              }}
            />
          </label>
          <label>
            {t("demoFutureScopeLabel")}{" "}
            <select
              value={future ?? ""}
              onChange={(event) => {
                setFuture(
                  demoFutureSeasonPolicies.find(
                    (value) => value === event.target.value,
                  ),
                );
                setShowPreview(false);
              }}
            >
              <option value="">{t("demoFutureScopeUnspecified")}</option>
              {demoFutureSeasonPolicies.map((value) => (
                <option key={value} value={value}>
                  {t(futureLabels[value])}
                </option>
              ))}
            </select>
          </label>
          <DemoSonarrIntentFields
            t={t}
            intent={intent}
            onChange={(value) => {
              setIntent(value);
              setShowPreview(false);
            }}
          />
        </fieldset>
      )}
      <button type="submit" disabled={pending || !choiceReady}>
        {t("demoSeasonScopeSubmit")}
      </button>
      {pending ? (
        <p role="status">{t("demoDestinationCatalogLoading")}</p>
      ) : showPreview && value ? (
        <div role="status">
          {value.requestedType !== null && (
            <p>
              {t("demoSeriesSettingsChosen", {
                title: t(typeLabels[value.requestedType]),
              })}
            </p>
          )}
          {value.profile === "selected" && (
            <p>
              {catalogue?.profiles.find(({ id }) => id === profileId)?.label}
            </p>
          )}
          {value.folder === "selected" && (
            <p>{catalogue?.folders.find(({ id }) => id === folderId)?.label}</p>
          )}
          {(value.profile === "not-observed" ||
            value.folder === "not-observed") && (
            <p>{t("demoSeriesSettingsUnknown")}</p>
          )}
          {value.review !== undefined && (
            <>
              <p>{t("demoSeriesReviewIdentity", selection)}</p>
              {value.review.seasons !== null && (
                <p>
                  {t("demoEpisodeMonitoringSeasonsSelected", {
                    episodes: value.review.seasons
                      .map((number) => "S" + String(number).padStart(2, "0"))
                      .join(", "),
                  })}
                </p>
              )}
              {value.review.missing.length > 0 && (
                <p>
                  {t("demoSeriesReviewMissing", {
                    title: value.review.missing
                      .map((field) => t(missingLabels[field]))
                      .join(", "),
                  })}
                </p>
              )}
              {value.review.futurePreview && (
                <p>
                  {value.review.futurePreview.state === "conflict"
                    ? t("demoFutureScopeConflict")
                    : value.review.futurePreview.state === "unavailable"
                      ? t("demoFutureScopeUnavailable")
                      : t("demoFutureScopePreview", {
                          title: t(
                            futureLabels[value.review.futurePreview.intent],
                          ),
                        })}
                </p>
              )}
              {value.review.intentPreview && (
                <>
                  {value.review.intentPreview.monitor !== null && (
                    <p>
                      {t(
                        value.review.intentPreview.monitor === "scope"
                          ? "demoSonarrIntentScope"
                          : "demoSonarrIntentUnmonitored",
                      )}
                    </p>
                  )}
                  {value.review.intentPreview.search !== null && (
                    <p>{t(searchLabels[value.review.intentPreview.search])}</p>
                  )}
                  {value.review.intentPreview.state === "needs-scope" && (
                    <DemoSonarrIntentSummary
                      t={t}
                      preview={value.review.intentPreview}
                    />
                  )}
                </>
              )}
              <p>{t(demoSeriesReviewStateMessage[value.review.state])}</p>
            </>
          )}
          <p>{t("demoSeriesSettingsNoWrite")}</p>
        </div>
      ) : null}
      {!pending &&
        showPreview &&
        value?.review !== undefined &&
        request.reviewSeasons !== undefined && (
          <button
            type="button"
            onClick={() => {
              if (request.reviewSeasons !== undefined)
                onQueueReview({
                  ...selection,
                  ...request,
                  reviewSeasons: request.reviewSeasons,
                });
            }}
          >
            {t("demoSeriesBatchQueue")}
          </button>
        )}
      {!pending && catalogue === null && (
        <p>{t("demoDestinationCatalogUnavailable")}</p>
      )}
    </form>
  );
}
