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
    const value = parseGoalList(raw, source, p);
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
        ? parseGoalVisible(raw, source, g.id, g.version)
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
                    {t("businessGoalFilm", {
                      number: g.targets[0].target.tmdbId,
                    })}
                  </strong>
                  <p>
                    {t(label(g.criterion))} ·{" "}
                    {t(
                      g.status === "active"
                        ? "businessGoalActive"
                        : "businessGoalPaused",
                    )}
                  </p>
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
