import { z } from "zod";
import { privateMovieReleaseDates } from "./private-movie-release-dates.js";

/** Only native declarations from an exact, twice-checked target assignment.
 * The calendar day is not an exact release instant; never infer availability. */
export const qualityTargetFacts = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("film"),
    releaseDates: privateMovieReleaseDates,
  }),
  z.strictObject({
    kind: z.literal("episode"),
    seriesMonitored: z.boolean(),
    episodeMonitored: z.boolean(),
    airDateUtc: z.iso.datetime().nullable(),
    airDate: z.iso.date().nullable(),
  }),
]);
export type QualityTargetFacts = z.infer<typeof qualityTargetFacts>;
const code = z.enum([
  "effective-monitoring-off",
  "series-monitoring-off",
  "episode-monitoring-off",
  "future-air-instant",
  "future-air-day",
  "future-theatrical-day",
  "future-digital-day",
  "future-physical-day",
  "declared-file-present",
  "declared-file-missing",
  "declared-file-shared",
  "declared-file-ambiguous",
  "declared-file-unavailable",
  "profile-unavailable",
  "upgrades-disabled",
  "quality-not-allowed",
  "quality-cutoff-configured-below",
  "quality-cutoff-effective-below",
  "format-minimum-below",
  "format-target-configured-below",
  "format-target-effective-below",
  "quality-axes-unknown",
]);
const finding = z.strictObject({
  code,
  certainty: z.enum(["reported", "derived", "unknown"]),
  severity: z.enum(["information", "warning"]),
  evidence: z.enum([
    "assignment",
    "calendar",
    "file",
    "profile",
    "quality-axis",
    "format-axis",
  ]),
  recommendation: z.enum([
    "none",
    "review-monitoring-in-arr",
    "review-calendar-in-arr",
    "review-file-in-arr",
    "review-profile-in-arr",
  ]),
  declaredDate: z.union([z.iso.datetime(), z.iso.date()]).optional(),
});
export const qualityDiagnosticSummary = z
  .strictObject({
    basis: z.literal("exact-stable-assignment-native-file-and-profile"),
    findings: z.array(finding).min(1).max(code.options.length),
    limitations: z.tuple([
      z.literal("no-search-download-or-write"),
      z.literal("no-physical-file-or-causal-proof"),
      z.literal("no-candidate-compatibility-or-upgrade-eligibility"),
    ]),
  })
  .refine(
    (v) => new Set(v.findings.map((x) => x.code)).size === v.findings.length,
  );
type Finding = z.infer<typeof finding>;
type Axis = "met" | "below" | "unknown";
type Review = {
  monitored: boolean;
  targetFacts?: QualityTargetFacts | undefined;
  file: { state: "observed" | "none" | "shared" | "ambiguous" | "unavailable" };
  axes: {
    qualityAllowed: "allowed" | "not-allowed" | "unknown";
    configuredQualityCutoff: Axis;
    effectiveQualityCutoff: Axis;
    minimumFormatScore: Axis;
    configuredFormatTarget: Axis;
    effectiveFormatTarget: Axis;
  };
};
type Selected =
  | { state: "not-requested" | "not-observed" | "detail-unavailable" }
  | { state: "observed"; profile: { upgradeAllowed: boolean } };
