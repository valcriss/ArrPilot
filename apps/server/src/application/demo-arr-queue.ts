export const demoQueuePageSize = 25;

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** One bounded, complete synthetic page. Uncertain statuses, unbound active
 * items and incomplete pages cannot establish that a transfer is absent. */
export function projectDemoArrQueue(
  kind: "sonarr" | "radarr",
  value: unknown,
): Set<string> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !(
      "page" in value &&
      "pageSize" in value &&
      "totalRecords" in value &&
      "records" in value
    ) ||
    value.page !== 1 ||
    value.pageSize !== demoQueuePageSize ||
    !Array.isArray(value.records) ||
    value.records.length > demoQueuePageSize ||
    value.totalRecords !== value.records.length
  )
    return null;
  const keys = new Set<string>();
  const entries = new Set<number>();
  for (const raw of value.records as unknown[]) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("id" in raw && "status" in raw) ||
      !positiveId(raw.id) ||
      entries.has(raw.id)
    )
      return null;
    entries.add(raw.id);
    const tracked =
      "trackedDownloadState" in raw ? raw.trackedDownloadState : undefined;
    if (
      (raw.status === "failed" && (tracked == null || tracked === "failed")) ||
      (raw.status === "completed" && tracked === "imported")
    )
      continue;
    if (!(
      (raw.status === "downloading" &&
        (tracked == null || tracked === "downloading")) ||
      (raw.status === "completed" &&
        (tracked === "importPending" || tracked === "importing"))
    ))
      return null;
    if (kind === "radarr") {
      if (!("movieId" in raw) || !positiveId(raw.movieId)) return null;
      keys.add(String(raw.movieId));
    } else {
      if (
        !("seriesId" in raw && "episodeId" in raw) ||
        !positiveId(raw.seriesId) ||
        !positiveId(raw.episodeId)
      )
        return null;
      keys.add(raw.seriesId + ":" + raw.episodeId);
    }
  }
  return keys;
}
