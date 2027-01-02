import type { ProductionPreferenceWriteAuthority } from "@arrpilot/database";
import { customPreferenceWriteArgs } from "./custom-web-action-policy.js";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateReleaseTargetReader,
} from "./verified-arr-status.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const priority = z.enum(["low", "normal", "high"]);
const exclusion = z.enum(["none", "ignored", "deferred"]);
const untilMs = z.int().positive().max(8_640_000_000_000_000).nullable();
const reason = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine((v) =>
    Array.from(v).every((c) => {
      const code = c.charCodeAt(0);
      return code >= 32 && code !== 127;
    }),
  )
  .nullable();
const preferenceFields = z
  .strictObject({ priority, exclusion, untilMs, reason })
  .refine((v) => (v.exclusion === "deferred") === (v.untilMs !== null));
export const privatePersonalMediaPreferenceInput = z.strictObject({
  source,
  target: isolatedReleaseLookup,
});
export const privatePersonalMediaPreferenceWriteInput =
  privatePersonalMediaPreferenceInput.extend({
    expectedVersion: z.int().min(0).max(2147483646),
    preference: preferenceFields,
  });
export const productionPersonalMediaPreferenceWriteInput =
  privatePersonalMediaPreferenceWriteInput.extend({
    target: isolatedReleaseTarget,
    confirmedByUser: z.literal(true),
  });
export const privatePersonalMediaPreferenceWebInput = z.discriminatedUnion(
  "action",
  [
    privatePersonalMediaPreferenceInput.extend({
      action: z.literal("preference-read"),
    }),
    privatePersonalMediaPreferenceWriteInput.extend({
      action: z.literal("preference-save"),
    }),
  ],
);
const projectedPreference = preferenceFields
  .safeExtend({
    version: z.int().min(0).max(2147483647),
    updatedAtMs: z.int().positive().nullable(),
    effectiveExclusion: exclusion,
    expired: z.boolean(),
  })
  .refine(
    (v) =>
      (v.version === 0) === (v.updatedAtMs === null) &&
      (v.version !== 0 ||
        (v.priority === "normal" &&
          v.exclusion === "none" &&
          v.reason === null)) &&
      (v.untilMs === null ||
        (v.updatedAtMs !== null && v.untilMs > v.updatedAtMs)) &&
      (v.expired
        ? v.exclusion === "deferred" && v.effectiveExclusion === "none"
        : v.effectiveExclusion === v.exclusion),
  );

export const privatePersonalMediaPreferenceOutput = z.discriminatedUnion(
  "state",
  [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({ state: z.literal("conflict") }),
    z.strictObject({ state: z.literal("invalid") }),
    z.strictObject({
      state: z.enum(["visible", "saved"]),
      source,
      target: isolatedReleaseTarget,
      preference: projectedPreference,
      effect: z.literal("personal-local-only"),
      canEdit: z.boolean(),
    }),
  ],
);
type Output = z.infer<typeof privatePersonalMediaPreferenceOutput>;
type ReadInput = z.infer<typeof privatePersonalMediaPreferenceInput>;
type WebInput = z.infer<typeof privatePersonalMediaPreferenceWebInput>;
export function matchesPrivatePersonalMediaPreference(
  value: Output,
  request: ReadInput,
) {
  if (
    value.state === "unavailable" ||
    value.state === "conflict" ||
    value.state === "invalid"
  )
    return true;
  if (value.source !== request.source) return false;
  const t = value.target,
    q = request.target;
  return q.kind === "film"
    ? t.kind === "film" &&
        t.movieId === q.movieId &&
        (q.tmdbId === undefined || t.tmdbId === q.tmdbId)
    : t.kind === "episode" &&
        t.seriesId === q.seriesId &&
        t.seasonNumber === q.seasonNumber &&
        t.episodeNumber === q.episodeNumber &&
        (q.episodeId === undefined || t.episodeId === q.episodeId);
}
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runPersonalMediaPreference"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];

/** Only invoke with the active binding store. Resolve native identity without
 * searching or changing Arr. The local DB rechecks exact activation, actor,
 * role, grant and authenticated session atomically for a save. */
