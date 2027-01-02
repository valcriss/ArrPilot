import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Locale } from "./i18n";
import type { WantedTarget } from "./private-business-wanted-contract";

const text = {
  fr: {
    title: "Recherches planifiées",
    note: "Un brouillon n’exécute rien. L’activation séparée autorise des commandes répétées dans Arr, qui peuvent déclencher des téléchargements.",
    eligible: "Cibles de la page actuelle",
    mode: "Mode",
    missing: "Manquants",
    upgrade: "Amélioration de qualité",
    interval: "Fréquence (jours)",
    run: "Maximum par exécution",
    daily: "Maximum par jour",
    cooldown: "Délai minimal (jours)",
    prepare: "Préparer un brouillon désactivé",
    save: "Enregistrer le brouillon (aucun lancement)",
    reload: "Consulter les règles et brouillons",
    draft: "Brouillon",
    review: "Préparer l’activation",
    enable: "Autoriser les recherches planifiées",
    cancelDraft: "Annuler le brouillon",
    cancelRule: "Arrêter la règle",
    reviewTitle: "Vérifier la cible, la fréquence et les limites",
    next: "Prochaine exécution",
    priority: "Priorité",
    profile: "Profil",
    noRun: "Aucune exécution",
    saved: "Brouillon enregistré, aucune recherche lancée.",
    active: "Règle autorisée. Aucune commande immédiate n’a été demandée.",
    stopped: "Règle arrêtée.",
    error:
      "Action non confirmée. Actualise les règles ; ne relance pas une commande incertaine.",
    noItems:
      "Consulte une page de contenus surveillés pour sélectionner des cibles.",
    waiting: "Vérification en cours…",
    window: "Maintenance",
    start: "Début local",
    duration: "Durée (minutes)",
    addWindow: "Créer une fenêtre de maintenance",
    cancelWindow: "Annuler la fenêtre",
    status: {
      enabled: "active",
      suspended: "suspendue",
      cancelled: "annulée",
      completed: "terminée",
    },
  },
  en: {
    title: "Scheduled searches",
    note: "A draft does nothing. Separate activation authorizes recurring Arr commands which may initiate downloads.",
    eligible: "Targets on this page",
    mode: "Mode",
    missing: "Missing",
    upgrade: "Quality upgrade",
    interval: "Interval (days)",
    run: "Maximum per run",
    daily: "Maximum per day",
    cooldown: "Minimum delay (days)",
    prepare: "Review a disabled draft",
    save: "Save draft (no launch)",
    reload: "Review rules and drafts",
    draft: "Draft",
    review: "Review activation",
    enable: "Authorize scheduled searches",
    cancelDraft: "Cancel draft",
    cancelRule: "Stop rule",
    reviewTitle: "Review targets, dates and limits",
    next: "Next run",
    priority: "Priority",
    profile: "Profile",
    noRun: "No next run",
    saved: "Draft saved, no search launched.",
    active: "Rule authorized. No immediate command was requested.",
    stopped: "Rule stopped.",
    error:
      "Action not confirmed. Refresh rules; never repeat an uncertain command.",
    noItems: "Review a monitored wanted page before choosing targets.",
    waiting: "Checking…",
    window: "Maintenance",
    start: "Local start",
    duration: "Duration (minutes)",
    addWindow: "Create maintenance window",
    cancelWindow: "Cancel window",
    status: {
      enabled: "enabled",
      suspended: "suspended",
      cancelled: "cancelled",
      completed: "completed",
    },
  },
} as const;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(v);
const integer = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= lo && v <= hi;
const stamp = (v: unknown): v is number => integer(v, 1, 8_640_000_000_000_000);
const day = 86_400_000;
function target(v: unknown): WantedTarget | null {
  if (!record(v)) return null;
  if (
    v.kind === "film" &&
    Object.keys(v).length === 3 &&
    integer(v.movieId, 1, 2147483647) &&
    integer(v.tmdbId, 1, 2147483647)
  )
    return { kind: "film", movieId: v.movieId, tmdbId: v.tmdbId };
  if (
    v.kind === "episode" &&
    Object.keys(v).length === 5 &&
    integer(v.seriesId, 1, 2147483647) &&
    integer(v.episodeId, 1, 2147483647) &&
    integer(v.seasonNumber, 0, 2147483647) &&
    integer(v.episodeNumber, 1, 2147483647)
  )
    return {
      kind: "episode",
      seriesId: v.seriesId,
      episodeId: v.episodeId,
      seasonNumber: v.seasonNumber,
      episodeNumber: v.episodeNumber,
    };
  return null;
}
function targetLabel(t: WantedTarget) {
  return t.kind === "film"
    ? `#${t.movieId} · TMDB #${t.tmdbId}`
    : `#${t.seriesId} · S${t.seasonNumber} E${t.episodeNumber} · #${t.episodeId}`;
}
type Item = { target: WantedTarget; priority: number; profileId: number };
type Review = {
  kind: "draft" | "rule";
  proof: string;
  draftId?: string;
  items: Item[];
  mode: "missing" | "upgrade";
  nextRunMs: number;
  intervalDays: number;
  perRun: number;
  perDay: number;
  cooldownDays: number;
};
type Draft = {
  id: string;
  createdAtMs: number;
  visibility: "current" | "stale";
};
type Rule = {
  ruleId: string;
  draftId: string;
  status: "enabled" | "suspended" | "cancelled" | "completed";
  reason: string;
  nextRunMs: number | null;
};
type Window = {
  id: string;
  startsAtMs: number;
  endsAtMs: number;
  cancelledAtMs: number | null;
  active: boolean;
};
const statuses = ["enabled", "suspended", "cancelled", "completed"];
const reasons = [
  "approved",
  "cycle-finished",
  "maintenance",
  "source-unavailable",
  "authorization-changed",
  "profile-changed",
  "command-hold",
  "uncertain",
  "interrupted",
  "restored",
  "operator-cancelled",
  "target-achieved",
  "quota",
  "invalid-evidence",
];
export function parseScheduledReview(
  raw: unknown,
  source: string,
  draftId?: string,
): Review | null {
  if (
    !record(raw) ||
    !id(raw.proof) ||
    !stamp(raw.nextRunMs) ||
    raw.expiresInMs !== 120000 ||
    (raw.mode !== "missing" && raw.mode !== "upgrade") ||
    !integer(raw.perRun, 1, 10) ||
    !integer(raw.perDay, raw.perRun, 50) ||
    !Array.isArray(raw.items) ||
    raw.items.length < 1 ||
    raw.items.length > 25
  )
    return null;
  const kind = draftId ? "rule" : "draft";
  if (
    kind === "rule"
      ? raw.state !== "scheduled-rule-preview" ||
        raw.effect !== "separate-durable-scheduler-consent" ||
        raw.sourceId !== source ||
        raw.draftId !== draftId
      : raw.state !== "scheduled-draft-preview" ||
        raw.effect !== "save-disabled-draft-only" ||
        raw.execution !== "not-attempted"
  )
    return null;
  const intervalDays =
    kind === "rule" ? Number(raw.intervalMs) / day : raw.intervalDays;
  const cooldownDays =
    kind === "rule" ? Number(raw.cooldownMs) / day : raw.cooldownDays;
  if (!integer(intervalDays, 1, 365) || !integer(cooldownDays, 1, 365))
    return null;
  const items: Item[] = [];
  for (const row of raw.items) {
    if (
      !record(row) ||
      !integer(row.priority, 0, 100) ||
      !integer(row.profileId, 1, 2147483647)
    )
      return null;
    const t = target(row.target);
    if (!t || items.some((v) => targetLabel(v.target) === targetLabel(t)))
      return null;
    items.push({ target: t, priority: row.priority, profileId: row.profileId });
  }
  return {
    kind,
    proof: raw.proof,
    ...(draftId ? { draftId } : {}),
    items,
    mode: raw.mode,
    nextRunMs: raw.nextRunMs,
    intervalDays,
    perRun: raw.perRun,
    perDay: raw.perDay,
    cooldownDays,
  };
}
function parseRules(raw: unknown, source: string): Rule[] | null {
  if (
    !record(raw) ||
    raw.state !== "scheduled-rules" ||
    raw.available !== true ||
    !Array.isArray(raw.rules) ||
    raw.rules.length > 100
  )
    return null;
  const rows: Rule[] = [];
  for (const r of raw.rules) {
    if (
      !record(r) ||
      !id(r.ruleId) ||
      !id(r.draftId) ||
      r.sourceId !== source ||
      !statuses.includes(String(r.status)) ||
      !reasons.includes(String(r.reason)) ||
      (r.nextRunMs !== null && !stamp(r.nextRunMs))
    )
      return null;
    rows.push({
      ruleId: r.ruleId,
      draftId: r.draftId,
      status: r.status as Rule["status"],
      reason: String(r.reason),
      nextRunMs: r.nextRunMs as number | null,
    });
  }
  return rows;
}
function parseDrafts(raw: unknown): Draft[] | null {
  if (
    !record(raw) ||
    raw.state !== "scheduled-drafts" ||
    !Array.isArray(raw.rules) ||
    raw.rules.length > 20
  )
    return null;
  const rows: Draft[] = [];
  for (const r of raw.rules) {
    if (
      !record(r) ||
      !id(r.id) ||
      !stamp(r.createdAtMs) ||
      (r.visibility !== "current" && r.visibility !== "stale")
    )
      return null;
    rows.push({
      id: r.id,
      createdAtMs: r.createdAtMs,
      visibility: r.visibility,
    });
  }
  return rows;
}
function parseWindows(raw: unknown, source: string): Window[] | null {
  if (
    !record(raw) ||
    raw.state !== "scheduled-maintenance-windows" ||
    !Array.isArray(raw.windows) ||
    raw.windows.length > 100
  )
    return null;
  const rows: Window[] = [];
  for (const r of raw.windows) {
    if (
      !record(r) ||
      !id(r.id) ||
      r.sourceId !== source ||
      !stamp(r.startsAtMs) ||
      !stamp(r.endsAtMs) ||
      r.endsAtMs <= r.startsAtMs ||
      (r.cancelledAtMs !== null && !stamp(r.cancelledAtMs)) ||
      typeof r.active !== "boolean"
    )
      return null;
    rows.push({
      id: r.id,
      startsAtMs: r.startsAtMs,
      endsAtMs: r.endsAtMs,
      cancelledAtMs: r.cancelledAtMs as number | null,
      active: r.active,
    });
  }
  return rows;
}
export function BusinessScheduler({
  context,
  locale,
  source,
  mode,
  candidates,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  locale: Locale;
  source: string;
  mode: "missing" | "upgrade";
  candidates: readonly { target: WantedTarget; title: string }[];
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const l = text[locale];
  const [picked, setPicked] = useState<string[]>([]),
    [priorities, setPriorities] = useState<Record<string, number>>({}),
    [interval, setInterval] = useState(1),
    [perRun, setPerRun] = useState(10),
    [perDay, setPerDay] = useState(50),
    [cooldown, setCooldown] = useState(1);
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [rules, setRules] = useState<Rule[]>([]),
    [windows, setWindows] = useState<Window[]>([]),
    [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [notice, setNotice] = useState(""),
    [start, setStart] = useState(""),
    [duration, setDuration] = useState(60);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const selection = candidates
    .filter((x) => picked.includes(targetLabel(x.target)))
    .map((x) => ({
      target: x.target,
      priority: priorities[targetLabel(x.target)] ?? 50,
    }));
  const format = (t: number | null) =>
    t === null
      ? l.noRun
      : new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(t));
  async function send(c: AbortController, body: Record<string, unknown>) {
    const r = await fetch("/api/v1/local/active-arr-connections", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: c.signal,
      headers: {
        "Content-Type": "application/json",
        "X-ArrPilot-Csrf": context.csrf,
      },
      body: JSON.stringify({ ...body, draftId: source }),
    });
    if (c.signal.aborted) throw Error("cancelled");
    if (r.status === 401) {
      window.location.replace("/login");
      throw Error("session");
    }
    if (r.status === 403 || r.status === 404) {
      onDenied();
      throw Error("denied");
    }
    const raw: unknown = r.ok ? await r.json() : null;
    if (record(raw) && raw.state === "denied") {
      onDenied();
      throw Error("denied");
    }
    return raw;
  }
  async function request(work: (c: AbortController) => Promise<void>) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    setNotice("");
    const finish = beginRead();
    try {
      await work(c);
    } catch {
      if (!c.signal.aborted) {
        setError(true);
        setReview(null);
      }
    } finally {
      finish();
      if (controller.current === c) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  async function reload(c: AbortController) {
    const d = parseDrafts(await send(c, { action: "scheduled-draft-list" }));
    const r = parseRules(
      await send(c, { action: "scheduled-rule-list" }),
      source,
    );
    const w = parseWindows(
      await send(c, { action: "scheduled-maintenance-list" }),
      source,
    );
    if (!d || !r || !w) throw Error("inventory");
    if (!c.signal.aborted) {
      setDrafts(d);
      setRules(r);
      setWindows(w);
    }
  }
  function prepare() {
    void request(async (c) => {
      setReview(null);
      const v = parseScheduledReview(
        await send(c, {
          action: "scheduled-draft-prepare",
          mode,
          selection,
          intervalDays: interval,
          perRun,
          perDay,
          cooldownDays: cooldown,
        }),
        source,
      );
      if (
        !v ||
        v.mode !== mode ||
        v.intervalDays !== interval ||
        v.perRun !== perRun ||
        v.perDay !== perDay ||
        v.cooldownDays !== cooldown ||
        v.items.length !== selection.length ||
        !v.items.every(
          (x, i) =>
            targetLabel(x.target) === targetLabel(selection[i]!.target) &&
            x.priority === selection[i]!.priority,
        )
      )
        throw Error("review");
      if (!c.signal.aborted) setReview(v);
    });
  }
  function confirm() {
    if (!review) return;
    const v = review;
    setReview(null);
    void request(async (c) => {
      const raw = await send(
        c,
        v.kind === "draft"
          ? { action: "scheduled-draft-save", proof: v.proof }
          : {
              action: "scheduled-rule-confirm",
              ruleId: v.draftId,
              proof: v.proof,
            },
      );
      if (!record(raw)) throw Error("confirm");
      if (
        v.kind === "draft" &&
        raw.state === "scheduled-draft-saved" &&
        id(raw.ruleId) &&
        raw.status === "draft" &&
        raw.execution === "not-attempted"
      ) {
        setNotice(l.saved);
        setPicked([]);
      } else if (
        v.kind === "rule" &&
        raw.state === "scheduled-rule-enabled" &&
        record(raw.rule) &&
        raw.rule.draftId === v.draftId &&
        raw.rule.sourceId === source &&
        raw.rule.status === "enabled" &&
        id(raw.rule.ruleId)
      )
        setNotice(l.active);
      else throw Error("confirm");
      await reload(c);
    });
  }
  const numeric = (
    label: string,
    value: number,
    set: (n: number) => void,
    max: number,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={1}
        max={max}
        value={value}
        disabled={busy || !!review}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
  return (
    <Panel title={l.title} note={l.note}>
      <div className="business-scheduler">
        <p>
          {l.mode}: {l[mode]}
        </p>
        <Button
          disabled={busy || !!review}
          onClick={() => void request(reload)}
        >
          {l.reload}
        </Button>
        {candidates.length === 0 ? (
          <p>{l.noItems}</p>
        ) : (
          <fieldset disabled={busy || !!review}>
            <legend>{l.eligible}</legend>
            {candidates.map((row) => (
              <div key={targetLabel(row.target)}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.includes(targetLabel(row.target))}
                    onChange={(e) =>
                      setPicked((p) =>
                        e.target.checked
                          ? [...p, targetLabel(row.target)]
                          : p.filter((x) => x !== targetLabel(row.target)),
                      )
                    }
                  />
                  {row.title} · {targetLabel(row.target)}
                </label>
                {picked.includes(targetLabel(row.target)) && (
                  <label>
                    {l.priority}
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={priorities[targetLabel(row.target)] ?? 50}
                      onChange={(e) =>
                        setPriorities((p) => ({
                          ...p,
                          [targetLabel(row.target)]: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                )}
              </div>
            ))}
            {numeric(l.interval, interval, setInterval, 365)}
            {numeric(l.run, perRun, setPerRun, 10)}
            {numeric(l.daily, perDay, setPerDay, 50)}
            {numeric(l.cooldown, cooldown, setCooldown, 365)}
            <Button
              disabled={
                busy ||
                !selection.length ||
                selection.some((x) => !integer(x.priority, 0, 100)) ||
                !integer(interval, 1, 365) ||
                !integer(perRun, 1, 10) ||
                !integer(perDay, perRun, 50) ||
                !integer(cooldown, 1, 365)
              }
              onClick={prepare}
            >
              {l.prepare}
            </Button>
          </fieldset>
        )}
        {review && (
          <section aria-label={l.reviewTitle}>
            <h4>{l.reviewTitle}</h4>
            <p>
              {l[review.mode]} · {l.next}: {format(review.nextRunMs)} ·{" "}
              {l.interval}: {review.intervalDays} · {l.run}: {review.perRun} ·{" "}
              {l.daily}: {review.perDay} · {l.cooldown}: {review.cooldownDays}
            </p>
            <ul>
              {review.items.map((row) => (
                <li key={targetLabel(row.target)}>
                  {candidates.find(
                    (v) => targetLabel(v.target) === targetLabel(row.target),
                  )?.title ?? ""}{" "}
                  · {targetLabel(row.target)} · {l.priority}: {row.priority} ·{" "}
                  {l.profile}: {row.profileId}
                </li>
              ))}
            </ul>
            <Button disabled={busy} onClick={confirm}>
              {review.kind === "draft" ? l.save : l.enable}
            </Button>
            <Button disabled={busy} onClick={() => setReview(null)}>
              {locale === "fr" ? "Fermer le contrôle" : "Close review"}
            </Button>
          </section>
        )}
        <ul>
          {drafts
            .filter((d) => !rules.some((r) => r.draftId === d.id))
            .map((d) => (
              <li key={d.id}>
                {l.draft} · {format(d.createdAtMs)} · {d.id}
                <Button
                  disabled={busy || !!review || d.visibility !== "current"}
                  onClick={() =>
                    void request(async (c) => {
                      const v = parseScheduledReview(
                        await send(c, {
                          action: "scheduled-rule-prepare",
                          ruleId: d.id,
                        }),
                        source,
                        d.id,
                      );
                      if (!v) throw Error("rule");
                      setReview(v);
                    })
                  }
                >
                  {l.review}
                </Button>
                <Button
                  disabled={busy || !!review}
                  onClick={() =>
                    void request(async (c) => {
                      const v = await send(c, {
                        action: "scheduled-draft-cancel",
                        ruleId: d.id,
                      });
                      if (
                        !record(v) ||
                        v.state !== "scheduled-draft-cancelled" ||
                        v.ruleId !== d.id
                      )
                        throw Error("cancel");
                      await reload(c);
                    })
                  }
                >
                  {l.cancelDraft}
                </Button>
              </li>
            ))}
          {rules.map((r) => (
            <li key={r.ruleId}>
              {l.status[r.status]} · {r.reason} · {l.next}:{" "}
              {format(r.nextRunMs)}
              {(r.status === "enabled" || r.status === "suspended") && (
                <Button
                  disabled={busy || !!review}
                  onClick={() =>
                    void request(async (c) => {
                      const v = await send(c, {
                        action: "scheduled-rule-cancel",
                        ruleId: r.ruleId,
                      });
                      if (
                        !record(v) ||
                        v.state !== "scheduled-rule-cancelled" ||
                        v.ruleId !== r.ruleId
                      )
                        throw Error("cancel");
                      setNotice(l.stopped);
                      await reload(c);
                    })
                  }
                >
                  {l.cancelRule}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <h4>{l.window}</h4>
        <label>
          {l.start}
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            disabled={busy || !!review}
          />
        </label>
        {numeric(l.duration, duration, setDuration, 1440)}
        <Button
          disabled={
            busy ||
            !!review ||
            !stamp(Date.parse(start)) ||
            Date.parse(start) <= Date.now() ||
            !integer(duration, 1, 1440)
          }
          onClick={() =>
            void request(async (c) => {
              const startsAtMs = Date.parse(start),
                durationMs = duration * 60000;
              const v = await send(c, {
                action: "scheduled-maintenance-create",
                startsAtMs,
                durationMs,
                repeatMs: 0,
                endsAtMs: startsAtMs + durationMs,
              });
              if (
                !record(v) ||
                v.state !== "scheduled-maintenance-created" ||
                !id(v.windowId)
              )
                throw Error("maintenance");
              setStart("");
              await reload(c);
            })
          }
        >
          {l.addWindow}
        </Button>
        <ul>
          {windows.map((w) => (
            <li key={w.id}>
              {format(w.startsAtMs)} – {format(w.endsAtMs)}
              {w.cancelledAtMs === null && w.endsAtMs > Date.now() && (
                <Button
                  disabled={busy || !!review}
                  onClick={() =>
                    void request(async (c) => {
                      const v = await send(c, {
                        action: "scheduled-maintenance-cancel",
                        windowId: w.id,
                      });
                      if (
                        !record(v) ||
                        v.state !== "scheduled-maintenance-cancelled" ||
                        v.windowId !== w.id
                      )
                        throw Error("maintenance");
                      await reload(c);
                    })
                  }
                >
                  {l.cancelWindow}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {busy && <p role="status">{l.waiting}</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{l.error}</p>}
      </div>
    </Panel>
  );
}
