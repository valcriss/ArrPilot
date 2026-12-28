import { expect, test } from "vitest";
import { createPrivateReadAdmission } from "./private-read-admission.js";

const signal = () => new AbortController().signal;

test("catalogue FIFO shares immediate permits and refuses duplicate actors", async () => {
  const admission = createPrivateReadAdmission();
  admission.add("immediate-one");
  expect(await admission.acquire("catalogue-two", signal())).toBe(true);
  const third = admission.acquire("catalogue-three", signal());
  const fourth = admission.acquire("catalogue-four", signal());
  expect(admission.size).toBe(2);
  expect(admission.has("catalogue-three")).toBe(true);
  expect(await admission.acquire("catalogue-three", signal())).toBe(false);
  expect(() => admission.add("overflow")).toThrow();
  admission.delete("immediate-one");
  expect(await third).toBe(true);
  expect(admission.size).toBe(2);
  admission.delete("catalogue-two");
  expect(await fourth).toBe(true);
  admission.delete("catalogue-two"); // idempotent release
  expect(admission.size).toBe(2);
  admission.delete("catalogue-three");
  admission.delete("catalogue-four");
  expect(admission.size).toBe(0);
});

test("aborted waiters and saturated queue cannot acquire or leak permits", async () => {
  const admission = createPrivateReadAdmission();
  admission.add("first");
  admission.add("second");
  const waiters = Array.from({ length: 8 }, (_, i) => {
    const controller = new AbortController();
    return {
      actor: "waiter-" + i,
      controller,
      result: admission.acquire("waiter-" + i, controller.signal),
    };
  });
  expect(await admission.acquire("overflow", signal())).toBe(false);
  const aborted = waiters[0]!;
  aborted.controller.abort();
  expect(await aborted.result).toBe(false);
  expect(admission.has(aborted.actor)).toBe(false);
  const already = new AbortController();
  already.abort();
  expect(await admission.acquire("already-aborted", already.signal)).toBe(
    false,
  );
  const final = admission.acquire("new-slot", signal());
  admission.delete("first");
  for (const waiter of waiters.slice(1)) {
    expect(await waiter.result).toBe(true);
    expect(admission.size).toBe(2);
    admission.delete(waiter.actor);
  }
  expect(await final).toBe(true);
  admission.delete("new-slot");
  admission.delete("second");
  expect(admission.size).toBe(0);
});
