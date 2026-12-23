import { z } from "zod";

export const privateWantedPageSize = 25;
export const privateWantedMaxPage = 100;
const id = z.int().positive().max(2_147_483_647);
const nativePosition = z.int().min(0).max(2_147_483_647);
const title = z.string().min(1).max(300);
const date = z.iso.datetime({ offset: true });
const instant = z.iso.datetime();
const mode = z.enum(["missing", "cutoff"]);
export const privateWantedInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  mode,
  monitored: z.boolean().default(true),
  page: z.int().min(1).max(privateWantedMaxPage).default(1),
});
export type PrivateWantedInput = z.infer<typeof privateWantedInput>;
const media = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("movie"),
    movieId: id,
    tmdbId: id.optional(),
    title,
    qualityProfileId: id.nullable(),
    availability: z.enum([
      "reported-available",
      "reported-not-available",
      "unknown",
    ]),
    digitalReleaseAt: instant.nullable(),
    physicalReleaseAt: instant.nullable(),
  }),
  z.strictObject({
    kind: z.literal("episode"),
    seriesId: id,
    episodeId: id,
    seriesTitle: title,
    episodeTitle: title,
    seasonNumber: nativePosition,
    episodeNumber: nativePosition,
    episodeMonitored: z.boolean(),
    seriesMonitored: z.boolean(),
    airAt: instant.nullable(),
    airing: z.enum(["aired", "future", "unknown"]),
    qualityProfileId: id.nullable(),
  }),
]);
const row = z.strictObject({
  media,
  monitored: z.boolean(),
  declaredFile: z.enum(["absent", "present"]),
  evidence: z.enum(["native-missing", "native-cutoff-unmet"]),
  lastSearchAt: instant.nullable(),
});
const count = z.int().min(0).max(privateWantedPageSize);
const summary = z.strictObject({
  scope: z.literal("current-page-only"),
  entries: count,
  monitored: count,
  unmonitored: count,
  futureEpisodes: count,
  specials: count,
  availabilityUnknown: count,
});
export const privateWantedOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      mode,
      monitored: z.boolean(),
      page: z.int().min(1).max(privateWantedMaxPage),
      totalRecords: z.int().min(0).max(2_147_483_647),
      nextPage: z.int().min(1).max(privateWantedMaxPage).nullable(),
      beyondPageLimit: z.boolean(),
      observedAt: instant,
      rows: z.array(row).max(privateWantedPageSize),
      summary,
      transferEvidence: z.literal("not-checked"),
      diskEvidence: z.literal("not-checked"),
      actionability: z.literal("not-established"),
    }),
  ])
  .refine((value) => {
    if (value.state !== "observed") return true;
    return (
      value.rows.length ===
        Math.min(
          privateWantedPageSize,
          Math.max(
            0,
            value.totalRecords - (value.page - 1) * privateWantedPageSize,
          ),
        ) &&
      value.nextPage ===
        (value.page < privateWantedMaxPage &&
        value.page * privateWantedPageSize < value.totalRecords
          ? value.page + 1
          : null) &&
      value.beyondPageLimit ===
        value.totalRecords > privateWantedPageSize * privateWantedMaxPage &&
      new Set(
        value.rows.map((r) =>
          r.media.kind === "movie" ? r.media.movieId : r.media.episodeId,
        ),
      ).size === value.rows.length &&
      value.rows.every(
        (r) =>
          r.monitored === value.monitored &&
          (r.media.kind === "movie") === (value.kind === "radarr") &&
          (r.media.kind === "movie" ||
            (r.monitored ===
              (r.media.episodeMonitored && r.media.seriesMonitored) &&
              r.media.airing ===
                airing(r.media.airAt, Date.parse(value.observedAt)))) &&
          r.declaredFile ===
            (value.mode === "missing" ? "absent" : "present") &&
          r.evidence ===
            (value.mode === "missing"
              ? "native-missing"
              : "native-cutoff-unmet"),
      ) &&
      JSON.stringify(value.summary) === JSON.stringify(summarize(value.rows))
    );
  });
