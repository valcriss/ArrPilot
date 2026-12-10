import {
  projectDemoObservationInbox,
  readDemoCalendar,
  type DemoCalendar,
  type DemoInboxFilter,
  type DemoObservationInbox,
} from "@arrpilot/core";
import { createHmac, randomBytes } from "node:crypto";

type ObservationPair = Readonly<{
  // Supplied by the fixture when it accepts a new observation, not by a client.
  generation: number;
  calendar: DemoCalendar;
}>;
type Flags = { generation: number; read: Set<string> };
const maxAccounts = 8;
const maxFlagsPerPair = 2_048;
const idPattern = /^[A-Za-z0-9_-]{43}$/u;

/** Personal flags for the latest comparable pair in the local fixture only.
 * The owner and pair participate in every identifier. No contents or history
 * are stored, and every operation projects the caller's current scoped data.
 */
export function createDemoObservationReadState(
  readPair: (owner: string) => Promise<ObservationPair | null>,
) {
  const key = randomBytes(32);
  const flags = new Map<string, Flags>();
  const atPair = async (owner: string) => {
    if (owner.length === 0 || owner.length > 128) return null;
    const pair = await readPair(owner);
    if (
      pair === null ||
      !Number.isSafeInteger(pair.generation) ||
      pair.generation < 0 ||
      pair.generation < (flags.get(owner)?.generation ?? 0)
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
      const current = flags.get(owner);
      if (current !== undefined && current.generation > pair.generation)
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
    async markRead(owner: string, id: string) {
      if (!idPattern.test(id)) return false;
      const pair = await atPair(owner);
      if (pair === null) return false;
      const current = flags.get(owner);
      if (current !== undefined && current.generation > pair.generation)
        return false;
      const inbox = projectDemoObservationInbox(pair.calendar, {
        // Monitoring is a view filter, not an access boundary.
        includeUnmonitored: true,
      });
      if (
        !inbox.items.some((item) => idFor(owner, pair.generation, item) === id)
      )
        return false;
      if (current === undefined && flags.size >= maxAccounts) return false;
      const state =
        current?.generation === pair.generation
          ? current
          : { generation: pair.generation, read: new Set<string>() };
      if (state.read.has(id)) return true;
      if (state.read.size >= maxFlagsPerPair) return false;
      state.read.add(id);
      flags.set(owner, state);
      return true;
    },
  };
}
