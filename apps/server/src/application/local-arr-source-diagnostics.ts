import {
  demoArrDiagnosticFailureReasons,
  demoArrDiagnosticQueueStates,
  demoArrDiagnosticVersionPattern,
  demoArrSourceDiagnosticsPath,
  demoSourceIdPattern,
  isDemoBroadcastInstant,
  maxDemoSources,
  type DemoLibraryResult,
  type DemoQueueObservation,
} from "@arrpilot/core";
import { z } from "zod";
import type { ArrStatus } from "./arr-status-response.js";

export const localArrDiagnosticsPath = demoArrSourceDiagnosticsPath;
export const localArrDiagnosticSelection = z.strictObject({
  source: z.string().regex(demoSourceIdPattern).optional(),
});

const version = z.string().regex(demoArrDiagnosticVersionPattern);
const sourceIdentity = {
  id: z.string().regex(demoSourceIdPattern),
  kind: z.enum(["sonarr", "radarr"]),
};
const failureReason = z.enum(demoArrDiagnosticFailureReasons);

type FailureReason = z.infer<typeof failureReason>;
type Failure = Readonly<{
  reason: FailureReason;
  observedVersion: string | null;
}>;
type Success = Readonly<{
  observedVersion?: string;
  queue?: DemoQueueObservation;
}>;

export const localArrDiagnosticSnapshot = z.strictObject({
  checkedAt: z.string().refine(isDemoBroadcastInstant),
  sources: z
    .array(
      z.discriminatedUnion("state", [
        z.strictObject({
          ...sourceIdentity,
          state: z.literal("catalogue-observed"),
          observedVersion: version.nullable(),
          itemCount: z.number().int().nonnegative(),
          queue: z.enum(demoArrDiagnosticQueueStates),
        }),
        z.strictObject({
          ...sourceIdentity,
          state: z.literal("unavailable"),
          reason: failureReason,
          observedVersion: version.nullable(),
        }),
      ]),
    )
    .max(maxDemoSources),
});

export class LocalArrReadFailure extends Error {
  constructor(readonly diagnostic: Failure) {
    super("Isolated Arr source unavailable");
  }
}

/** Translate a verified fixture probe to an allowlisted result. A reply
 * from the expected product does not imply support for an untested version. */
export function requireLocalArrProbe(status: ArrStatus, expected: string) {
  switch (status.state) {
    case "auth-rejected":
    case "unexpected-service":
      throw new LocalArrReadFailure({
        reason: status.state,
        observedVersion: null,
      });
    case "timeout":
    case "unavailable":
      throw new LocalArrReadFailure({
        reason:
          status.state === "timeout" ? "probe-timeout" : "probe-unavailable",
        observedVersion: null,
      });
    case "reachable": {
      const observed = version.safeParse(status.version);
      if (!observed.success || observed.data !== expected)
        throw new LocalArrReadFailure({
          reason: "version-unverified",
          observedVersion: observed.success ? observed.data : null,
        });
      return observed.data;
    }
  }
}

export function localArrFailure(error: unknown): Failure {
  if (error instanceof LocalArrReadFailure) return error.diagnostic;
  return { reason: "catalogue-unavailable", observedVersion: null };
}

/** Read evidence only for sources retained in the final, authorized catalogue.
 * Do not turn a failed queue check into an empty queue, or infer a version. */
export function projectLocalArrDiagnostics(
  library: DemoLibraryResult,
  checkedAt: string,
  success: (id: string) => Success | undefined,
  failure: (id: string) => Failure | undefined,
) {
  return localArrDiagnosticSnapshot.parse({
    checkedAt,
    sources: library.sources.map((row) => {
      const { id, kind } = row;
      if (row.status === "unavailable") {
        const observed = failure(id) ?? localArrFailure(undefined);
        return { id, kind, state: "unavailable", ...observed };
      }
      const observed = success(id);
      const readVersion = version.safeParse(observed?.observedVersion);
      return {
        id,
        kind,
        state: "catalogue-observed",
        observedVersion: readVersion.success ? readVersion.data : null,
        itemCount:
          row.kind === "sonarr"
            ? row.library.series.length
            : row.library.movies.length,
        queue: observed?.queue ?? "unknown",
      };
    }),
  });
}
