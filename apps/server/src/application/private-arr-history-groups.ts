import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  collectNativeTransferKeys,
  isNativeTransferEvent,
  nativeTransferEventKinds,
} from "./private-arr-native-transfer-identity.js";

const id = z.int().positive().max(2_147_483_647);
const count = z.int().min(0).max(25);
const transferEvent = z.enum(nativeTransferEventKinds);
const group = z.strictObject({
  eventIds: z.array(id).min(2).max(25),
  evidence: z.array(transferEvent).min(1).max(4),
  multipleReportedOutcomes: z.boolean(),
  datedEvents: count,
  earliestOccurredAt: z.iso.datetime().nullable(),
  latestOccurredAt: z.iso.datetime().nullable(),
  eventSpanSeconds: z
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .nullable(),
});
export const privateHistoryIdentityGroups = z.strictObject({
  scope: z.literal("current-history-page"),
  eligibleEvents: count,
  identityKnownEvents: count,
  singletonIdentityEvents: count,
  groups: z.array(group).max(12),
});
type Groups = z.infer<typeof privateHistoryIdentityGroups>;
type Row = Readonly<{
  eventId: number;
  event: string;
  occurredAt: string | null;
  media:
    | { kind: "movie"; movieId: number | null }
    | { kind: "episode"; seriesId: number | null; episodeId: number | null };
}>;
function summarize(rows: readonly Row[]): z.infer<typeof group> {
  const events = new Set(rows.map((row) => row.event));
  const evidence = nativeTransferEventKinds.filter((event) =>
    events.has(event),
  );
  const dates = rows
    .flatMap((row) => (row.occurredAt === null ? [] : [row.occurredAt]))
    .sort();
  const earliest = dates[0] ?? null,
    latest = dates.at(-1) ?? null;
  const span =
    earliest !== null && latest !== null && dates.length === rows.length
      ? Math.floor((Date.parse(latest) - Date.parse(earliest)) / 1000)
      : null;
  return {
    eventIds: rows.map((row) => row.eventId),
    evidence,
    multipleReportedOutcomes:
      evidence.filter((event) => event !== "grab-recorded").length > 1,
    datedEvents: dates.length,
    earliestOccurredAt: earliest,
    latestOccurredAt: latest,
    eventSpanSeconds:
      span !== null && Number.isSafeInteger(span) && span >= 0 ? span : null,
  };
}

/** Identity groups survive an empty queue, but never infer a transfer's final
 * outcome, duration, count across pages, file presence or ArrPilot command. */
export function projectHistoryIdentityGroups(
  kind: "Sonarr" | "Radarr",
  raw: unknown,
  rows: readonly Row[],
): Groups {
  const eligible = rows.filter((row) => isNativeTransferEvent(row.event));
  const secret = randomBytes(32);
  try {
    const fingerprints = collectNativeTransferKeys(
      kind,
      raw,
      new Set(eligible.map((row) => row.eventId)),
      secret,
    );
    const byKey = new Map<string, Row[]>();
    for (const row of eligible) {
      const key = fingerprints.get(row.eventId);
      if (key === undefined) continue;
      const matches = byKey.get(key) ?? [];
      matches.push(row);
      byKey.set(key, matches);
    }
    let singletonIdentityEvents = 0;
    const groups: Groups["groups"] = [];
    for (const rows of byKey.values()) {
      if (rows.length === 1) singletonIdentityEvents++;
      else groups.push(summarize(rows));
    }
    return {
      scope: "current-history-page",
      eligibleEvents: eligible.length,
      identityKnownEvents: fingerprints.size,
      singletonIdentityEvents,
      groups,
    };
  } finally {
    secret.fill(0);
  }
}
function mediaKey(row: Row, kind: "sonarr" | "radarr") {
  const media = row.media;
  if (kind === "radarr" && media.kind === "movie" && media.movieId !== null)
    return `movie:${media.movieId}`;
  if (
    kind === "sonarr" &&
    media.kind === "episode" &&
    media.seriesId !== null &&
    media.episodeId !== null
  )
    return `episode:${media.seriesId}:${media.episodeId}`;
  return null;
}
/** Check all reported groups against the actual visible page, including exact
 * media scope, no repeated event IDs, counters and date/evidence summary. */
export function validHistoryIdentityGroups(
  value: Groups,
  rows: readonly Row[],
  kind: "sonarr" | "radarr",
) {
  const eligible = rows.filter((row) => isNativeTransferEvent(row.event));
  const byId = new Map(eligible.map((row) => [row.eventId, row]));
  const seen = new Set<number>();
  if (
    byId.size !== eligible.length ||
    value.eligibleEvents !== eligible.length ||
    value.identityKnownEvents >
      eligible.filter((row) => mediaKey(row, kind) !== null).length
  )
    return false;
  for (const group of value.groups) {
    const members: Row[] = [];
    for (const id of group.eventIds) {
      const row = byId.get(id);
      if (row === undefined || seen.has(id)) return false;
      seen.add(id);
      members.push(row);
    }
    const keys = new Set(members.map((row) => mediaKey(row, kind)));
    if (keys.size !== 1 || keys.has(null)) return false;
    const expected = summarize(members);
    if (
      expected.datedEvents !== group.datedEvents ||
      expected.earliestOccurredAt !== group.earliestOccurredAt ||
      expected.latestOccurredAt !== group.latestOccurredAt ||
      expected.eventSpanSeconds !== group.eventSpanSeconds ||
      expected.multipleReportedOutcomes !== group.multipleReportedOutcomes ||
      expected.evidence.length !== group.evidence.length ||
      expected.evidence.some((event, i) => event !== group.evidence[i])
    )
      return false;
  }
  return (
    value.identityKnownEvents === seen.size + value.singletonIdentityEvents
  );
}
