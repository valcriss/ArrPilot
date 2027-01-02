import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import {
  parseListRead,
  type ListPage,
} from "./private-business-lists-contract";
import type { BusinessContext } from "./private-business-context";
import type { Copy, Message, Locale } from "./i18n";
import {
  criteria,
  due,
  parseGoalCreated,
  parseGoalList,
  parseGoalVisible,
  parseGoalManage,
  parseGoalSchedule,
  parseGoalNoticePreference,
  parseGoalNotices,
  parseSeriesGoalList,
  parseNamedFilmPreview,
  parseNamedFilmCollections,
  type NamedFilmReference,
  parseSeriesGoalPreview,
  parseSeriesGoalVisible,
  type SeriesGoal,
  type SeriesGoalReference,
  type SeriesGoalAggregateRequest,
  type GoalScheduleView,
  type GoalNoticeRow,
  type Criterion,
  type Goal,
  type GoalList,
} from "./private-business-goals-contract";
const path = "/api/v1/local/active-arr-connections";
type Props = {
  context: BusinessContext;
  t: Copy;
  onDenied: () => void;
  beginRead: () => () => void;
};
const label = (c: Criterion): Message =>
  c === "declared-file"
    ? "businessGoalFile"
    : c === "configured-quality-cutoff"
      ? "businessGoalCutoff"
      : "businessGoalFormat";
const recommendation = (g: Pick<Goal, "recommendation">): Message =>
  g.recommendation === "review-profile"
    ? "businessGoalProfileChanged"
    : g.recommendation === "paused"
      ? "businessGoalPaused"
      : g.recommendation === "evaluate"
        ? "businessGoalNoAssessment"
        : g.recommendation === "verify-unknown"
          ? "businessGoalUnknown"
          : g.recommendation === "inspect-unmet"
            ? "businessGoalNotMet"
            : "businessGoalMet";
