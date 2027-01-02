import {
  parseBusinessReceipts,
  parseScopedNotifications,
  receiptOperations,
  notificationCategories,
  type ReceiptOperation,
  type ReceiptCursor,
  type ReceiptView,
  type NotificationCategory,
  type NotificationsView,
} from "./private-business-receipts-contract";
import {
  parseBusinessHistory,
  parseBusinessDiagnostics,
  parseBusinessIncidents,
  historyEvents,
  type HistoryFilter,
  type HistoryView,
  type DiagnosticsView,
  type IncidentsView,
} from "./private-business-observations-contract";
import { observationLabel } from "./private-business-observation-copy";
import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import type { Copy, Locale, Message } from "./i18n";

type ViewProps = {
  context: BusinessContext;
  t: Copy;
  locale: Locale;
  onDenied: () => void;
  beginRead: () => () => void;
};
const connectionPath = "/api/v1/local/active-arr-connections",
  reviewPath = "/api/v1/local/active-arr-review";
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const day = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const time = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
const pageIndex = (v: unknown): v is number => count(v) && v > 0;
type ReadState<T> =
  | { kind: "idle" | "loading" | "error" | "denied" | "unavailable" }
  | { kind: "ready"; value: T };
type Request<T> = {
  body: Record<string, unknown>;
  parse: (raw: unknown) => T | null;
  review: boolean;
};
export function useBusinessRead<T>(
  context: BusinessContext,
  beginRead: () => () => void,
  onDenied: () => void,
) {
  const [request, setRequest] = useState<Request<T> | null>(null);
  const [state, setState] = useState<ReadState<T>>({ kind: "idle" });
  const denied = useRef(onDenied);
  useEffect(() => {
    denied.current = onDenied;
  }, [onDenied]);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController(),
      finish = beginRead();
    const read = async () => {
      setState({ kind: "loading" });
      try {
        const response = await fetch(
          request.review ? reviewPath : connectionPath,
          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              "X-ArrPilot-Csrf": context.csrf,
            },
            body: JSON.stringify(request.body),
          },
        );
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setState({ kind: "denied" });
          window.location.replace("/login");
          return;
        }
        if (response.status === 403 || response.status === 404) {
          setState({ kind: "denied" });
          denied.current();
          return;
        }
        const raw: unknown = response.ok ? await response.json() : null;
        if (controller.signal.aborted) return;
        if (
          record(raw) &&
          (raw.state === "denied" || raw.state === "not-approved")
        ) {
          setState({ kind: "denied" });
          denied.current();
          return;
        }
        if (record(raw) && raw.state === "unavailable") {
          setState({ kind: "unavailable" });
          return;
        }
        const value = request.parse(raw);
        setState(value ? { kind: "ready", value } : { kind: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ kind: "error" });
      } finally {
        finish();
      }
    };
    void read();
    return () => {
      controller.abort();
      finish();
    };
  }, [context, request, beginRead]);
  return {
    state,
    start: (
      body: Request<T>["body"],
      parse: Request<T>["parse"],
      review = false,
    ) => {
      setState({ kind: "loading" });
      setRequest({ body, parse, review });
    },
    reset: () => {
      setRequest(null);
      setState({ kind: "idle" });
    },
  };
}
export function ReadStatus<T>({ state, t }: { state: ReadState<T>; t: Copy }) {
  if (state.kind === "ready") return null;
  const message: Message =
    state.kind === "loading"
      ? "businessLoading"
      : state.kind === "idle"
        ? "businessSelectRead"
        : state.kind === "denied"
          ? "businessDenied"
          : state.kind === "unavailable"
            ? "businessSourceUnavailable"
            : "businessError";
  return (
    <p
      role={
        state.kind === "error" || state.kind === "denied" ? "alert" : "status"
      }
    >
      {t(message)}
    </p>
  );
}
function SelectedSources({
  items,
  selected,
  max,
  disabled,
  t,
  onChange,
}: {
  items: readonly BusinessSource[];
  selected: string[];
  max: number;
  disabled: boolean;
  t: Copy;
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="business-sources">
      <legend>{t("businessChooseSources", { count: max })}</legend>
      {items.map((source) => (
        <label key={source.id}>
          <input
            type="checkbox"
            checked={selected.includes(source.id)}
            disabled={
              disabled ||
              (!selected.includes(source.id) && selected.length >= max)
            }
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, source.id]
                  : selected.filter((id) => id !== source.id),
              )
            }
          />
          {source.name} · {source.kind === "radarr" ? "Radarr" : "Sonarr"}
        </label>
      ))}
    </fieldset>
  );
}

