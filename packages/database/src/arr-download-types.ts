export const queueCountKeys = [
  "waiting",
  "downloading",
  "paused",
  "importing",
  "blocked",
  "failed",
  "other",
] as const;
export const historyCountKeys = [
  "grabs",
  "imports",
  "failures",
  "other",
] as const;
type QueueCounts = Record<(typeof queueCountKeys)[number], number>;
type HistoryCounts = Record<(typeof historyCountKeys)[number], number>;
type Page = { total: number; rows: number };
export type DownloadStagnationSummary = Readonly<{
  thresholdMinutes: number;
  eligible: number;
  possible: number;
}>;
export type DownloadStagnationInput = Readonly<{
  thresholdMinutes: number;
  candidates: readonly { key: string; size: number; remaining: number }[];
}>;
export type DownloadQueueSnapshot = Readonly<
  Page &
    QueueCounts & {
      sizeKnown: number;
      sizeBytes: number | null;
      remainingKnown: number;
      remainingBytes: number | null;
      stagnation?: DownloadStagnationSummary | undefined;
    }
>;
export type DownloadHistorySnapshot = Readonly<
  Page & HistoryCounts & { dated: number }
>;
export type DownloadObservationSample = Readonly<{
  observedAtMs: number;
  queue: DownloadQueueSnapshot | null;
  history: DownloadHistorySnapshot | null;
}>;
export type StoredDownloadSample = DownloadObservationSample & {
  state: "observed" | "unavailable" | "maintenance";
};
export type DownloadObservationReport = {
  source: string;
  observedAtMs: number;
  days: 1 | 7;
  intervalMs: 60000;
  fromMs: number;
  toMs: number;
  expectedSlots: number;
  recordedSlots: number;
  maintenanceSlots: number;
  missingSlots: number;
  queue: {
    complete: number;
    partial: number;
    unavailable: number;
    peakReportedTotal: number | null;
    peakDownloadingInPage: number | null;
  };
  history: { complete: number; partial: number; unavailable: number };
  latest: StoredDownloadSample | null;
  latestStale: boolean;
  recent: StoredDownloadSample[];
  basis: "sampled-page-counts-not-transfer-totals";
};

/** Private collector input, never a public projection. Exact per-activation
 * HMACs only; missing identities remain explicit coverage gaps. */
export type DownloadTransferTracking = Readonly<{
  scope: string;
  rows: readonly Readonly<{
    key: string;
    state: "blocked" | "failed" | "downloading" | "clear" | "unknown";
    stagnationKey?: string;
  }>[];
}>;
