export type NotificationCategory = "health" | "version" | "system";
export type NotificationMode = "individual" | "daily" | "weekly" | "none";
export type NotificationSeverity = "info" | "warning" | "critical";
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
  | "backup-proof-missing";
export type NotificationEvent = Readonly<{
  id: string;
  source: string | null;
  category: NotificationCategory;
  code: NotificationCode;
  transition: "opened" | "closed" | "interrupted" | "available";
  severity: NotificationSeverity;
  observedAtMs: number;
  candidateVersion: string | null;
  readAtMs: number | null;
}>;
export type NotificationQuery = Readonly<{
  source: string;
  days: 1 | 7 | 30 | 365;
  page: number;
  unreadOnly: boolean;
  category?: "health" | "version";
  severity?: NotificationSeverity;
}>;
export type NotificationInbox = Readonly<{
  source: string;
  observedAtMs: number;
  items: readonly NotificationEvent[];
  unread: number;
  page: number;
  nextPage: number | null;
  preferences: Readonly<{
    health: NotificationMode;
    version: NotificationMode;
  }>;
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
