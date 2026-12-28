import { z } from "zod";
import {
  matchesPrivateMediaEvidence,
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
} from "./private-arr-media-evidence.js";

export const privateMediaDiagnosticsInput = privateMediaEvidenceInput.pick({
  source: true,
  kind: true,
  nativeId: true,
});

export const privateMediaDiagnosisFinding = z.strictObject({
  code: z.enum([
    "file-reported",
    "file-none",
    "file-unknown",
    "series-files-reported",
    "series-files-none",
    "series-files-unknown",
    "monitoring-on",
    "monitoring-off",
    "monitoring-unknown",
    "profile-reported",
    "profile-unknown",
    "future-theatrical-date",
    "future-digital-date",
    "future-physical-date",
    "queue-unavailable",
    "queue-partial",
    "queue-empty",
    "queue-active",
    "queue-blocked",
    "queue-failure",
    "queue-paused",
    "history-unavailable",
    "history-partial",
    "history-empty",
    "history-failures",
    "history-imports",
  ]),
  certainty: z.enum(["reported", "derived", "unknown"]),
  severity: z.enum(["information", "warning", "error"]),
  evidence: z.enum(["media", "queue", "history"]),
  observedAt: z.iso.datetime().nullable(),
  count: z.int().nonnegative().optional(),
  profileId: privateMediaEvidenceInput.shape.nativeId.optional(),
  reportedDay: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .optional(),
  recommendation: z.enum([
    "none",
    "check-monitoring",
    "check-profile",
    "check-arr-media",
    "check-arr-queue",
    "check-arr-history",
    "wait-for-observation",
  ]),
});
export const privateMediaDiagnosticsOutput =
  privateMediaDiagnosticsInput.extend({
    observedAt: z.iso.datetime(),
    evidenceState: z.enum(["observed", "partial"]),
    findings: z.array(privateMediaDiagnosisFinding).min(1).max(25),
    basis: z.literal("exact-media-first-unfiltered-pages"),
    limitations: z.tuple([
      z.literal("series-not-episode-completeness"),
      z.literal("profile-id-not-profile-compatibility"),
      z.literal("no-search-download-write-or-disk-proof"),
      z.literal("no-causal-proof-or-transfer-total"),
    ]),
  });
type Finding = z.infer<typeof privateMediaDiagnosisFinding>;

export function mediaDiagnosticsQuery(
  input: z.infer<typeof privateMediaDiagnosticsInput>,
) {
  return { ...input, queuePage: 1, historyPage: 1 };
}

/** Independent current declarations. No search of releases, inference of a
 * primary cause, extrapolation or inspection of physical files. */