export function projectQualityDiagnosticRules(
  review: Review,
  selected: Selected,
  observedAt: string,
): z.infer<typeof qualityDiagnosticSummary> {
  const findings: Finding[] = [];
  const add = (
    code: Finding["code"],
    certainty: Finding["certainty"],
    severity: Finding["severity"],
    evidence: Finding["evidence"],
    recommendation: Finding["recommendation"],
    declaredDate?: string,
  ) =>
    findings.push({
      code,
      certainty,
      severity,
      evidence,
      recommendation,
      ...(declaredDate ? { declaredDate } : {}),
    });
  if (!review.monitored)
    add(
      "effective-monitoring-off",
      "derived",
      "warning",
      "assignment",
      "review-monitoring-in-arr",
    );
  const facts = review.targetFacts;
  if (facts?.kind === "episode") {
    if (!facts.seriesMonitored)
      add(
        "series-monitoring-off",
        "reported",
        "warning",
        "assignment",
        "review-monitoring-in-arr",
      );
    if (!facts.episodeMonitored)
      add(
        "episode-monitoring-off",
        "reported",
        "warning",
        "assignment",
        "review-monitoring-in-arr",
      );
    if (facts.airDateUtc !== null) {
      if (Date.parse(facts.airDateUtc) > Date.parse(observedAt))
        add(
          "future-air-instant",
          "derived",
          "information",
          "calendar",
          "review-calendar-in-arr",
          facts.airDateUtc,
        );
    } else if (
      facts.airDate !== null &&
      facts.airDate > observedAt.slice(0, 10)
    )
      add(
        "future-air-day",
        "derived",
        "information",
        "calendar",
        "review-calendar-in-arr",
        facts.airDate,
      );
  } else if (facts?.kind === "film") {
    for (const [key, c] of [
      ["theatricalOn", "future-theatrical-day"],
      ["digitalOn", "future-digital-day"],
      ["physicalOn", "future-physical-day"],
    ] as const) {
      const day = facts.releaseDates[key];
      if (day && day > observedAt.slice(0, 10))
        add(
          c,
          "derived",
          "information",
          "calendar",
          "review-calendar-in-arr",
          day,
        );
    }
  }
  switch (review.file.state) {
    case "observed":
      add("declared-file-present", "reported", "information", "file", "none");
      break;
    case "none":
      add(
        "declared-file-missing",
        "reported",
        "warning",
        "file",
        "review-file-in-arr",
      );
      break;
    case "shared":
      add(
        "declared-file-shared",
        "derived",
        "information",
        "file",
        "review-file-in-arr",
      );
      break;
    case "ambiguous":
      add(
        "declared-file-ambiguous",
        "unknown",
        "warning",
        "file",
        "review-file-in-arr",
      );
      break;
    case "unavailable":
      add(
        "declared-file-unavailable",
        "unknown",
        "warning",
        "file",
        "review-file-in-arr",
      );
      break;
  }
  if (selected.state !== "observed")
    add(
      "profile-unavailable",
      "unknown",
      "warning",
      "profile",
      "review-profile-in-arr",
    );
  else if (!selected.profile.upgradeAllowed)
    add(
      "upgrades-disabled",
      "reported",
      "information",
      "profile",
      "review-profile-in-arr",
    );
  if (review.file.state === "observed") {
    const axes = review.axes;
    if (axes.qualityAllowed === "not-allowed")
      add(
        "quality-not-allowed",
        "derived",
        "warning",
        "quality-axis",
        "review-profile-in-arr",
      );
    for (const [axis, c, e, s] of [
      [
        "configuredQualityCutoff",
        "quality-cutoff-configured-below",
        "quality-axis",
        "information",
      ],
      [
        "effectiveQualityCutoff",
        "quality-cutoff-effective-below",
        "quality-axis",
        "warning",
      ],
      ["minimumFormatScore", "format-minimum-below", "format-axis", "warning"],
      [
        "configuredFormatTarget",
        "format-target-configured-below",
        "format-axis",
        "information",
      ],
      [
        "effectiveFormatTarget",
        "format-target-effective-below",
        "format-axis",
        "warning",
      ],
    ] as const) {
      if (axes[axis] === "below")
        add(c, "derived", s, e, "review-profile-in-arr");
    }
    if (Object.values(axes).includes("unknown"))
      add(
        "quality-axes-unknown",
        "unknown",
        "information",
        "profile",
        "review-profile-in-arr",
      );
  }
  return {
    basis: "exact-stable-assignment-native-file-and-profile",
    findings,
    limitations: [
      "no-search-download-or-write",
      "no-physical-file-or-causal-proof",
      "no-candidate-compatibility-or-upgrade-eligibility",
    ],
  };
}
