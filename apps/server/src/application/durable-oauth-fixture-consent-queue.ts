/** Serialize the fixture's independent client consent checks through the
 * one installation lease. Never replay a rejected operation; queue overflow
 * and shutdown fail closed, and each awaited operation revalidates live state. */
export function createBoundedFixtureConsentQueue(limit = 32) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 32)
    throw new Error("Invalid fixture consent queue capacity");
  let closed = false;
  let pending = 0;
  let tail = Promise.resolve();
  return Object.freeze({
    async run<T>(refused: T, operation: () => T | Promise<T>): Promise<T> {
      if (closed || pending >= limit) return refused;
      pending++;
      const result = tail.then(async () => {
        if (closed) return refused;
        try {
          const value = await operation();
          return closed ? refused : value;
        } catch {
          return refused;
        }
      });
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      try {
        return await result;
      } finally {
        pending--;
      }
    },
    close() {
      closed = true;
    },
  });
}
