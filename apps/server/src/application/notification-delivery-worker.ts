import { createHash, randomBytes } from "node:crypto";
import type {
  acquireStartupDatabase,
  DeliveryPayload,
  DeliveryResult,
} from "@arrpilot/database";
import type {
  PrivateNotificationDelivery,
  PrivateNotificationRoute,
} from "../infrastructure/private-notification-delivery-file.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "enqueueNotificationDeliveries"
  | "claimNotificationDelivery"
  | "admitNotificationDelivery"
  | "checkNotificationDispatch"
  | "finishNotificationDelivery"
>;
type Transport = (
  route: PrivateNotificationRoute,
  payload: DeliveryPayload,
  guard: () => Promise<boolean>,
  signal: AbortSignal,
) => Promise<DeliveryResult>;
/** A single bounded serialized worker. No send capability is constructed until
 * trusted local operator config and the exact durable MFA approval/current
 * recipient grant agree. The digest is an internal one-use claim receipt,
 * never a wire header or a credential. */
export function createNotificationDeliveryWorker({
  store,
  readConfig,
  transport,
}: {
  store: Store;
  readConfig: () => Promise<PrivateNotificationDelivery>;
  transport: Transport;
}) {
  let active = false;
  return async (signal: AbortSignal) => {
    if (active || signal.aborted) return;
    active = true;
    try {
      let configuration: PrivateNotificationDelivery;
      try {
        configuration = await readConfig();
      } catch {
        return;
      } // unavailable config pauses delivery
      if (signal.aborted) return;
      await store.enqueueNotificationDeliveries(configuration.bindings());
      for (let index = 0; index < 4 && !signal.aborted; index++) {
        const token = randomBytes(32);
        const digest = createHash("sha256")
          .update("arrpilot:notification-claim:v1:")
          .update(token)
          .digest();
        token.fill(0);
        try {
          const claim = await store.claimNotificationDelivery(
            configuration.bindings(),
            digest,
          );
          if (!claim) return;
          const route = configuration.find(claim.routeId);
          if (
            !route ||
            route.binding.digest !== claim.routeDigest ||
            signal.aborted
          )
            continue;
          // Admission is durable before connecting. Re-read the operator file
          // at every guard rather than treating an old approved mount as current.
          let current: PrivateNotificationDelivery;
          try {
            current = await readConfig();
          } catch {
            continue;
          }
          if (current.find(claim.routeId)?.binding.digest !== claim.routeDigest)
            continue;
          const payload = await store.admitNotificationDelivery(
            route.binding,
            claim.id,
            digest,
          );
          if (!payload) continue;
          const guard = async () => {
            if (signal.aborted) return false;
            try {
              const fresh = await readConfig();
              return (
                !signal.aborted &&
                fresh.find(claim.routeId)?.binding.digest ===
                  claim.routeDigest &&
                (await store.checkNotificationDispatch(
                  route.binding,
                  claim.id,
                  digest,
                )) &&
                !signal.aborted
              );
            } catch {
              return false;
            }
          };
          let result: DeliveryResult;
          if (!(await guard())) result = { outcome: "cancelled" };
          else {
            try {
              result = await transport(route, payload, guard, signal);
            } catch {
              result = { outcome: "unknown" };
            }
          }
          // No automatic replay if this receipt cannot be persisted: the
          // dispatching row is quarantined on a later cycle or restart.
          await store.finishNotificationDelivery(claim.id, digest, result);
        } finally {
          digest.fill(0);
        }
      }
    } finally {
      active = false;
    }
  };
}