function useGoalApi(
  { context, onDenied, beginRead }: Props,
  source: string,
  kind: "radarr" | "sonarr" = "radarr",
) {
  const pending = useRef<AbortController | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState<Message | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  async function request(
    action: string,
    query: Record<string, unknown>,
    write = false,
  ) {
    const collectionDiscovery = action === "named-film-collection-discovery",
      filmListDiscovery = action === "named-film-list-discovery",
      seriesListDiscovery = action === "named-series-list-discovery",
      listDiscovery = filmListDiscovery || seriesListDiscovery;
    if (
      ((collectionDiscovery || filmListDiscovery) &&
        (write ||
          kind !== "radarr" ||
          !context.capabilities.qualityGoalFilmReferences)) ||
      (seriesListDiscovery &&
        (write ||
          kind !== "sonarr" ||
          !context.capabilities.qualityGoalSeriesAggregates)) ||
      (listDiscovery && !context.capabilities.lists) ||
      pending.current ||
      !context.capabilities.goals ||
      (write && !context.capabilities.goalsWrite) ||
      (kind === "sonarr" && !context.capabilities.qualityGoalSeries) ||
      !context.items.some((s) => s.id === source && s.kind === kind)
    )
      return null;
    const controller = new AbortController();
    pending.current = controller;
    const done = beginRead();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(
        collectionDiscovery ? "/api/v1/local/active-arr-review" : path,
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
          body: JSON.stringify(
            collectionDiscovery
              ? {
                  action: "review",
                  review: "radarr-collections",
                  draftId: source,
                  query: { source, selection: { mode: "known" } },
                }
              : listDiscovery
                ? { action: "lists-read", draftId: source, operation: query }
                : { action, query },
          ),
        },
      );
      if (controller.signal.aborted) return null;
      if (response.status === 401) {
        window.location.replace("/login");
        return null;
      }
      if (response.status === 403 || response.status === 404) {
        setMessage("businessDenied");
        onDenied();
        return null;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return null;
      if (
        raw &&
        typeof raw === "object" &&
        "state" in raw &&
        (raw.state === "denied" || raw.state === "not-approved")
      ) {
        setMessage("businessDenied");
        onDenied();
        return null;
      }
      return raw;
    } catch {
      if (!controller.signal.aborted)
        setMessage(write ? "businessGoalUnconfirmed" : "businessError");
      return null;
    } finally {
      done();
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return { busy, message, setMessage, request };
}
function GoalStatus({
  busy,
  message,
  t,
}: {
  busy: boolean;
  message: Message | null;
  t: Copy;
}) {
  return (
    <>
      {busy && <p role="status">{t("businessLoading")}</p>}
      {message && <p role="status">{t(message)}</p>}
    </>
  );
}
const schedulerCopy = {
  fr: {
    title: "Évaluation planifiée",
    load: "Consulter la planification",
    none: "Aucune planification active",
    daily: "Chaque jour",
    weekly: "Chaque semaine",
    off: "Désactiver",
    notice: "Notifier dans ArrPilot",
    noneNotice: "Pas de notification",
    readNotices: "Consulter les notifications d’objectifs",
    mark: "Marquer comme lu",
    confirm:
      "Autoriser uniquement l’observation planifiée de cet objectif, sans rechercher, télécharger ni modifier un média ?",
    confirmStop: "Arrêter cette évaluation planifiée ?",
    confirmNotice: "Modifier la préférence de notification interne ?",
    disabled: "Planificateur indisponible",
    next: "Prochaine évaluation",
    unread: "Non lues",
    previous: "Page précédente",
    nextPage: "Page suivante",
    codes: {
      "goal-met": "Objectif atteint",
      "profile-changed": "Profil modifié",
      "group-changed": "Groupe modifié",
    },
    status: {
      enabled: "active",
      disabled: "désactivée",
      suspended: "suspendue",
    },
  },
  en: {
    title: "Scheduled evaluation",
    load: "Review schedule",
    none: "No active schedule",
    daily: "Daily",
    weekly: "Weekly",
    off: "Disable",
    notice: "Notify in ArrPilot",
    noneNotice: "No notification",
    readNotices: "Read goal notices",
    mark: "Mark read",
    confirm:
      "Allow only scheduled observation of this goal, without searching, downloading or modifying media?",
    confirmStop: "Stop scheduled evaluation?",
    confirmNotice: "Change the internal notice preference?",
    disabled: "Scheduler unavailable",
    next: "Next evaluation",
    unread: "Unread",
    previous: "Previous page",
    nextPage: "Next page",
    codes: {
      "goal-met": "Goal met",
      "profile-changed": "Profile changed",
      "group-changed": "Group changed",
    },
    status: {
      enabled: "enabled",
      disabled: "disabled",
      suspended: "suspended",
    },
  },
} as const;
function GoalScheduleControls({
  goal,
  source,
  locale,
  api,
}: {
  goal: Goal | SeriesGoal;
  source: string;
  locale: Locale;
  api: ReturnType<typeof useGoalApi>;
}) {
  const l = schedulerCopy[locale],
    [current, setCurrent] = useState<{
      runnerAvailable: boolean;
      schedule: GoalScheduleView | null;
    } | null>(null),
    [preference, setPreference] = useState<{
      mode: "none" | "internal";
      version: number;
    } | null>(null);
  const query = { goalId: goal.id, sources: [source] };
  const applyError = () => api.setMessage("businessGoalUnconfirmed");
  async function load() {
    const raw = await api.request("quality-goal-schedule", query);
    const s = parseGoalSchedule(raw, goal.id, "schedule", goal.version);
    if (!s) {
      if (raw !== null) applyError();
      return;
    }
    setCurrent(s);
    const pref = await api.request("quality-goal-notice-preference", query);
    const p = parseGoalNoticePreference(pref, goal.id);
    if (p) setPreference(p);
    else if (pref !== null) applyError();
  }
  async function configure(mode: "daily" | "weekly" | "off") {
    if (
      !current ||
      !goal.canEdit ||
      current.schedule?.version === 2147483647 ||
      (mode !== "off" &&
        (!current.runnerAvailable ||
          goal.status !== "active" ||
          goal.group?.state === "review-required")) ||
      !window.confirm(
        mode === "off"
          ? l.confirmStop
          : l.confirm +
              (goal.targets.length > 1 || goal.group
                ? "\n" +
                  (goal.group
                    ? (goal.group.reference.kind === "sonarr-series"
                        ? `TVDb ${goal.group.reference.tvdbId}`
                        : goal.group.reference.kind === "sonarr-instance" ||
                            goal.group.reference.kind === "sonarr-personal-list"
                          ? seriesReferenceTitle(goal.group.reference, locale) +
                            (goal.group.reference.kind ===
                            "sonarr-personal-list"
                              ? " " + goal.group.reference.listId
                              : "") +
                            " · " +
                            goal.group.reference.series
                              .map(
                                (row) =>
                                  `TVDb ${row.tvdbId} (#${row.seriesId})`,
                              )
                              .join(" · ")
                          : namedFilmTitle(goal.group.reference, locale)) + "\n"
                    : "") +
                  goal.targets
                    .map((t) =>
                      t.target.kind === "film"
                        ? "TMDb " + t.target.tmdbId
                        : (goal.group?.reference.kind === "sonarr-instance" ||
                          goal.group?.reference.kind === "sonarr-personal-list"
                            ? `#${t.target.seriesId} `
                            : "") +
                          `S${t.target.seasonNumber}E${t.target.episodeNumber}`,
                    )
                    .join(" · ")
                : ""),
      )
    )
      return;
    const raw = await api.request(
      "quality-goal-configure-schedule",
      {
        ...query,
        mode,
        expectedDefinitionVersion: goal.version,
        expectedScheduleVersion: current.schedule?.version ?? 0,
        confirmedByUser: true,
      },
      true,
    );
    const s = parseGoalSchedule(raw, goal.id, "configured", goal.version);
    if (s && s.schedule?.version === (current.schedule?.version ?? 0) + 1)
      setCurrent(s);
    else {
      setCurrent(null);
      if (raw !== null) applyError();
    }
  }
  async function notify(mode: "none" | "internal") {
    if (!preference || !window.confirm(l.confirmNotice)) return;
    const raw = await api.request(
      "quality-goal-set-notice-preference",
      {
        ...query,
        mode,
        expectedVersion: preference.version,
        confirmedByUser: true,
      },
      true,
    );
    const p = parseGoalNoticePreference(raw, goal.id);
    if (p && p.mode === mode && p.version === preference.version + 1)
      setPreference(p);
    else {
      setPreference(null);
      if (raw !== null) applyError();
    }
  }
  return (
    <section className="business-scheduler" aria-label={l.title}>
      <h4>{l.title}</h4>
      <Button disabled={api.busy} onClick={() => void load()}>
        {l.load}
      </Button>
      {current && (
        <>
          <p>
            {current.schedule ? l.status[current.schedule.status] : l.none}
            {current.schedule?.nextDueAtMs &&
              " · " +
                l.next +
                ": " +
                new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(current.schedule.nextDueAtMs))}
          </p>
          {!current.runnerAvailable && <p>{l.disabled}</p>}
          <div className="business-filters">
            <Button
              disabled={
                api.busy ||
                !current.runnerAvailable ||
                goal.status !== "active" ||
                goal.group?.state === "review-required"
              }
              onClick={() => void configure("daily")}
            >
              {l.daily}
            </Button>
            <Button
              disabled={
                api.busy ||
                !current.runnerAvailable ||
                goal.status !== "active" ||
                goal.group?.state === "review-required"
              }
              onClick={() => void configure("weekly")}
            >
              {l.weekly}
            </Button>
            <Button
              disabled={
                api.busy ||
                !current.schedule ||
                current.schedule.status === "disabled"
              }
              onClick={() => void configure("off")}
            >
              {l.off}
            </Button>
          </div>
          {preference && (
            <label>
              {l.notice}
              <select
                aria-label={l.notice}
                disabled={api.busy}
                value={preference.mode}
                onChange={(e) =>
                  void notify(e.target.value as "none" | "internal")
                }
              >
                <option value="none">{l.noneNotice}</option>
                <option value="internal">{l.notice}</option>
              </select>
            </label>
          )}
        </>
      )}
    </section>
  );
}
function GoalNotices({
  source,
  locale,
  api,
}: {
  source: string;
  locale: Locale;
  api: ReturnType<typeof useGoalApi>;
}) {
  const l = schedulerCopy[locale],
    [current, setCurrent] = useState<{
      page: number;
      total: number;
      unread: number;
      notices: GoalNoticeRow[];
    } | null>(null);
  async function read(page = 1) {
    const raw = await api.request("quality-goal-notices", {
      sources: [source],
      page,
      unreadOnly: false,
    });
    const p = parseGoalNotices(raw, page);
    if (p) setCurrent({ ...p, page });
    else if (raw !== null) api.setMessage("businessError");
  }
  async function mark(row: GoalNoticeRow) {
    const raw = await api.request(
      "quality-goal-mark-notice",
      { id: row.id, sources: [source] },
      true,
    );
    if (
      raw &&
      typeof raw === "object" &&
      "state" in raw &&
      raw.state === "quality-goal" &&
      "result" in raw &&
      raw.result &&
      typeof raw.result === "object" &&
      "state" in raw.result &&
      raw.result.state === "marked" &&
      "id" in raw.result &&
      raw.result.id === row.id
    )
      await read(current?.page ?? 1);
    else if (raw !== null) api.setMessage("businessGoalUnconfirmed");
  }
  return (
    <section className="business-scheduler" aria-label={l.readNotices}>
      <Button disabled={api.busy} onClick={() => void read()}>
        {l.readNotices}
      </Button>
      {current && (
        <>
          <p>
            {l.unread}: {current.unread}
          </p>
          <ul>
            {current.notices.map((row) => (
              <li key={row.id}>
                {l.codes[row.code]} ·{" "}
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(row.observedAtMs))}
                {row.readAtMs === null && (
                  <Button disabled={api.busy} onClick={() => void mark(row)}>
                    {l.mark}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button
            disabled={api.busy || current.page === 1}
            onClick={() => void read(current.page - 1)}
          >
            {l.previous}
          </Button>
          <Button
            disabled={api.busy || current.page * 20 >= current.total}
            onClick={() => void read(current.page + 1)}
          >
            {l.nextPage}
          </Button>
        </>
      )}
    </section>
  );
}
function GoalWorkspace(props: Props & { source: string; locale: Locale }) {
  const { t, source, locale, context } = props;
  const api = useGoalApi(props, source);
  const [page, setPage] = useState<GoalList | null>(null);
  async function read(p = 1) {
    setPage(null);
    const raw = await api.request("quality-goal-list", {
      sources: [source],
      page: p,
    });
    const value = parseGoalList(
      raw,
      source,
      p,
      context.capabilities.qualityGoalGroups ? 10 : 1,
      context.capabilities.qualityGoalFilmReferences === true,
    );
    if (value) setPage(value);
    else if (raw !== null) api.setMessage("businessError");
  }
  async function mutate(
    g: Goal,
    action: "refresh" | "pause" | "resume" | "delete",
  ) {
    if (
      !g.canEdit ||
      !context.capabilities.goalsWrite ||
      g.version >= 2147483647 ||
      !window.confirm(t("businessGoalConfirm"))
    )
      return;
    setPage(null);
    const raw = await api.request(
      action === "refresh" ? "quality-goal-refresh" : "quality-goal-manage",
      {
        goalId: g.id,
        sources: [source],
        expectedVersion: g.version,
        confirmedByUser: true,
        ...(action === "refresh" ? {} : { action }),
      },
      true,
    );
    const result =
      action === "refresh"
        ? parseGoalVisible(
            raw,
            source,
            g.id,
            g.version,
            context.capabilities.qualityGoalGroups ? 10 : 1,
            context.capabilities.qualityGoalFilmReferences === true,
          )
        : parseGoalManage(raw, g.id, g.version, action);
    if (!result) {
      if (raw !== null) api.setMessage("businessGoalUnconfirmed");
      return;
    }
    await read();
  }
  return (
    <>
      {context.capabilities.qualityGoalFilmReferences && (
        <NamedFilmGoalCreate {...props} />
      )}
      <Button disabled={api.busy} onClick={() => void read()}>
        {t("businessGoalsRead")}
      </Button>
      <GoalStatus {...api} t={t} />
      {context.capabilities.qualityGoalScheduler && (
        <GoalNotices source={source} locale={locale} api={api} />
      )}
      {page && (
        <>
          {!page.goals.length && (
            <p className="empty">{t("businessGoalEmpty")}</p>
          )}
          <ul className="business-results">
            {page.goals.map((g) => (
              <li className="line" key={g.id}>
                <div>
                  <strong>
                    {g.group
                      ? namedFilmTitle(g.group.reference, locale)
                      : g.targets.length === 1
                        ? t("businessGoalFilm", {
                            number: g.targets[0].target.tmdbId,
                          })
                        : locale === "fr"
                          ? `${g.targets.length} films sélectionnés`
                          : `${g.targets.length} selected films`}
                  </strong>
                  <p>
                    {t(label(g.criterion))} ·{" "}
                    {t(
                      g.status === "active"
                        ? "businessGoalActive"
                        : "businessGoalPaused",
                    )}
                  </p>
                  {(g.targets.length > 1 || g.group) && (
                    <p>
                      {g.targets
                        .map((row) => "TMDb " + row.target.tmdbId)
                        .join(" · ")}
                    </p>
                  )}
                  {g.progress && (g.targets.length > 1 || g.group) && (
                    <p>
                      {g.progress.met}/{g.progress.total}{" "}
                      {locale === "fr" ? "objectifs atteints" : "targets met"}
                    </p>
                  )}
                  {g.dueOn && (
                    <small>
                      {t("businessGoalDue")}: {g.dueOn}
                    </small>
                  )}
                  <p role="status">
                    {g.recommendation === "review-membership"
                      ? namedFilmCopy[locale].changed
                      : t(recommendation(g))}
                    {g.progress &&
                      ` · ${new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(g.progress.evaluatedAt))}`}
                  </p>
                </div>
                {g.canEdit &&
                  (g.group
                    ? context.capabilities.qualityGoalNamedScheduler
                    : g.targets.length === 1 ||
                      context.capabilities.qualityGoalGroupScheduler) &&
                  context.capabilities.qualityGoalScheduler && (
                    <GoalScheduleControls
                      key={g.id + ":" + g.version}
                      goal={g}
                      source={source}
                      locale={locale}
                      api={api}
                    />
                  )}
                {g.canEdit && context.capabilities.goalsWrite && (
                  <div className="business-filters">
                    <Button
                      disabled={
                        api.busy ||
                        g.status !== "active" ||
                        g.group?.state === "review-required" ||
                        g.version >= 2147483647
                      }
                      onClick={() => void mutate(g, "refresh")}
                    >
                      {t("businessGoalEvaluate")}
                    </Button>
                    <Button
                      disabled={
                        api.busy ||
                        g.version >= 2147483647 ||
                        (g.status === "paused" &&
                          g.group?.state === "review-required")
                      }
                      onClick={() =>
                        void mutate(
                          g,
                          g.status === "active" ? "pause" : "resume",
                        )
                      }
                    >
                      {t(
                        g.status === "active"
                          ? "businessGoalPause"
                          : "businessGoalResume",
                      )}
                    </Button>
                    <Button
                      disabled={api.busy || g.version >= 2147483647}
                      onClick={() => void mutate(g, "delete")}
                    >
                      {t("businessGoalDelete")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="business-filters">
            {page.page > 1 && (
              <Button
                disabled={api.busy}
                onClick={() => void read(page.page - 1)}
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {page.page * 20 < page.total && (
              <Button
                disabled={api.busy}
                onClick={() => void read(page.page + 1)}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </>
  );
}
export function BusinessGoals(props: Props & { locale: Locale }) {
  const sources = props.context.items.filter(
      (s) =>
        s.kind === "radarr" ||
        (s.kind === "sonarr" && props.context.capabilities.qualityGoalSeries),
    ),
    [source, setSource] = useState(sources[0]?.id ?? "");
  return (
    <Panel
      title={props.t("businessGoals")}
      note={
        props.context.capabilities.qualityGoalSeries ||
        props.context.capabilities.qualityGoalFilmReferences
          ? props.locale === "fr"
            ? "Objectifs personnels sur des références exactes et informations déclarées par Arr. Aucun contrôle du disque, téléchargement ni action native."
            : "Personal goals for exact references based on Arr declarations. No disk verification, download or native action."
          : props.t("businessGoalsNote")
      }
    >
      <label>
        {props.t("instance")}
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {sources.some((s) => s.id === source) &&
        (sources.find((s) => s.id === source)?.kind === "sonarr" ? (
          <SeriesGoalWorkspace key={source} source={source} {...props} />
        ) : (
          <GoalWorkspace key={source} source={source} {...props} />
        ))}
    </Panel>
  );
}
export function BusinessGoalCreate(
  props: Props & {
    source: string;
    movieId: number;
    tmdbId: number;
    title: string;
  },
) {
  const { t, source, movieId, tmdbId, title, context } = props;
  const api = useGoalApi(props, source);
  const [open, setOpen] = useState(false),
    [criterion, setCriterion] = useState<Criterion>("declared-file"),
    [date, setDate] = useState(""),
    [created, setCreated] = useState(false);
  async function create() {
    if (
      !context.capabilities.goalsWrite ||
      created ||
      !due(date || null) ||
      !window.confirm(t("businessGoalConfirm"))
    )
      return;
    setOpen(false);
    const raw = await api.request(
      "quality-goal-create",
      {
        criterion,
        dueOn: date || null,
        targets: [{ source, target: { kind: "film", movieId, tmdbId } }],
        confirmedByUser: true,
      },
      true,
    );
    const id = parseGoalCreated(raw);
    if (!id) {
      if (raw !== null) api.setMessage("businessGoalUnconfirmed");
      return;
    }
    setCreated(true);
    const observed = parseGoalVisible(
      await api.request("quality-goal-read", { goalId: id, sources: [source] }),
      source,
      id,
      1,
    );
    if (
      observed &&
      observed.criterion === criterion &&
      observed.dueOn === (date || null) &&
      observed.targets[0].target.movieId === movieId &&
      observed.targets[0].target.tmdbId === tmdbId
    )
      api.setMessage("businessGoalCreated");
    else api.setMessage("businessGoalUnconfirmed");
  }
  return (
    <div
      className="business-goal-control"
      role="group"
      aria-label={`${t("businessGoalCreate")}: ${title}`}
    >
      <Button disabled={api.busy || created} onClick={() => setOpen(!open)}>
        {t("businessGoalCreate")}
      </Button>
      {open && (
        <form
          className="business-filters"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <label>
            {t("businessGoalCriterion")}
            <select
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as Criterion)}
            >
              {criteria.map((c) => (
                <option value={c} key={c}>
                  {t(label(c))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessGoalDue")}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={api.busy || !due(date || null)}>
            {t("businessGoalCreate")}
          </Button>
        </form>
      )}
      <GoalStatus {...api} t={t} />
    </div>
  );
}

/** A local personal objective for an exact, bounded selection on this page.
 * Selecting and reviewing does not run native commands or alter monitoring. */
export function BusinessGoalGroupCreate(
  props: Props & {
    source: string;
    locale: Locale;
    rows: {
      source: string;
      nativeId: number;
      canonicalId: number | null;
      title: string;
    }[];
  },
) {
  const { source, locale, rows, t, context } = props;
  const api = useGoalApi(props, source);
  const [selection, setSelection] = useState<number[]>([]);
  const [criterion, setCriterion] = useState<Criterion>("declared-file");
  const [date, setDate] = useState("");
  const [open, setOpen] = useState(false);
  const eligible = rows.filter(
    (r) => r.source === source && r.canonicalId !== null,
  );
  const chosen = eligible.filter((r) => selection.includes(r.nativeId));
  const l =
    locale === "fr"
      ? {
          title: "Objectif pour plusieurs films",
          select: "Sélectionner de 2 à 10 films de cette page",
          prepare: "Vérifier la sélection",
          confirm: "Créer l’objectif groupé",
          review: "Sélection exacte à observer",
          prompt:
            "Créer cet objectif personnel pour les films sélectionnés, sans recherche ni changement dans Arr ?",
          cancel: "Annuler",
          created: "Objectif groupé créé et vérifié.",
        }
      : {
          title: "Goal for several films",
          select: "Select 2–10 films from this page",
          prepare: "Review selection",
          confirm: "Create group goal",
          review: "Exact selection to observe",
          prompt:
            "Create this personal goal for the selected films, without searching or changing Arr?",
          cancel: "Cancel",
          created: "Group goal created and verified.",
        };
  const [created, setCreated] = useState(false);
  const [verified, setVerified] = useState(false);
  const valid =
    chosen.length >= 2 &&
    chosen.length <= 10 &&
    chosen.length === selection.length &&
    new Set(chosen.map((r) => r.canonicalId)).size === chosen.length &&
    due(date || null);
  async function submit() {
    if (
      !context.capabilities.qualityGoalGroups ||
      !valid ||
      !open ||
      created ||
      !window.confirm(l.prompt)
    )
      return;
    const targets = chosen.map((row) => ({
      source,
      target: {
        kind: "film" as const,
        movieId: row.nativeId,
        tmdbId: row.canonicalId!,
      },
    }));
    const raw = await api.request(
      "quality-goal-create",
      { criterion, dueOn: date || null, targets, confirmedByUser: true },
      true,
    );
    const id = parseGoalCreated(raw);
    if (!id) {
      if (raw !== null) api.setMessage("businessGoalUnconfirmed");
      return;
    }
    setOpen(false);
    setCreated(true);
    const observed = parseGoalVisible(
      await api.request("quality-goal-read", { goalId: id, sources: [source] }),
      source,
      id,
      1,
      10,
    );
    if (
      observed &&
      observed.criterion === criterion &&
      observed.dueOn === (date || null) &&
      JSON.stringify(observed.targets) === JSON.stringify(targets)
    )
      setVerified(true);
    else api.setMessage("businessGoalUnconfirmed");
  }
  return (
    <section className="business-scheduler" aria-label={l.title}>
      <h3>{l.title}</h3>
      <p>{l.select}</p>
      {!open && !created && (
        <div className="business-filters">
          {eligible.map((r) => (
            <label key={r.nativeId}>
              <input
                type="checkbox"
                checked={selection.includes(r.nativeId)}
                disabled={
                  api.busy ||
                  (!selection.includes(r.nativeId) && selection.length >= 10)
                }
                onChange={(e) =>
                  setSelection((old) =>
                    e.target.checked
                      ? [...old, r.nativeId]
                      : old.filter((id) => id !== r.nativeId),
                  )
                }
              />
              {r.title}
            </label>
          ))}
          <label>
            {t("businessGoalCriterion")}
            <select
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as Criterion)}
            >
              {criteria.map((c) => (
                <option key={c} value={c}>
                  {t(label(c))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessGoalDue")}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button disabled={!valid || api.busy} onClick={() => setOpen(true)}>
            {l.prepare}
          </Button>
        </div>
      )}
      {open && (
        <div>
          <p>{l.review}</p>
          <ul>
            {chosen.map((r) => (
              <li key={r.nativeId}>
                {r.title} · TMDb {r.canonicalId}
              </li>
            ))}
          </ul>
          <Button disabled={!valid || api.busy} onClick={() => void submit()}>
            {l.confirm}
          </Button>
          <Button disabled={api.busy} onClick={() => setOpen(false)}>
            {l.cancel}
          </Button>
        </div>
      )}
      {verified && <p role="status">{l.created}</p>}
      <GoalStatus {...api} t={t} />
    </section>
  );
}

const seriesGoalCopy = {
  fr: {
    title: "Objectif pour une série",
    preview: "Vérifier les épisodes de la série",
    membership: "Épisodes actuellement connus à observer",
    create: "Créer l’objectif de série",
    cancel: "Annuler",
    prompt:
      "Créer cet objectif local pour exactement les épisodes affichés, sans recherche, téléchargement ni modification de Sonarr ?",
    created: "Objectif de série créé et vérifié.",
    unavailable:
      "Impossible de vérifier une liste complète de 1 à 25 épisodes. Aucun objectif n’a été créé.",
    changed:
      "La composition de la série a changé : recréer un objectif après vérification des nouveaux épisodes.",
    manual:
      "Évaluation manuelle uniquement. Aucun téléchargement ni recherche automatique.",
    met: "épisodes conformes",
    series: "Série TVDb",
  },
  en: {
    title: "Series goal",
    preview: "Review series episodes",
    membership: "Currently known episodes to observe",
    create: "Create series goal",
    cancel: "Cancel",
    prompt:
      "Create this local goal for exactly the displayed episodes, without searching, downloading or modifying Sonarr?",
    created: "Series goal created and verified.",
    unavailable:
      "Cannot verify a complete set of 1–25 episodes. No goal was created.",
    changed:
      "Series membership changed: recreate the goal after reviewing the new episodes.",
    manual: "Manual evaluation only. No automatic download or search.",
    met: "episodes met",
    series: "TVDb series",
  },
} as const;
function SeriesGoalWorkspace(
  props: Props & { source: string; locale: Locale },
) {
  const { source, locale, t, context } = props;
  const l = seriesGoalCopy[locale];
  const api = useGoalApi(props, source, "sonarr");
  const [page, setPage] =
    useState<ReturnType<typeof parseSeriesGoalList>>(null);
  async function read(p = 1) {
    setPage(null);
    const raw = await api.request("quality-goal-list", {
      sources: [source],
      page: p,
    });
    const data = parseSeriesGoalList(
      raw,
      source,
      p,
      context.capabilities.qualityGoalSeriesAggregates === true,
    );
    if (data) setPage(data);
    else if (raw !== null) api.setMessage("businessError");
  }
  async function mutate(
    g: SeriesGoal,
    action: "refresh" | "pause" | "resume" | "delete",
  ) {
    if (
      !g.canEdit ||
      !context.capabilities.goalsWrite ||
      g.version >= 2147483647 ||
      !window.confirm(t("businessGoalConfirm"))
    )
      return;
    setPage(null);
    const raw = await api.request(
      action === "refresh" ? "quality-goal-refresh" : "quality-goal-manage",
      {
        goalId: g.id,
        sources: [source],
        expectedVersion: g.version,
        confirmedByUser: true,
        ...(action === "refresh" ? {} : { action }),
      },
      true,
    );
    const result =
      action === "refresh"
        ? parseSeriesGoalVisible(
            raw,
            source,
            g.id,
            g.version,
            context.capabilities.qualityGoalSeriesAggregates === true,
          )
        : parseGoalManage(raw, g.id, g.version, action);
    if (!result) {
      if (raw !== null) api.setMessage("businessGoalUnconfirmed");
      return;
    }
    await read();
  }
  return (
    <section aria-label={l.title} className="business-goal-control">
      <p>
        {context.capabilities.qualityGoalNamedScheduler
          ? locale === "fr"
            ? "Évaluation manuelle ou planifiée sur confirmation. Aucune recherche ni modification automatique."
            : "Manual or explicitly scheduled evaluation. No automatic search or modification."
          : l.manual}
      </p>
      {context.capabilities.qualityGoalSeriesAggregates &&
        context.capabilities.goalsWrite && (
          <SeriesAggregateGoalCreate
            {...props}
            source={source}
            locale={locale}
          />
        )}
      <Button disabled={api.busy} onClick={() => void read()}>
        {t("businessGoalsRead")}
      </Button>
      <GoalStatus {...api} t={t} />
      {context.capabilities.qualityGoalNamedScheduler && (
        <GoalNotices source={source} locale={locale} api={api} />
      )}
      {page && (
        <>
          {!page.goals.length && (
            <p className="empty">
              {locale === "fr"
                ? "Aucun objectif de série pour cette instance."
                : "No series goal for this instance."}
            </p>
          )}
          <ul className="business-results">
            {page.goals.map((g) => (
              <li key={g.id} className="line">
                <div>
                  <strong>
                    {seriesReferenceTitle(g.group.reference, locale)} ·{" "}
                    {g.targets.length}{" "}
                    {locale === "fr" ? "épisodes" : "episodes"}
                  </strong>
                  <p>
                    {t(label(g.criterion))} ·{" "}
                    {t(
                      g.status === "active"
                        ? "businessGoalActive"
                        : "businessGoalPaused",
                    )}
                  </p>
                  {g.group.reference.kind !== "sonarr-series" && (
                    <p>
                      {g.group.reference.series
                        .map((row) => "TVDb " + row.tvdbId)
                        .join(" · ")}
                    </p>
                  )}
                  <p>
                    {g.targets
                      .map(
                        (r) =>
                          (g.group.reference.kind === "sonarr-series"
                            ? ""
                            : `#${r.target.seriesId} `) +
                          `S${r.target.seasonNumber}E${r.target.episodeNumber}`,
                      )
                      .join(" · ")}
                  </p>
                  {g.progress && (
                    <p>
                      {g.progress.met}/{g.progress.total} {l.met}
                    </p>
                  )}
                  {g.dueOn && (
                    <small>
                      {t("businessGoalDue")}: {g.dueOn}
                    </small>
                  )}
                  <p role="status">
                    {g.recommendation === "review-membership"
                      ? l.changed
                      : t(recommendation({ recommendation: g.recommendation }))}
                  </p>
                </div>
                {g.canEdit &&
                  (g.group.reference.kind === "sonarr-series" ||
                    context.capabilities.qualityGoalSeriesAggregateScheduler) &&
                  context.capabilities.qualityGoalNamedScheduler && (
                    <GoalScheduleControls
                      key={g.id + ":" + g.version}
                      goal={g}
                      source={source}
                      locale={locale}
                      api={api}
                    />
                  )}
                {g.canEdit && context.capabilities.goalsWrite && (
                  <div className="business-filters">
                    <Button
                      disabled={
                        api.busy ||
                        g.status !== "active" ||
                        g.group.state === "review-required" ||
                        g.version >= 2147483647
                      }
                      onClick={() => void mutate(g, "refresh")}
                    >
                      {t("businessGoalEvaluate")}
                    </Button>
                    <Button
                      disabled={
                        api.busy ||
                        g.version >= 2147483647 ||
                        (g.status === "paused" &&
                          g.group.state === "review-required")
                      }
                      onClick={() =>
                        void mutate(
                          g,
                          g.status === "active" ? "pause" : "resume",
                        )
                      }
                    >
                      {t(
                        g.status === "active"
                          ? "businessGoalPause"
                          : "businessGoalResume",
                      )}
                    </Button>
                    <Button
                      disabled={api.busy || g.version >= 2147483647}
                      onClick={() => void mutate(g, "delete")}
                    >
                      {t("businessGoalDelete")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="business-filters">
            {page.page > 1 && (
              <Button
                disabled={api.busy}
                onClick={() => void read(page.page - 1)}
              >
                {t("businessPreviousPage")}
              </Button>
            )}
            {page.page * 20 < page.total && (
              <Button
                disabled={api.busy}
                onClick={() => void read(page.page + 1)}
              >
                {t("businessNextPage")}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
function seriesReferenceTitle(ref: SeriesGoalReference, locale: Locale) {
  if (ref.kind === "sonarr-series")
    return `${seriesGoalCopy[locale].series} ${ref.tvdbId}`;
  if (ref.kind === "sonarr-instance")
    return locale === "fr" ? "Instance Sonarr" : "Sonarr instance";
  return locale === "fr"
    ? "Liste personnelle de séries"
    : "Personal series list";
}
function SeriesAggregateGoalCreate(
  props: Props & { source: string; locale: Locale },
) {
  const { source, locale, t, context } = props,
    api = useGoalApi(props, source, "sonarr"),
    fr = locale === "fr";
  const [kind, setKind] =
      useState<SeriesGoalAggregateRequest["kind"]>("sonarr-instance"),
    [lists, setLists] = useState<ListPage | null>(null),
    [selected, setSelected] = useState(""),
    [preview, setPreview] =
      useState<ReturnType<typeof parseSeriesGoalPreview>>(null),
    [criterion, setCriterion] = useState<Criterion>("declared-file"),
    [date, setDate] = useState(""),
    [failed, setFailed] = useState(false),
    [submitted, setSubmitted] = useState(false),
    [verified, setVerified] = useState(false);
  const own = lists?.lists.find(
    (row) =>
      row.id === selected &&
      row.owned &&
      row.itemCount >= 1 &&
      row.itemCount <= 25,
  );
  const reference: SeriesGoalAggregateRequest | null =
    kind === "sonarr-instance"
      ? { kind, source }
      : own
        ? { kind, source, listId: own.id }
        : null;
  async function discover(page = 1) {
    setSelected("");
    setPreview(null);
    setFailed(false);
    setLists(null);
    const q = { action: "list" as const, page };
    const raw = await api.request("named-series-list-discovery", q);
    const result = parseListRead(raw, q);
    if (result?.state === "listed") setLists(result);
    else if (raw !== null) api.setMessage("businessError");
  }
  async function review() {
    if (!reference) return;
    setPreview(null);
    setFailed(false);
    const raw = await api.request("quality-goal-preview-group", reference);
    const result = parseSeriesGoalPreview(raw, reference);
    if (result && result.reference.kind !== "sonarr-series") setPreview(result);
    else if (raw !== null) setFailed(true);
  }
  async function create() {
    if (
      !preview ||
      preview.reference.kind === "sonarr-series" ||
      submitted ||
      !context.capabilities.qualityGoalSeriesAggregates ||
      !context.capabilities.goalsWrite ||
      !due(date || null) ||
      !window.confirm(
        fr
          ? "Créer cet objectif pour la composition exacte affichée, sans modifier Sonarr ?"
          : "Create this goal for the exact displayed membership, without modifying Sonarr?",
      )
    )
      return;
    const chosen = preview;
    setSubmitted(true);
    setPreview(null);
    const raw = await api.request(
      "quality-goal-create",
      {
        group: chosen.reference,
        targets: chosen.targets,
        criterion,
        dueOn: date || null,
        confirmedByUser: true,
      },
      true,
    );
    const id = parseGoalCreated(raw);
    if (!id) {
      api.setMessage("businessGoalUnconfirmed");
      return;
    }
    const observed = parseSeriesGoalVisible(
      await api.request("quality-goal-read", { goalId: id, sources: [source] }),
      source,
      id,
      1,
      true,
    );
    if (
      observed &&
      observed.criterion === criterion &&
      observed.dueOn === (date || null) &&
      observed.group.state === "reviewed" &&
      JSON.stringify(observed.group.reference) ===
        JSON.stringify(chosen.reference) &&
      JSON.stringify(observed.targets) === JSON.stringify(chosen.targets)
    )
      setVerified(true);
    else api.setMessage("businessGoalUnconfirmed");
  }
  const title = fr
    ? "Objectif par référence de séries"
    : "Goal by series reference";
  return (
    <section aria-label={title} className="business-goal-control">
      <h4>{title}</h4>
      <p>
        {fr
          ? context.capabilities.qualityGoalSeriesAggregateScheduler
            ? "Évaluation manuelle ou planifiée sur confirmation, composition complète (1 à 25 séries et 1 à 25 épisodes). Aucune action native."
            : "Évaluation manuelle, composition complète uniquement (1 à 25 séries et 1 à 25 épisodes). Aucune planification ni action native."
          : context.capabilities.qualityGoalSeriesAggregateScheduler
            ? "Manual or explicitly scheduled evaluation, complete membership (1–25 series and 1–25 episodes). No native action."
            : "Manual evaluation, complete membership only (1–25 series and 1–25 episodes). No scheduling or native action."}
      </p>
      {!submitted && !preview && (
        <>
          <label>
            {fr ? "Choisir une référence" : "Choose a reference"}
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as SeriesGoalAggregateRequest["kind"]);
                setSelected("");
                setLists(null);
                setPreview(null);
                setFailed(false);
              }}
            >
              <option value="sonarr-instance">
                {fr ? "Instance Sonarr" : "Sonarr instance"}
              </option>
              <option value="sonarr-personal-list">
                {fr ? "Liste personnelle de séries" : "Personal series list"}
              </option>
            </select>
          </label>
          {kind === "sonarr-personal-list" && (
            <>
              <Button disabled={api.busy} onClick={() => void discover()}>
                {fr ? "Lister mes listes" : "List my lists"}
              </Button>
              {lists && (
                <>
                  <label>
                    {fr ? "Liste personnelle" : "Personal list"}
                    <select
                      value={selected}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      <option value="">{fr ? "Sélectionner" : "Select"}</option>
                      {lists.lists
                        .filter(
                          (row) =>
                            row.owned &&
                            row.itemCount >= 1 &&
                            row.itemCount <= 25,
                        )
                        .map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {lists.page > 1 && (
                    <Button
                      disabled={api.busy}
                      onClick={() => void discover(lists.page - 1)}
                    >
                      {t("businessPreviousPage")}
                    </Button>
                  )}
                  {lists.nextPage !== null && (
                    <Button
                      disabled={api.busy}
                      onClick={() => void discover(lists.nextPage!)}
                    >
                      {t("businessNextPage")}
                    </Button>
                  )}
                </>
              )}
            </>
          )}
          <Button
            disabled={api.busy || !reference}
            onClick={() => void review()}
          >
            {fr ? "Vérifier la composition" : "Review membership"}
          </Button>
        </>
      )}
      {failed && (
        <p role="status">
          {fr
            ? "Composition complète non vérifiable, vide, mixte ou trop grande."
            : "Membership is unverifiable, empty, mixed or too large."}
        </p>
      )}
      {preview && preview.reference.kind !== "sonarr-series" && (
        <form
          className="business-filters"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <p>
            {fr ? "Séries confirmées" : "Confirmed series"}:{" "}
            {preview.reference.series.length}
          </p>
          <ul>
            {preview.reference.series.map((row) => (
              <li key={row.seriesId}>
                TVDb {row.tvdbId} · Sonarr #{row.seriesId}
              </li>
            ))}
          </ul>
          <p>
            {fr
              ? "Épisodes actuellement connus à observer"
              : "Currently known episodes to observe"}
            : {preview.targets.length}
          </p>
          <ul>
            {preview.targets.map((row) => (
              <li key={row.target.episodeId}>
                #{row.target.seriesId} S{row.target.seasonNumber}E
                {row.target.episodeNumber}
              </li>
            ))}
          </ul>
          <label>
            {t("businessGoalCriterion")}
            <select
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as Criterion)}
            >
              {criteria.map((c) => (
                <option key={c} value={c}>
                  {t(label(c))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessGoalDue")}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={api.busy || !due(date || null)}>
            {fr ? "Créer l’objectif référencé" : "Create referenced goal"}
          </Button>
          <Button
            type="button"
            disabled={api.busy}
            onClick={() => setPreview(null)}
          >
            {fr ? "Annuler" : "Cancel"}
          </Button>
        </form>
      )}
      {verified && (
        <p role="status">
          {fr
            ? "Objectif référencé créé et vérifié."
            : "Referenced goal created and verified."}
        </p>
      )}
      <GoalStatus {...api} t={t} />
    </section>
  );
}
export function BusinessSeriesGoalCreate(
  props: Props & {
    source: string;
    seriesId: number;
    tvdbId: number;
    title: string;
    locale: Locale;
  },
) {
  const { source, seriesId, tvdbId, title, locale, t, context } = props;
  const l = seriesGoalCopy[locale];
  const api = useGoalApi(props, source, "sonarr");
  const reference: SeriesGoalReference = {
    kind: "sonarr-series",
    source,
    seriesId,
    tvdbId,
  };
  const [preview, setPreview] =
      useState<ReturnType<typeof parseSeriesGoalPreview>>(null),
    [failed, setFailed] = useState(false),
    [criterion, setCriterion] = useState<Criterion>("declared-file"),
    [date, setDate] = useState(""),
    [submitted, setSubmitted] = useState(false),
    [verified, setVerified] = useState(false);
  async function review() {
    setPreview(null);
    setFailed(false);
    const raw = await api.request("quality-goal-preview-group", reference);
    const observed = parseSeriesGoalPreview(raw, reference);
    if (observed) setPreview(observed);
    else if (raw !== null) setFailed(true);
  }
  async function create() {
    if (
      !preview ||
      submitted ||
      !context.capabilities.goalsWrite ||
      !context.capabilities.qualityGoalSeries ||
      !due(date || null) ||
      !window.confirm(l.prompt)
    )
      return;
    const selected = preview;
    setPreview(null);
    setSubmitted(true);
    const raw = await api.request(
      "quality-goal-create",
      {
        group: selected.reference,
        targets: selected.targets,
        criterion,
        dueOn: date || null,
        confirmedByUser: true,
      },
      true,
    );
    const id = parseGoalCreated(raw);
    if (!id) {
      api.setMessage("businessGoalUnconfirmed");
      return;
    }
    const observed = parseSeriesGoalVisible(
      await api.request("quality-goal-read", { goalId: id, sources: [source] }),
      source,
      id,
      1,
    );
    if (
      observed &&
      observed.criterion === criterion &&
      observed.dueOn === (date || null) &&
      observed.group.state === "reviewed" &&
      JSON.stringify(observed.group.reference) ===
        JSON.stringify(selected.reference) &&
      JSON.stringify(observed.targets) === JSON.stringify(selected.targets)
    )
      setVerified(true);
    else api.setMessage("businessGoalUnconfirmed");
  }
  return (
    <section
      aria-label={`${l.title}: ${title}`}
      className="business-goal-control"
    >
      {!preview && !submitted && (
        <Button disabled={api.busy} onClick={() => void review()}>
          {l.preview}
        </Button>
      )}
      {failed && <p role="status">{l.unavailable}</p>}
      {preview && (
        <form
          className="business-filters"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <p>
            {l.membership}: {preview.targets.length}
          </p>
          <ul>
            {preview.targets.map((r) => (
              <li key={r.target.episodeId}>
                S{r.target.seasonNumber}E{r.target.episodeNumber}
              </li>
            ))}
          </ul>
          <label>
            {t("businessGoalCriterion")}
            <select
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as Criterion)}
            >
              {criteria.map((c) => (
                <option key={c} value={c}>
                  {t(label(c))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessGoalDue")}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={api.busy || !due(date || null)}>
            {l.create}
          </Button>
          <Button
            type="button"
            disabled={api.busy}
            onClick={() => setPreview(null)}
          >
            {l.cancel}
          </Button>
        </form>
      )}
      {verified && <p role="status">{l.created}</p>}
      <GoalStatus {...api} t={t} />
    </section>
  );
}

const namedFilmCopy = {
  fr: {
    title: "Objectif par référence de films",
    instance: "Instance Radarr",
    collection: "Collection Radarr",
    list: "Liste personnelle de films",
    choose: "Choisir une référence",
    discover: "Lister les références",
    preview: "Vérifier les films",
    review: "Films actuellement connus à observer",
    create: "Créer l’objectif référencé",
    cancel: "Annuler",
    prompt:
      "Créer cet objectif pour exactement les films affichés, sans recherche, téléchargement ni modification de Radarr ?",
    created: "Objectif référencé créé et vérifié.",
    unavailable:
      "La référence n’est pas entièrement vérifiable (1 à 25 films enregistrés requis). Aucun objectif créé.",
    empty: "Aucune référence admissible dans cette page.",
    changed:
      "La composition a changé : vérifier la nouvelle sélection puis recréer l’objectif.",
    manual:
      "Évaluation manuelle ; aucune recherche ni modification automatique.",
  },
  en: {
    title: "Goal by film reference",
    instance: "Radarr instance",
    collection: "Radarr collection",
    list: "Personal film list",
    choose: "Choose a reference",
    discover: "List references",
    preview: "Review films",
    review: "Currently known films to observe",
    create: "Create referenced goal",
    cancel: "Cancel",
    prompt:
      "Create this goal for exactly the displayed films, without searching, downloading or modifying Radarr?",
    created: "Referenced goal created and verified.",
    unavailable:
      "The reference cannot be completely verified (1–25 registered films required). No goal created.",
    empty: "No eligible reference in this page.",
    changed:
      "Membership has changed: review the new selection and recreate the goal.",
    manual: "Manual evaluation; no automatic search or modification.",
  },
} as const;
function namedFilmTitle(ref: NamedFilmReference, locale: Locale) {
  const l = namedFilmCopy[locale];
  return ref.kind === "radarr-instance"
    ? l.instance
    : ref.kind === "radarr-collection"
      ? `${l.collection} TMDb ${ref.tmdbId}`
      : l.list;
}
function NamedFilmGoalCreate(
  props: Props & { source: string; locale: Locale },
) {
  const { source, locale, t, context } = props,
    l = namedFilmCopy[locale],
    api = useGoalApi(props, source);
  const [kind, setKind] =
      useState<NamedFilmReference["kind"]>("radarr-instance"),
    [criterion, setCriterion] = useState<Criterion>("declared-file"),
    [date, setDate] = useState(""),
    [lists, setLists] = useState<ListPage | null>(null),
    [collections, setCollections] =
      useState<ReturnType<typeof parseNamedFilmCollections>>(null),
    [selected, setSelected] = useState(""),
    [preview, setPreview] =
      useState<ReturnType<typeof parseNamedFilmPreview>>(null),
    [failed, setFailed] = useState(false),
    [submitted, setSubmitted] = useState(false),
    [verified, setVerified] = useState(false);
  const filmCollection = collections?.find(
    (x) =>
      String(x.nativeId) === selected &&
      x.knownMemberCount >= 1 &&
      x.knownMemberCount <= 25 &&
      x.knownMemberCount === x.registeredCount,
  );
  const ownList = lists?.lists.find(
    (x) =>
      x.id === selected && x.owned && x.itemCount >= 1 && x.itemCount <= 25,
  );
  const ref: NamedFilmReference | null =
    kind === "radarr-instance"
      ? { kind, source }
      : kind === "radarr-collection" && filmCollection
        ? {
            kind,
            source,
            collectionId: filmCollection.nativeId,
            tmdbId: filmCollection.tmdbId,
          }
        : kind === "radarr-personal-list" && ownList
          ? { kind, source, listId: ownList.id }
          : null;
  async function discover(page = 1) {
    setSelected("");
    setPreview(null);
    setFailed(false);
    setCollections(null);
    setLists(null);
    if (kind === "radarr-collection") {
      const raw = await api.request("named-film-collection-discovery", {});
      const rows = parseNamedFilmCollections(raw, source);
      if (rows) setCollections(rows);
      else if (raw !== null) api.setMessage("businessError");
    } else if (kind === "radarr-personal-list") {
      const q = { action: "list" as const, page };
      const raw = await api.request("named-film-list-discovery", q);
      const rows = parseListRead(raw, q);
      if (rows?.state === "listed") setLists(rows);
      else if (raw !== null) api.setMessage("businessError");
    }
  }
  async function review() {
    if (!ref) return;
    setPreview(null);
    setFailed(false);
    const raw = await api.request("quality-goal-preview-group", ref);
    const selected = parseNamedFilmPreview(raw, ref);
    if (selected) setPreview(selected);
    else if (raw !== null) setFailed(true);
  }
  async function submit() {
    if (
      !preview ||
      submitted ||
      !context.capabilities.goalsWrite ||
      !context.capabilities.qualityGoalFilmReferences ||
      !due(date || null) ||
      !window.confirm(l.prompt)
    )
      return;
    const chosen = preview;
    setPreview(null);
    setSubmitted(true);
    const raw = await api.request(
      "quality-goal-create",
      {
        group: chosen.reference,
        targets: chosen.targets,
        criterion,
        dueOn: date || null,
        confirmedByUser: true,
      },
      true,
    );
    const id = parseGoalCreated(raw);
    if (!id) {
      api.setMessage("businessGoalUnconfirmed");
      return;
    }
    const result = parseGoalVisible(
      await api.request("quality-goal-read", { goalId: id, sources: [source] }),
      source,
      id,
      1,
      1,
      true,
    );
    if (
      result?.group?.state === "reviewed" &&
      result.criterion === criterion &&
      result.dueOn === (date || null) &&
      JSON.stringify(result.group.reference) ===
        JSON.stringify(chosen.reference) &&
      JSON.stringify(result.targets) === JSON.stringify(chosen.targets)
    )
      setVerified(true);
    else api.setMessage("businessGoalUnconfirmed");
  }
  return (
    <section className="business-goal-control" aria-label={l.title}>
      <h3>{l.title}</h3>
      <p>
        {context.capabilities.qualityGoalNamedScheduler
          ? locale === "fr"
            ? "Évaluation manuelle ou planifiée sur confirmation. Aucune recherche ni modification automatique."
            : "Manual or explicitly scheduled evaluation. No automatic search or modification."
          : l.manual}
      </p>
      {!preview && !submitted && (
        <div className="business-filters">
          <label>
            {l.choose}
            <select
              value={kind}
              disabled={api.busy}
              onChange={(e) => {
                setKind(e.target.value as NamedFilmReference["kind"]);
                setCollections(null);
                setLists(null);
                setSelected("");
                setFailed(false);
              }}
            >
              <option value="radarr-instance">{l.instance}</option>
              <option value="radarr-collection">{l.collection}</option>
              {context.capabilities.lists && (
                <option value="radarr-personal-list">{l.list}</option>
              )}
            </select>
          </label>
          {kind !== "radarr-instance" && (
            <Button disabled={api.busy} onClick={() => void discover()}>
              {l.discover}
            </Button>
          )}
          {collections && (
            <>
              <select
                aria-label={l.collection}
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">{l.choose}</option>
                {collections.map((r) => (
                  <option
                    key={r.nativeId}
                    value={r.nativeId}
                    disabled={
                      r.knownMemberCount < 1 ||
                      r.knownMemberCount > 25 ||
                      r.knownMemberCount !== r.registeredCount
                    }
                  >
                    {r.title} ({r.registeredCount}/{r.knownMemberCount})
                  </option>
                ))}
              </select>
              {!collections.some(
                (r) =>
                  r.knownMemberCount >= 1 &&
                  r.knownMemberCount <= 25 &&
                  r.knownMemberCount === r.registeredCount,
              ) && <p>{l.empty}</p>}
            </>
          )}
          {lists && (
            <>
              <select
                aria-label={l.list}
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">{l.choose}</option>
                {lists.lists
                  .filter((r) => r.owned)
                  .map((r) => (
                    <option
                      key={r.id}
                      value={r.id}
                      disabled={r.itemCount < 1 || r.itemCount > 25}
                    >
                      {r.name} ({r.itemCount})
                    </option>
                  ))}
              </select>
              {!lists.lists.some(
                (r) => r.owned && r.itemCount >= 1 && r.itemCount <= 25,
              ) && <p>{l.empty}</p>}
              {lists.page > 1 && (
                <Button
                  disabled={api.busy}
                  onClick={() => void discover(lists.page - 1)}
                >
                  {t("businessPreviousPage")}
                </Button>
              )}
              {lists.nextPage !== null && (
                <Button
                  disabled={api.busy}
                  onClick={() => void discover(lists.nextPage!)}
                >
                  {t("businessNextPage")}
                </Button>
              )}
            </>
          )}
          <Button disabled={!ref || api.busy} onClick={() => void review()}>
            {l.preview}
          </Button>
        </div>
      )}
      {failed && <p role="status">{l.unavailable}</p>}
      {preview && (
        <form
          className="business-filters"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p>
            {preview.reference.kind === "radarr-collection"
              ? (filmCollection?.title ??
                namedFilmTitle(preview.reference, locale))
              : preview.reference.kind === "radarr-personal-list"
                ? (ownList?.name ?? namedFilmTitle(preview.reference, locale))
                : (context.items.find((x) => x.id === source)?.name ??
                  namedFilmTitle(preview.reference, locale))}
          </p>
          <p>
            {l.review}: {preview.targets.length}
          </p>
          <ul>
            {preview.targets.map((r) => (
              <li key={r.target.movieId}>TMDb {r.target.tmdbId}</li>
            ))}
          </ul>
          <label>
            {t("businessGoalCriterion")}
            <select
              value={criterion}
              onChange={(e) => setCriterion(e.target.value as Criterion)}
            >
              {criteria.map((c) => (
                <option key={c} value={c}>
                  {t(label(c))}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessGoalDue")}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={api.busy || !due(date || null)}>
            {l.create}
          </Button>
          <Button disabled={api.busy} onClick={() => setPreview(null)}>
            {l.cancel}
          </Button>
        </form>
      )}
      {verified && <p role="status">{l.created}</p>}
      <GoalStatus {...api} t={t} />
    </section>
  );
}