export function createPrivatePersonalMediaPreference(
  options: ReadOptions & { store: ReadOptions["store"] & Store },
) {
  const withActive = createPrivateRead(options);
  const unavailable = { state: "unavailable" } as const;
  async function run(
    actor: string,
    request: WebInput,
    permission: Permission,
    sessionToken?: string,
    authorizeOAuthWrite?: (
      actor: string,
      source: string,
      revision: string,
    ) => Uint8Array | null,
    productionWrite?: ProductionPreferenceWriteAuthority,
  ): Promise<Output> {
    const query = privatePersonalMediaPreferenceWebInput.safeParse(request);
    if (
      !query.success ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return unavailable;
    const value = query.data,
      saving = value.action === "preference-save";
    const digest =
      saving && sessionToken ? readWebSessionDigest(sessionToken) : null;
    if (saving && !digest && !authorizeOAuthWrite && !productionWrite)
      return unavailable;
    if (
      productionWrite &&
      (!saving || digest || authorizeOAuthWrite || permission.customRead)
    )
      return unavailable;
    try {
      const observation = await withActive(
        actor,
        value.source,
        permission,
        async (read, input, permit, revision) => {
          const status = await createVerifiedArrStatus(read)(input, permit);
          if (status.state !== "reachable") return null;
          const target = await createVerifiedPrivateReleaseTargetReader(read)(
            input,
            permit,
            value.target,
          );
          return target && (await permit.canContinue())
            ? { target, revision }
            : null;
        },
      );
      if (
        observation.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return unavailable;
      const { target, revision } = observation.value;
      const command = {
        source: value.source,
        revision,
        target,
        ...(value.action === "preference-save"
          ? {
              expectedVersion: value.expectedVersion,
              preference: value.preference,
            }
          : {}),
      };
      const result = productionWrite
        ? await options.store.runPersonalMediaPreference(
            actor,
            "save",
            command,
            undefined,
            undefined,
            undefined,
            productionWrite,
          )
        : await options.store.runPersonalMediaPreference(
            actor,
            saving ? "save" : "read",
            command,
            digest ?? undefined,
            ...customPreferenceWriteArgs(
              authorizeOAuthWrite,
              permission.customRead,
            ),
          );
      if (
        !saving &&
        (permission.signal.aborted || !(await permission.stillSignedIn()))
      )
        return unavailable;
      if (result.state === "conflict" || result.state === "invalid")
        return { state: result.state };
      if (
        result.state !== (saving ? "saved" : "visible") ||
        !("preference" in result)
      )
        return unavailable;
      const output = privatePersonalMediaPreferenceOutput.safeParse({
        state: result.state,
        source: value.source,
        target,
        preference: result.preference,
        effect: "personal-local-only",
        canEdit: result.canEdit,
      });
      return output.success &&
        matchesPrivatePersonalMediaPreference(output.data, value)
        ? output.data
        : unavailable;
    } finally {
      digest?.fill(0);
    }
  }
  return {
    web(
      actor: string,
      request: WebInput,
      permission: Permission,
      sessionToken?: string,
    ) {
      return run(actor, request, permission, sessionToken);
    },
    writeOAuth(
      actor: string,
      input: unknown,
      permission: Permission,
      authorizeOAuthWrite: (
        actor: string,
        source: string,
        revision: string,
      ) => Uint8Array | null,
    ) {
      const query = privatePersonalMediaPreferenceWriteInput.safeParse(input);
      return query.success
        ? run(
            actor,
            { action: "preference-save", ...query.data },
            permission,
            undefined,
            authorizeOAuthWrite,
          )
        : Promise.resolve(unavailable);
    },
    writeProductionOAuth(
      actor: string,
      input: unknown,
      permission: Permission,
      authority: ProductionPreferenceWriteAuthority,
    ) {
      const query = productionPersonalMediaPreferenceWriteInput
        .omit({ confirmedByUser: true })
        .safeParse(input);
      return query.success
        ? run(
            actor,
            { action: "preference-save", ...query.data },
            permission,
            undefined,
            undefined,
            authority,
          )
        : Promise.resolve(unavailable);
    },
    read(actor: string, request: ReadInput, permission: Permission) {
      const query = privatePersonalMediaPreferenceInput.safeParse(request);
      return query.success
        ? run(actor, { action: "preference-read", ...query.data }, permission)
        : Promise.resolve(unavailable);
    },
  };
}
