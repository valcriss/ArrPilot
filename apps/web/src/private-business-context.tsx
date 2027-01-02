import { BusinessMovieMonitorGroup } from "./private-business-movie-monitor-group";
import { BusinessWanted } from "./private-business-wanted";
import { BusinessMonitor } from "./private-business-monitor";
import { BusinessSeriesPolicy } from "./private-business-series-policy";
import { BusinessRelease } from "./private-business-release";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BusinessStatistics,
  BusinessQueue,
  BusinessCalendar,
  BusinessHistory,
  BusinessDiagnostics,
  BusinessReceipts,
  BusinessScopedNotifications,
  BusinessIncidents,
} from "./private-business-views";
import { BusinessMetadata } from "./private-business-metadata";
import {
  BusinessGoals,
  BusinessGoalCreate,
  BusinessGoalGroupCreate,
  BusinessSeriesGoalCreate,
} from "./private-business-goals";
import { BusinessLists, BusinessListAdd } from "./private-business-lists";
import { BusinessTaste } from "./private-business-taste";
import { BusinessWatch } from "./private-business-watch";
import { Button, Panel } from "@arrpilot/ui";
import type { Copy, Locale } from "./i18n";

const path = "/api/v1/local/active-arr-connections";
const sourcePattern = /^arr-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
export type BusinessSource = {
  id: string;
  name: string;
  kind: "radarr" | "sonarr";
};
type Source = BusinessSource;
type Capabilities = {
  administrator: boolean;
  configured: boolean;
  sources: boolean;
  catalogue: boolean;
  metadataSearch: boolean;
  releaseSearch: boolean;
  nativeMovieMonitoring: boolean;
  nativeEpisodeMonitoring: boolean;
  nativeGroupMonitoring: boolean;
  nativePolicyMonitoring?: true;
  scheduler?: true;
  qualityGoalScheduler?: true;
  qualityGoalGroups?: true;
  qualityGoalSeries?: true;
  qualityGoalSeriesAggregates?: true;
  qualityGoalSeriesAggregateScheduler?: true;
  qualityGoalFilmReferences?: true;
  qualityGoalNamedScheduler?: true;
  qualityGoalGroupScheduler?: true;
  wantedReview: boolean;
  wantedPreferences: boolean;
  wantedPreferencesWrite: boolean;
  nativeTargetedSearch: boolean;
  nativeReleaseGrab: boolean;
  nativeMovieAddition: boolean;
  nativeSeriesAddition: boolean;
  statistics: boolean;
  queue: boolean;
  history: boolean;
  journal: boolean;
  notificationsHealth: boolean;
  notificationsDownload: boolean;
  notificationsCalendar: boolean;
  diagnostics: boolean;
  incidents: boolean;
  calendar: boolean;
  watch: boolean;
  taste: boolean;
  lists: boolean;
  goals: boolean;
  goalsWrite: boolean;
};
export type BusinessContext = {
  items: Source[];
  truncated: boolean;
  csrf: string;
  capabilities: Capabilities;
};
type ContextState =
  | { kind: "loading" | "error" | "denied" }
  | { kind: "ready"; value: BusinessContext; revision: number };
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, expected: readonly string[]) =>
  Object.keys(v).length === expected.length &&
  expected.every((k) => Object.hasOwn(v, k));
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const safeCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export function parseBusinessContext(raw: unknown): BusinessContext | null {
  if (
    !record(raw) ||
    !keys(raw, ["state", "items", "truncated", "csrf", "capabilities"]) ||
    raw.state !== "listed" ||
    !Array.isArray(raw.items) ||
    raw.items.length > 100 ||
    typeof raw.truncated !== "boolean" ||
    typeof raw.csrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(raw.csrf) ||
    !record(raw.capabilities) ||
    !keys(raw.capabilities, [
      "administrator",
      "configured",
      "sources",
      "catalogue",
      "metadataSearch",
      "releaseSearch",
      "nativeMovieMonitoring",
      "nativeEpisodeMonitoring",
      "nativeGroupMonitoring",
      ...(Object.hasOwn(raw.capabilities, "nativePolicyMonitoring")
        ? ["nativePolicyMonitoring"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "scheduler") ? ["scheduler"] : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalScheduler")
        ? ["qualityGoalScheduler"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalNamedScheduler")
        ? ["qualityGoalNamedScheduler"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalFilmReferences")
        ? ["qualityGoalFilmReferences"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalSeriesAggregateScheduler")
        ? ["qualityGoalSeriesAggregateScheduler"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalSeriesAggregates")
        ? ["qualityGoalSeriesAggregates"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalSeries")
        ? ["qualityGoalSeries"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalGroups")
        ? ["qualityGoalGroups"]
        : []),
      ...(Object.hasOwn(raw.capabilities, "qualityGoalGroupScheduler")
        ? ["qualityGoalGroupScheduler"]
        : []),
      "wantedReview",
      "wantedPreferences",
      "wantedPreferencesWrite",
      "nativeTargetedSearch",
      "nativeReleaseGrab",
      "nativeMovieAddition",
      "nativeSeriesAddition",
      "statistics",
      "queue",
      "history",
      "journal",
      "notificationsHealth",
      "notificationsDownload",
      "notificationsCalendar",
      "diagnostics",
      "incidents",
      "calendar",
      "watch",
      "taste",
      "lists",
      "goals",
      "goalsWrite",
    ]) ||
    !Object.values(raw.capabilities).every((v) => typeof v === "boolean")
  )
    return null;
  const capabilities = raw.capabilities as Capabilities;
  if (
    (Object.hasOwn(capabilities, "qualityGoalGroupScheduler") &&
      (capabilities.qualityGoalGroupScheduler !== true ||
        !capabilities.qualityGoalGroups ||
        !capabilities.qualityGoalScheduler)) ||
    (Object.hasOwn(capabilities, "qualityGoalNamedScheduler") &&
      (capabilities.qualityGoalNamedScheduler !== true ||
        !capabilities.qualityGoalScheduler ||
        (!capabilities.qualityGoalFilmReferences &&
          !capabilities.qualityGoalSeries))) ||
    (Object.hasOwn(capabilities, "qualityGoalFilmReferences") &&
      (capabilities.qualityGoalFilmReferences !== true ||
        !capabilities.configured ||
        !capabilities.sources ||
        !capabilities.goals ||
        !capabilities.goalsWrite)) ||
    (Object.hasOwn(capabilities, "qualityGoalSeriesAggregateScheduler") &&
      (capabilities.qualityGoalSeriesAggregateScheduler !== true ||
        !capabilities.qualityGoalSeriesAggregates ||
        !capabilities.qualityGoalNamedScheduler)) ||
    (Object.hasOwn(capabilities, "qualityGoalSeriesAggregates") &&
      (capabilities.qualityGoalSeriesAggregates !== true ||
        !capabilities.qualityGoalSeries)) ||
    (Object.hasOwn(capabilities, "qualityGoalSeries") &&
      (capabilities.qualityGoalSeries !== true ||
        !capabilities.configured ||
        !capabilities.sources ||
        !capabilities.goals ||
        !capabilities.goalsWrite)) ||
    (Object.hasOwn(capabilities, "qualityGoalGroups") &&
      (capabilities.qualityGoalGroups !== true ||
        !capabilities.configured ||
        !capabilities.sources ||
        !capabilities.goals ||
        !capabilities.goalsWrite)) ||
    (Object.hasOwn(capabilities, "qualityGoalScheduler") &&
      (capabilities.qualityGoalScheduler !== true ||
        !capabilities.configured ||
        !capabilities.sources ||
        !capabilities.goals ||
        !capabilities.goalsWrite)) ||
    (Object.hasOwn(capabilities, "scheduler") &&
      (capabilities.scheduler !== true ||
        !capabilities.administrator ||
        !capabilities.configured ||
        !capabilities.sources ||
        !capabilities.wantedReview ||
        !capabilities.nativeTargetedSearch)) ||
    (Object.hasOwn(capabilities, "nativePolicyMonitoring") &&
      (capabilities.nativePolicyMonitoring !== true ||
        !capabilities.administrator ||
        !capabilities.configured ||
        !capabilities.catalogue ||
        !capabilities.nativeEpisodeMonitoring)) ||
    ((capabilities.nativeMovieAddition || capabilities.nativeSeriesAddition) &&
      !capabilities.metadataSearch) ||
    (capabilities.goalsWrite && !capabilities.goals) ||
    (capabilities.nativeTargetedSearch && !capabilities.wantedReview) ||
    (capabilities.nativeReleaseGrab && !capabilities.releaseSearch) ||
    (capabilities.nativeGroupMonitoring &&
      !(
        capabilities.nativeMovieMonitoring ||
        capabilities.nativeEpisodeMonitoring
      )) ||
    (capabilities.wantedPreferences && !capabilities.wantedReview) ||
    (capabilities.wantedPreferencesWrite && !capabilities.wantedPreferences) ||
    ((capabilities.releaseSearch ||
      capabilities.nativeMovieMonitoring ||
      capabilities.nativeEpisodeMonitoring) &&
      !capabilities.catalogue) ||
    (!capabilities.configured &&
      (capabilities.sources ||
        capabilities.catalogue ||
        capabilities.metadataSearch ||
        capabilities.releaseSearch ||
        capabilities.nativeMovieMonitoring ||
        capabilities.nativeEpisodeMonitoring ||
        capabilities.nativeGroupMonitoring ||
        capabilities.wantedPreferences ||
        capabilities.wantedPreferencesWrite ||
        capabilities.wantedReview ||
        capabilities.nativeTargetedSearch ||
        capabilities.nativeReleaseGrab ||
        capabilities.nativeMovieAddition ||
        capabilities.nativeSeriesAddition ||
        capabilities.statistics ||
        capabilities.queue ||
        capabilities.history ||
        capabilities.journal ||
        capabilities.notificationsHealth ||
        capabilities.notificationsDownload ||
        capabilities.notificationsCalendar ||
        capabilities.diagnostics ||
        capabilities.incidents ||
        capabilities.calendar ||
        capabilities.watch ||
        capabilities.taste ||
        capabilities.lists ||
        capabilities.goals ||
        capabilities.goalsWrite)) ||
    (!capabilities.sources &&
      (raw.items.length ||
        capabilities.catalogue ||
        capabilities.metadataSearch ||
        capabilities.releaseSearch ||
        capabilities.nativeMovieMonitoring ||
        capabilities.nativeEpisodeMonitoring ||
        capabilities.nativeGroupMonitoring ||
        capabilities.wantedPreferences ||
        capabilities.wantedPreferencesWrite ||
        capabilities.wantedReview ||
        capabilities.nativeTargetedSearch ||
        capabilities.nativeReleaseGrab ||
        capabilities.nativeMovieAddition ||
        capabilities.nativeSeriesAddition ||
        capabilities.statistics ||
        capabilities.queue ||
        capabilities.history ||
        capabilities.journal ||
        capabilities.notificationsHealth ||
        capabilities.notificationsDownload ||
        capabilities.notificationsCalendar ||
        capabilities.diagnostics ||
        capabilities.incidents ||
        capabilities.calendar ||
        capabilities.watch ||
        capabilities.taste ||
        capabilities.lists ||
        capabilities.goals ||
        capabilities.goalsWrite))
  )
    return null;
  const items: Source[] = [];
  for (const item of raw.items as unknown[]) {
    if (
      !record(item) ||
      !keys(item, ["id", "name", "kind"]) ||
      typeof item.id !== "string" ||
      !sourcePattern.test(item.id) ||
      !text(item.name, 160) ||
      (item.kind !== "radarr" && item.kind !== "sonarr") ||
      items.some((s) => s.id === item.id)
    )
      return null;
    items.push({ id: item.id, name: item.name, kind: item.kind });
  }
  return { items, truncated: raw.truncated, csrf: raw.csrf, capabilities };
}

export function usePrivateBusinessContext(enabled: boolean) {
  const [state, setState] = useState<ContextState>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);
  const revision = useRef(0);
  const activeReads = useRef(0);
  const beginRead = useCallback(() => {
    activeReads.current++;
    let completed = false;
    return () => {
      if (!completed) {
        completed = true;
        activeReads.current--;
      }
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    const read = async () => {
      if (pending || controller.signal.aborted) return;
      pending = true;
      try {
        const r = await fetch(path, {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (r.status === 401) {
          setState({ kind: "denied" });
          window.location.replace("/login");
          return;
        }
        if (r.status === 429 && retries < 2) {
          retries++;
          setState({ kind: "loading" });
          retryTimer = setTimeout(() => void read(), 500 * retries);
          return;
        }
        retries = 0;
        if (r.status === 403) {
          setState({ kind: "denied" });
          return;
        }
        const value = r.ok ? parseBusinessContext(await r.json()) : null;
        if (controller.signal.aborted) return;
        if (!value) {
          setState({ kind: "error" });
          return;
        }
        const currentRevision = ++revision.current;
        setState((previous) =>
          previous.kind === "ready" &&
          JSON.stringify(previous.value) === JSON.stringify(value)
            ? previous
            : { kind: "ready", value, revision: currentRevision },
        );
      } catch {
        if (!controller.signal.aborted) setState({ kind: "error" });
      } finally {
        pending = false;
      }
    };
    void read();
    const refreshWhenIdle = () => {
      if (activeReads.current === 0) void read();
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshWhenIdle();
    }, 15000);
    window.addEventListener("focus", refreshWhenIdle);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      window.removeEventListener("focus", refreshWhenIdle);
    };
  }, [enabled, refresh]);
  return {
    state,
    beginRead,
    refresh: () => {
      setState({ kind: "loading" });
      setRefresh((r) => r + 1);
    },
  };
}

type CatalogueRow = {
  source: string;
  nativeId: number;
  canonicalId: number | null;
  title: string;
  year: number;
  fileState: "reported" | "none" | "unknown";
  monitored: boolean;
};
type Catalogue = {
  rows: CatalogueRow[];
  total: number;
  partial: boolean;
  offset: number;
  nextCursor: string | null;
  continuationUnavailable: boolean;
  responseLimited: boolean;
};
export function parseBusinessCatalogue(
  raw: unknown,
  source: Source,
  expectedKind: "film" | "series",
): Catalogue | null {
  if (!record(raw) || raw.state !== "library-search" || !record(raw.result))
    return null;
  const r = raw.result;
  if (
    r.basis !== "fresh-authorized-source-copy-search" ||
    r.kind !== expectedKind ||
    r.physicalFileEvidence !== "not-checked" ||
    !Array.isArray(r.sources) ||
    r.sources.length !== 1 ||
    !record(r.sources[0]) ||
    r.sources[0].source !== source.id ||
    r.sources[0].state !== "observed" ||
    typeof r.partial !== "boolean" ||
    !safeCount(r.total) ||
    !safeCount(r.offset) ||
    r.pageSize !== 20 ||
    typeof r.continuationUnavailable !== "boolean" ||
    typeof r.responseLimited !== "boolean" ||
    !(
      r.nextCursor === null ||
      (typeof r.nextCursor === "string" && /^[a-f0-9]{32}$/u.test(r.nextCursor))
    ) ||
    !Array.isArray(r.rows) ||
    r.rows.length > 20 ||
    r.offset + r.rows.length > r.total
  )
    return null;
  const rows: CatalogueRow[] = [];
  for (const item of r.rows as unknown[]) {
    if (
      !record(item) ||
      item.source !== source.id ||
      item.kind !== expectedKind ||
      !safeCount(item.nativeId) ||
      item.nativeId < 1 ||
      !(
        item.canonicalId === null ||
        (safeCount(item.canonicalId) &&
          item.canonicalId > 0 &&
          item.canonicalId <= 2147483647)
      ) ||
      !text(item.title, 160) ||
      !safeCount(item.year) ||
      item.year > 9999 ||
      (item.fileState !== "reported" &&
        item.fileState !== "none" &&
        item.fileState !== "unknown") ||
      typeof item.monitored !== "boolean" ||
      rows.some((row) => row.nativeId === item.nativeId)
    )
      return null;
    rows.push({
      source: source.id,
      nativeId: item.nativeId,
      canonicalId: item.canonicalId,
      title: item.title,
      year: item.year,
      fileState: item.fileState,
      monitored: item.monitored,
    });
  }
  return {
    rows,
    total: r.total,
    partial: r.partial,
    offset: r.offset,
    nextCursor: r.nextCursor,
    continuationUnavailable: r.continuationUnavailable,
    responseLimited: r.responseLimited,
  };
}

type LibraryState =
  | { kind: "idle" | "loading" | "error" | "denied" }
  | { kind: "ready"; value: Catalogue };
function CataloguePanel({
  context,
  t,
  locale,
  kind,
  onDenied,
  beginRead,
}: {
  context: BusinessContext;
  t: Copy;
  locale: Locale;
  kind: "film" | "series";
  onDenied: () => void;
  beginRead: () => () => void;
}) {
  const sources = context.items.filter((s) =>
    kind === "film" ? s.kind === "radarr" : s.kind === "sonarr",
  );
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState<{
    title: string;
    cursor: string | null;
    nonce: number;
  } | null>(null);
  const [result, setResult] = useState<LibraryState>({ kind: "idle" });
  const source = sources.find((s) => s.id === sourceId);
  const seq = useRef(0);
  const denied = useRef(onDenied);
  useEffect(() => {
    denied.current = onDenied;
  }, [onDenied]);
  useEffect(() => {
    if (!query || !source || !context.capabilities.catalogue) return;
    const controller = new AbortController(),
      generation = ++seq.current;
    const finish = beginRead();
    const read = async () => {
      setResult({ kind: "loading" });
      try {
        const r = await fetch(path, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": context.csrf,
          },
          body: JSON.stringify({
            action: "library-search",
            query: {
              sources: [source.id],
              kind,
              filters: query.title ? { title: query.title } : {},
              sort: "title",
              sortDirection: "asc",
              pageSize: 20,
              ...(query.cursor ? { cursor: query.cursor } : {}),
            },
          }),
        });
        if (controller.signal.aborted || generation !== seq.current) return;
        if (r.status === 401) {
          setResult({ kind: "denied" });
          window.location.replace("/login");
          return;
        }
        if (r.status === 403) {
          setResult({ kind: "denied" });
          denied.current();
          return;
        }
        const raw: unknown = r.ok ? await r.json() : null;
        if (controller.signal.aborted || generation !== seq.current) return;
        if (
          record(raw) &&
          (raw.state === "denied" || raw.state === "not-approved")
        ) {
          setResult({ kind: "denied" });
          denied.current();
          return;
        }
        const value = parseBusinessCatalogue(raw, source, kind);
        setResult(value ? { kind: "ready", value } : { kind: "error" });
      } catch {
        if (!controller.signal.aborted && generation === seq.current)
          setResult({ kind: "error" });
      } finally {
        finish();
      }
    };
    void read();
    return () => {
      controller.abort();
      finish();
    };
  }, [context, kind, query, source, beginRead]);
  if (!sources.length)
    return (
      <p className="empty" role="status">
        {t("businessNoSourceKind")}
      </p>
    );
  return (
    <Panel
      title={kind === "film" ? t("movies") : t("series")}
      note={t("businessCatalogueNote")}
    >
      <form
        className="business-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setResult({ kind: "loading" });
          setQuery((previous) => ({
            title: title.trim(),
            cursor: null,
            nonce: (previous?.nonce ?? 0) + 1,
          }));
        }}
      >
        <label>
          {t("instance")}
          <select
            value={sourceId}
            onChange={(event) => {
              setSourceId(event.target.value);
              setQuery(null);
              setResult({ kind: "idle" });
            }}
          >
            {sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("filter")}
          <input
            type="search"
            value={title}
            maxLength={100}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={!source || result.kind === "loading"}>
          {t("businessReadCatalogue")}
        </Button>
      </form>
      {result.kind === "idle" && <p role="status">{t("businessSelectRead")}</p>}
      {result.kind === "loading" && <p role="status">{t("businessLoading")}</p>}
      {(result.kind === "error" || result.kind === "denied") && (
        <p role="alert">
          {t(result.kind === "denied" ? "businessDenied" : "businessError")}
        </p>
      )}
      {result.kind === "ready" && (
        <>
          {result.value.partial && (
            <p className="notice" role="status">
              {t("businessPartial")}
            </p>
          )}
          <p role="status">{t("result", { count: result.value.total })}</p>
          {kind === "film" &&
            source &&
            context.capabilities.nativeMovieMonitoring &&
            context.capabilities.nativeGroupMonitoring && (
              <BusinessMovieMonitorGroup
                key={
                  source.id +
                  ":" +
                  String(query?.nonce) +
                  ":" +
                  String(result.value.offset)
                }
                context={context}
                source={source.id}
                rows={result.value.rows}
                locale={locale}
                beginRead={beginRead}
                onDenied={onDenied}
              />
            )}

          {kind === "film" &&
            source &&
            context.capabilities.qualityGoalGroups && (
              <BusinessGoalGroupCreate
                key={
                  source.id +
                  ":" +
                  String(query?.nonce) +
                  ":" +
                  String(result.value.offset)
                }
                context={context}
                source={source.id}
                rows={result.value.rows}
                t={t}
                locale={locale}
                beginRead={beginRead}
                onDenied={onDenied}
              />
            )}
          {result.value.rows.length === 0 ? (
            <p className="empty">{t("noMatch")}</p>
          ) : (
            <ul className="business-results">
              {result.value.rows.map((row) => (
                <li key={row.nativeId} className="line">
                  <div>
                    <strong>{row.title}</strong>
                    {row.year > 0 && (
                      <small>
                        {" "}
                        ·{" "}
                        {new Intl.NumberFormat(locale, {
                          useGrouping: false,
                        }).format(row.year)}
                      </small>
                    )}
                  </div>
                  <small>
                    {t(
                      row.fileState === "reported"
                        ? "businessReported"
                        : row.fileState === "none"
                          ? "businessNoFile"
                          : "businessUnknownFile",
                    )}
                  </small>
                  {(kind === "film"
                    ? context.capabilities.nativeMovieMonitoring
                    : context.capabilities.nativeEpisodeMonitoring) &&
                    source &&
                    row.canonicalId !== null && (
                      <BusinessMonitor
                        context={context}
                        source={source}
                        kind={kind}
                        nativeId={row.nativeId}
                        canonicalId={row.canonicalId}
                        title={row.title}
                        locale={locale}
                        beginRead={beginRead}
                        onDenied={onDenied}
                      />
                    )}
                  {kind === "series" &&
                    context.capabilities.nativePolicyMonitoring &&
                    source &&
                    row.canonicalId !== null && (
                      <BusinessSeriesPolicy
                        key={row.source + ":" + row.nativeId + ":policy"}
                        context={context}
                        source={source}
                        seriesId={row.nativeId}
                        tvdbId={row.canonicalId}
                        title={row.title}
                        locale={locale}
                        beginRead={beginRead}
                        onDenied={onDenied}
                      />
                    )}
                  {context.capabilities.releaseSearch && source && (
                    <BusinessRelease
                      key={row.source + ":" + row.nativeId}
                      context={context}
                      source={source}
                      kind={kind}
                      nativeId={row.nativeId}
                      canonicalId={row.canonicalId}
                      title={row.title}
                      locale={locale}
                      beginRead={beginRead}
                      onDenied={onDenied}
                    />
                  )}
                  {context.capabilities.goalsWrite &&
                    kind === "film" &&
                    row.canonicalId !== null && (
                      <BusinessGoalCreate
                        context={context}
                        source={row.source}
                        movieId={row.nativeId}
                        tmdbId={row.canonicalId}
                        title={row.title}
                        t={t}
                        onDenied={onDenied}
                        beginRead={beginRead}
                      />
                    )}
                  {context.capabilities.qualityGoalSeries &&
                    kind === "series" &&
                    row.canonicalId !== null && (
                      <BusinessSeriesGoalCreate
                        key={row.source + ":" + row.nativeId + ":series-goal"}
                        context={context}
                        source={row.source}
                        seriesId={row.nativeId}
                        tvdbId={row.canonicalId}
                        title={row.title}
                        locale={locale}
                        t={t}
                        onDenied={onDenied}
                        beginRead={beginRead}
                      />
                    )}
                  {context.capabilities.lists && row.canonicalId !== null && (
                    <BusinessListAdd
                      context={context}
                      source={row.source}
                      kind={kind}
                      canonicalId={row.canonicalId}
                      title={row.title}
                      t={t}
                      onDenied={onDenied}
                      beginRead={beginRead}
                    />
                  )}
                  {context.capabilities.watch && row.canonicalId !== null && (
                    <BusinessWatch
                      context={context}
                      source={row.source}
                      kind={kind}
                      canonicalId={row.canonicalId}
                      title={row.title}
                      t={t}
                      onDenied={onDenied}
                      beginRead={beginRead}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {result.value.continuationUnavailable && (
            <p role="status">{t("businessPageUnavailable")}</p>
          )}
          <div className="business-actions">
            {result.value.offset > 0 && (
              <Button
                onClick={() => {
                  setResult({ kind: "loading" });
                  setQuery((previous) => ({
                    title: previous?.title ?? "",
                    cursor: null,
                    nonce: (previous?.nonce ?? 0) + 1,
                  }));
                }}
              >
                {t("businessFirstPage")}
              </Button>
            )}
            {result.value.nextCursor && (
              <Button
                onClick={() => {
                  const cursor = result.value.nextCursor;
                  setResult({ kind: "loading" });
                  setQuery((previous) => ({
                    title: previous?.title ?? "",
                    cursor,
                    nonce: (previous?.nonce ?? 0) + 1,
                  }));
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

export function PrivateBusinessPanel({
  page,
  state,
  refresh,
  beginRead,
  t,
  locale,
}: {
  page: "overview" | "movies" | "series" | "queue" | "calendar" | "inbox";
  state: ContextState;
  refresh: () => void;
  beginRead: () => () => void;
  t: Copy;
  locale: Locale;
}) {
  if (state.kind !== "ready")
    return (
      <Panel title={t("businessSources")} note={t("businessSourcesNote")}>
        <p role={state.kind === "loading" ? "status" : "alert"}>
          {t(
            state.kind === "loading"
              ? "businessLoading"
              : state.kind === "denied"
                ? "businessDenied"
                : "businessError",
          )}
        </p>
        {state.kind !== "loading" && (
          <Button onClick={refresh}>{t("businessRefresh")}</Button>
        )}
      </Panel>
    );
  const context = state.value;
  if (page === "movies" || page === "series") {
    if (
      !context.capabilities.catalogue &&
      !context.capabilities.metadataSearch &&
      !context.capabilities.wantedReview
    )
      return <p role="status">{t("businessDenied")}</p>;
    const props = {
      context,
      t,
      locale,
      kind: page === "movies" ? ("film" as const) : ("series" as const),
      onDenied: refresh,
      beginRead,
    };
    return (
      <>
        {context.capabilities.catalogue && (
          <CataloguePanel key={state.revision + ":" + page} {...props} />
        )}
        {context.capabilities.wantedReview && (
          <BusinessWanted key={state.revision + ":wanted:" + page} {...props} />
        )}
        {context.capabilities.metadataSearch && (
          <BusinessMetadata
            key={state.revision + ":metadata:" + page}
            {...props}
          />
        )}
      </>
    );
  }
  const viewProps = { context, t, locale, onDenied: refresh, beginRead };
  if (page === "queue" && context.capabilities.queue)
    return (
      <>
        <BusinessQueue key={state.revision + ":queue"} {...viewProps} />
        {context.capabilities.history && (
          <BusinessHistory
            key={state.revision + ":history-queue"}
            {...viewProps}
          />
        )}
      </>
    );
  if (page === "calendar" && context.capabilities.calendar)
    return (
      <BusinessCalendar key={state.revision + ":calendar"} {...viewProps} />
    );
  if (page !== "overview")
    return (
      <Panel title={t("businessNotQualified")} note={t("businessSourcesNote")}>
        <p>{t("businessNotQualifiedNote")}</p>
      </Panel>
    );
  return (
    <>
      <Panel
        title={t("businessSources")}
        note={t("businessSourcesNote")}
        action={<Button onClick={refresh}>{t("businessRefresh")}</Button>}
      >
        {!context.capabilities.configured ? (
          <p role="status">{t("businessNotConfigured")}</p>
        ) : !context.capabilities.sources ? (
          <p role="status">{t("businessDenied")}</p>
        ) : context.items.length === 0 ? (
          <p role="status">{t("businessNoSources")}</p>
        ) : (
          <ul className="business-results">
            {context.items.map((item) => (
              <li className="line" key={item.id}>
                <strong>{item.name}</strong>
                <small>{item.kind === "radarr" ? "Radarr" : "Sonarr"}</small>
              </li>
            ))}
          </ul>
        )}
        {context.truncated && (
          <p className="notice" role="status">
            {t("businessPartial")}
          </p>
        )}
      </Panel>
      {context.capabilities.diagnostics && context.items.length > 0 && (
        <BusinessDiagnostics
          key={state.revision + ":diagnostics"}
          {...viewProps}
        />
      )}
      {context.capabilities.incidents && context.items.length > 0 && (
        <BusinessIncidents key={state.revision + ":incidents"} {...viewProps} />
      )}
      {context.capabilities.journal && context.items.length > 0 && (
        <BusinessReceipts key={state.revision + ":receipts"} {...viewProps} />
      )}
      {(context.capabilities.notificationsHealth ||
        context.capabilities.notificationsDownload ||
        context.capabilities.notificationsCalendar) &&
        context.items.length > 0 && (
          <BusinessScopedNotifications
            key={state.revision + ":notifications"}
            {...viewProps}
          />
        )}
      {context.capabilities.history && context.items.length > 0 && (
        <BusinessHistory key={state.revision + ":history"} {...viewProps} />
      )}
      {context.capabilities.goals &&
        context.items.some(
          (s) =>
            s.kind === "radarr" ||
            (s.kind === "sonarr" && context.capabilities.qualityGoalSeries),
        ) && <BusinessGoals key={state.revision + ":goals"} {...viewProps} />}
      {context.capabilities.lists && context.items.length > 0 && (
        <BusinessLists key={state.revision + ":lists"} {...viewProps} />
      )}
      {context.capabilities.taste && context.items.length > 0 && (
        <BusinessTaste key={state.revision + ":taste"} {...viewProps} />
      )}
      {context.capabilities.statistics && context.items.length > 0 && (
        <BusinessStatistics
          key={state.revision + ":statistics"}
          {...viewProps}
        />
      )}
    </>
  );
}
