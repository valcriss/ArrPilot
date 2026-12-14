import { expect, it, vi } from "vitest";
import { createDemoReadAdmission } from "./demo-read-admission.js";

const permitted = async () => true;
const denied = async () => false;
const signal = () => new AbortController().signal;
const result = { status: "available", candidates: [] };
const read = async () => result;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("enforces account, source and global limits without giving unauthorized callers information", async () => {
  const admit = createDemoReadAdmission();
  const hold = deferred<typeof result>();
  const inflight = [
    admit("alice", "main", signal(), permitted, () => hold.promise),
    admit("alice", "main", signal(), permitted, () => hold.promise),
    admit("bob", "main", signal(), permitted, () => hold.promise),
  ];
  expect(await admit("alice", "east", signal(), permitted, read)).toEqual({
    status: "limited",
    reason: "account-limit",
  });
  expect(await admit("carol", "main", signal(), denied, read)).toEqual({
    status: "unavailable",
  });
  expect(await admit("carol", "main", signal(), permitted, read)).toEqual({
    status: "limited",
    reason: "source-limit",
  });
  expect(await admit("carol", "east", signal(), permitted, read)).toEqual(
    result,
  );
  for (const [user, source] of [
    ["carol", "east"],
    ["carol", "east"],
    ["eve", "east"],
    ["dan", "west"],
    ["eve", "west"],
  ] as const)
    inflight.push(admit(user, source, signal(), permitted, () => hold.promise));
  expect(await admit("frank", "third", signal(), permitted, read)).toEqual({
    status: "limited",
    reason: "service-limit",
  });
  hold.resolve(result);
  expect(await Promise.all(inflight)).toEqual(Array(8).fill(result));
  expect(await admit("alice", "main", signal(), permitted, read)).toEqual(
    result,
  );
});

it("cancels the reader, preserves an occupied slot until cleanup, and reports empty separately", async () => {
  const admit = createDemoReadAdmission();
  const stop = new AbortController();
  const started = deferred<void>();
  const cleanup = deferred<typeof result>();
  let interrupted = false;
  const held = admit("alice", "main", stop.signal, permitted, (inner) => {
    inner.addEventListener(
      "abort",
      () => {
        interrupted = true;
      },
      { once: true },
    );
    started.resolve();
    return cleanup.promise;
  });
  const second = deferred<typeof result>();
  const other = admit(
    "alice",
    "main",
    signal(),
    permitted,
    () => second.promise,
  );
  await started.promise;
  stop.abort();
  expect(await held).toEqual({ status: "cancelled" });
  expect(interrupted).toBe(true);
  expect(await admit("alice", "west", signal(), permitted, read)).toEqual({
    status: "limited",
    reason: "account-limit",
  });
  cleanup.resolve(result);
  await vi.waitFor(async () =>
    expect(await admit("alice", "west", signal(), permitted, read)).toEqual(
      result,
    ),
  );
  second.resolve(result);
  await other;
  expect(await admit("alice", "main", stop.signal, permitted, read)).toEqual({
    status: "cancelled",
  });
});

it("returns a distinct timeout, stops cooperative work, and rechecks authorization before returning a result", async () => {
  vi.useFakeTimers();
  try {
    const admit = createDemoReadAdmission({ deadlineMs: 90 });
    const slow = admit(
      "alice",
      "main",
      signal(),
      permitted,
      (active) =>
        new Promise((resolve) => {
          active.addEventListener("abort", () => resolve(result), {
            once: true,
          });
        }),
    );
    await vi.advanceTimersByTimeAsync(90);
    expect(await slow).toEqual({ status: "timed-out" });
    let enabled = true;
    expect(
      await admit(
        "alice",
        "main",
        signal(),
        async () => enabled,
        async () => {
          enabled = false;
          return result;
        },
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await admit("alice", "main", signal(), permitted, async () => {
        throw Error("offline");
      }),
    ).toEqual({ status: "unavailable" });
    expect(await admit("alice", "main", signal(), permitted, read)).toEqual(
      result,
    );
  } finally {
    vi.useRealTimers();
  }
});
