import { z } from "zod";
import { maxPrivateSonarrEpisodes } from "./private-sonarr-episodes.js";

const finding = z.strictObject({
  code: z.enum([
    "file-reported",
    "file-none",
    "file-unknown",
    "monitoring-on",
    "monitoring-off",
    "monitoring-unknown",
    "air-date-future",
    "air-date-passed",
    "air-date-unknown",
  ]),
  certainty: z.enum(["reported", "derived", "unknown"]),
  severity: z.enum(["information", "warning"]),
  recommendation: z.enum([
    "none",
    "check-monitoring",
    "check-arr-media",
    "wait-for-observation",
  ]),
});
export const privateSonarrEpisodeQuickDiagnostic = z.strictObject({
  evidenceState: z.enum(["observed", "partial"]),
  findings: z.tuple([finding, finding, finding]),
  basis: z.literal("exact-episode-declarations"),
  limitations: z.tuple([
    z.literal("no-effective-monitoring-or-profile-proof"),
    z.literal("no-causal-download-or-disk-proof"),
  ]),
});
type Diagnostic = z.infer<typeof privateSonarrEpisodeQuickDiagnostic>;

/** Shared pure projection serialized into the Web script. An announced UTC
 * time passing is not proof of actual broadcast. A monitoring flag is an
 * episode declaration, not proof of effective series monitoring or a cause.
 * No external observation or native mutation is performed here. */
export function projectPrivateSonarrEpisodeQuickDiagnostic(
  row: {
    monitored: boolean | null;
    hasFile: boolean | null;
    airDateUtc: string | null;
  },
  observedAtMs: number,
): Diagnostic {
  const announced = Date.parse(row.airDateUtc ?? "");
  const knownDate = Number.isFinite(announced) && Number.isFinite(observedAtMs);
  const passed = knownDate && announced <= observedAtMs;
  const file: Diagnostic["findings"][number] =
    row.hasFile === true
      ? {
          code: "file-reported",
          certainty: "reported",
          severity: "information",
          recommendation: "none",
        }
      : row.hasFile === false
        ? {
            code: "file-none",
            certainty: "reported",
            severity: passed ? "warning" : "information",
            recommendation: passed ? "check-arr-media" : "none",
          }
        : {
            code: "file-unknown",
            certainty: "unknown",
            severity: "information",
            recommendation: "wait-for-observation",
          };
  const monitoring: Diagnostic["findings"][number] =
    row.monitored === true
      ? {
          code: "monitoring-on",
          certainty: "reported",
          severity: "information",
          recommendation: "none",
        }
      : row.monitored === false
        ? {
            code: "monitoring-off",
            certainty: "reported",
            severity: "information",
            recommendation: "check-monitoring",
          }
        : {
            code: "monitoring-unknown",
            certainty: "unknown",
            severity: "information",
            recommendation: "wait-for-observation",
          };
  const date: Diagnostic["findings"][number] = knownDate
    ? {
        code: passed ? "air-date-passed" : "air-date-future",
        certainty: "derived",
        severity: "information",
        recommendation: "none",
      }
    : {
        code: "air-date-unknown",
        certainty: "unknown",
        severity: "information",
        recommendation: "wait-for-observation",
      };
  return {
    evidenceState: [file, monitoring, date].some(
      (f) => f.certainty === "unknown",
    )
      ? "partial"
      : "observed",
    findings: [file, monitoring, date],
    basis: "exact-episode-declarations",
    limitations: [
      "no-effective-monitoring-or-profile-proof",
      "no-causal-download-or-disk-proof",
    ],
  };
}

const count = z.int().min(0).max(maxPrivateSonarrEpisodes);
export const privateSonarrSeasonQuickDiagnostic = z
  .strictObject({
    seasonNumber: z.int().min(0).max(2147483647),
    total: count,
    monitored: count,
    unmonitored: count,
    monitoringUnknown: count,
    airTimeUnknown: count,
    fileUnknown: count,
    pastWithoutFile: z.strictObject({
      monitored: count,
      unmonitored: count,
      monitoringUnknown: count,
    }),
    evidenceState: z.enum(["observed", "partial"]),
  })
  .refine(
    (s) =>
      s.total > 0 &&
      s.total === s.monitored + s.unmonitored + s.monitoringUnknown &&
      s.airTimeUnknown <= s.total &&
      s.fileUnknown <= s.total &&
      s.pastWithoutFile.monitored <= s.monitored &&
      s.pastWithoutFile.unmonitored <= s.unmonitored &&
      s.pastWithoutFile.monitoringUnknown <= s.monitoringUnknown &&
      s.pastWithoutFile.monitored +
        s.pastWithoutFile.unmonitored +
        s.pastWithoutFile.monitoringUnknown +
        s.fileUnknown <=
        s.total &&
      s.pastWithoutFile.monitored +
        s.pastWithoutFile.unmonitored +
        s.pastWithoutFile.monitoringUnknown +
        s.airTimeUnknown <=
        s.total &&
      s.evidenceState ===
        (s.monitoringUnknown + s.airTimeUnknown + s.fileUnknown > 0
          ? "partial"
          : "observed"),
  );
type SeasonDiagnostic = z.infer<typeof privateSonarrSeasonQuickDiagnostic>;

/** Aggregate only exact observed episode positions, including specials.
 * Counts concern episode declarations, not unique files or season completeness.
 * The same projection runs in the Web browser without another Arr read. */
export function projectPrivateSonarrSeasonQuickDiagnostics(
  episodes: readonly {
    seasonNumber: number;
    monitored: boolean | null;
    hasFile: boolean | null;
    airDateUtc: string | null;
  }[],
  observedAtMs: number,
): SeasonDiagnostic[] {
  const seasons = new Map<number, SeasonDiagnostic>();
  for (const row of episodes) {
    const s = seasons.get(row.seasonNumber) ?? {
      seasonNumber: row.seasonNumber,
      total: 0,
      monitored: 0,
      unmonitored: 0,
      monitoringUnknown: 0,
      airTimeUnknown: 0,
      fileUnknown: 0,
      pastWithoutFile: { monitored: 0, unmonitored: 0, monitoringUnknown: 0 },
      evidenceState: "observed" as const,
    };
    const flag =
      row.monitored === true
        ? "monitored"
        : row.monitored === false
          ? "unmonitored"
          : "monitoringUnknown";
    const announced = Date.parse(row.airDateUtc ?? "");
    const knownDate =
      Number.isFinite(announced) && Number.isFinite(observedAtMs);
    s.total++;
    s[flag]++;
    if (!knownDate) s.airTimeUnknown++;
    if (row.hasFile !== true && row.hasFile !== false) s.fileUnknown++;
    if (row.hasFile === false && knownDate && announced <= observedAtMs)
      s.pastWithoutFile[flag]++;
    if (s.monitoringUnknown + s.airTimeUnknown + s.fileUnknown > 0)
      s.evidenceState = "partial";
    seasons.set(row.seasonNumber, s);
  }
  return [...seasons.values()].sort((a, b) => a.seasonNumber - b.seasonNumber);
}
