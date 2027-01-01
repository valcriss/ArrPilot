import type { DownloadIncidentCode } from "./arr-incident-centre-types.js";
import type {
  CalendarNotificationCode,
  CalendarNotificationChannel,
  CalendarNotificationDetail,
} from "./local-calendar-notification-types.js";
export type NotificationCategory =
  "health" | "version" | "system" | "calendar" | "download";
export type NotificationMode = "individual" | "daily" | "weekly" | "none";
export type NotificationSeverity = "info" | "warning" | "critical";
export const securityNotificationCodes = [
  "web-password-throttled",
  "web-totp-throttled",
] as const;
export type SecurityNotificationCode =
  (typeof securityNotificationCodes)[number];
export type NotificationCode =
  | "source-incident"
  | "native-health-warning"
  | "native-health-error"
  | "storage-warning"
  | "storage-critical"
  | "latency-warning"
  | "version-update"
  | "backup-failed"
  | "backup-overdue"
  | "backup-proof-missing"
  | DownloadIncidentCode
  | CalendarNotificationCode
  | SecurityNotificationCode;
export type NotificationEvent = Readonly<{
  id: string;
  source: string | null;
  category: NotificationCategory;
  code: NotificationCode;
  transition:
    "opened" | "closed" | "interrupted" | "available" | "condition-ended";
  severity: NotificationSeverity;
  observedAtMs: number;
  candidateVersion: string | null;
  readAtMs: number | null;
  calendarDetail?: CalendarNotificationDetail;
}>;
export type NotificationQuery = Readonly<{
  source: string;
  days: 1 | 7 | 30 | 365;
  page: number;
  unreadOnly: boolean;
  category?: "health" | "version" | "calendar" | "download";
  severity?: NotificationSeverity;
  code?: CalendarNotificationCode;
}>;
export type CalendarNotificationPreference = Readonly<{
  code: CalendarNotificationCode;
  channel: CalendarNotificationChannel;
  mode: NotificationMode;
}>;
export type NotificationPreferences = Readonly<{
  health: NotificationMode;
  version: NotificationMode;
  calendar?: NotificationMode;
  calendarEvents?: readonly CalendarNotificationPreference[];
  downloadEvents?: readonly Readonly<{
    channel: CalendarNotificationChannel;
    mode: NotificationMode;
  }>[];
}>;
export type CalendarCollectionWindow = Readonly<{
  status: "claimed" | "observed" | "partial" | "unavailable";
  observedAtMs: number;
  from: string;
  to: string;
  rowCount: number | null;
  stale: boolean;
}>;
export type CalendarCollectionSummary = Readonly<{
  near: CalendarCollectionWindow | null;
  far: CalendarCollectionWindow | null;
}>;
export type NotificationInbox = Readonly<{
  source: string;
  observedAtMs: number;
  items: readonly NotificationEvent[];
  unread: number;
  page: number;
  nextPage: number | null;
  preferences: NotificationPreferences;
  calendarCollection?: CalendarCollectionSummary;
}>;
export type NotificationDigest = Readonly<{
  source: string;
  observedAtMs: number;
  period: "daily" | "weekly";
  timeZone: string;
  fromLocalDate: string;
  throughLocalDate: string;
  count: number;
  unread: number;
  items: readonly NotificationEvent[];
  truncated: boolean;
}>;

export type ScopedSourceNotificationInbox = Readonly<{
  source: string;
  category: "health" | "download" | "calendar";
  days: 1 | 7 | 30 | 365;
  observedAtMs: number;
  page: number;
  unread: number;
  items: readonly NotificationEvent[];
  nextPage: number | null;
  truncated: boolean;
}>;
