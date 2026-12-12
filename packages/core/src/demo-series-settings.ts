import {
  readDemoDestinationCatalog,
  type DemoDestinationCatalog,
} from "./demo-destination-settings.js";

import {
  readDemoSeriesSeasons,
  type DemoSeriesSeasons,
} from "./demo-series-seasons.js";

import {
  previewDemoSeriesScope,
  type DemoFuturePolicyPreview,
  type DemoFutureSeasonPolicy,
} from "./demo-future-season-policy.js";
import {
  matchesDemoSonarrIntent,
  previewDemoSonarrIntent,
  type DemoSonarrIntentPreview,
  type DemoSonarrIntentRequest,
} from "./demo-sonarr-intent.js";

export const demoSeriesReviewStates = [
  "consultative",
  "needs-input",
  "conflict",
  "not-observed",
  "unavailable",
] as const;
export const demoSeriesReviewFields = [
  "seasons",
  "type",
  "profile",
  "folder",
  "future",
  "monitor",
  "search",
] as const;
export type DemoSeriesReviewField = (typeof demoSeriesReviewFields)[number];
type SeriesReview = {
  observed: DemoSeriesSeasons;
  seasons: number[] | null;
  missing: DemoSeriesReviewField[];
  state: (typeof demoSeriesReviewStates)[number];
  capability: "not-verified";
  futurePreview?: DemoFuturePolicyPreview;
  intentPreview?: DemoSonarrIntentPreview;
};

export const demoSeriesSettingsPath = "/api/v1/demo/library/series-settings";
export const demoSeriesTypes = ["standard", "anime", "daily"] as const;
export type DemoSeriesType = (typeof demoSeriesTypes)[number];
export const demoSeriesSettingStates = [
  "not-requested",
  "selected",
  "not-observed",
  "unavailable",
] as const;

export type DemoSeriesSettingsChoice = DemoSonarrIntentRequest & {
  future?: DemoFutureSeasonPolicy | undefined;
  seriesType?: DemoSeriesType | undefined;
  profileId?: number | undefined;
  folderId?: number | undefined;
  reviewSeasons?: readonly number[] | undefined;
};

export function previewDemoSeriesSettings(
  source: string,
  catalogue: DemoDestinationCatalog | null,
  choice: DemoSeriesSettingsChoice,
  observed?: DemoSeriesSeasons,
) {
  const options = catalogue?.source === source ? catalogue : null;
  function decide(
    rows: DemoDestinationCatalog["profiles"] | undefined,
    id: number | undefined,
  ) {
    if (id === undefined) return "not-requested";
    if (rows === undefined) return "unavailable";
    return rows.some((row) => row.id === id) ? "selected" : "not-observed";
  }
  const profile = decide(options?.profiles, choice.profileId);
  const folder = decide(options?.folders, choice.folderId);
  const review =
    choice.reviewSeasons === undefined
      ? undefined
      : reviewSettings(
          choice,
          choice.reviewSeasons,
          observed ?? { observation: "unavailable", seasons: null },
          profile,
          folder,
          options === null,
        );
  return {
    source,
    observedType: null,
    requestedType: choice.seriesType ?? null,
    catalogue: options,
    profile,
    folder,
    ...(review === undefined ? {} : { review }),
  };
}
function reviewSettings(
  choice: DemoSeriesSettingsChoice,
  requested: readonly number[],
  observed: DemoSeriesSeasons,
  profile: (typeof demoSeriesSettingStates)[number],
  folder: (typeof demoSeriesSettingStates)[number],
  noCatalogue: boolean,
): SeriesReview {
  const exact =
    requested.length === 0
      ? undefined
      : { mode: "exact" as const, numbers: requested };
  const scope = previewDemoSeriesScope(observed, {
    choice: exact,
    future: choice.future,
  });
  const futurePreview = scope.futurePreview;
  const intentPreview = previewDemoSonarrIntent(scope, choice);
  const expandedReview =
    futurePreview !== undefined || intentPreview !== undefined;
  const conflict =
    futurePreview?.state === "conflict" || intentPreview?.state === "conflict";
  const missing: DemoSeriesReviewField[] = [];
  if (exact === undefined && choice.future !== "only") missing.push("seasons");
  if (choice.seriesType === undefined) missing.push("type");
  if (choice.profileId === undefined) missing.push("profile");
  if (choice.folderId === undefined) missing.push("folder");
  if (expandedReview) {
    if (choice.future === undefined) missing.push("future");
    if (choice.monitor === undefined) missing.push("monitor");
    if (choice.search === undefined) missing.push("search");
  }
  const unavailable = noCatalogue || observed.observation === "unavailable";
  const notObserved =
    profile === "not-observed" ||
    folder === "not-observed" ||
    (scope.preview !== undefined && scope.preview.numbers === null);
  const needsInput =
    missing.length > 0 || intentPreview?.state === "needs-scope";
  return {
    observed,
    seasons: scope.preview?.numbers ?? null,
    missing,
    state: conflict
      ? "conflict"
      : unavailable
        ? "unavailable"
        : notObserved
          ? "not-observed"
          : needsInput
            ? "needs-input"
            : "consultative",
    capability: "not-verified",
    ...(futurePreview === undefined ? {} : { futurePreview }),
    ...(intentPreview === undefined ? {} : { intentPreview }),
  };
}

