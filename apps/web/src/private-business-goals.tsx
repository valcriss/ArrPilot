import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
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
const recommendation = (g: Goal): Message =>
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
function useGoalApi({ context, onDenied, beginRead }: Props, source: string) {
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
    if (
      pending.current ||
      !context.capabilities.goals ||
      (write && !context.capabilities.goalsWrite) ||
      !context.items.some((s) => s.id === source && s.kind === "radarr")
    )
      return null;
    const controller = new AbortController();
    pending.current = controller;
    const done = beginRead();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({ action, query }),
      });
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
  goal: Goal;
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
        (!current.runnerAvailable || goal.status !== "active")) ||
      !window.confirm(
        mode === "off"
          ? l.confirmStop
          : l.confirm +
              (goal.targets.length > 1
                ? "\n" +
                  goal.targets.map((t) => "TMDb " + t.target.tmdbId).join(" · ")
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
                api.busy || !current.runnerAvailable || goal.status !== "active"
              }
              onClick={() => void configure("daily")}
            >
              {l.daily}
            </Button>
            <Button
              disabled={
                api.busy || !current.runnerAvailable || goal.status !== "active"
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
                    {g.targets.length === 1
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
                  {g.targets.length > 1 && (
                    <p>
                      {g.targets
                        .map((row) => "TMDb " + row.target.tmdbId)
                        .join(" · ")}
                    </p>
                  )}
                  {g.progress && g.targets.length > 1 && (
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
                    {t(recommendation(g))}
                    {g.progress &&
                      ` · ${new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(g.progress.evaluatedAt))}`}
                  </p>
                </div>
                {g.canEdit &&
                  (g.targets.length === 1 ||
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
                        g.version >= 2147483647
                      }
                      onClick={() => void mutate(g, "refresh")}
                    >
                      {t("businessGoalEvaluate")}
                    </Button>
                    <Button
                      disabled={api.busy || g.version >= 2147483647}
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
  const sources = props.context.items.filter((s) => s.kind === "radarr"),
    [source, setSource] = useState(sources[0]?.id ?? "");
  return (
    <Panel title={props.t("businessGoals")} note={props.t("businessGoalsNote")}>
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
      {sources.some((s) => s.id === source) && (
        <GoalWorkspace key={source} source={source} {...props} />
      )}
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
