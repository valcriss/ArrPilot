import { z } from "zod";
import {
  fixtureSourceReferencesSchema,
  type FixtureSourceReferences,
} from "./arr-default-references.js";

const nativeId = z.number().int().positive().max(2_147_483_647);
const profile = z.strictObject({
  id: nativeId,
  name: z.string().trim().min(1).max(120),
});
const folder = z.strictObject({
  id: nativeId,
  path: z.string().trim().min(1).max(256),
});
const identity = fixtureSourceReferencesSchema.pick({
  source: true,
  kind: true,
});

export const fixtureDestinationChoiceSchema = identity.extend({
  profile,
  folder,
});

const unresolved = z.strictObject({
  state: z.enum(["missing", "changed", "unavailable"]),
});
const profileCheck = z.union([
  unresolved,
  z.strictObject({ state: z.literal("confirmed"), value: profile }),
]);
const folderCheck = z.union([
  unresolved,
  z.strictObject({ state: z.literal("confirmed"), value: folder }),
]);

export const fixtureDestinationPreviewSchema = identity.extend({
  state: z.enum(["confirmed", "needs-review"]),
  profile: profileCheck,
  folder: folderCheck,
});

type Component<T> = Readonly<
  | { state: "confirmed"; value: T }
  | { state: "missing" | "changed" | "unavailable" }
>;

function check<T extends { id: number }>(
  group: { state: "unavailable" } | { state: "available"; rows: T[] },
  choice: T,
  label: (value: T) => string,
): Component<T> {
  if (group.state === "unavailable") return { state: "unavailable" };
  const existing = group.rows.find(({ id }) => id === choice.id);
  if (!existing) return { state: "missing" };
  return label(existing) === label(choice)
    ? { state: "confirmed", value: existing }
    : { state: "changed" };
}

/** The preview only compares an explicit choice with current authorized
 * references for the exact fixture. It never writes or chooses a fallback. */
export function createFixtureDestinationPreview(
  read: (
    subject: string,
    source: string,
  ) => Promise<FixtureSourceReferences | null>,
) {
  return async (subject: string, input: unknown) => {
    const choice = fixtureDestinationChoiceSchema.safeParse(input);
    if (!choice.success) return null;
    const { source, kind } = choice.data;
    try {
      const current = fixtureSourceReferencesSchema.safeParse(
        await read(subject, source),
      );
      if (
        !current.success ||
        current.data.source !== source ||
        current.data.kind !== kind
      )
        return null;
      const profile = check(
        current.data.profiles,
        choice.data.profile,
        (item) => item.name,
      );
      const folder = check(
        current.data.folders,
        choice.data.folder,
        (item) => item.path,
      );
      return {
        source,
        kind,
        profile,
        folder,
        state:
          profile.state === "confirmed" && folder.state === "confirmed"
            ? ("confirmed" as const)
            : ("needs-review" as const),
      };
    } catch {
      return null;
    }
  };
}