function matchesFuture(
  raw: object,
  expected: DemoFuturePolicyPreview | undefined,
) {
  if (expected === undefined) return !("futurePreview" in raw);
  if (
    !("futurePreview" in raw) ||
    typeof raw.futurePreview !== "object" ||
    raw.futurePreview === null
  )
    return false;
  return (
    "intent" in raw.futurePreview &&
    raw.futurePreview.intent === expected.intent &&
    "state" in raw.futurePreview &&
    raw.futurePreview.state === expected.state
  );
}

function matchesReview(raw: unknown, review: SeriesReview) {
  function same<T>(actual: unknown, expected: readonly T[] | null) {
    return expected === null
      ? actual === null
      : Array.isArray(actual) &&
          actual.length === expected.length &&
          expected.every((value, index) => actual[index] === value);
  }
  return (
    typeof raw === "object" &&
    raw !== null &&
    "state" in raw &&
    raw.state === review.state &&
    "capability" in raw &&
    raw.capability === review.capability &&
    "seasons" in raw &&
    same(raw.seasons, review.seasons) &&
    "missing" in raw &&
    same(raw.missing, review.missing) &&
    matchesFuture(raw, review.futurePreview) &&
    matchesDemoSonarrIntent(raw, review.intentPreview)
  );
}

export type DemoSeriesSettingsPreview = ReturnType<
  typeof previewDemoSeriesSettings
>;

export function readDemoSeriesSettings(
  raw: unknown,
  source: string,
  choice: DemoSeriesSettingsChoice,
) {
  if (
    typeof raw !== "object" ||
    raw === null ||
    !("source" in raw) ||
    raw.source !== source ||
    !("catalogue" in raw) ||
    !("observedType" in raw) ||
    raw.observedType !== null ||
    !("requestedType" in raw) ||
    raw.requestedType !== (choice.seriesType ?? null) ||
    !("profile" in raw) ||
    !("folder" in raw)
  )
    return null;
  const catalogue = readDemoDestinationCatalog(raw.catalogue);
  if (raw.catalogue !== null && catalogue?.source !== source) return null;
  const review = "review" in raw ? raw.review : undefined;
  let observed: DemoSeriesSeasons | undefined;
  if (choice.reviewSeasons !== undefined) {
    if (
      typeof review !== "object" ||
      review === null ||
      !("observed" in review)
    )
      return null;
    const parsed = readDemoSeriesSeasons(review.observed);
    if (parsed === null) return null;
    observed = parsed;
  } else if ("review" in raw) return null;
  const result = previewDemoSeriesSettings(source, catalogue, choice, observed);
  if (result.review !== undefined && !matchesReview(review, result.review))
    return null;
  return raw.profile === result.profile && raw.folder === result.folder
    ? result
    : null;
}
