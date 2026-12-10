import {
  readDemoCalendar,
  readDemoDigestPreference,
  type DemoCalendar,
  type DemoDigestPreference,
} from "@arrpilot/core";

/** Ephemeral fixture preferences. There is deliberately no scheduling contract. */
export function createDemoDigestPreferences(
  readCalendar: (owner: string) => Promise<DemoCalendar | null>,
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
      return {
        sources,
        selectionUnavailable,
        preference:
          saved === undefined || selectionUnavailable ? null : { ...saved },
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
        preference: { ...preference },
      };
    },
  };
}
