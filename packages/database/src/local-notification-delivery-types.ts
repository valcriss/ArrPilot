import type {
  NotificationCode,
  NotificationCategory,
  NotificationSeverity,
  NotificationEvent,
} from "./local-notification-types.js";
export type DeliveryChannel = "smtp" | "webhook";
export type DeliveryMode = "individual" | "daily" | "weekly";
export type DeliveryRouteBinding = Readonly<{
  id: string;
  digest: string;
  actorId: string;
  source: string | null;
  channel: DeliveryChannel;
  mode: DeliveryMode;
  recipientDigest: string | null;
  timeZone: string;
  hour: number;
}>;
export type DeliveryReceiptState =
  | "pending"
  | "reserved"
  | "dispatching"
  | "accepted"
  | "failed"
  | "unknown"
  | "cancelled";
export type DeliveryTestReceipt = Readonly<{
  id: string;
  state: DeliveryReceiptState;
  createdAtMs: number;
  updatedAtMs: number;
}>;
export type DeliveryRouteReview = Readonly<{
  id: string;
  digest: string;
  channel: DeliveryChannel;
  mode: DeliveryMode;
  approved: boolean;
  activationCurrent: boolean;
  lastTest?: DeliveryTestReceipt | null;
}>;
export type DeliveryItem = Readonly<{
  category: NotificationCategory;
  code: NotificationCode | "delivery-test";
  transition: NotificationEvent["transition"];
  severity: NotificationSeverity;
  observedAtMs: number;
  candidateVersion: string | null;
}>;
export type DeliveryPayload = Readonly<{
  deliveryId: string;
  channel: DeliveryChannel;
  mode: DeliveryMode;
  windowKey: string;
  items: readonly DeliveryItem[];
  truncated: boolean;
}>;
export type DeliveryClaim = Readonly<{
  id: string;
  routeId: string;
  routeDigest: string;
}>;
export type DeliveryResult = Readonly<
  | { outcome: "accepted" }
  | { outcome: "rejected"; retryable: boolean }
  | { outcome: "unavailable"; retryable: boolean }
  | { outcome: "unknown" }
  | { outcome: "cancelled" }
>;
export type DeliveryStatistics = Readonly<{
  pending: number;
  reserved: number;
  dispatching: number;
  accepted: number;
  failed: number;
  unknown: number;
  cancelled: number;
}>;
