import { z } from "zod";
import { maxArrStatusBytes } from "./arr-status-response.js";

const nativeId = z.number().int().positive().max(2_147_483_647);
const profileSchema = z.object({
  id: nativeId,
  name: z.string().trim().min(1).max(120),
});
const folderSchema = z.object({
  id: nativeId,
  path: z.string().trim().min(1).max(256),
});
const referencesSchema = z.object({
  profiles: z.array(profileSchema).max(64),
  folders: z.array(folderSchema).max(64),
});
export type ArrDefaultReferences = z.infer<typeof referencesSchema>;

const referenceGroup = <T extends z.ZodType>(rows: T) =>
  z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("available"), rows }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]);

export const fixtureReferencesSchema = z.strictObject({
  profiles: referenceGroup(referencesSchema.shape.profiles),
  folders: referenceGroup(referencesSchema.shape.folders),
});

export const fixtureSourceReferencesSchema = fixtureReferencesSchema.extend({
  source: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u),
  kind: z.enum(["sonarr", "radarr"]),
});

export type FixtureReferences = z.infer<typeof fixtureReferencesSchema>;
export type FixtureSourceReferences = z.infer<
  typeof fixtureSourceReferencesSchema
>;

function unique<T extends { id: number }>(rows: readonly T[]): boolean {
  return new Set(rows.map(({ id }) => id)).size === rows.length;
}

// Native quality profiles include nested quality groups and format rules,
// even though ArrPilot only publishes the ID and name.
export const maxArrProfileBytes = 256 * 1024;

function read(bytes: Uint8Array, maxBytes: number): unknown {
  if (bytes.length > maxBytes) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

export function readArrProfiles(bytes: Uint8Array) {
  const rows = referencesSchema.shape.profiles.safeParse(
    read(bytes, maxArrProfileBytes),
  );
  return rows.success && unique(rows.data) ? rows.data : null;
}

export function readArrRootFolders(bytes: Uint8Array) {
  const rows = referencesSchema.shape.folders.safeParse(
    read(bytes, maxArrStatusBytes),
  );
  return rows.success && unique(rows.data) ? rows.data : null;
}

/** Parse an internal fixture response again before returning it to the UI. */
export function projectArrDefaultReferences(
  value: unknown,
): ArrDefaultReferences | null {
  const result = referencesSchema.safeParse(value);
  return result.success &&
    unique(result.data.profiles) &&
    unique(result.data.folders)
    ? result.data
    : null;
}

export function inspectArrDefaults(
  data: ArrDefaultReferences,
  profileId: number,
  folderId: number,
) {
  const profile = data.profiles.find((item) => item.id === profileId);
  const folder = data.folders.find((item) => item.id === folderId);
  if (profile === undefined) {
    return {
      state:
        folder === undefined ? "reference-unavailable" : "profile-unavailable",
    } as const;
  }
  if (folder === undefined) return { state: "folder-unavailable" } as const;
  return { state: "available", profile, folder } as const;
}
