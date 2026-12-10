import {
  projectDemoDigestOccurrence,
  projectDemoObservationInbox,
  readDemoCalendar,
  readDemoDigestPreference,
  summarizeDemoObservationDigest,
  type DemoCalendar,
  type DemoDigestPreference,
} from "@arrpilot/core";
import {
  createMemoryDemoDigestOccurrenceStore,
  demoDigestOwnerCapacity,
  type DemoDigestOccurrenceStore,
} from "./demo-digest-occurrence-store.js";

/** Ephemeral fixture preferences. There is deliberately no scheduling contract. */
export function createDemoDigestPreferences(
  readCalendar: (owner: string) => Promise<DemoCalendar | null>,
  simulationClock: () => number,
  receipts: DemoDigestOccurrenceStore = createMemoryDemoDigestOccurrenceStore(),
) {
  const values = new Map<string, DemoDigestPreference>();
  async function calendarFor(owner: string) {
    if (owner.length === 0 || owner.length > 128) return null;
    return readDemoCalendar(await readCalendar(owner));
  }
  async function sourcesFor(owner: string) {
    const calendar = await calendarFor(owner);
    return calendar?.sources.map(({ id }) => id) ?? null;
  }
  return {
    async simulate(owner: string, expectedAt: string, expectedInput: unknown) {
      const expected = readDemoDigestPreference(expectedInput);
      if (expected === null) return { status: "unavailable" } as const;
      const calendar = await calendarFor(owner);
      const saved = values.get(owner);
      if (calendar === null || saved === undefined)
        return { status: "unavailable" } as const;
      const projection = projectDemoDigestOccurrence(saved, simulationClock());
      if (
        projection?.nextAt == null ||
        projection.nextAt !== expectedAt ||
        JSON.stringify(expected) !== JSON.stringify(saved)
      )
        return { status: "unavailable" } as const;
      const inbox = projectDemoObservationInbox(calendar, {
        source: saved.source,
        kind: saved.kind === "all" ? undefined : saved.kind,
      });
      if (inbox.coverage !== "complete")
        return { status: "unavailable" } as const;
      const at = projection.nextAt;
      const { total } = summarizeDemoObservationDigest(inbox, 0);
      if (total === null) return { status: "unavailable" } as const;
      const receipt = receipts.claim(owner, at);
      if (receipt === "already-simulated")
        return { status: receipt, at } as const;
      if (receipt === "unavailable") return { status: receipt } as const;
      return { status: "simulated", at, total } as const;
    },
    async read(owner: string) {
      const sources = await sourcesFor(owner);
      if (sources === null) return null;
      const saved = values.get(owner);
      const selectionUnavailable =
        saved !== undefined && !sources.includes(saved.source);
      const preference =
        saved === undefined || selectionUnavailable ? null : { ...saved };
      return {
        sources,
        selectionUnavailable,
        simulation:
          preference === null
            ? null
            : projectDemoDigestOccurrence(preference, simulationClock()),
        preference,
      };
    },
    async save(owner: string, input: unknown) {
      const preference = readDemoDigestPreference(input);
      if (preference === null) return null;
      const sources = await sourcesFor(owner);
      if (
        sources === null ||
        !sources.includes(preference.source) ||
        (values.size >= demoDigestOwnerCapacity && !values.has(owner))
      )
        return null;
      values.set(owner, preference);
      return {
        sources,
        selectionUnavailable: false,
        simulation: projectDemoDigestOccurrence(preference, simulationClock()),
        preference: { ...preference },
      };
    },
  };
}
