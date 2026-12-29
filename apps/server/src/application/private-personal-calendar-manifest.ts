import { z } from "zod";
import {
  libraryListOutput,
  matchesLibraryList,
} from "./private-library-lists.js";
import {
  maxPersonalCalendarListItems,
  type PersonalCalendarManifest,
} from "./private-personal-calendar.js";
const referenceSchema = z.strictObject({
  kind: z.enum(["film", "series"]),
  canonicalId: z.int().min(1).max(2147483647),
});
type Ref = z.infer<typeof referenceSchema>;
type ListOutput = z.infer<typeof libraryListOutput>;
const key = (r: Ref) => r.kind + ":" + r.canonicalId;
/** Read complete bounded manifest with identical visible list/version/size
 * throughout. Never publish list titles, recipients or unapproved inventory. */
export async function collectPersonalCalendarManifest(
  source: string,
  listId: string,
  readPage: (page: number) => Promise<ListOutput>,
  signal: AbortSignal,
): Promise<PersonalCalendarManifest | null> {
  const references: Ref[] = [];
  let version: number | undefined,
    kind: PersonalCalendarManifest["kind"] | undefined,
    total: number | undefined;
  const identities = new Set<string>();
  for (
    let page = 1;
    page <= Math.ceil(maxPersonalCalendarListItems / 20);
    page++
  ) {
    if (signal.aborted) return null;
    const value = libraryListOutput.safeParse(await readPage(page));
    if (
      !value.success ||
      value.data.state !== "visible" ||
      !matchesLibraryList(value.data, {
        source,
        operation: { action: "read", listId, page },
      })
    )
      return null;
    const data = value.data;
    if (data.total > maxPersonalCalendarListItems) return null;
    if (version === undefined) {
      version = data.list.version;
      kind = data.list.kind;
      total = data.total;
    }
    if (
      data.list.version !== version ||
      data.list.kind !== kind ||
      data.total !== total
    )
      return null;
    for (const item of data.items) {
      const reference = referenceSchema.parse({
        kind: item.kind,
        canonicalId: item.canonicalId,
      });
      if (identities.has(key(reference))) return null;
      identities.add(key(reference));
      references.push(reference);
    }
    if (data.nextPage === null)
      return references.length === total && !signal.aborted
        ? { id: listId, version, kind: kind!, references }
        : null;
  }
  return null;
}
export function samePersonalCalendarManifest(
  a: PersonalCalendarManifest,
  b: PersonalCalendarManifest,
) {
  return (
    a.id === b.id &&
    a.version === b.version &&
    a.kind === b.kind &&
    a.references.length === b.references.length &&
    a.references.every((r, i) => key(r) === key(b.references[i]!))
  );
}
