const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const id = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    v,
  );
const timestamp = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length <= 30 &&
  Number.isFinite(Date.parse(v)) &&
  Date.parse(v) > 0;
const mediaId = (v: unknown): v is number =>
  count(v) && v > 0 && v <= 2147483647;
export const receiptOperations = ["release-grab", "targeted-search"] as const;
export type ReceiptOperation = (typeof receiptOperations)[number];
export const receiptStates = [
  "reserved",
  "dispatching",
  "accepted",
  "rejected",
  "outcome-unknown",
  "cancelled-before-dispatch",
] as const;
export type ReceiptState = (typeof receiptStates)[number];
export type ReceiptCursor = { createdAtMs: number; operationId: string };
type Receipt = {
  operationId: string;
  operation: ReceiptOperation;
  state: ReceiptState;
  channel: "web" | "mcp" | "scheduler";
  createdAt: string;
  target: string;
  reconciliation: string | null;
};
export type ReceiptView = {
  rows: Receipt[];
  next: ReceiptCursor | null;
  total: number;
  accepted: number;
  unknown: number;
};
export function parseBusinessReceipts(
  raw: unknown,
  source: string,
  operation: ReceiptOperation | null,
  after: ReceiptCursor | null,
): ReceiptView | null {
  if (
    !record(raw) ||
    raw.state !== "journal" ||
    !Array.isArray(raw.receipts) ||
    raw.receipts.length > 20 ||
    !record(raw.summary)
  )
    return null;
  const summary = raw.summary;
  if (
    summary.scope !== "owned-source-intents-created-in-window" ||
    summary.days !== 30 ||
    summary.operation !== (operation ?? "all") ||
    summary.transfer !== "not-checked" ||
    summary.file !== "not-checked" ||
    !count(summary.total) ||
    !record(summary.states) ||
    !record(summary.sourceBindings) ||
    summary.sourceBindings["current-activation"] !== summary.total ||
    summary.sourceBindings.changed !== 0 ||
    summary.sourceBindings.unknown !== 0 ||
    !receiptStates.every((s) =>
      count(
        summary.states instanceof Object &&
          (summary.states as Record<string, unknown>)[s],
      ),
    ) ||
    receiptStates.reduce(
      (n, s) => n + Number((summary.states as Record<string, unknown>)[s]),
      0,
    ) !== summary.total
  )
    return null;
  const rows: Receipt[] = [];
  let previous = after;
  for (const r of raw.receipts) {
    if (
      !record(r) ||
      !id(r.operationId) ||
      r.sourceId !== source ||
      r.sourceBinding !== "current-activation" ||
      !receiptOperations.includes(r.operation as ReceiptOperation) ||
      (operation !== null && r.operation !== operation) ||
      !receiptStates.includes(r.state as ReceiptState) ||
      (r.channel !== "web" &&
        r.channel !== "mcp" &&
        r.channel !== "scheduler") ||
      !timestamp(r.createdAt) ||
      r.transfer !== "not-checked" ||
      r.file !== "not-checked" ||
      !record(r.target)
    )
      return null;
    const c = {
      createdAtMs: Date.parse(r.createdAt),
      operationId: r.operationId,
    };
    if (
      previous &&
      (c.createdAtMs < previous.createdAtMs ||
        (c.createdAtMs === previous.createdAtMs &&
          c.operationId <= previous.operationId))
    )
      return null;
    previous = c;
    const t = r.target;
    const target =
      t.kind === "film" && mediaId(t.movieId) && mediaId(t.tmdbId)
        ? `#${t.movieId} · TMDB ${t.tmdbId}`
        : t.kind === "episode" &&
            mediaId(t.seriesId) &&
            mediaId(t.episodeId) &&
            count(t.seasonNumber) &&
            mediaId(t.episodeNumber)
          ? `#${t.seriesId} · S${t.seasonNumber}E${t.episodeNumber} (#${t.episodeId})`
          : null;
    if (!target) return null;
    let reconciliation: string | null = null;
    if (r.reconciliation !== undefined) {
      if (
        !record(r.reconciliation) ||
        r.state !== "accepted" ||
        r.operation !== "targeted-search" ||
        r.reconciliation.evidence !==
          "current-activation-terminal-native-command" ||
        !["completed", "failed", "aborted", "cancelled"].includes(
          String(r.reconciliation.status),
        )
      )
        return null;
      reconciliation = String(r.reconciliation.status);
    }
    rows.push({
      operationId: r.operationId,
      operation: r.operation as ReceiptOperation,
      state: r.state as ReceiptState,
      channel: r.channel,
      createdAt: r.createdAt,
      target,
      reconciliation,
    });
  }
  let next: ReceiptCursor | null = null;
  if (raw.next !== null) {
    if (
      !record(raw.next) ||
      rows.length !== 20 ||
      raw.next.createdAtMs !== previous?.createdAtMs ||
      raw.next.operationId !== previous?.operationId ||
      !previous
    )
      return null;
    next = previous;
  }
  return {
    rows,
    next,
    total: summary.total,
    accepted: Number(summary.states.accepted),
    unknown: Number(summary.states["outcome-unknown"]),
  };
}
export const notificationCategories = [
  "health",
  "download",
  "calendar",
] as const;
export type NotificationCategory = (typeof notificationCategories)[number];
const codes = {
  health: [
    "source-incident",
    "native-health-warning",
    "native-health-error",
    "storage-warning",
    "storage-critical",
    "latency-warning",
  ],
  download: [
    "download-queue-blocked",
    "download-queue-failed",
    "download-possible-stagnation",
  ],
  calendar: [
    "calendar-date-changed",
    "episode-file-available",
    "movie-file-available",
    "digital-date-declared",
    "finale-declared",
  ],
};
type Notice = {
  id: string;
  code: string;
  transition: string;
  severity: string;
  observedAtMs: number;
  unread: boolean;
  label: string | null;
  before: string | null;
  after: string | null;
};
export type NotificationsView = {
  rows: Notice[];
  page: number;
  nextPage: number | null;
  truncated: boolean;
  unread: number;
  observedAtMs: number;
};
export function parseScopedNotifications(
  raw: unknown,
  source: string,
  category: NotificationCategory,
  days: number,
  page: number,
): NotificationsView | null {
  if (
    !record(raw) ||
    raw.state !== "source-notification-inbox" ||
    !record(raw.result)
  )
    return null;
  const r = raw.result;
  if (
    r.source !== source ||
    r.category !== category ||
    r.days !== days ||
    r.page !== page ||
    !count(r.observedAtMs) ||
    r.observedAtMs < 1 ||
    r.observedAtMs > Date.now() ||
    !count(r.unread) ||
    !Array.isArray(r.items) ||
    r.items.length > 30 ||
    typeof r.truncated !== "boolean" ||
    (r.nextPage !== null &&
      (page >= 10 || r.nextPage !== page + 1 || r.items.length !== 30)) ||
    (r.truncated &&
      (page !== 10 || r.nextPage !== null || r.items.length !== 30))
  )
    return null;
  const rows: Notice[] = [];
  for (const n of r.items) {
    if (
      !record(n) ||
      !id(n.id) ||
      rows.some((x) => x.id === n.id) ||
      n.source !== source ||
      n.category !== category ||
      typeof n.code !== "string" ||
      !codes[category].includes(n.code) ||
      ![
        "opened",
        "closed",
        "interrupted",
        "available",
        "condition-ended",
      ].includes(String(n.transition)) ||
      !["info", "warning", "critical"].includes(String(n.severity)) ||
      !count(n.observedAtMs) ||
      n.observedAtMs > r.observedAtMs ||
      n.observedAtMs < r.observedAtMs - days * 86400000 ||
      (rows.length && rows[rows.length - 1]!.observedAtMs < n.observedAtMs) ||
      (n.readAtMs !== null &&
        (!count(n.readAtMs) ||
          n.readAtMs < n.observedAtMs ||
          n.readAtMs > r.observedAtMs)) ||
      n.candidateVersion !== null
    )
      return null;
    let label: string | null = null,
      before: string | null = null,
      after: string | null = null;
    if (category === "calendar") {
      const d = n.calendarDetail;
      if (
        !record(d) ||
        typeof d.label !== "string" ||
        !d.label.length ||
        d.label.length > 160 ||
        /\p{C}/u.test(d.label) ||
        n.transition !== "available" ||
        n.severity !== "info" ||
        (d.previousDate !== null && !timestamp(d.previousDate)) ||
        (d.currentDate !== null && !timestamp(d.currentDate))
      )
        return null;
      label = d.label;
      before = d.previousDate as string | null;
      after = d.currentDate as string | null;
    } else if (n.calendarDetail !== undefined) return null;
    rows.push({
      id: n.id,
      code: n.code,
      transition: String(n.transition),
      severity: String(n.severity),
      observedAtMs: n.observedAtMs,
      unread: n.readAtMs === null,
      label,
      before,
      after,
    });
  }
  if (rows.filter((n) => n.unread).length > r.unread) return null;
  return {
    rows,
    page,
    nextPage: r.nextPage as number | null,
    truncated: r.truncated,
    unread: r.unread,
    observedAtMs: r.observedAtMs,
  };
}
