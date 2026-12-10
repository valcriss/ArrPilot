import {
  maxDemoInboxReadBatch,
  projectDemoObservationInbox,
  readDemoCalendar,
  type DemoCalendar,
  type DemoInboxFilter,
  type DemoObservationInbox,
} from "@arrpilot/core";
import { createHmac, randomBytes } from "node:crypto";
import {
  createMemoryDemoObservationFlagStore,
  demoObservationIdPattern,
  type DemoObservationFlagStore,
} from "./demo-observation-flags.js";

type ObservationPair = Readonly<{
  // Supplied by the fixture when it accepts a new observation, not by a client.
  generation: number;
  calendar: DemoCalendar;
}>;

/** Personal flags for the latest comparable pair in the local fixture only.
 * The owner and pair participate in every identifier. The key stays in this
 * service; only reopening the fixture connection, not a process restart,
 * preserves the identifiers. Every operation projects the caller's scope.
 */
export function createDemoObservationReadState(
  readPair: (owner: string) => Promise<ObservationPair | null>,
  flags: DemoObservationFlagStore = createMemoryDemoObservationFlagStore(),
) {
  const key = randomBytes(32);
  const atPair = async (owner: string) => {
    if (owner.length === 0 || owner.length > 128) return null;
    const pair = await readPair(owner);
    if (
      pair === null ||
      !Number.isSafeInteger(pair.generation) ||
      pair.generation < 0
    )
      return null;
    const calendar = readDemoCalendar(pair.calendar);
    return calendar === null ? null : { generation: pair.generation, calendar };
  };
  function idFor(
    owner: string,
    generation: number,
    item: DemoObservationInbox["items"][number],
  ) {
    return createHmac("sha256", key)
      .update(
        JSON.stringify([
          owner,
          generation,
          item.source,
          item.kind,
          item.mediaId,
          item.nativeEpisodeId,
          item.season,
          item.episode,
          item.kind === "schedule-changed"
            ? [
                item.eventKind,
                item.before.date,
                item.before.broadcastAt,
                item.after.date,
                item.after.broadcastAt,
              ]
            : null,
        ]),
      )
      .digest("base64url");
  }
  return {
    async read(owner: string, filter?: DemoInboxFilter) {
      const pair = await atPair(owner);
      if (pair === null) return null;
      const inbox = projectDemoObservationInbox(pair.calendar, filter);
      const current = flags.load(owner);
      if (
        current === null ||
        (current !== undefined && current.generation > pair.generation)
      )
        return null;
      const items = inbox.items.map((item) => {
        const id = idFor(owner, pair.generation, item);
        const read =
          current?.generation === pair.generation && current.read.has(id);
        return { id, read, item };
      });
      return {
        calendar: pair.calendar,
        coverage: inbox.coverage,
        sources: inbox.sources,
        items,
        unread:
          inbox.coverage === "complete" || inbox.coverage === "partial"
            ? items.filter(({ read }) => !read).length
            : null,
      };
    },
    async markRead(owner: string, selection: string | readonly string[]) {
      const ids = typeof selection === "string" ? [selection] : selection;
      if (ids.length === 0 || ids.length > maxDemoInboxReadBatch) return false;
      const requested = new Set(ids);
      if (
        requested.size !== ids.length ||
        ids.some((id) => !demoObservationIdPattern.test(id))
      )
        return false;
      const pair = await atPair(owner);
      if (pair === null) return false;
      const inbox = projectDemoObservationInbox(pair.calendar, {
        // Monitoring is a view filter, not an access boundary.
        includeUnmonitored: true,
      });
      for (const item of inbox.items) {
        requested.delete(idFor(owner, pair.generation, item));
        if (requested.size === 0) break;
      }
      if (requested.size > 0) return false;
      return flags.mark(owner, pair.generation, ids);
    },
  };
}
