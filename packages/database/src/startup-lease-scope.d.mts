export function createStartupLeaseScope(
  releaseLease: () => void | Promise<void>,
): {
  run<T>(operation: () => T | Promise<T>): Promise<T>;
  runBackup<T>(operation: () => T | Promise<T>): Promise<T>;
  release(): Promise<void>;
};
