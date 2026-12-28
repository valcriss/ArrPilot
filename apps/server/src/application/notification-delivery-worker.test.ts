import { expect, test, vi } from "vitest";
import type {
  DeliveryClaim,
  DeliveryPayload,
  DeliveryResult,
} from "@arrpilot/database";
import { parsePrivateNotificationDelivery } from "../infrastructure/private-notification-delivery-file.js";
import { createNotificationDeliveryWorker } from "./notification-delivery-worker.js";
const route = {
  id: "bbb00000-1000-4000-8000-000000000001",
  actorId: "fixture-actor",
  source: null,
  channel: "webhook",
  mode: "daily",
  timeZone: "Europe/Paris",
  hour: 9,
  host: "notify.fixture.invalid",
  address: "10.10.10.10",
  port: 443,
  path: "/events",
  credentialEnvelope: "fictional-envelope",
};
const config = parsePrivateNotificationDelivery({
  version: 1,
  routes: [route],
});
const changed = parsePrivateNotificationDelivery({
  version: 1,
  routes: [{ ...route, hour: 10 }],
});
const binding = config.bindings()[0]!;
const claim: DeliveryClaim = {
  id: "bbb00000-1000-4000-8000-000000000002",
  routeId: route.id,
  routeDigest: binding.digest,
};
const payload: DeliveryPayload = {
  deliveryId: claim.id,
  channel: "webhook",
  mode: "daily",
  windowKey: "daily:2026-12-22",
  truncated: false,
  items: [
    {
      category: "system",
      code: "backup-failed",
      transition: "opened",
      severity: "critical",
      observedAtMs: 1797970000000,
      candidateVersion: null,
    },
  ],
};
function fixture() {
  const calls: string[] = [];
  const store = {
    enqueueNotificationDeliveries: vi.fn(async () => {
      calls.push("enqueue");
      return 1;
    }),
    claimNotificationDelivery: vi
      .fn<() => Promise<DeliveryClaim | null>>()
      .mockResolvedValueOnce(claim)
      .mockResolvedValue(null),
    admitNotificationDelivery: vi.fn(async () => {
      calls.push("admit");
      return payload;
    }),
    checkNotificationDispatch: vi.fn(async () => {
      calls.push("guard");
      return true;
    }),
    finishNotificationDelivery: vi.fn(
      async (_id: string, _digest: Uint8Array, result: DeliveryResult) => {
        calls.push(result.outcome);
        return true;
      },
    ),
  };
  const readConfig = vi.fn(async () => config);
  const transport = vi.fn(
    async (
      _route: unknown,
      _payload: DeliveryPayload,
      guard: () => Promise<boolean>,
    ): Promise<DeliveryResult> => {
      calls.push("transport");
      return (await guard())
        ? { outcome: "accepted" }
        : { outcome: "cancelled" };
    },
  );
  const worker = createNotificationDeliveryWorker({
    store,
    readConfig,
    transport,
  });
  return { calls, store, readConfig, transport, worker };
}
test("a fresh config and durable admission precede transport; exact guard and receipt", async () => {
  const f = fixture();
  await f.worker(new AbortController().signal);
  expect(f.calls).toEqual([
    "enqueue",
    "admit",
    "guard",
    "transport",
    "guard",
    "accepted",
  ]);
  expect(f.transport).toHaveBeenCalledTimes(1);
  expect(f.store.finishNotificationDelivery.mock.calls[0]?.[0]).toBe(claim.id);
  expect(f.store.finishNotificationDelivery.mock.calls[0]?.[1]).toHaveLength(
    32,
  );
});
test("missing operator configuration pauses; changed mount or revoked grant blocks transport", async () => {
  const f = fixture();
  f.readConfig.mockRejectedValueOnce(Error("fixture unavailable"));
  await f.worker(new AbortController().signal);
  expect(f.store.enqueueNotificationDeliveries).not.toHaveBeenCalled();
  f.readConfig.mockResolvedValueOnce(config).mockResolvedValueOnce(changed);
  await f.worker(new AbortController().signal);
  expect(f.store.admitNotificationDelivery).not.toHaveBeenCalled();
  expect(f.transport).not.toHaveBeenCalled();
  const g = fixture();
  g.store.checkNotificationDispatch.mockResolvedValueOnce(false);
  await g.worker(new AbortController().signal);
  expect(g.transport).not.toHaveBeenCalled();
  expect(g.calls.at(-1)).toBe("cancelled");
});
test("a transport exception remains unknown rather than retryable", async () => {
  const f = fixture();
  f.transport.mockRejectedValueOnce(Error("uncertain"));
  await f.worker(new AbortController().signal);
  expect(f.calls.at(-1)).toBe("unknown");
});
