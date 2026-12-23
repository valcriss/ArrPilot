import { z } from "zod";
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive(),
  count = z.int().nonnegative();
export const notificationMode = z.enum([
  "individual",
  "daily",
  "weekly",
  "none",
]);
export const notificationPreferences = z.strictObject({
  health: notificationMode,
  version: notificationMode,
});
export const notificationEvent = z.strictObject({
  id: z.uuidv4(),
  source: source.nullable(),
  category: z.enum(["health", "version", "system"]),
  code: z.enum([
    "source-incident",
    "native-health-warning",
    "native-health-error",
    "storage-warning",
    "storage-critical",
    "latency-warning",
    "version-update",
    "backup-failed",
    "backup-overdue",
    "backup-proof-missing",
  ]),
  transition: z.enum(["opened", "closed", "interrupted", "available"]),
  severity: z.enum(["info", "warning", "critical"]),
  observedAtMs: time,
  candidateVersion: z
    .string()
    .regex(/^(?:\d{1,5}\.){3}\d{1,5}$/u)
    .nullable(),
  readAtMs: time.nullable(),
});
export const notificationInbox = z.strictObject({
  source,
  observedAtMs: time,
  items: z.array(notificationEvent).max(30),
  unread: count,
  page: z.int().min(1).max(10),
  nextPage: z.int().min(2).max(10).nullable(),
  preferences: notificationPreferences,
});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
export const notificationDigest = z.strictObject({
  source,
  observedAtMs: time,
  period: z.enum(["daily", "weekly"]),
  timeZone: z.string().max(64),
  fromLocalDate: date,
  throughLocalDate: date,
  count,
  unread: count,
  items: z.array(notificationEvent).max(100),
  truncated: z.boolean(),
});
export const globalNotificationSummary = z.strictObject({
  count,
  unread: count,
  items: z.array(notificationEvent).max(30),
  truncated: z.boolean(),
});
export const notificationQuery = z.strictObject({
  source,
  days: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
    .default(30),
});
export const notificationSource = z.strictObject({ source });
export function matchesNotificationEvents(
  items: z.infer<typeof notificationEvent>[],
  sourceId: string | null,
  now: number,
) {
  return (
    new Set(items.map((i) => i.id)).size === items.length &&
    items.every(
      (i) =>
        i.source === sourceId &&
        i.observedAtMs <= now &&
        (i.readAtMs === null ||
          (i.readAtMs >= i.observedAtMs && i.readAtMs <= now)) &&
        (sourceId === null
          ? i.category === "system"
          : i.category !== "system") &&
        (i.category === "version"
          ? i.code === "version-update" &&
            i.transition === "available" &&
            i.candidateVersion !== null
          : i.candidateVersion === null),
    )
  );
}
