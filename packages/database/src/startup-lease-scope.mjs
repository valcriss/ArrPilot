function failure(code) {
  return Object.assign(new Error(code), { code });
}

/** Keeps the actual exclusive lease until a single in-flight operation settles. */
export function createStartupLeaseScope(releaseLease) {
  let active;
  let closing;

  return {
    run(operation) {
      if (closing !== undefined) {
        return Promise.reject(failure("DATABASE_STARTUP_LEASE_CLOSED"));
      }
      if (active !== undefined) {
        return Promise.reject(failure("DATABASE_STARTUP_OPERATION_BUSY"));
      }

      const result = Promise.resolve().then(operation);
      active = result;
      const clear = () => {
        active = undefined;
      };
      // Clear after either outcome without swallowing the caller's rejection.
      void result.then(clear, clear);
      return result;
    },
    release() {
      if (closing === undefined) {
        // Mark closing synchronously, before waiting for a transaction to drain.
        closing = Promise.allSettled(active === undefined ? [] : [active]).then(
          () => releaseLease(),
        );
      }
      return closing;
    },
  };
}