type Stats = {
  observedAt: string;
  partial: boolean;
  copies: number;
  distinct: number;
  unknown: number;
  sourceCounts: { id: string; copies: number | null }[];
};
export function parseBusinessStatistics(
  raw: unknown,
  selected: readonly BusinessSource[],
): Stats | null {
  if (!record(raw) || raw.state !== "library-overview" || !record(raw.result))
    return null;
  const r = raw.result;
  if (
    r.basis !== "selected-source-catalogues-known-external-identities-only" ||
    !time(r.observedAt) ||
    typeof r.partial !== "boolean" ||
    r.physicalStorageTotal !== null ||
    !count(r.observedCopies) ||
    !count(r.knownIdentityCopies) ||
    !count(r.unknownIdentityCopies) ||
    !count(r.knownDistinctWorks) ||
    r.knownIdentityCopies + r.unknownIdentityCopies !== r.observedCopies ||
    r.knownDistinctWorks > r.knownIdentityCopies ||
    !Array.isArray(r.sources) ||
    r.sources.length !== selected.length ||
    selected.length < 1 ||
    selected.length > 2
  )
    return null;
  const sourceCounts: Stats["sourceCounts"] = [];
  for (let i = 0; i < selected.length; i++) {
    const source = selected[i]!,
      value: unknown = r.sources[i];
    if (!record(value) || value.source !== source.id) return null;
    if (value.state === "unavailable") {
      sourceCounts.push({ id: source.id, copies: null });
      continue;
    }
    if (
      value.state !== "observed" ||
      value.kind !== source.kind ||
      !count(value.copies)
    )
      return null;
    sourceCounts.push({ id: source.id, copies: value.copies });
  }
  const observed = sourceCounts.filter((s) => s.copies !== null);
  if (
    !observed.length ||
    r.observedSources !== observed.length ||
    r.partial !== (observed.length !== selected.length) ||
    observed.reduce((n, s) => n + (s.copies ?? 0), 0) !== r.observedCopies
  )
    return null;
  return {
    observedAt: r.observedAt,
    partial: r.partial,
    copies: r.observedCopies,
    distinct: r.knownDistinctWorks,
    unknown: r.unknownIdentityCopies,
    sourceCounts,
  };
}
export function BusinessStatistics({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(
    context.items.slice(0, 1).map((s) => s.id),
  );
  const read = useBusinessRead<Stats>(context, beginRead, onDenied);
  const display = new Intl.NumberFormat(locale);
  const exact = selected
    .map((id) => context.items.find((s) => s.id === id))
    .filter((s): s is BusinessSource => s !== undefined);
  return (
    <Panel title={t("businessStatistics")} note={t("businessStatisticsNote")}>
      <SelectedSources
        items={context.items}
        selected={selected}
        max={2}
        disabled={read.state.kind === "loading"}
        t={t}
        onChange={(ids) => {
          setSelected(ids);
          read.reset();
        }}
      />
      <Button
        disabled={
          !exact.length ||
          exact.length !== selected.length ||
          read.state.kind === "loading"
        }
        onClick={() =>
          read.start(
            {
              action: "library-overview",
              sources: selected,
              page: 1,
              filterKind: "all",
              duplicatesOnly: false,
            },
            (raw) => parseBusinessStatistics(raw, exact),
          )
        }
      >
        {t("businessReadStatistics")}
      </Button>
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          {read.state.value.partial && (
            <p role="status" className="notice">
              {t("businessPartial")}
            </p>
          )}
          <p className="sub">
            {t("businessObservedAt")}{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "short",
              timeStyle: "short",
            }).format(new Date(read.state.value.observedAt))}
          </p>
          <dl className="business-statistics">
            <div>
              <dt>{t("businessCopies")}</dt>
              <dd>{display.format(read.state.value.copies)}</dd>
            </div>
            <div>
              <dt>{t("businessDistinctWorks")}</dt>
              <dd>{display.format(read.state.value.distinct)}</dd>
            </div>
            <div>
              <dt>{t("businessUnknownIdentity")}</dt>
              <dd>{display.format(read.state.value.unknown)}</dd>
            </div>
          </dl>
          <ul className="business-results">
            {read.state.value.sourceCounts.map((item) => (
              <li className="line" key={item.id}>
                <strong>
                  {context.items.find((source) => source.id === item.id)?.name}
                </strong>
                <small>
                  {item.copies === null
                    ? t("businessSourceUnavailable")
                    : display.format(item.copies)}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

const queueLabels = {
  queued: "businessQueueQueued",
  delayed: "businessQueueDelayed",
  downloading: "businessQueueDownloading",
  paused: "businessQueuePaused",
  "import-blocked": "businessQueueImportBlocked",
  "import-pending": "businessQueueImportPending",
  importing: "businessQueueImporting",
  "import-reported": "businessQueueImportReported",
  "transfer-reported-complete": "businessQueueTransferReported",
  "failure-pending": "businessQueueFailurePending",
  failure: "businessQueueFailure",
  ignored: "businessQueueIgnored",
  "client-unavailable": "businessQueueClientUnavailable",
  warning: "businessQueueWarning",
  fallback: "businessQueueFallback",
  unknown: "businessQueueUnknown",
} as const satisfies Record<string, Message>;
type QueueRow = {
  id: number;
  label: string | null;
  state: keyof typeof queueLabels;
  progress: number | null;
};
type QueueView = {
  page: number;
  total: number;
  nextPage: number | null;
  beyondPageLimit: boolean;
  observedAt: string;
  rows: QueueRow[];
};
export function parseBusinessQueue(
  raw: unknown,
  source: BusinessSource,
  page: number,
): QueueView | null {
  if (
    !record(raw) ||
    raw.state !== "observed" ||
    raw.kind !== source.kind ||
    raw.page !== page ||
    !count(raw.totalRecords) ||
    !time(raw.observedAt) ||
    typeof raw.beyondPageLimit !== "boolean" ||
    !(
      raw.nextPage === null ||
      (pageIndex(raw.nextPage) &&
        raw.nextPage === page + 1 &&
        raw.nextPage <= 100)
    ) ||
    !Array.isArray(raw.rows) ||
    raw.rows.length > 25
  )
    return null;
  const rows: QueueRow[] = [];
  for (const item of raw.rows as unknown[]) {
    if (
      !record(item) ||
      !pageIndex(item.queueId) ||
      rows.some((row) => row.id === item.queueId) ||
      !(item.label === null || text(item.label, 300)) ||
      typeof item.state !== "string" ||
      !Object.hasOwn(queueLabels, item.state) ||
      !(
        item.progress === null ||
        (count(item.progress) && item.progress <= 100)
      )
    )
      return null;
    rows.push({
      id: item.queueId,
      label: item.label,
      state: item.state as keyof typeof queueLabels,
      progress: item.progress,
    });
  }
  return {
    page,
    total: raw.totalRecords,
    nextPage: raw.nextPage,
    beyondPageLimit: raw.beyondPageLimit,
    observedAt: raw.observedAt,
    rows,
  };
}
export function BusinessQueue({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(context.items[0]?.id ?? "");
  const source = context.items.find((s) => s.id === selected);
  const read = useBusinessRead<QueueView>(context, beginRead, onDenied);
  function load(page: number) {
    if (source)
      read.start(
        {
          action: "review",
          review: "queue",
          draftId: source.id,
          query: { source: source.id, page },
        },
        (raw) => parseBusinessQueue(raw, source, page),
        true,
      );
  }
  if (!source)
    return (
      <Panel title={t("queue")} note={t("businessQueueNote")}>
        <p role="status">{t("businessNoSources")}</p>
      </Panel>
    );
  return (
    <Panel title={t("queue")} note={t("businessQueueNote")}>
      <div className="business-filters">
        <label>
          {t("instance")}
          <select
            value={selected}
            onChange={(event) => {
              setSelected(event.target.value);
              read.reset();
            }}
            disabled={read.state.kind === "loading"}
          >
            {context.items.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={read.state.kind === "loading"}
          onClick={() => load(1)}
        >
          {t("businessReadQueue")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          <p role="status">{t("result", { count: read.state.value.total })}</p>
          <p className="sub">
            {t("businessObservedAt")}{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "short",
              timeStyle: "short",
            }).format(new Date(read.state.value.observedAt))}
          </p>
          {read.state.value.rows.length === 0 ? (
            <p className="empty" role="status">
              {t("businessQueueEmpty")}
            </p>
          ) : (
            <ul className="business-results">
              {read.state.value.rows.map((row) => (
                <li className="line" key={row.id}>
                  <div>
                    <strong>{row.label ?? t("businessQueueUnlabelled")}</strong>
                    <br />
                    <small>{t(queueLabels[row.state])}</small>
                  </div>
                  {row.progress !== null && (
                    <span>
                      {new Intl.NumberFormat(locale, {
                        style: "percent",
                      }).format(row.progress / 100)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {read.state.value.beyondPageLimit && (
            <p role="status">{t("businessPageUnavailable")}</p>
          )}
          <div className="business-actions">
            {read.state.value.page > 1 && (
              <Button
                onClick={() =>
                  load(
                    read.state.kind === "ready" ? read.state.value.page - 1 : 1,
                  )
                }
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {read.state.value.nextPage !== null && (
              <Button
                onClick={() => {
                  if (
                    read.state.kind === "ready" &&
                    read.state.value.nextPage !== null
                  )
                    load(read.state.value.nextPage);
                }}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

type CalendarCopy = {
  source: string;
  title: string;
  description: string;
  day: string;
  episode: boolean;
  season?: number;
  number?: number;
  releaseKind?: "theatricalOn" | "digitalOn" | "physicalOn";
};
type CalendarGroup = {
  day: string;
  differentDates: boolean;
  copies: CalendarCopy[];
};
type CalendarView = {
  state: "observed" | "partial" | "unavailable";
  groups: CalendarGroup[];
  total: number;
  page: number;
  nextPage: number | null;
  unavailable: string[];
};
export function parseBusinessCalendar(
  raw: unknown,
  selected: readonly BusinessSource[],
  from: string,
  to: string,
  wantedPage: number,
): CalendarView | null {
  if (!record(raw) || raw.state !== "grouped-calendar" || !record(raw.result))
    return null;
  const r = raw.result;
  if (
    r.basis !== "canonical-source-declared-events-only" ||
    (r.state !== "observed" &&
      r.state !== "partial" &&
      r.state !== "unavailable") ||
    r.page !== wantedPage ||
    !count(r.totalMatches) ||
    !count(r.totalCopies) ||
    !(
      r.nextPage === null ||
      (pageIndex(r.nextPage) && r.nextPage === wantedPage + 1)
    ) ||
    !Array.isArray(r.sources) ||
    r.sources.length !== selected.length ||
    selected.length < 1 ||
    selected.length > 4 ||
    !Array.isArray(r.groups) ||
    r.groups.length > 20
  )
    return null;
  const available = new Map<string, BusinessSource>(),
    unavailable: string[] = [];
  for (let i = 0; i < selected.length; i++) {
    const s = selected[i]!,
      item: unknown = r.sources[i];
    if (!record(item) || item.source !== s.id || item.kind !== s.kind)
      return null;
    if (item.state === "unavailable" && item.events === null)
      unavailable.push(s.id);
    else if (item.state === "observed" && count(item.events))
      available.set(s.id, s);
    else return null;
  }
  if (
    r.state !==
    (available.size === 0
      ? "unavailable"
      : unavailable.length
        ? "partial"
        : "observed")
  )
    return null;
  const groups: CalendarGroup[] = [];
  for (const item of r.groups as unknown[]) {
    if (
      !record(item) ||
      !day(item.day) ||
      item.day < from ||
      item.day > to ||
      (item.kind !== "episode" && item.kind !== "movie-release") ||
      ![
        "single-copy",
        "same-declared-date",
        "different-declared-dates",
      ].includes(String(item.dateConsistency)) ||
      !Array.isArray(item.copies) ||
      item.copies.length < 1 ||
      item.copies.length > 4
    )
      return null;
    const copies: CalendarCopy[] = [];
    for (const input of item.copies as unknown[]) {
      if (
        !record(input) ||
        typeof input.source !== "string" ||
        !record(input.event)
      )
        return null;
      const s = available.get(input.source),
        e = input.event;
      if (
        !s ||
        copies.some((copy) => copy.source === s.id) ||
        e.kind !== item.kind ||
        !day(e.day) ||
        e.day < from ||
        e.day > to
      )
        return null;
      if (e.kind === "episode") {
        if (
          s.kind !== "sonarr" ||
          !text(e.seriesTitle, 160) ||
          !count(e.seasonNumber) ||
          !count(e.episodeNumber) ||
          !(e.episodeTitle === null || text(e.episodeTitle, 160)) ||
          !time(e.airDateUtc)
        )
          return null;
        copies.push({
          source: s.id,
          title: e.seriesTitle,
          description: e.episodeTitle ?? "",
          day: e.day,
          episode: true,
          season: e.seasonNumber,
          number: e.episodeNumber,
        });
      } else {
        if (
          s.kind !== "radarr" ||
          !text(e.title, 160) ||
          (e.releaseKind !== "theatricalOn" &&
            e.releaseKind !== "digitalOn" &&
            e.releaseKind !== "physicalOn")
        )
          return null;
        copies.push({
          source: s.id,
          title: e.title,
          description: "",
          day: e.day,
          episode: false,
          releaseKind: e.releaseKind,
        });
      }
    }
    groups.push({
      day: item.day,
      differentDates: item.dateConsistency === "different-declared-dates",
      copies,
    });
  }
  if (
    r.state === "unavailable" &&
    (groups.length || r.totalMatches || r.totalCopies)
  )
    return null;
  return {
    state: r.state,
    groups,
    total: r.totalMatches,
    page: wantedPage,
    nextPage: r.nextPage,
    unavailable,
  };
}
const releaseLabels = {
  theatricalOn: "businessCinema",
  digitalOn: "businessDigital",
  physicalOn: "businessPhysical",
} as const;
export function BusinessCalendar({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const today = new Date().toISOString().slice(0, 10),
    last = new Date(Date.parse(today) + 13 * 86400000)
      .toISOString()
      .slice(0, 10);
  const [from, setFrom] = useState(today),
    [to, setTo] = useState(last);
  const [unmonitored, setUnmonitored] = useState(false);
  const [selected, setSelected] = useState(
    context.items.slice(0, 1).map((s) => s.id),
  );
  const exact = selected
    .map((id) => context.items.find((s) => s.id === id))
    .filter((s): s is BusinessSource => s !== undefined);
  const read = useBusinessRead<CalendarView>(context, beginRead, onDenied);
  const valid =
    day(from) &&
    day(to) &&
    from <= to &&
    Date.parse(to) - Date.parse(from) < 31 * 86400000;
  const dateDisplay = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  function load(page: number) {
    if (!valid || !exact.length || exact.length !== selected.length) return;
    read.start(
      {
        action: "grouped-calendar",
        query: {
          sources: exact.map((s) => ({ source: s.id, kind: s.kind })),
          window: { from, to, includeUnmonitored: unmonitored },
          page,
        },
      },
      (raw) => parseBusinessCalendar(raw, exact, from, to, page),
    );
  }
  if (!context.items.length)
    return (
      <Panel title={t("demoCalendar")} note={t("businessCalendarNote")}>
        <p role="status">{t("businessNoSources")}</p>
      </Panel>
    );
  return (
    <Panel title={t("demoCalendar")} note={t("businessCalendarNote")}>
      <SelectedSources
        items={context.items}
        selected={selected}
        max={4}
        disabled={read.state.kind === "loading"}
        t={t}
        onChange={(ids) => {
          setSelected(ids);
          read.reset();
        }}
      />
      <div className="business-filters">
        <label>
          {t("businessFrom")}
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              read.reset();
            }}
          />
        </label>
        <label>
          {t("businessTo")}
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              read.reset();
            }}
          />
        </label>
        <label className="business-check">
          <input
            type="checkbox"
            checked={unmonitored}
            onChange={(event) => {
              setUnmonitored(event.target.checked);
              read.reset();
            }}
          />
          {t("businessIncludeUnmonitored")}
        </label>
        <Button
          disabled={!valid || !exact.length || read.state.kind === "loading"}
          onClick={() => load(1)}
        >
          {t("businessReadCalendar")}
        </Button>
      </div>
      {!valid && <p role="alert">{t("businessCalendarInvalid")}</p>}
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          {read.state.value.state !== "observed" && (
            <p className="notice" role="status">
              {t(
                read.state.value.state === "partial"
                  ? "businessPartial"
                  : "businessSourceUnavailable",
              )}
            </p>
          )}
          {read.state.value.unavailable.map((id) => (
            <p key={id}>
              {context.items.find((s) => s.id === id)?.name}:{" "}
              {t("businessSourceUnavailable")}
            </p>
          ))}
          <p role="status">{t("result", { count: read.state.value.total })}</p>
          {read.state.value.state === "observed" &&
            read.state.value.groups.length === 0 && (
              <p className="empty">{t("businessCalendarEmpty")}</p>
            )}
          <ul className="business-results">
            {read.state.value.groups.map((group, index) => (
              <li
                className="business-calendar-group"
                key={group.day + ":" + index}
              >
                <strong>
                  {dateDisplay.format(new Date(group.day + "T00:00:00Z"))}
                </strong>
                {group.differentDates && (
                  <p className="notice">
                    {t("businessCalendarDifferentDates")}
                  </p>
                )}
                {group.copies.map((copy) => (
                  <div className="line" key={copy.source}>
                    <div>
                      <strong>{copy.title}</strong>
                      <br />
                      <small>
                        {copy.episode
                          ? "S" +
                            copy.season +
                            " E" +
                            copy.number +
                            (copy.description ? " · " + copy.description : "")
                          : copy.releaseKind
                            ? t(releaseLabels[copy.releaseKind])
                            : ""}
                      </small>
                    </div>
                    <small>
                      {context.items.find((s) => s.id === copy.source)?.name}
                      {group.differentDates
                        ? " · " +
                          dateDisplay.format(new Date(copy.day + "T00:00:00Z"))
                        : ""}
                    </small>
                  </div>
                ))}
              </li>
            ))}
          </ul>
          <div className="business-actions">
            {read.state.value.page > 1 && (
              <Button
                onClick={() =>
                  load(
                    read.state.kind === "ready" ? read.state.value.page - 1 : 1,
                  )
                }
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {read.state.value.nextPage !== null && (
              <Button
                onClick={() => {
                  if (
                    read.state.kind === "ready" &&
                    read.state.value.nextPage !== null
                  )
                    load(read.state.value.nextPage);
                }}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

function ObservationSource({
  context,
  source,
  loading,
  t,
  change,
}: {
  context: BusinessContext;
  source: string;
  loading: boolean;
  t: Copy;
  change: (id: string) => void;
}) {
  return (
    <label>
      {t("instance")}
      <select
        disabled={loading}
        value={source}
        onChange={(e) => change(e.target.value)}
      >
        {context.items.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}
const observedTime = (value: string | number, locale: Locale) =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
export function BusinessHistory({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(context.items[0]?.id ?? ""),
    [filter, setFilter] = useState<HistoryFilter | null>(null);
  const source = context.items.find((s) => s.id === selected),
    read = useBusinessRead<HistoryView>(context, beginRead, onDenied),
    loading = read.state.kind === "loading";
  function load(page: number) {
    if (source)
      read.start(
        {
          action: "review",
          review: "history",
          draftId: source.id,
          query: {
            source: source.id,
            page,
            ...(filter ? { filters: { event: filter } } : {}),
          },
        },
        (raw) => parseBusinessHistory(raw, source, page, filter),
        true,
      );
  }
  return (
    <Panel title={t("businessHistory")} note={t("businessHistoryNote")}>
      <div className="business-filters">
        <ObservationSource
          context={context}
          source={selected}
          loading={loading}
          t={t}
          change={(id) => {
            setSelected(id);
            read.reset();
          }}
        />
        <label>
          {t("businessHistoryFilter")}
          <select
            disabled={loading}
            value={filter ?? ""}
            onChange={(e) => {
              setFilter(
                e.target.value ? (e.target.value as HistoryFilter) : null,
              );
              read.reset();
            }}
          >
            <option value="">{t("businessHistoryAll")}</option>
            {historyEvents
              .filter((e) => e !== "unknown")
              .map((e) => (
                <option key={e} value={e}>
                  {observationLabel(e, locale)}
                </option>
              ))}
          </select>
        </label>
        <Button disabled={!source || loading} onClick={() => load(1)}>
          {t("businessHistoryRead")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          <p role="status">{t("result", { count: read.state.value.total })}</p>
          <p className="sub">
            {t("businessObservedAt")}{" "}
            {observedTime(read.state.value.observedAt, locale)}
          </p>
          <p>
            {t("businessHistoryPageCount", {
              count: read.state.value.rows.length,
            })}
          </p>
          <ul className="business-observation-summary">
            {historyEvents
              .filter(
                (e) =>
                  read.state.kind === "ready" && read.state.value.counts[e] > 0,
              )
              .map((e) => (
                <li key={e}>
                  {observationLabel(e, locale)} :{" "}
                  {read.state.kind === "ready" && read.state.value.counts[e]}
                </li>
              ))}
          </ul>
          {!read.state.value.rows.length && (
            <p role="status">{t("businessHistoryNoEvents")}</p>
          )}
          <ul className="business-results business-observations">
            {read.state.value.rows.map((row) => (
              <li key={row.eventId} className="line">
                <div>
                  <strong>
                    {row.title ?? t("businessHistoryUnknownMedia")}
                  </strong>
                  {row.episode && <p>{row.episode}</p>}
                  {row.nativeId !== null && (
                    <small>
                      {t("businessHistoryNativeId", { number: row.nativeId })}
                    </small>
                  )}
                  <p>
                    {observationLabel(row.event, locale)}
                    {row.reportedResolution !== null &&
                      ` · ${row.reportedResolution}p`}
                  </p>
                </div>
                <small>
                  {row.occurredAt
                    ? observedTime(row.occurredAt, locale)
                    : t("businessHistoryNoDate")}
                </small>
              </li>
            ))}
          </ul>
          {read.state.value.beyondPageLimit && (
            <p className="notice" role="status">
              {t("businessHistoryPageLimit")}
            </p>
          )}
          <div className="business-filters">
            {read.state.value.page > 1 && (
              <Button
                onClick={() => {
                  if (read.state.kind === "ready")
                    load(read.state.value.page - 1);
                }}
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {read.state.value.nextPage !== null && (
              <Button
                onClick={() => {
                  if (
                    read.state.kind === "ready" &&
                    read.state.value.nextPage !== null
                  )
                    load(read.state.value.nextPage);
                }}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
export function BusinessDiagnostics({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(context.items[0]?.id ?? ""),
    read = useBusinessRead<DiagnosticsView>(context, beginRead, onDenied),
    loading = read.state.kind === "loading",
    source = context.items.find((s) => s.id === selected);
  function load() {
    if (source)
      read.start({ action: "source-diagnostics", draftId: source.id }, (raw) =>
        parseBusinessDiagnostics(raw, source.id),
      );
  }
  return (
    <Panel title={t("businessDiagnostics")} note={t("businessDiagnosticsNote")}>
      <div className="business-filters">
        <ObservationSource
          context={context}
          source={selected}
          loading={loading}
          t={t}
          change={(id) => {
            setSelected(id);
            read.reset();
          }}
        />
        <Button disabled={!source || loading} onClick={load}>
          {t("businessDiagnosticsRead")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          <p className="sub">
            {t("businessObservedAt")}{" "}
            {observedTime(read.state.value.observedAtMs, locale)}
          </p>
          {read.state.value.partial && (
            <p className="notice" role="status">
              {t("businessDiagnosticsPartial")}
            </p>
          )}
          {read.state.value.findings.length === 0 && (
            <p role="status">{t("businessDiagnosticsEmpty")}</p>
          )}
          <ul className="business-results business-observations">
            {read.state.value.findings.map((f, index) => (
              <li className="line" key={`${f.code}:${index}`}>
                <div>
                  <strong>{observationLabel(f.code, locale)}</strong>
                  <p>
                    {observationLabel(f.severity, locale)} ·{" "}
                    {t("businessDiagnosticsCertainty")}:{" "}
                    {observationLabel(f.certainty, locale)}
                  </p>
                  <small>
                    {t("businessDiagnosticsEvidence")}:{" "}
                    {observationLabel(f.evidence, locale)} ·{" "}
                    {f.observedAtMs === null
                      ? t("businessHistoryNoDate")
                      : observedTime(f.observedAtMs, locale)}
                  </small>
                  {f.count !== undefined && (
                    <p>{t("businessDiagnosticsCount", { count: f.count })}</p>
                  )}
                  {f.thresholdMinutes !== undefined && (
                    <p>
                      {t("businessDiagnosticsThreshold", {
                        number: f.thresholdMinutes,
                      })}
                    </p>
                  )}
                  <p>
                    {t("businessDiagnosticsRecommendation")}:{" "}
                    {observationLabel(f.recommendation, locale)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
const periodLabels = {
  1: "businessDay1",
  7: "businessDay7",
  30: "businessDay30",
  365: "businessDay365",
} as const;
export function BusinessIncidents({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(context.items[0]?.id ?? ""),
    [days, setDays] = useState<1 | 7 | 30 | 365>(30),
    read = useBusinessRead<IncidentsView>(context, beginRead, onDenied),
    loading = read.state.kind === "loading",
    source = context.items.find((s) => s.id === selected);
  function load() {
    if (source)
      read.start(
        { action: "source-incidents", draftId: source.id, days },
        (raw) => parseBusinessIncidents(raw, source.id, days),
      );
  }
  return (
    <Panel title={t("businessIncidents")} note={t("businessIncidentsNote")}>
      <div className="business-filters">
        <ObservationSource
          context={context}
          source={selected}
          loading={loading}
          t={t}
          change={(id) => {
            setSelected(id);
            read.reset();
          }}
        />
        <label>
          {t("businessIncidentsPeriod")}
          <select
            disabled={loading}
            value={days}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (value === 1 || value === 7 || value === 30 || value === 365) {
                setDays(value);
                read.reset();
              }
            }}
          >
            {([1, 7, 30, 365] as const).map((d) => (
              <option key={d} value={d}>
                {t(periodLabels[d])}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={!source || loading} onClick={load}>
          {t("businessIncidentsRead")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {read.state.kind === "ready" && (
        <>
          <p role="status">
            {t("result", { count: read.state.value.total })} ·{" "}
            {t("businessIncidentsOpen", { count: read.state.value.open })} ·{" "}
            {t("businessIncidentsAcknowledged", {
              count: read.state.value.acknowledged,
            })}
          </p>
          <p className="sub">
            {t("businessObservedAt")}{" "}
            {observedTime(read.state.value.observedAtMs, locale)}
          </p>
          {read.state.value.truncated && (
            <p className="notice" role="status">
              {t("businessIncidentsTruncated")}
            </p>
          )}
          {!read.state.value.incidents.length && (
            <p role="status">{t("businessIncidentsEmpty")}</p>
          )}
          <ul className="business-results business-observations">
            {read.state.value.incidents.map((i) => (
              <li className="line" key={i.id}>
                <div>
                  <strong>{observationLabel(i.code, locale)}</strong>
                  <p>
                    {observationLabel(i.severity, locale)} ·{" "}
                    {observationLabel(i.status, locale)} ·{" "}
                    {t(
                      i.transfer
                        ? "businessIncidentsTransfer"
                        : "businessIncidentsSource",
                    )}
                  </p>
                  {i.stale && (
                    <p className="notice">{t("businessIncidentsStale")}</p>
                  )}
                  <small>
                    {t("businessIncidentsOpened")}:{" "}
                    {observedTime(i.openedAtMs, locale)} ·{" "}
                    {t("businessIncidentsLast")}:{" "}
                    {observedTime(i.lastSeenMs, locale)}
                  </small>
                  {i.closedAtMs !== null && (
                    <p>
                      {t("businessIncidentsClosed")}:{" "}
                      {observedTime(i.closedAtMs, locale)}
                    </p>
                  )}
                  {i.count !== null && (
                    <p>{t("businessDiagnosticsCount", { count: i.count })}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

const receiptLabels: Record<string, [string, string]> = {
  "release-grab": ["Demande de téléchargement", "Release grab"],
  "targeted-search": ["Recherche ciblée", "Targeted search"],
  reserved: ["Réservée", "Reserved"],
  dispatching: ["Envoi engagé", "Dispatch admitted"],
  accepted: ["Acceptée par l’adaptateur", "Accepted by adapter"],
  rejected: ["Refusée par l’adaptateur", "Rejected by adapter"],
  "outcome-unknown": ["Résultat incertain", "Outcome unknown"],
  "cancelled-before-dispatch": [
    "Annulée avant envoi",
    "Cancelled before dispatch",
  ],
  completed: ["Terminée selon Arr", "Completed per Arr"],
  failed: ["Échouée selon Arr", "Failed per Arr"],
  aborted: ["Interrompue selon Arr", "Aborted per Arr"],
  cancelled: ["Annulée selon Arr", "Cancelled per Arr"],
  health: ["Santé", "Health"],
  download: ["Téléchargement", "Downloads"],
  calendar: ["Agenda", "Calendar"],
  "calendar-date-changed": ["Date modifiée", "Date changed"],
  "episode-file-available": [
    "Fichier épisode signalé",
    "Episode file reported",
  ],
  "movie-file-available": ["Fichier film signalé", "Movie file reported"],
  "digital-date-declared": ["Date numérique déclarée", "Digital date declared"],
  "finale-declared": ["Finale déclaré", "Finale declared"],
  opened: ["Ouvert", "Opened"],
  closed: ["Clôturé", "Closed"],
  interrupted: ["Interrompu", "Interrupted"],
  available: ["Disponible", "Available"],
  "condition-ended": ["Condition non observée", "Condition no longer observed"],
  info: ["Information", "Information"],
};
const sharedReceiptLabels = [
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
] as const;
const receiptLabel = (v: string, locale: Locale) =>
  receiptLabels[v]?.[locale === "fr" ? 0 : 1] ??
  observationLabel(
    sharedReceiptLabels.find((x) => x === v) ?? "unknown",
    locale,
  );
export function BusinessReceipts({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const [selected, setSelected] = useState(context.items[0]?.id ?? ""),
    [operation, setOperation] = useState<ReceiptOperation | null>(null),
    [pages, setPages] = useState<(ReceiptCursor | null)[]>([null]);
  const source = context.items.find((s) => s.id === selected),
    read = useBusinessRead<ReceiptView>(context, beginRead, onDenied),
    loading = read.state.kind === "loading";
  function load(cursor: ReceiptCursor | null) {
    if (source)
      read.start(
        {
          action: "journal",
          draftId: source.id,
          summaryDays: 30,
          ...(cursor ? { after: cursor } : {}),
          ...(operation ? { operation } : {}),
        },
        (raw) => parseBusinessReceipts(raw, source.id, operation, cursor),
      );
  }
  function reset() {
    setPages([null]);
    read.reset();
  }
  const view = read.state.kind === "ready" ? read.state.value : null;
  return (
    <Panel title={t("businessReceipts")} note={t("businessReceiptsNote")}>
      <div className="business-filters">
        <ObservationSource
          context={context}
          source={selected}
          loading={loading}
          t={t}
          change={(id) => {
            setSelected(id);
            reset();
          }}
        />
        <label>
          {t("businessReceiptOperation")}
          <select
            disabled={loading}
            value={operation ?? ""}
            onChange={(e) => {
              setOperation((e.target.value as ReceiptOperation) || null);
              reset();
            }}
          >
            <option value="">{t("businessHistoryAll")}</option>
            {receiptOperations.map((o) => (
              <option key={o} value={o}>
                {receiptLabel(o, locale)}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!source || loading}
          onClick={() => {
            setPages([null]);
            load(null);
          }}
        >
          {t("businessReceiptsRead")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {view && (
        <>
          <p role="status">
            {t("businessReceiptSummary", {
              count: view.total,
              accepted: view.accepted,
              unknown: view.unknown,
            })}
          </p>
          {!view.rows.length && (
            <p role="status">{t("businessReceiptsEmpty")}</p>
          )}
          <ul className="business-results business-observations">
            {view.rows.map((r) => (
              <li className="line" key={r.operationId}>
                <div>
                  <strong>{receiptLabel(r.operation, locale)}</strong>
                  <p>{r.target}</p>
                  <p>
                    {receiptLabel(r.state, locale)} · {r.channel.toUpperCase()}
                  </p>
                  {r.reconciliation && (
                    <p>{receiptLabel(r.reconciliation, locale)}</p>
                  )}
                  <small>{r.operationId}</small>
                </div>
                <small>{observedTime(r.createdAt, locale)}</small>
              </li>
            ))}
          </ul>
          <div className="business-filters">
            {pages.length > 1 && (
              <Button
                onClick={() => {
                  const p = pages.slice(0, -1);
                  setPages(p);
                  load(p[p.length - 1] ?? null);
                }}
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {view.next && (
              <Button
                onClick={() => {
                  setPages([...pages, view.next]);
                  load(view.next);
                }}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
export function BusinessNotificationRows({
  view,
  t,
  locale,
}: {
  view: NotificationsView;
  t: Copy;
  locale: Locale;
}) {
  return (
    <>
      <p role="status">
        {t("businessNotificationUnread", { count: view.unread })}
      </p>
      <p className="sub">
        {t("businessObservedAt")} {observedTime(view.observedAtMs, locale)}
      </p>
      {!view.rows.length && (
        <p role="status">{t("businessNotificationsEmpty")}</p>
      )}
      <ul className="business-results business-observations">
        {view.rows.map((n) => (
          <li key={n.id} className="line">
            <div>
              <strong>{receiptLabel(n.code, locale)}</strong>
              <p>
                {receiptLabel(n.severity, locale)} ·{" "}
                {receiptLabel(n.transition, locale)} ·{" "}
                {t(
                  n.unread
                    ? "businessNotificationNew"
                    : "businessNotificationSeen",
                )}
              </p>
              {n.label && <p>{n.label}</p>}
              {(n.before || n.after) && (
                <p>
                  {n.before ?? "—"} → {n.after ?? "—"}
                </p>
              )}
            </div>
            <small>{observedTime(n.observedAtMs, locale)}</small>
          </li>
        ))}
      </ul>
      {view.truncated && (
        <p className="notice" role="status">
          {t("businessNotificationLimit")}
        </p>
      )}
    </>
  );
}
export function BusinessScopedNotifications({
  context,
  t,
  locale,
  beginRead,
  onDenied,
}: ViewProps) {
  const categories = notificationCategories.filter((c) =>
    c === "health"
      ? context.capabilities.notificationsHealth
      : c === "download"
        ? context.capabilities.notificationsDownload
        : context.capabilities.notificationsCalendar,
  );
  const [selected, setSelected] = useState(context.items[0]?.id ?? ""),
    [category, setCategory] = useState<NotificationCategory>(
      categories[0] ?? "health",
    ),
    [days, setDays] = useState(7);
  const source = context.items.find((s) => s.id === selected),
    read = useBusinessRead<NotificationsView>(context, beginRead, onDenied),
    loading = read.state.kind === "loading";
  const view = read.state.kind === "ready" ? read.state.value : null;
  function load(page: number) {
    if (source && categories.includes(category))
      read.start(
        {
          action: "source-notification-inbox",
          draftId: source.id,
          category,
          days,
          page,
        },
        (raw) => parseScopedNotifications(raw, source.id, category, days, page),
      );
  }
  return (
    <Panel
      title={t("businessNotifications")}
      note={t("businessNotificationsNote")}
    >
      <div className="business-filters">
        <ObservationSource
          context={context}
          source={selected}
          loading={loading}
          t={t}
          change={(id) => {
            setSelected(id);
            read.reset();
          }}
        />
        <label>
          {t("businessNotificationCategory")}
          <select
            disabled={loading}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as NotificationCategory);
              read.reset();
            }}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {receiptLabel(c, locale)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("businessIncidentsPeriod")}
          <select
            disabled={loading}
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              read.reset();
            }}
          >
            {[1, 7, 30, 365].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!source || loading || !categories.length}
          onClick={() => load(1)}
        >
          {t("businessNotificationsRead")}
        </Button>
      </div>
      <ReadStatus state={read.state} t={t} />
      {view && (
        <>
          <BusinessNotificationRows view={view} t={t} locale={locale} />
          <div className="business-filters">
            {view.page > 1 && (
              <Button onClick={() => load(view.page - 1)}>
                {t("businessPreviousPage")}
              </Button>
            )}
            {view.nextPage !== null && (
              <Button onClick={() => load(view.nextPage!)}>
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