export function projectPrivateMediaDiagnostics(
  input: unknown,
  evidence: unknown,
  now = new Date(),
) {
  const q = privateMediaDiagnosticsInput.safeParse(input);
  const proof = privateMediaEvidenceOutput.safeParse(evidence);
  if (
    !q.success ||
    !proof.success ||
    !Number.isFinite(now.getTime()) ||
    !matchesPrivateMediaEvidence(proof.data, mediaDiagnosticsQuery(q.data))
  )
    return null;
  const { media, queue, history } = proof.data;
  if (
    (media.kind === "radarr" && media.episodeFileCount !== null) ||
    (media.kind === "sonarr" &&
      (media.diagnosticFacts?.releaseDates !== undefined ||
        media.fileState !==
          (media.episodeFileCount === null
            ? "unknown"
            : media.episodeFileCount > 0
              ? "reported"
              : "none"))) ||
    (queue.state === "observed" &&
      (queue.rows.length > queue.totalRecords ||
        (queue.totalRecords <= 25 &&
          queue.rows.length !== queue.totalRecords))) ||
    (history.state === "observed" &&
      (history.rows.length > history.totalRecords ||
        (history.totalRecords <= 25 &&
          history.rows.length !== history.totalRecords)))
  )
    return null;
  const current = (v: string) => {
    const age = now.getTime() - Date.parse(v);
    return Number.isFinite(age) && age >= 0 && age <= 60000;
  };
  if (
    !current(media.observedAt) ||
    (queue.state === "observed" && !current(queue.observedAt)) ||
    (history.state === "observed" && !current(history.observedAt))
  )
    return null;
  const findings: Finding[] = [];
  const add = (
    code: Finding["code"],
    certainty: Finding["certainty"],
    severity: Finding["severity"],
    evidence: Finding["evidence"],
    observedAt: string | null,
    recommendation: Finding["recommendation"],
    extras: Pick<Finding, "count" | "profileId" | "reportedDay"> = {},
  ) =>
    findings.push({
      code,
      certainty,
      severity,
      evidence,
      observedAt,
      recommendation,
      ...extras,
    });
  let complete = true;
  const file =
    media.kind === "radarr"
      ? ({
          reported: "file-reported",
          none: "file-none",
          unknown: "file-unknown",
        } as const)
      : ({
          reported: "series-files-reported",
          none: "series-files-none",
          unknown: "series-files-unknown",
        } as const);
  if (media.fileState === "unknown") complete = false;
  add(
    file[media.fileState],
    media.fileState === "unknown" ? "unknown" : "reported",
    media.fileState === "none" ? "warning" : "information",
    "media",
    media.observedAt,
    media.fileState === "reported" ? "none" : "check-arr-media",
    media.episodeFileCount !== null ? { count: media.episodeFileCount } : {},
  );
  const m = media.diagnosticFacts;
  if (m?.monitored === undefined || m.monitored === null) complete = false;
  add(
    m?.monitored === true
      ? "monitoring-on"
      : m?.monitored === false
        ? "monitoring-off"
        : "monitoring-unknown",
    m?.monitored == null ? "unknown" : "reported",
    m?.monitored === false ? "warning" : "information",
    "media",
    media.observedAt,
    m?.monitored === true ? "none" : "check-monitoring",
  );
  if (m?.qualityProfileId == null) complete = false;
  add(
    m?.qualityProfileId == null ? "profile-unknown" : "profile-reported",
    m?.qualityProfileId == null ? "unknown" : "reported",
    "information",
    "media",
    media.observedAt,
    "check-profile",
    m?.qualityProfileId == null ? {} : { profileId: m.qualityProfileId },
  );
  if (media.kind === "radarr") {
    for (const [key, code] of [
      ["theatricalOn", "future-theatrical-date"],
      ["digitalOn", "future-digital-date"],
      ["physicalOn", "future-physical-date"],
    ] as const) {
      const day = m?.releaseDates?.[key];
      if (day && day > now.toISOString().slice(0, 10))
        add(code, "derived", "information", "media", media.observedAt, "none", {
          reportedDay: day,
        });
    }
  }
  if (queue.state !== "observed") {
    complete = false;
    add(
      "queue-unavailable",
      "unknown",
      "warning",
      "queue",
      null,
      "wait-for-observation",
    );
  } else {
    if (queue.rows.length !== queue.totalRecords) {
      complete = false;
      add(
        "queue-partial",
        "unknown",
        "information",
        "queue",
        queue.observedAt,
        "check-arr-queue",
      );
    }
    if (queue.totalRecords === 0)
      add(
        "queue-empty",
        "reported",
        "information",
        "queue",
        queue.observedAt,
        "none",
      );
    const groups = [
      [
        "queue-active",
        ["queued", "delayed", "downloading", "import-pending", "importing"],
        "information",
      ],
      [
        "queue-blocked",
        ["import-blocked", "client-unavailable", "warning"],
        "warning",
      ],
      ["queue-failure", ["failure", "failure-pending"], "error"],
      ["queue-paused", ["paused"], "information"],
    ] as const;
    for (const [code, states, severity] of groups) {
      const count = queue.rows.filter((r) =>
        (states as readonly string[]).includes(r.state),
      ).length;
      if (count)
        add(
          code,
          "reported",
          severity,
          "queue",
          queue.observedAt,
          "check-arr-queue",
          { count },
        );
    }
  }
  if (history.state !== "observed") {
    complete = false;
    add(
      "history-unavailable",
      "unknown",
      "information",
      "history",
      null,
      "wait-for-observation",
    );
  } else {
    if (history.rows.length !== history.totalRecords) {
      complete = false;
      add(
        "history-partial",
        "unknown",
        "information",
        "history",
        history.observedAt,
        "check-arr-history",
      );
    }
    if (history.totalRecords === 0)
      add(
        "history-empty",
        "reported",
        "information",
        "history",
        history.observedAt,
        "none",
      );
    const failures = history.rows.filter(
        (r) => r.event === "failure-recorded",
      ).length,
      imports = history.rows.filter(
        (r) => r.event === "import-recorded",
      ).length;
    if (failures)
      add(
        "history-failures",
        "reported",
        "warning",
        "history",
        history.observedAt,
        "check-arr-history",
        { count: failures },
      );
    if (imports)
      add(
        "history-imports",
        "reported",
        "information",
        "history",
        history.observedAt,
        "check-arr-history",
        { count: imports },
      );
  }
  const out = privateMediaDiagnosticsOutput.safeParse({
    ...q.data,
    observedAt: now.toISOString(),
    evidenceState: complete ? "observed" : "partial",
    findings,
    basis: "exact-media-first-unfiltered-pages",
    limitations: [
      "series-not-episode-completeness",
      "profile-id-not-profile-compatibility",
      "no-search-download-write-or-disk-proof",
      "no-causal-proof-or-transfer-total",
    ],
  });
  return out.success ? out.data : null;
}
