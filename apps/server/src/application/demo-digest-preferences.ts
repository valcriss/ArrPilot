import {
  projectDemoDigestOccurrence,
  readDemoCalendar,
  readDemoDigestPreference,
  type DemoCalendar,
  type DemoDigestPreference,
} from "@arrpilot/core";

/** Ephemeral fixture preferences. There is deliberately no scheduling contract. */
export function createDemoDigestPreferences(
  readCalendar: (owner: string) => Promise<DemoCalendar | null>,
  simulationClock: () => number,
) {
  const values = new Map<string, DemoDigestPreference>();
  async function sourcesFor(owner: string) {
    if (owner.length === 0 || owner.length > 128) return null;
    const calendar = readDemoCalendar(await readCalendar(owner));
    return calendar?.sources.map(({ id }) => id) ?? null;
  }
  return {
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