export type PrivateWantedOutput = z.infer<typeof privateWantedOutput>;
type Row = z.infer<typeof row>;
const nativePage = z.object({
  page: z.int().positive(),
  pageSize: z.literal(privateWantedPageSize),
  totalRecords: z.int().min(0).max(2_147_483_647),
  records: z.array(z.unknown()).max(privateWantedPageSize),
});
const optionalDate = date.nullable().optional().catch(undefined);
const optionalId = id.nullable().optional().catch(undefined);
const common = {
  id,
  title,
  monitored: z.boolean(),
  hasFile: z.boolean(),
  lastSearchTime: optionalDate,
};
const movie = z.object({
  ...common,
  movieFileId: nativePosition.optional(),
  tmdbId: optionalId,
  qualityProfileId: optionalId,
  isAvailable: z.boolean().nullable().optional().catch(undefined),
  digitalRelease: optionalDate,
  physicalRelease: optionalDate,
});
const episode = z.object({
  ...common,
  episodeFileId: nativePosition.optional(),
  seriesId: id,
  seasonNumber: nativePosition,
  episodeNumber: nativePosition,
  airDateUtc: optionalDate,
  series: z.object({
    id,
    title,
    monitored: z.boolean(),
    qualityProfileId: optionalId,
  }),
});
function normalized(value?: string | null) {
  const n = value ? Date.parse(value) : NaN;
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
}
function airing(value: string | null, now: number) {
  return value === null
    ? ("unknown" as const)
    : Date.parse(value) > now
      ? ("future" as const)
      : ("aired" as const);
}
function summarize(rows: Row[]): z.infer<typeof summary> {
  return {
    scope: "current-page-only",
    entries: rows.length,
    monitored: rows.filter((r) => r.monitored).length,
    unmonitored: rows.filter((r) => !r.monitored).length,
    futureEpisodes: rows.filter(
      (r) => r.media.kind === "episode" && r.media.airing === "future",
    ).length,
    specials: rows.filter(
      (r) => r.media.kind === "episode" && r.media.seasonNumber === 0,
    ).length,
    availabilityUnknown: rows.filter((r) =>
      r.media.kind === "episode"
        ? r.media.airing === "unknown"
        : r.media.availability === "unknown",
    ).length,
  };
}
export function matchesPrivateWantedPage(
  value: PrivateWantedOutput,
  request: PrivateWantedInput,
) {
  return (
    value.state === "unavailable" ||
    (value.mode === request.mode &&
      value.page === request.page &&
      value.monitored === request.monitored)
  );
}
/** Only the native wanted page is reported. Membership in cutoff is not a
 * missing file; the response never claims actionability, disk or transfer state. */
export function projectPrivateWanted(
  kind: "Sonarr" | "Radarr",
  request: PrivateWantedInput,
  raw: unknown,
  now = new Date(),
): PrivateWantedOutput {
  const unavailable = { state: "unavailable" } as const;
  const query = privateWantedInput.safeParse(request),
    result = nativePage.safeParse(raw);
  if (
    !query.success ||
    !result.success ||
    result.data.page !== request.page ||
    result.data.records.length !==
      Math.min(
        privateWantedPageSize,
        Math.max(
          0,
          result.data.totalRecords - (request.page - 1) * privateWantedPageSize,
        ),
      )
  )
    return unavailable;
  const rows: Row[] = [];
  const file = request.mode === "cutoff";
  const evidence = file ? "native-cutoff-unmet" : "native-missing";
  for (const rawRow of result.data.records) {
    if (kind === "Radarr") {
      const p = movie.safeParse(rawRow);
      if (
        !p.success ||
        p.data.monitored !== request.monitored ||
        p.data.hasFile !== file ||
        (p.data.movieFileId !== undefined && p.data.movieFileId > 0 !== file)
      )
        return unavailable;
      const m = p.data;
      rows.push({
        media: {
          kind: "movie",
          movieId: m.id,
          ...(m.tmdbId ? { tmdbId: m.tmdbId } : {}),
          title: m.title,
          qualityProfileId: m.qualityProfileId ?? null,
          availability:
            m.isAvailable === true
              ? "reported-available"
              : m.isAvailable === false
                ? "reported-not-available"
                : "unknown",
          digitalReleaseAt: normalized(m.digitalRelease),
          physicalReleaseAt: normalized(m.physicalRelease),
        },
        monitored: m.monitored,
        declaredFile: file ? "present" : "absent",
        evidence,
        lastSearchAt: normalized(m.lastSearchTime),
      });
    } else {
      const p = episode.safeParse(rawRow);
      if (
        !p.success ||
        p.data.series.id !== p.data.seriesId ||
        (p.data.monitored && p.data.series.monitored) !== request.monitored ||
        p.data.hasFile !== file ||
        (p.data.episodeFileId !== undefined &&
          p.data.episodeFileId > 0 !== file)
      )
        return unavailable;
      const e = p.data,
        airAt = normalized(e.airDateUtc);
      rows.push({
        media: {
          kind: "episode",
          seriesId: e.seriesId,
          episodeId: e.id,
          seriesTitle: e.series.title,
          episodeTitle: e.title,
          seasonNumber: e.seasonNumber,
          episodeNumber: e.episodeNumber,
          episodeMonitored: e.monitored,
          seriesMonitored: e.series.monitored,
          airAt,
          airing: airing(airAt, now.getTime()),
          qualityProfileId: e.series.qualityProfileId ?? null,
        },
        monitored: e.monitored && e.series.monitored,
        declaredFile: file ? "present" : "absent",
        evidence,
        lastSearchAt: normalized(e.lastSearchTime),
      });
    }
  }
  const { totalRecords } = result.data;
  const output = privateWantedOutput.safeParse({
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    mode: request.mode,
    monitored: request.monitored,
    page: request.page,
    totalRecords,
    nextPage:
      request.page < privateWantedMaxPage &&
      request.page * privateWantedPageSize < totalRecords
        ? request.page + 1
        : null,
    beyondPageLimit:
      totalRecords > privateWantedPageSize * privateWantedMaxPage,
    observedAt: now.toISOString(),
    rows,
    summary: summarize(rows),
    transferEvidence: "not-checked",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  return output.success ? output.data : unavailable;
}
