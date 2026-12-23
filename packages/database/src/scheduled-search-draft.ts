import { createHash } from "node:crypto";
import type { CommandTarget } from "./startup-check.mjs";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const source = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const digest = /^[0-9a-f]{64}$/u;
const day = 86_400_000;
const maxTime = 8_640_000_000_000_000;
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;
const matching = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);
function shape(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function targetOf(value: unknown): CommandTarget | null {
  if (
    shape(value, ["kind", "movieId", "tmdbId"]) &&
    value.kind === "film" &&
    integer(value.movieId, 1, 2147483647) &&
    integer(value.tmdbId, 1, 2147483647)
  )
    return { kind: "film", movieId: value.movieId, tmdbId: value.tmdbId };
  if (
    shape(value, [
      "kind",
      "seriesId",
      "episodeId",
      "seasonNumber",
      "episodeNumber",
    ]) &&
    value.kind === "episode" &&
    integer(value.seriesId, 1, 2147483647) &&
    integer(value.episodeId, 1, 2147483647) &&
    integer(value.seasonNumber, 0, 9999) &&
    integer(value.episodeNumber, 1, 9999)
  )
    return {
      kind: "episode",
      seriesId: value.seriesId,
      episodeId: value.episodeId,
      seasonNumber: value.seasonNumber,
      episodeNumber: value.episodeNumber,
    };
  return null;
}
export function scheduledDraftTargetKey(target: CommandTarget): string {
  const identity =
    target.kind === "film"
      ? ["film", target.movieId, target.tmdbId]
      : [
          "episode",
          target.seriesId,
          target.episodeId,
          target.seasonNumber,
          target.episodeNumber,
        ];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}
export type ScheduledDraftTarget = Readonly<{
  key: string;
  target: CommandTarget;
  profileRevision: string;
  priority: number;
}>;
export type ScheduledDraftConfiguration = Readonly<{
  sourceId: string;
  activationId: string;
  writeEpoch: string;
  mode: "missing" | "upgrade";
  nextRunMs: number;
  intervalMs: number;
  perRun: number;
  perDay: number;
  cooldownMs: number;
  targets: readonly ScheduledDraftTarget[];
}>;
export type ScheduledSearchDraft = ScheduledDraftConfiguration &
  Readonly<{
    id: string;
    creatorId: string;
    status: "draft";
    version: 1;
    createdAtMs: number;
    execution: "not-attempted";
  }>;
/** Internal configuration boundary. This cannot grant consent or enable a rule.
 * The application must derive each profile revision from verified native data. */
export function parseScheduledSearchDraft(
  raw: unknown,
): ScheduledDraftConfiguration | null {
  if (
    !shape(raw, [
      "sourceId",
      "activationId",
      "writeEpoch",
      "mode",
      "nextRunMs",
      "intervalMs",
      "perRun",
      "perDay",
      "cooldownMs",
      "targets",
    ]) ||
    !matching(raw.sourceId, source) ||
    !matching(raw.activationId, uuid) ||
    !matching(raw.writeEpoch, uuid) ||
    (raw.mode !== "missing" && raw.mode !== "upgrade") ||
    !integer(raw.nextRunMs, 1, maxTime) ||
    !integer(raw.intervalMs, day, 365 * day) ||
    !integer(raw.perRun, 1, 10) ||
    !integer(raw.perDay, raw.perRun, 50) ||
    !integer(raw.cooldownMs, day, 365 * day) ||
    !Array.isArray(raw.targets) ||
    raw.targets.length < 1 ||
    raw.targets.length > 25
  )
    return null;
  const targets: ScheduledDraftTarget[] = [];
  const identities = new Set<string>();
  for (const item of raw.targets as unknown[]) {
    if (
      !shape(item, ["target", "profileRevision", "priority"]) ||
      !matching(item.profileRevision, digest) ||
      !integer(item.priority, 0, 100)
    )
      return null;
    const target = targetOf(item.target);
    if (!target) return null;
    const nativeKey =
      target.kind === "film"
        ? "film:" + target.movieId
        : "episode:" + target.episodeId;
    if (identities.has(nativeKey)) return null;
    identities.add(nativeKey);
    targets.push({
      key: scheduledDraftTargetKey(target),
      target,
      profileRevision: item.profileRevision,
      priority: item.priority,
    });
  }
  return {
    sourceId: raw.sourceId,
    activationId: raw.activationId,
    writeEpoch: raw.writeEpoch,
    mode: raw.mode,
    nextRunMs: raw.nextRunMs,
    intervalMs: raw.intervalMs,
    perRun: raw.perRun,
    perDay: raw.perDay,
    cooldownMs: raw.cooldownMs,
    targets,
  };
}

export type ScheduledSearchDraftList = readonly Readonly<{
  id: string;
  createdAtMs: number;
  visibility: "current" | "stale";
}>[];

export type ScheduledSearchDraftBinding = Readonly<{
  sourceId: string;
  kind: "sonarr" | "radarr";
  activationId: string;
  writeEpoch: string;
  revision: string;
}>;
