import {
  demoSourceIdPattern,
  readDemoLibraryResult,
  type DemoLibraryResult,
} from "@arrpilot/core";
import type { createIsolatedArrPublication } from "./isolated-arr-publication.js";

type Publication = Pick<
  ReturnType<typeof createIsolatedArrPublication>,
  "inspect" | "change" | "read"
>;
type Member = Readonly<{
  draftId: string;
  sourceId: string;
  kind: "sonarr" | "radarr";
  publication: Publication;
  /** Synchronous snapshot of the dedicated fixture store, never a request parameter. */
  generation: () => string;
}>;
const fixtureDraftId = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/** Only groups sources configured by the isolated runner. The caller must
 * still authenticate session/token; each source enforces its own read rights. */
export function createIsolatedArrPublicationGroup(members: readonly Member[]) {
  const sources = new Set<string>();
  const entries = new Map<string, Member>();
  if (members.length === 0 || members.length > 4)
    throw new Error("Invalid isolated publication group");
  for (const member of members) {
    if (
      !fixtureDraftId.test(member.draftId) ||
      !demoSourceIdPattern.test(member.sourceId) ||
      (member.kind !== "sonarr" && member.kind !== "radarr") ||
      entries.has(member.draftId) ||
      sources.has(member.sourceId)
    )
      throw new Error("Invalid isolated publication member");
    sources.add(member.sourceId);
    entries.set(member.draftId, Object.freeze({ ...member }));
  }
  function revision(member: Member) {
    try {
      return member.generation();
    } catch {
      return null;
    }
  }
  return {
    /** Never fall back to another source when a selected ID is unknown. */
    select(draftId: string) {
      return entries.get(draftId)?.publication ?? null;
    },
    async read(subject: string) {
      const observed: {
        member: Member;
        generation: string;
        source: DemoLibraryResult["sources"][number];
      }[] = [];
      // The fixture uses a single startup lease. Do not schedule independent
      // database admissions concurrently against that lease.
      for (const member of entries.values()) {
        const generation = revision(member);
        if (generation === null) continue;
        try {
          const result = readDemoLibraryResult(
            await member.publication.read(subject),
          );
          const source = result?.sources.find(
            ({ id, kind }) => id === member.sourceId && kind === member.kind,
          );
          if (source !== undefined)
            observed.push({ member, generation, source });
        } catch {
          // A failure in one isolated store never hides the other sources.
        }
      }
      // The caller can recheck its live session/base-library scope first,
      // then project without awaiting any more potentially stale snapshots.
      return () => ({
        sources: observed.flatMap(({ member, generation, source }) =>
          revision(member) === generation ? [source] : [],
        ),
      });
    },
  };
}
