export type DemoObservationFlags = Readonly<{
  generation: number;
  read: ReadonlySet<string>;
}>;

export interface DemoObservationFlagStore {
  /** undefined: not yet marked; null: store unavailable. */
  load(owner: string): DemoObservationFlags | undefined | null;
  mark(owner: string, generation: number, ids: readonly string[]): boolean;
}

export const demoObservationOwnerLimit = 8;
export const demoObservationFlagLimit = 2_048;
export const demoObservationIdPattern = /^[A-Za-z0-9_-]{43}$/u;

export function nextDemoObservationFlags(
  current: DemoObservationFlags | undefined,
  generation: number,
  ids: readonly string[],
): DemoObservationFlags | null {
  if (
    !Number.isSafeInteger(generation) ||
    generation < (current?.generation ?? 0) ||
    ids.length === 0 ||
    ids.some((id) => !demoObservationIdPattern.test(id))
  )
    return null;
  const read = new Set(current?.generation === generation ? current.read : []);
  for (const id of ids) read.add(id);
  if (read.size > demoObservationFlagLimit) return null;
  return { generation, read };
}

export function createMemoryDemoObservationFlagStore(): DemoObservationFlagStore {
  const values = new Map<string, DemoObservationFlags>();
  return {
    load(owner) {
      return values.get(owner);
    },
    mark(owner, generation, ids) {
      const current = values.get(owner);
      if (current === undefined && values.size >= demoObservationOwnerLimit)
        return false;
      const next = nextDemoObservationFlags(current, generation, ids);
      if (next === null) return false;
      values.set(owner, next);
      return true;
    },
  };
}
