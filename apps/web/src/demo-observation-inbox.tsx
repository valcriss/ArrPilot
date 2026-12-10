import {
  demoBroadcastFormatter,
  demoInboxItemKey,
  demoInboxKinds,
  maxDemoInboxReadBatch,
  projectDemoObservationInbox,
  summarizeDemoObservationDigest,
  type DemoInboxKind,
} from "@arrpilot/core";
import { Panel } from "@arrpilot/ui";
import { useEffect, useRef, useState } from "react";
import { DemoDigestPreferencePanel } from "./demo-digest-preference";
import {
  fetchDemoObservationReadView,
  markDemoObservationRead,
  type DemoObservationReadView,
} from "./demo-observation-read-client";
import type { Copy, Locale } from "./i18n";

type Detail =
  { status: "loading" | "unavailable" } | { status: "open"; id: string };

export function DemoObservationInbox({
  t,
  locale,
  openAgenda,
}: {
  t: Copy;
  locale: Locale;
  openAgenda: (id: string) => void;
}) {
  const [view, setView] = useState<DemoObservationReadView | null>(null);
  const calendar = view?.calendar ?? null;
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState(false);
  const activeMark = useRef<AbortController | null>(null);
  const activeDetail = useRef<AbortController | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [revision, setRevision] = useState(0);
  const [showDigest, setShowDigest] = useState(false);
  const [source, setSource] = useState("");
  const [kind, setKind] = useState<DemoInboxKind>();
  const [includeUnmonitored, setIncludeUnmonitored] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  useEffect(
    () => () => {
      activeMark.current?.abort();
      activeDetail.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetchDemoObservationReadView(controller.signal);
        if (!controller.signal.aborted) setView(response);
      } catch {
        if (!controller.signal.aborted) setView(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [revision]);

  const inbox =
    calendar === null
      ? null
      : projectDemoObservationInbox(calendar, {
          source: source || undefined,
          kind,
          includeUnmonitored,
        });
  const digest =
    showDigest && inbox !== null ? summarizeDemoObservationDigest(inbox) : null;
  function closeDetail() {
    activeDetail.current?.abort();
    activeDetail.current = null;
    setDetail(null);
  }
  async function openDetail(id: string) {
    if (activeDetail.current !== null || loading || marking || view === null)
      return;
    if (detail?.status === "open" && detail.id === id) {
      closeDetail();
      return;
    }
    const controller = new AbortController();
    activeDetail.current = controller;
    setDetail({ status: "loading" });
    setShowDigest(false);
    try {
      const current = await fetchDemoObservationReadView(controller.signal);
      if (controller.signal.aborted) return;
      // Only a current mark for the very same account and pair can select
      // the detail. A similar row or matching title is not a substitute.
      const stillVisible = projectDemoObservationInbox(current.calendar, {
        source: source || undefined,
        kind,
        includeUnmonitored,
      }).items.some((item) => {
        const mark = current.marks.get(demoInboxItemKey(item));
        return mark?.id === id && (!unreadOnly || !mark.read);
      });
      setView(current);
      setDetail(
        stillVisible ? { status: "open", id } : { status: "unavailable" },
      );
    } catch {
      if (!controller.signal.aborted) {
        setView(null);
        setDetail({ status: "unavailable" });
      }
    } finally {
      if (activeDetail.current === controller) activeDetail.current = null;
    }
  }
  function refresh(preview: boolean) {
    closeDetail();
    // An on-demand preview never uses a cached calendar or previous digest.
    setShowDigest(preview);
    setLoading(true);
    setRevision((value) => value + 1);
  }
  async function mark(ids: readonly string[]) {
    if (
      view === null ||
      activeMark.current !== null ||
      loading ||
      ids.length === 0 ||
      ids.length > maxDemoInboxReadBatch
    )
      return;
    closeDetail();
    const controller = new AbortController();
    activeMark.current = controller;
    setMarking(true);
    setMarkError(false);
    try {
      await markDemoObservationRead(view.csrf, ids, controller.signal);
    } catch {
      if (!controller.signal.aborted) setMarkError(true);
    } finally {
      activeMark.current = null;
      if (!controller.signal.aborted) {
        setMarking(false);
        refresh(false);
      }
    }
  }
  const rows =
    inbox?.items.map((item) => {
      const key = demoInboxItemKey(item);
      return { key, item, state: view?.marks.get(key) };
    }) ?? [];
  const unreadRows = rows.filter(({ state }) => state?.read === false);
  const visibleRows = unreadOnly ? unreadRows : rows;
  const unread =
    inbox?.coverage === "complete" || inbox?.coverage === "partial"
      ? unreadRows.length
      : null;
  const formatCount = new Intl.NumberFormat(locale);
  const kinds = {
    "schedule-changed": t("demoInboxSchedule"),
    "file-appeared": t("demoInboxFile"),
  };
  const labels = {
    complete: t("demoInboxComplete"),
    partial: t("demoInboxPartial"),
    unavailable: t("demoInboxUnavailable"),
    pending: t("demoInboxPending"),
    "no-sources": t("demoInboxNoSources"),
  };
  const displayLocale = locale === "fr" ? "fr-FR" : "en-GB";
  const day = new Intl.DateTimeFormat(displayLocale, {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const clock = demoBroadcastFormatter(displayLocale, "UTC");
  function schedule(data: { date: string; broadcastAt: string | null }) {
    return (
      <>
        <time dateTime={data.date}>{day.format(new Date(data.date))}</time>
        {data.broadcastAt !== null && (
          <>
            {" "}
            ·{" "}
            <time dateTime={data.broadcastAt}>
              {clock.format(new Date(data.broadcastAt))}
            </time>
          </>
        )}
      </>
    );
  }
  return (
    <Panel title={t("demoInboxTitle")} note={t("demoInboxNote")}>
      <DemoDigestPreferencePanel
        t={t}
        locale={locale}
        apply={(preference) => {
          setSource(preference.source);
          setKind(preference.kind === "all" ? undefined : preference.kind);
          setIncludeUnmonitored(false);
          refresh(true);
        }}
      />
      {!loading && view !== null && view.history === null && (
        <p role="status">{t("demoHistoryUnavailable")}</p>
      )}
      {!loading && view?.history != null && (
        <details>
          <summary>{t("demoHistoryTitle")}</summary>
          <p>{t("demoHistoryNote")}</p>
          {view.history.length === 0 ? (
            <p>{t("demoHistoryEmpty")}</p>
          ) : (
            <ol>
              {view.history.map(({ generation, checkedAt, sources }) => (
                <li key={generation}>
                  {t("demoHistoryReading")} {generation} ·{" "}
                  <time dateTime={checkedAt}>
                    {clock.format(new Date(checkedAt))}
                  </time>
                  <ul>
                    {sources.map(({ id, counts }) => (
                      <li key={id}>
                        {id}:{" "}
                        {counts === null
                          ? t("demoHistoryUncompared")
                          : counts.changes === 0 && counts.files === 0
                            ? t("demoHistoryNoChanges")
                            : `${t("demoHistoryChanges")} ${counts.changes} · ${t("demoHistoryFiles")} ${counts.files}`}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </details>
      )}
      <button
        type="button"
        className="link"
        disabled={loading || marking}
        onClick={() => refresh(false)}
      >
        {t("demoInboxReload")}
      </button>
      <button
        type="button"
        className="link"
        disabled={loading || marking}
        onClick={() => refresh(true)}
      >
        {t("demoDigestPreview")}
      </button>
      {detail?.status === "loading" && (
        <p role="status">{t("demoInboxDetailChecking")}</p>
      )}
      {detail?.status === "unavailable" && (
        <p role="status">{t("demoInboxDetailUnavailable")}</p>
      )}
      {loading ? (
        <p role="status">{t("demoWorksLoading")}</p>
      ) : inbox === null ? (
        <p role="alert">{t("demoWorksError")}</p>
      ) : (
        <>
          <fieldset className="demo-missing-filters">
            <legend>{t("demoCalendarFilters")}</legend>
            <label>
              {t("demoSource")}{" "}
              <select
                value={source}
                onChange={(event) => {
                  closeDetail();
                  setShowDigest(false);
                  setSource(event.currentTarget.value);
                }}
              >
                <option value="">{t("demoAllSources")}</option>
                {source !== "" &&
                  !calendar?.sources.some(({ id }) => id === source) && (
                    <option value={source}>
                      {t("demoInboxSourceUnavailable")}
                    </option>
                  )}
                {calendar?.sources.map(({ id }) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <label>
              {t("demoInboxType")}{" "}
              <select
                value={kind ?? ""}
                onChange={(event) => {
                  closeDetail();
                  setShowDigest(false);
                  const value = event.currentTarget.value;
                  setKind(
                    demoInboxKinds.find((candidate) => candidate === value),
                  );
                }}
              >
                <option value="">{t("demoMissingAny")}</option>
                {demoInboxKinds.map((value) => (
                  <option value={value} key={value}>
                    {kinds[value]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={includeUnmonitored}
                onChange={(event) => {
                  closeDetail();
                  setShowDigest(false);
                  setIncludeUnmonitored(event.currentTarget.checked);
                }}
              />{" "}
              {t("demoCalendarShowUnmonitored")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(event) => {
                  closeDetail();
                  setShowDigest(false);
                  setUnreadOnly(event.currentTarget.checked);
                }}
              />{" "}
              {t("demoInboxUnreadOnly")}
            </label>
          </fieldset>
          {digest !== null && (
            <section
              className="demo-calendar-day"
              aria-labelledby="demo-inbox-digest-title"
            >
              <h3 id="demo-inbox-digest-title">
                {t("demoDigestPreviewTitle")}
              </h3>
              <p>{t("demoDigestBasis")}</p>
              <p>{labels[digest.coverage]}</p>
              {digest.total === null ? (
                <p>{t("demoDigestTotalUnavailable")}</p>
              ) : (
                <>
                  <p>
                    {t("demoDigestTotal")}:{" "}
                    <strong>{formatCount.format(digest.total)}</strong>
                  </p>
                  {digest.groups.length > 0 && (
                    <ul aria-label={t("demoDigestGroups")}>
                      {digest.groups.map((group) => (
                        <li key={group.source + ":" + group.kind}>
                          <strong>{kinds[group.kind]}</strong>
                          {" · "}
                          {group.source} · {formatCount.format(group.count)}
                          {group.examples.length > 0 && (
                            <ul aria-label={t("demoDigestExamples")}>
                              {group.examples.map((item) => (
                                <li
                                  key={[
                                    item.mediaId,
                                    item.nativeEpisodeId,
                                    item.season,
                                    item.episode,
                                    item.kind === "schedule-changed"
                                      ? item.eventKind
                                      : "",
                                  ].join(":")}
                                >
                                  {item.title}
                                  {item.season !== null &&
                                    item.episode !== null &&
                                    " · S" +
                                      String(item.season).padStart(2, "0") +
                                      "E" +
                                      String(item.episode).padStart(2, "0")}
                                  {item.kind === "schedule-changed" && (
                                    <p>
                                      {schedule(item.before)}
                                      {" → "}
                                      {schedule(item.after)}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {digest.omittedExamples > 0 && (
                    <p>
                      {t("demoDigestOmitted")}:{" "}
                      {formatCount.format(digest.omittedExamples)}
                    </p>
                  )}
                </>
              )}
            </section>
          )}
          <p role="status">{labels[inbox.coverage]}</p>
          {markError && <p role="alert">{t("demoInboxMarkError")}</p>}
          {unread !== null && (
            <p role="status">
              {t("demoInboxUnread")}: {formatCount.format(unread)}
            </p>
          )}
          {unread !== null && unread > 0 && (
            <button
              type="button"
              className="link"
              disabled={marking || unread > maxDemoInboxReadBatch}
              onClick={() =>
                void mark(
                  unreadRows.flatMap(({ state }) => (state ? [state.id] : [])),
                )
              }
            >
              {t("demoInboxMarkVisible", { total: unread })}
            </button>
          )}
          {unread !== null && unread > maxDemoInboxReadBatch && (
            <p>{t("demoInboxMarkLimit", { total: maxDemoInboxReadBatch })}</p>
          )}
          {inbox.sources.length > 0 && (
            <details>
              <summary>{t("demoCalendarStatsBySource")}</summary>
              <ul>
                {inbox.sources.map(({ id, status, compared }) => (
                  <li key={id}>
                    {id} ·{" "}
                    {compared
                      ? t("demoInboxCompared")
                      : status === "unavailable"
                        ? t("demoUnavailable")
                        : status === "partial"
                          ? t("demoCalendarPartialSource")
                          : t("demoInboxAwaiting")}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {rows.length === 0 && inbox.coverage === "complete" && (
            <p>{t("demoInboxEmpty")}</p>
          )}
          {unreadOnly && rows.length > 0 && visibleRows.length === 0 && (
            <p>{t("demoInboxNoUnread")}</p>
          )}
          {visibleRows.length > 0 && (
            <ul aria-label={t("demoInboxItems")}>
              {visibleRows.map(({ key, item, state }) => {
                return (
                  <li key={key}>
                    <strong>
                      {kinds[item.kind]} : {item.title}
                    </strong>
                    {item.season !== null &&
                      item.episode !== null &&
                      " · S" +
                        String(item.season).padStart(2, "0") +
                        "E" +
                        String(item.episode).padStart(2, "0")}
                    {" · "}
                    {item.source} · #{item.mediaId}
                    {item.kind === "schedule-changed" && (
                      <p>
                        {schedule(item.before)}
                        {" → "}
                        {schedule(item.after)}
                      </p>
                    )}
                    {state !== undefined && (
                      <button
                        type="button"
                        className="link"
                        aria-expanded={
                          detail?.status === "open" && detail.id === state.id
                        }
                        disabled={marking || detail?.status === "loading"}
                        onClick={() => void openDetail(state.id)}
                      >
                        {detail?.status === "open" && detail.id === state.id
                          ? t("demoInboxDetailClose")
                          : t("demoInboxDetailOpen")}
                      </button>
                    )}
                    {state !== undefined &&
                      detail?.status === "open" &&
                      detail.id === state.id && (
                        <section
                          className="demo-calendar-day"
                          aria-label={t("demoInboxDetailTitle")}
                        >
                          <h3>{item.title}</h3>
                          <dl>
                            <dt>{t("demoSource")}</dt>
                            <dd>{item.source}</dd>
                            {item.season !== null && item.episode !== null && (
                              <>
                                <dt>{t("demoInboxDetailEpisode")}</dt>
                                <dd>
                                  S{String(item.season).padStart(2, "0")}E
                                  {String(item.episode).padStart(2, "0")}
                                </dd>
                              </>
                            )}
                            <dt>{t("demoInboxType")}</dt>
                            <dd>{kinds[item.kind]}</dd>
                            {item.kind === "schedule-changed" && (
                              <>
                                <dt>{t("demoInboxDetailBefore")}</dt>
                                <dd>{schedule(item.before)}</dd>
                                <dt>{t("demoInboxDetailAfter")}</dt>
                                <dd>{schedule(item.after)}</dd>
                              </>
                            )}
                          </dl>
                          <p>
                            {item.kind === "file-appeared"
                              ? t("demoInboxDetailFileBasis")
                              : t("demoInboxDetailScheduleBasis")}
                          </p>
                          {item.kind === "schedule-changed" && (
                            <button
                              type="button"
                              className="link"
                              onClick={() => openAgenda(state.id)}
                            >
                              {t("demoInboxAgendaOpen")}
                            </button>
                          )}
                        </section>
                      )}
                    {state !== undefined &&
                      (state.read ? (
                        <p>{t("demoInboxRead")}</p>
                      ) : (
                        <button
                          type="button"
                          className="link"
                          disabled={marking}
                          onClick={() => void mark([state.id])}
                        >
                          {t("demoInboxMarkRead")}
                        </button>
                      ))}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
