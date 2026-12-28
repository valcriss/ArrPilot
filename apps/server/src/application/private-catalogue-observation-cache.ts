import { createHmac, randomBytes } from "node:crypto";
import type { z } from "zod";
import type { privateSingleCataloguePageOutput } from "./local-mcp-private-catalogue-page.js";
import { createBoundedJsonObservationCache } from "./bounded-json-observation-cache.js";

type Page = z.infer<typeof privateSingleCataloguePageOutput> | null;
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
let mutations = 0;
export function invalidatePrivateCatalogueObservations() {
  cache.invalidate();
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
    .update(JSON.stringify(scope))
    .digest("hex");
  return cache.read(
    digest,
    load,
    (page) => page?.state === "observed" && page.kind === "radarr",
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
