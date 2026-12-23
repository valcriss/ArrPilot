import { expect, test, vi } from "vitest";
import { createPrivateSchedulerInventory } from "./private-scheduler-inventory.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const at = 1800000000000;
const output = {
  source,
  observedAtMs: at,
  rules: [],
  rulesTruncated: false,
  windows: [],
  windowsTruncated: false,
};
test("read inventory revalidates OAuth before and after snapshot, strict identity and no secret-bearing extensions", async () => {
  const read = vi
    .fn<
      Parameters<
        typeof createPrivateSchedulerInventory
      >[0]["readSchedulerInventory"]
    >()
    .mockResolvedValue(output);
  const call = createPrivateSchedulerInventory({
    readSchedulerInventory: read,
  });
  const signal = new AbortController().signal;
  const permitted = vi.fn(async () => true);
  expect(
    await call("account", { source }, { signal, stillSignedIn: permitted }),
  ).toEqual(output);
  expect(read).toHaveBeenCalledWith("account", source);
  permitted.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(
    await call("account", { source }, { signal, stillSignedIn: permitted }),
  ).toBeNull();
  read.mockResolvedValueOnce({
    ...output,
    source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
  });
  expect(
    await call("account", { source }, { signal, stillSignedIn: permitted }),
  ).toBeNull();
  read.mockResolvedValueOnce({
    ...output,
    secret: "never return",
  } as typeof output);
  expect(
    await call("account", { source }, { signal, stillSignedIn: permitted }),
  ).toBeNull();
  const calls = read.mock.calls.length;
  expect(
    await call(
      "account",
      { source, action: "cancel" },
      { signal, stillSignedIn: permitted },
    ),
  ).toBeNull();
  expect(
    await call(
      "account",
      { source },
      { signal: AbortSignal.abort(), stillSignedIn: permitted },
    ),
  ).toBeNull();
  expect(read).toHaveBeenCalledTimes(calls);
});
