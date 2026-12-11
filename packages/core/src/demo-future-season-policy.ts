import {
  readDemoSeriesSeasons,
  type DemoSeriesSeasons,
} from "./demo-series-seasons.js";
import {
  previewDemoSeasonScope,
  readDemoSeasonScope,
  type DemoSeasonChoice,
} from "./demo-season-scope.js";

export const demoFutureSeasonPolicies = ["include", "exclude", "only"] as const;
export type DemoFutureSeasonPolicy = (typeof demoFutureSeasonPolicies)[number];
export const demoFuturePolicyStates = [
  "unverified",
  "conflict",
  "unavailable",
] as const;

export type DemoFuturePolicyPreview = {
  intent: DemoFutureSeasonPolicy;
  state: (typeof demoFuturePolicyStates)[number];
};

export type DemoSeriesScopeRequest = {
  choice?: DemoSeasonChoice | undefined;
  future?: DemoFutureSeasonPolicy | undefined;
};

export function previewDemoSeriesScope(
  snapshot: DemoSeriesSeasons,
  request: DemoSeriesScopeRequest,
) {
  const { choice, future } = request;
  const conflict = future === "only" && choice !== undefined;
  const futurePreview: DemoFuturePolicyPreview | undefined =
    future === undefined
      ? undefined
      : {
          intent: future,
          state: conflict
            ? "conflict"
            : snapshot.observation === "unavailable"
              ? "unavailable"
              : "unverified",
        };
  // The actual Sonarr write capability is not verified by fixtures; this only
  // represents the requested policy. No future season number is invented.
  return {
    ...snapshot,
    ...(choice === undefined || conflict
      ? {}
      : { preview: previewDemoSeasonScope(snapshot, choice) }),
    ...(futurePreview === undefined ? {} : { futurePreview }),
  };
}

export function readDemoSeriesScope(
  raw: unknown,
  request: DemoSeriesScopeRequest,
) {
  const snapshot = readDemoSeriesSeasons(raw);
  if (snapshot === null || typeof raw !== "object" || raw === null) return null;
  const expected = previewDemoSeriesScope(snapshot, request);
  if (expected.futurePreview === undefined) {
    if ("futurePreview" in raw) return null;
  } else {
    if (
      !("futurePreview" in raw) ||
      typeof raw.futurePreview !== "object" ||
      raw.futurePreview === null ||
      !("intent" in raw.futurePreview) ||
      !("state" in raw.futurePreview) ||
      raw.futurePreview.intent !== expected.futurePreview.intent ||
      raw.futurePreview.state !== expected.futurePreview.state
    )
      return null;
  }
  if (expected.preview === undefined) {
    if ("preview" in raw) return null;
  } else if (
    request.choice === undefined ||
    readDemoSeasonScope(raw, request.choice) === null
  )
    return null;
  return {
    snapshot,
    preview: expected.preview,
    futurePreview: expected.futurePreview,
  };
}
