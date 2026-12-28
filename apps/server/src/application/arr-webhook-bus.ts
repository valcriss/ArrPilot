import {
  webhookObservation,
  type WebhookObservation,
} from "./arr-webhook-hints.js";
/** Installation-local latest safe read observation, not an event journal. */
export function createArrWebhookBus() {
  const snapshots = new Map<string, Readonly<WebhookObservation>>();
  return {
    publish(observation: WebhookObservation) {
      if (!snapshots.has(observation.sourceId) && snapshots.size >= 16) return;
      const parsed = webhookObservation.safeParse(observation);
      if (parsed.success)
        snapshots.set(observation.sourceId, Object.freeze(parsed.data));
    },
    read(sourceId: string, activationId: string) {
      const item = snapshots.get(sourceId);
      return item?.activationId === activationId ? item : null;
    },
    clear() {
      snapshots.clear();
    },
  };
}
