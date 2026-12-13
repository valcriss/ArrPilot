import { createHash } from "node:crypto";
import { z } from "zod";
import {
  assessFixtureRegistration,
  fixtureRegistrationRows,
  fixtureRegistrationState,
} from "./fixture-addition-registration.js";
import {
  fixtureTitlePagedResult,
  fixtureTitleSessionDetailInput,
} from "./fixture-title-search-sessions.js";

const maxMembers = 32;
const id = z.int().positive().max(2_147_483_647);
const title = z.string().trim().min(1).max(160);
const identity = fixtureTitlePagedResult.options[0]
  .pick({ source: true, kind: true })
  .extend({ kind: z.literal("radarr") });
const revision = z.string().regex(/^[a-f0-9]{64}$/u);
const selection = z.strictObject({
  revision,
  ids: z
    .array(id)
    .min(1)
    .max(maxMembers)
    .refine((ids) => new Set(ids).size === ids.length, "Select each film once"),
});

export const fixtureMovieCollectionInput =
  fixtureTitleSessionDetailInput.extend({
    kind: z.literal("radarr"),
    target: identity.shape.source,
    selection: selection.optional(),
  });

const member = z.strictObject({
  tmdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  availability: z.enum(["future", "released", "unknown"]),
});
const rawMember = member.omit({ year: true, availability: true }).extend({
  year: member.shape.year.optional(),
  status: z.unknown().optional(),
});
const rawCollection = z.object({
  tmdbId: id,
  title,
  memberCount: z.int().min(1).max(10_000).optional(),
  members: z.array(z.unknown()).max(maxMembers),
});
const rawAnchor = z.object({
  tmdbId: id,
  collection: z.unknown().optional(),
});
const memberPresence = member.extend({
  presence: fixtureRegistrationState,
});
const collection = z.strictObject({
  tmdbId: id,
  title,
  completeness: z.enum(["complete", "partial"]),
  members: z.array(memberPresence).min(1).max(maxMembers),
});

export const fixtureMovieCollectionResult = z.discriminatedUnion("state", [
  identity.extend({
    state: z.enum([
      "unavailable",
      "conflict",
      "changed",
      "expired",
      "not-in-collection",
      "collection-unconfirmed",
      "selection-stale",
      "selection-invalid",
    ]),
  }),
  identity.extend({
    state: z.literal("collection-observed"),
    target: identity.shape.source,
    collection,
    revision,
    mode: z.literal("fixture-only"),
  }),
  identity.extend({
    state: z.literal("selection-preview"),
    target: identity.shape.source,
    collectionId: id,
    selected: z
      .array(
        memberPresence.extend({
          preparation: z.enum([
            "eligible",
            "already-present",
            "future",
            "unconfirmed",
          ]),
        }),
      )
      .min(1)
      .max(maxMembers),
    mode: z.literal("preview-only"),
  }),
]);

/** Use only an attached, explicitly identified collection from the selected
 * disposable film. The anchor must be confirmed as one of its members. */
export function projectFixtureMovieCollection(
  anchorId: number,
  reply: unknown,
) {
  const anchors = z.array(rawAnchor).max(128).safeParse(reply);
  if (!anchors.success) return { state: "collection-unconfirmed" } as const;
  const anchor = anchors.data.find((item) => item.tmdbId === anchorId);
  if (!anchor) return { state: "collection-unconfirmed" } as const;
  if (anchor.collection === null)
    return { state: "not-in-collection" } as const;
  const parsed = rawCollection.safeParse(anchor.collection);
  if (!parsed.success) return { state: "collection-unconfirmed" } as const;
  const { tmdbId, title: name, memberCount, members } = parsed.data;
  const parsedMembers = members.map((row) => rawMember.safeParse(row));
  const identified = parsedMembers.flatMap((row) =>
    row.success ? [row.data] : [],
  );
  const counts = new Map<number, number>();
  for (const row of identified)
    counts.set(row.tmdbId, (counts.get(row.tmdbId) ?? 0) + 1);
  // A malformed duplicate with a valid ID must invalidate that identity too.
  for (const row of parsedMembers.entries()) {
    if (row[1].success) continue;
    const candidate = rawAnchor.safeParse(members[row[0]]);
    if (candidate.success) {
      const key = candidate.data.tmdbId;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  if (
    counts.get(anchorId) !== 1 ||
    !identified.some((item) => item.tmdbId === anchorId)
  )
    return { state: "collection-unconfirmed" } as const;
  return {
    state: "observed" as const,
    tmdbId,
    title: name,
    completeness:
      memberCount === members.length &&
      identified.length === members.length &&
      counts.size === members.length
        ? ("complete" as const)
        : ("partial" as const),
    members: identified
      .filter((row) => counts.get(row.tmdbId) === 1)
      .map((row): z.infer<typeof member> => ({
        tmdbId: row.tmdbId,
        title: row.title,
        year: row.year ?? null,
        availability:
          row.status === "released"
            ? "released"
            : row.status === "announced" || row.status === "upcoming"
              ? "future"
              : "unknown",
      })),
  };
}

/** One bounded catalogue observation for every member, never one read per film.
 * The review checksum detects changed evidence, not authorizes the operation. */
export function assessFixtureMovieCollection(
  source: string,
  target: string,
  anchorScope: string,
  targetRevision: string,
  metadata: ReturnType<typeof projectFixtureMovieCollection>,
  catalogue: z.infer<typeof fixtureRegistrationRows> | null,
  requested?: z.infer<typeof selection>,
): z.infer<typeof fixtureMovieCollectionResult> {
  const origin = { source, kind: "radarr" as const };
  if (metadata.state !== "observed")
    return { ...origin, state: metadata.state };
  const { tmdbId, title: name, completeness, members } = metadata;
  const evidence =
    catalogue === null
      ? null
      : { source: target, kind: "radarr", rows: catalogue };
  const observed = members.map((film) => ({
    ...film,
    presence: (evidence &&
      assessFixtureRegistration(
        {
          source: target,
          kind: "radarr",
          candidate: { service: "tmdb", id: film.tmdbId },
        },
        evidence,
      )) ?? { state: "unavailable" as const },
  }));
  const detail = { tmdbId, title: name, completeness, members: observed };
  const checksum = createHash("sha256")
    .update(
      JSON.stringify([anchorScope, origin, target, targetRevision, detail]),
    )
    .digest("hex");
  if (requested === undefined) {
    return {
      ...origin,
      target,
      state: "collection-observed",
      collection: detail,
      revision: checksum,
      mode: "fixture-only",
    };
  }
  if (requested.revision !== checksum)
    return { ...origin, state: "selection-stale" };
  const byId = new Map(observed.map((film) => [film.tmdbId, film]));
  if (requested.ids.some((id) => !byId.has(id)))
    return { ...origin, state: "selection-invalid" };
  return {
    ...origin,
    target,
    collectionId: tmdbId,
    state: "selection-preview",
    mode: "preview-only",
    selected: requested.ids.map((filmId) => {
      const film = byId.get(filmId)!;
      return {
        ...film,
        preparation:
          film.presence.state === "existing"
            ? "already-present"
            : film.availability === "future"
              ? "future"
              : film.presence.state === "not-observed" &&
                  film.availability === "released"
                ? "eligible"
                : "unconfirmed",
      };
    }),
  };
}
