export type DemoDigestClaim = "created" | "already-simulated" | "unavailable";

export interface DemoDigestOccurrenceStore {
  claim(owner: string, at: string): DemoDigestClaim;
}

export const demoDigestOwnerCapacity = 8;
export const demoDigestOccurrencesPerOwner = 32;

export function isDemoDigestOccurrence(owner: string, at: string): boolean {
  if (
    owner.length === 0 ||
    owner.length > 128 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at)
  )
    return false;
  const time = Date.parse(at);
  return Number.isFinite(time) && new Date(time).toISOString() === at;
}

export function createMemoryDemoDigestOccurrenceStore(): DemoDigestOccurrenceStore {
  const claimed = new Map<string, Set<string>>();
  return {
    claim(owner, at) {
      if (!isDemoDigestOccurrence(owner, at)) return "unavailable";
      const occurrences = claimed.get(owner);
      if (occurrences?.has(at)) return "already-simulated";
      if (
        occurrences === undefined
          ? claimed.size >= demoDigestOwnerCapacity
          : occurrences.size >= demoDigestOccurrencesPerOwner
      )
        return "unavailable";
      const slots = occurrences ?? new Set<string>();
      slots.add(at);
      claimed.set(owner, slots);
      return "created";
    },
  };
}
