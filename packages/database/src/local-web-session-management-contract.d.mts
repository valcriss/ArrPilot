export type LocalWebSessionItem = Readonly<{
  id: string;
  createdAtMs: number;
  lastActivityAtMs: number;
  absoluteExpiresAtMs: number;
  current: boolean;
}>;
export type LocalWebSessionList = Readonly<{
  page: number;
  total: number;
  items: readonly LocalWebSessionItem[];
}>;
export type LocalWebSessionRevocation = Readonly<{
  current: boolean;
  changed: number;
}>;
export type LocalWebSessionTarget =
  Readonly<{ id: string }> | Readonly<{ all: true }>;
