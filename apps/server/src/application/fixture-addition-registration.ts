import { z } from "zod";

const id = z.number().int().positive().max(2_147_483_647);
const source = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u);

export const fixtureCandidateIdentity = z.discriminatedUnion("kind", [
  z.strictObject({
    source,
    kind: z.literal("sonarr"),
    candidate: z.strictObject({ service: z.literal("tvdb"), id }),
  }),
  z.strictObject({
    source,
    kind: z.literal("radarr"),
    candidate: z.strictObject({ service: z.literal("tmdb"), id }),
  }),
]);

const copy = z.strictObject({
  nativeId: id,
  canonicalId: id.nullable(),
});

export const fixtureRegistrationRows = z.array(copy).max(128);

export const fixtureRegistrationEvidence = z.strictObject({
  source,
  kind: z.enum(["sonarr", "radarr"]),
  rows: fixtureRegistrationRows,
});

export const fixtureRegistrationState = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("existing"), nativeId: id }),
  z.strictObject({
    state: z.enum([
      "conflicting",
      "indeterminate",
      "not-observed",
      "unavailable",
    ]),
  }),
]);

type Registration = z.infer<typeof fixtureRegistrationState>;

/** Interpret only a complete bounded read from the exact selected fixture.
 * A missing external identity can never prove a title is absent. */
export function assessFixtureRegistration(
  target: unknown,
  evidence: unknown,
): Registration | null {
  const request = fixtureCandidateIdentity.safeParse(target);
  const observed = fixtureRegistrationEvidence.safeParse(evidence);
  if (
    !request.success ||
    !observed.success ||
    request.data.source !== observed.data.source ||
    request.data.kind !== observed.data.kind
  )
    return null;
  const { rows } = observed.data;
  if (new Set(rows.map(({ nativeId }) => nativeId)).size !== rows.length)
    return { state: "conflicting" };
  const existing = rows.filter(
    ({ canonicalId }) => canonicalId === request.data.candidate.id,
  );
  if (existing.length > 1) return { state: "conflicting" };
  if (existing.length === 1)
    return { state: "existing", nativeId: existing[0]!.nativeId };
  return rows.some(({ canonicalId }) => canonicalId === null)
    ? { state: "indeterminate" }
    : { state: "not-observed" };
}

/** Project exact provider IDs without inferring identity from title or native ID.
 * Reject a partial or malformed collection instead of dropping unparseable rows. */
export function projectFixtureRegistrationRows(
  kind: "sonarr" | "radarr",
  value: unknown,
) {
  if (!Array.isArray(value) || value.length > 128) return null;
  const rawKind = kind === "sonarr" ? "tvdbId" : "tmdbId";
  const row = z.object({ id, [rawKind]: id.nullish() });
  const result = z.array(row).max(128).safeParse(value);
  return result.success
    ? result.data.map((item) => ({
        nativeId: item.id,
        canonicalId: item[rawKind] ?? null,
      }))
    : null;
}
