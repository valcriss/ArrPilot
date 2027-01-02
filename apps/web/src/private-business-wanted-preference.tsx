import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { WantedTarget } from "./private-business-wanted-contract";
import type { Locale } from "./i18n";
import {
  parsePersonalWantedPreference,
  validPreferenceFields,
  type PersonalPreference,
  type Priority,
  type Exclusion,
} from "./private-business-wanted-preference-contract";

export const wantedPreferenceCopy = {
  fr: {
    title: "Préférence personnelle",
    read: "Consulter la préférence personnelle",
    priority: "Priorité",
    low: "Basse",
    normal: "Normale",
    high: "Haute",
    exclusion: "Exclusion",
    none: "Aucune",
    ignored: "Ignorer",
    deferred: "Différer",
    expired: "Report expiré",
    until: "Différer jusqu’au (heure locale)",
    reason: "Raison facultative",
    local:
      "Ce réglage est personnel. Il ne modifie ni Arr ni les préférences d’un autre utilisateur.",
    save: "Enregistrer ma préférence",
    cancel: "Fermer",
    saved: "Préférence personnelle enregistrée.",
    error: "Préférence indisponible.",
    conflict: "Préférence modifiée ailleurs : relire avant de modifier.",
    invalid: "Vérifie la date future et la raison.",
    readonly: "Lecture seule",
    reload: "Relire la préférence",
    loading: "Lecture en cours…",
  },
  en: {
    title: "Personal preference",
    read: "Review personal preference",
    priority: "Priority",
    low: "Low",
    normal: "Normal",
    high: "High",
    exclusion: "Exclusion",
    none: "None",
    ignored: "Ignore",
    deferred: "Defer",
    expired: "Deferral expired",
    until: "Defer until (local time)",
    reason: "Optional reason",
    local:
      "This setting is personal. It does not change Arr or another user's preferences.",
    save: "Save my preference",
    cancel: "Close",
    saved: "Personal preference saved.",
    error: "Preference unavailable.",
    conflict: "Preference changed elsewhere: refresh before editing.",
    invalid: "Check the future date and reason.",
    readonly: "Read only",
    reload: "Reload preference",
    loading: "Reading…",
  },
} as const;
function localInput(ms: number | null) {
  if (ms === null) return "";
  const d = new Date(ms);
  const local = new Date(ms - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
export function BusinessWantedPreference({
  context,
  source,
  target,
  locale,
  beginRead,
  onDenied,
  onSaved,
  disabled,
}: {
  context: BusinessContext;
  source: string;
  target: WantedTarget;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
  onSaved: () => void;
  disabled: boolean;
}) {
  const l = wantedPreferenceCopy[locale];
  const [detail, setDetail] = useState<PersonalPreference | null>(null),
    [editable, setEditable] = useState(false),
    [busy, setBusy] = useState(false),
    [priority, setPriority] = useState<Priority>("normal"),
    [exclusion, setExclusion] = useState<Exclusion>("none"),
    [until, setUntil] = useState(""),
    [reason, setReason] = useState(""),
    [status, setStatus] = useState<
      "saved" | "error" | "conflict" | "invalid" | null
    >(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const put = (v: PersonalPreference, canEdit: boolean) => {
    setDetail(v);
    setEditable(canEdit && context.capabilities.wantedPreferencesWrite);
    setPriority(v.priority);
    setExclusion(v.expired ? "none" : v.exclusion);
    setUntil(v.expired ? "" : localInput(v.untilMs));
    setReason(v.reason ?? "");
  };
  async function submit(save: boolean) {
    if (controller.current || disabled || (save && (!detail || !editable)))
      return;
    const expectedVersion = save ? detail!.version : undefined;
    const preference = {
      priority,
      exclusion,
      untilMs: exclusion === "deferred" ? Date.parse(until) : null,
      reason: reason.trim() || null,
    };
    if (save && !validPreferenceFields(preference)) {
      setStatus("invalid");
      return;
    }
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setStatus(null);
    const finish = beginRead();
    let saved = false;
    try {
      const response = await fetch("/api/v1/local/personal-media-preference", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: c.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({
          action: save ? "preference-save" : "preference-read",
          source,
          target,
          ...(save ? { expectedVersion, preference } : {}),
        }),
      });
      if (c.signal.aborted) return;
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        onDenied();
        return;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (c.signal.aborted) return;
      const result = parsePersonalWantedPreference(
        raw,
        source,
        target,
        expectedVersion,
        save ? preference : undefined,
      );
      if (!result) {
        setEditable(false);
        setDetail(null);
        const state =
          raw && typeof raw === "object" && "state" in raw ? raw.state : null;
        setStatus(
          state === "conflict"
            ? "conflict"
            : state === "invalid"
              ? "invalid"
              : "error",
        );
        return;
      }
      put(result.preference, result.canEdit);
      if (save) {
        setStatus("saved");
        saved = true;
      }
    } catch {
      if (!c.signal.aborted) {
        setStatus("error");
        if (save) {
          setEditable(false);
          setDetail(null);
        }
      }
    } finally {
      finish();
      if (controller.current === c) {
        controller.current = null;
        setBusy(false);
        if (saved) onSaved();
      }
    }
  }
  if (!detail)
    return (
      <div className="wanted-personal">
        <Button disabled={busy || disabled} onClick={() => void submit(false)}>
          {status ? l.reload : l.read}
        </Button>
        {busy && <p role="status">{l.loading}</p>}
        {status && (
          <p role={status === "saved" ? "status" : "alert"}>{l[status]}</p>
        )}
      </div>
    );
  return (
    <section className="wanted-personal" aria-label={l.title}>
      <p>{l.local}</p>
      {detail.expired && <p>{l.expired}</p>}
      {!editable ? (
        <>
          <p>
            {l.readonly}: {l[detail.priority]} · {l[detail.effectiveExclusion]}
          </p>
          {detail.reason && (
            <p>
              {l.reason}: {detail.reason}
            </p>
          )}
          {detail.untilMs !== null && (
            <p>
              {l.until}: {new Date(detail.untilMs).toLocaleString(locale)}
            </p>
          )}
        </>
      ) : (
        <>
          <label>
            {l.priority}
            <select
              value={priority}
              disabled={busy || disabled}
              onChange={(e) => setPriority(e.target.value as Priority)}
            >
              <option value="low">{l.low}</option>
              <option value="normal">{l.normal}</option>
              <option value="high">{l.high}</option>
            </select>
          </label>
          <label>
            {l.exclusion}
            <select
              value={exclusion}
              disabled={busy || disabled}
              onChange={(e) => setExclusion(e.target.value as Exclusion)}
            >
              <option value="none">{l.none}</option>
              <option value="ignored">{l.ignored}</option>
              <option value="deferred">{l.deferred}</option>
            </select>
          </label>
          {exclusion === "deferred" && (
            <label>
              {l.until}
              <input
                type="datetime-local"
                value={until}
                disabled={busy || disabled}
                onChange={(e) => setUntil(e.target.value)}
              />
            </label>
          )}
          <label>
            {l.reason}
            <input
              value={reason}
              maxLength={160}
              disabled={busy || disabled}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button disabled={busy || disabled} onClick={() => void submit(true)}>
            {l.save}
          </Button>
        </>
      )}
      {busy && <p role="status">{l.loading}</p>}
      {status && (
        <p role={status === "saved" ? "status" : "alert"}>{l[status]}</p>
      )}
      <Button
        disabled={busy}
        onClick={() => {
          setDetail(null);
          setStatus(null);
        }}
      >
        {l.cancel}
      </Button>
    </section>
  );
}
