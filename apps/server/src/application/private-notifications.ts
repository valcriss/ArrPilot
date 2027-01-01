import { calendarNotificationCodes } from "@arrpilot/database";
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
  calendar: notificationMode.optional(),
  downloadEvents: z
    .array(
      z.strictObject({
        channel: z.enum(["internal", "smtp", "webhook"]),
        mode: notificationMode,
      }),
    )
    .max(3)
    .optional(),
  calendarEvents: z
    .array(
      z.strictObject({
        code: z.enum(calendarNotificationCodes),
        channel: z.enum(["internal", "smtp", "webhook"]),
        mode: notificationMode,
      }),
    )
    .max(15)
    .optional(),
});
const mediaId = z.int().positive().max(2147483647);
const ordinal = z.int().nonnegative().max(2147483647);
const observedDate = z
  .string()
  .refine(
    (v) =>
      Number.isFinite(Date.parse(v)) &&
      (v.length === 10
        ? new Date(Date.parse(v)).toISOString().slice(0, 10) === v
        : v.length === 24 && new Date(Date.parse(v)).toISOString() === v),
  );
const calendarDetail = z
  .strictObject({
    mediaKind: z.enum(["episode", "movie"]),
    nativeId: mediaId,
    seriesId: mediaId.nullable(),
    seasonNumber: ordinal.nullable(),
    episodeNumber: ordinal.nullable(),
    label: z
      .string()
      .min(1)
      .max(160)
      .refine((v) => !/\p{C}/u.test(v)),
    dateKind: z.enum(["air", "cinema", "digital", "physical"]).nullable(),
    previousDate: observedDate.nullable(),
    currentDate: observedDate.nullable(),
  })
  .refine((v) =>
    v.mediaKind === "episode"
      ? v.seriesId !== null &&
        v.seasonNumber !== null &&
        v.episodeNumber !== null
      : v.seriesId === null &&
        v.seasonNumber === null &&
        v.episodeNumber === null,
  );

export const notificationEvent = z.strictObject({
  id: z.uuidv4(),
  source: source.nullable(),
  category: z.enum(["health", "version", "system", "calendar", "download"]),
  code: z.enum([
    "source-incident",
    "native-health-warning",
    "native-health-error",
    "storage-warning",
    "storage-critical",
    "latency-warning",
    "download-queue-blocked",
    "download-queue-failed",
    "download-possible-stagnation",
    "version-update",
    "backup-failed",
    "backup-overdue",
    "backup-proof-missing",
    "web-password-throttled",
    "web-totp-throttled",
    ...calendarNotificationCodes,
  ]),
  transition: z.enum([
    "opened",
    "closed",
    "interrupted",
    "available",
    "condition-ended",
  ]),
  severity: z.enum(["info", "warning", "critical"]),
  observedAtMs: time,
  candidateVersion: z
    .string()
    .regex(/^(?:\d{1,5}\.){3}\d{1,5}$/u)
    .nullable(),
  readAtMs: time.nullable(),
  calendarDetail: calendarDetail.optional(),
});
const collectionWindow = z
  .strictObject({
    status: z.enum(["claimed", "observed", "partial", "unavailable"]),
    observedAtMs: time,
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    rowCount: z.int().min(0).max(512).nullable(),
    stale: z.boolean(),
  })
  .refine(
    (v) =>
      v.from <= v.to &&
      (v.status === "claimed" || v.status === "unavailable"
        ? v.rowCount === null
        : v.rowCount !== null),
  );
export const notificationInbox = z.strictObject({
  source,
  observedAtMs: time,
  items: z.array(notificationEvent).max(30),
  unread: count,
  page: z.int().min(1).max(10),
  nextPage: z.int().min(2).max(10).nullable(),
  preferences: notificationPreferences,
  calendarCollection: z
    .strictObject({
      near: collectionWindow.nullable(),
      far: collectionWindow.nullable(),
    })
    .optional(),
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
function matchesCalendarEvent(i: z.infer<typeof notificationEvent>) {
  const d = i.calendarDetail;
  if (
    i.category === "download" ||
    i.code.startsWith("download-") ||
    i.transition === "condition-ended"
  )
    return (
      i.category === "download" &&
      i.code.startsWith("download-") &&
      i.source !== null &&
      !d &&
      i.candidateVersion === null &&
      ["opened", "condition-ended", "interrupted"].includes(i.transition) &&
      i.severity === (i.transition === "opened" ? "warning" : "info")
    );

  if (i.code === "web-password-throttled" || i.code === "web-totp-throttled")
    return (
      i.category === "system" &&
      i.source === null &&
      !d &&
      i.transition === "opened" &&
      i.severity === "warning" &&
      i.candidateVersion === null
    );
  if (i.category !== "calendar")
    return !d && !calendarNotificationCodes.some((c) => c === i.code);
  if (
    !d ||
    i.transition !== "available" ||
    i.severity !== "info" ||
    i.candidateVersion !== null
  )
    return false;
  if (i.code === "calendar-date-changed")
    return (
      d.dateKind !== null &&
      d.previousDate !== null &&
      d.currentDate !== null &&
      d.previousDate !== d.currentDate &&
      (d.mediaKind === "episode" ? d.dateKind === "air" : d.dateKind !== "air")
    );
  if (i.code === "digital-date-declared")
    return (
      d.mediaKind === "movie" &&
      d.dateKind === "digital" &&
      d.previousDate === null &&
      d.currentDate !== null
    );
  if (i.code === "finale-declared")
    return (
      d.mediaKind === "episode" &&
      d.seasonNumber !== null &&
      d.seasonNumber > 0 &&
      d.dateKind === "air" &&
      d.previousDate === null &&
      d.currentDate !== null
    );
  return (
    ((i.code === "episode-file-available" && d.mediaKind === "episode") ||
      (i.code === "movie-file-available" && d.mediaKind === "movie")) &&
    d.dateKind === null &&
    d.previousDate === null &&
    d.currentDate === null
  );
}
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
        matchesCalendarEvent(i) &&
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

export const scopedNotificationCategory = z.enum([
  "health",
  "download",
  "calendar",
]);
export const scopedNotificationDays = z.literal([1, 7, 30, 365]);
export const scopedNotificationPage = z.int().min(1).max(10);
export const scopedNotificationInbox = z
  .strictObject({
    source,
    category: scopedNotificationCategory,
    days: scopedNotificationDays,
    page: scopedNotificationPage,
    observedAtMs: time,
    unread: count,
    items: z.array(notificationEvent).max(30),
    nextPage: scopedNotificationPage.nullable(),
    truncated: z.boolean(),
  })
  .refine(
    (v) =>
      (v.nextPage === null ||
        (v.page < 10 && v.nextPage === v.page + 1 && v.items.length === 30)) &&
      (!v.truncated ||
        (v.page === 10 && v.nextPage === null && v.items.length === 30)) &&
      matchesNotificationEvents(v.items, v.source, v.observedAtMs) &&
      v.items.every(
        (i, index) =>
          i.category === v.category &&
          i.observedAtMs >= v.observedAtMs - v.days * 86400000 &&
          (index === 0 || v.items[index - 1]!.observedAtMs >= i.observedAtMs) &&
          (v.category !== "health" ||
            [
              "source-incident",
              "native-health-warning",
              "native-health-error",
              "storage-warning",
              "storage-critical",
              "latency-warning",
            ].includes(i.code)),
      ) &&
      v.items.filter((i) => i.readAtMs === null).length <= v.unread,
  );
