export const libraryGrowthMonthsAllowed = [1, 3, 12, 24] as const;
export type LibraryGrowthMonths = (typeof libraryGrowthMonthsAllowed)[number];
export type LibraryDailySample = Readonly<{
  capturedAtMs: number;
  kind: "radarr" | "sonarr";
  titles: number;
  monitored: number;
  reported: number;
  noFile: number;
  unknownFile: number;
  metricKnown: number;
  metricUnknown: number;
  declaredTotal: string | null;
}>;
export type LibraryDailyGrowth = {
  source: string;
  scope: "current-activation-source-copies";
  observedAtMs: number;
  months: LibraryGrowthMonths;
  fromDayMs: number;
  throughDayMs: number;
  expectedDays: number;
  recordedDays: number;
  missingDays: number;
  page: number;
  total: number;
  nextPage: number | null;
  rows: Array<
    LibraryDailySample & {
      dayStartMs: number;
      metric: "declared-file-bytes" | "declared-episode-files";
    }
  >;
};
