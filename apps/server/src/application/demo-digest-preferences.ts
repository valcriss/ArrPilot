import {
  projectDemoDigestOccurrence,
  projectDemoObservationInbox,
  readDemoCalendar,
  readDemoDigestPreference,
  summarizeDemoObservationDigest,
  type DemoCalendar,
  type DemoDigestPreference,
} from "@arrpilot/core";

/** Ephemeral fixture preferences. There is deliberately no scheduling contract. */
export function createDemoDigestPreferences(
  readCalendar: (owner: string) => Promise<DemoCalendar | null>,
  simulationClock: () => number,
) {
  const values = new Map<string, DemoDigestPreference>();
  // Keep only occurrence identities, not the contents of any recap.
  const simulated = new Map<string, Set<string>>();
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
      const slots = simulated.get(owner) ?? new Set<string>();
      const at = projection.nextAt;
      if (slots.has(at)) return { status: "already-simulated", at } as const;
      // The fixture is finite. Do not evict a receipt and allow a replay.
      if (slots.size >= 32) return { status: "unavailable" } as const;
      const { total } = summarizeDemoObservationDigest(inbox, 0);
      if (total === null) return { status: "unavailable" } as const;
      slots.add(at);
      simulated.set(owner, slots);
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
        (values.size >= 8 && !values.has(owner))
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
