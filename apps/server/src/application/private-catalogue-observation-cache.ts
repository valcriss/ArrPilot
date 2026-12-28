import { createHmac, randomBytes } from "node:crypto";
import type { z } from "zod";
import type { privateQualityProfileOutput } from "./private-arr-quality-profile.js";
import type { privateSonarrCalendarOutput } from "./local-mcp-private-sonarr-calendar.js";
import type { privateSingleCataloguePageOutput } from "./local-mcp-private-catalogue-page.js";
import { createBoundedJsonObservationCache } from "./bounded-json-observation-cache.js";

type Page = z.infer<typeof privateSingleCataloguePageOutput> | null;
type Quality = z.infer<typeof privateQualityProfileOutput> | null;
type Calendar = z.infer<typeof privateSonarrCalendarOutput> | null;
const key = randomBytes(32);
// Conservative per-process invalidation, across every source and actor. The
// catalogue is an observational read; never persist a provider token or raw Arr
// catalogue. A local mutation in progress prevents any snapshot reuse.
const cache = createBoundedJsonObservationCache<Page>({
  maxEntries: 128,
  maxBytes: 2 * 1024 * 1024,
  maxEntryBytes: 32 * 1024,
  maxPending: 16,
  ttlMs: 60_000,
});
// Exact projected results only. Separate fixed category budgets and TTLs,
// shared invalidation generation and the existing global source-read limit.
const qualityCache = createBoundedJsonObservationCache<Quality>({
  maxEntries: 64,
  maxBytes: 1024 * 1024,
  maxEntryBytes: 64 * 1024,
  maxPending: 8,
  ttlMs: 300_000,
});
const calendarCache = createBoundedJsonObservationCache<Calendar>({
  maxEntries: 128,
  maxBytes: 1024 * 1024,
  maxEntryBytes: 32 * 1024,
  maxPending: 8,
  ttlMs: 300_000,
});
let mutations = 0;
export function invalidatePrivateCatalogueObservations() {
  cache.invalidate();
  qualityCache.invalidate();
  calendarCache.invalidate();
}
export function beginPrivateCatalogueMutation() {
  mutations++;
  invalidatePrivateCatalogueObservations();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    mutations--;
    invalidatePrivateCatalogueObservations();
  };
}
export function privateCatalogueObservationEpoch() {
  return cache.epoch();
}
export function privateCatalogueObservationAvailable() {
  return mutations === 0;
}
export async function readPrivateCatalogueObservation(
  scope: readonly unknown[],
  load: () => Promise<Page>,
) {
  if (mutations !== 0) return null;
  const digest = createHmac("sha256", key)
    .update(JSON.stringify(["catalogue", scope]))
    .digest("hex");
  return cache.read(
    digest,
    load,
    (page) => page?.state === "observed" && page.kind === "radarr",
  );
}

export async function readPrivateQualityObservation(
  scope: readonly unknown[],
  load: () => Promise<Quality>,
) {
  if (mutations !== 0) return null;
  const digest = createHmac("sha256", key)
    .update(JSON.stringify(["quality-metadata", scope]))
    .digest("hex");
  return qualityCache.read(
    digest,
    load,
    (value) =>
      value?.state === "observed" &&
      value.compliance === "not-evaluated" &&
      value.assessment === undefined &&
      value.diagnosis === undefined &&
      (value.selected.state === "not-requested" ||
        value.selected.state === "observed"),
  );
}
export async function readPrivateCalendarObservation(
  scope: readonly unknown[],
  load: () => Promise<Calendar>,
) {
  if (mutations !== 0) return null;
  const digest = createHmac("sha256", key)
    .update(JSON.stringify(["sonarr-calendar", scope]))
    .digest("hex");
  return calendarCache.read(
    digest,
    load,
    (value) => value?.state === "observed",
  );
}

/** All verified native write dispatches pass through this boundary, including
 * alternate injected transports. An ambiguous failure invalidates just as an
 * acknowledged write does. No extra native operation is issued. */
export async function withPrivateCatalogueMutation<T>(
  dispatch: () => Promise<T>,
): Promise<T> {
  const end = beginPrivateCatalogueMutation();
  try {
    return await dispatch();
  } finally {
    end();
  }
}
