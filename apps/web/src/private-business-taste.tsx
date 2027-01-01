import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Copy, Locale, Message } from "./i18n";
const path = "/api/v1/local/active-arr-connections";
const genres = [
  ["action", "Action", "Action"],
  ["adventure", "Aventure", "Adventure"],
  ["animation", "Animation", "Animation"],
  ["biography", "Biographie", "Biography"],
  ["children", "Enfants", "Children"],
  ["comedy", "Comédie", "Comedy"],
  ["crime", "Policier", "Crime"],
  ["documentary", "Documentaire", "Documentary"],
  ["drama", "Drame", "Drama"],
  ["family", "Famille", "Family"],
  ["fantasy", "Fantastique", "Fantasy"],
  ["film-noir", "Film noir", "Film noir"],
  ["game-show", "Jeu télévisé", "Game show"],
  ["history", "Histoire", "History"],
  ["horror", "Horreur", "Horror"],
  ["music", "Musique", "Music"],
  ["musical", "Comédie musicale", "Musical"],
  ["mystery", "Mystère", "Mystery"],
  ["news", "Actualités", "News"],
  ["reality", "Téléréalité", "Reality"],
  ["romance", "Romance", "Romance"],
  ["science-fiction", "Science-fiction", "Science fiction"],
  ["short", "Court métrage", "Short"],
  ["soap", "Feuilleton", "Soap"],
  ["sport", "Sport", "Sport"],
  ["talk-show", "Talk-show", "Talk show"],
  ["thriller", "Thriller", "Thriller"],
  ["war", "Guerre", "War"],
  ["western", "Western", "Western"],
] as const;
type Genre = (typeof genres)[number][0];
type Taste = {
  likedGenres: Genre[];
  excludedGenres: Genre[];
  minimumRatingTenths: number | null;
  endedSeriesOnly: boolean;
};
type Profile = { preference: Taste; version: number; canEdit: boolean };
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const genre = (v: unknown): v is Genre => genres.some(([g]) => g === v);
const genreList = (v: unknown): v is Genre[] =>
  Array.isArray(v) &&
  v.length <= genres.length &&
  v.every(genre) &&
  new Set(v).size === v.length;
const same = (a: Genre[], b: Genre[]) =>
  a.length === b.length && a.every((g) => b.includes(g));
const identical = (a: Taste, b: Taste) =>
  same(a.likedGenres, b.likedGenres) &&
  same(a.excludedGenres, b.excludedGenres) &&
  a.minimumRatingTenths === b.minimumRatingTenths &&
  a.endedSeriesOnly === b.endedSeriesOnly;
export function parseBusinessTaste(
  raw: unknown,
  source: string,
  write?: { preference: Taste; expectedVersion: number },
): Profile | "conflict" | null {
  if (
    !record(raw) ||
    !exact(raw, ["state", "result"]) ||
    raw.state !== (write ? "taste-save" : "taste-read") ||
    !record(raw.result)
  )
    return null;
  const r = raw.result;
  if (write && r.state === "conflict" && exact(r, ["state"])) return "conflict";
  if (
    !exact(r, ["state", "source", "preference", "canEdit", "effect"]) ||
    r.state !== (write ? "saved" : "visible") ||
    r.source !== source ||
    r.effect !== "own-account-local-only" ||
    typeof r.canEdit !== "boolean" ||
    !record(r.preference)
  )
    return null;
  const p = r.preference;
  if (
    !exact(p, [
      "likedGenres",
      "excludedGenres",
      "minimumRatingTenths",
      "endedSeriesOnly",
      "version",
      "updatedAtMs",
    ]) ||
    !genreList(p.likedGenres) ||
    !genreList(p.excludedGenres) ||
    p.likedGenres.some((g) => (p.excludedGenres as Genre[]).includes(g)) ||
    !(
      p.minimumRatingTenths === null ||
      (typeof p.minimumRatingTenths === "number" &&
        Number.isInteger(p.minimumRatingTenths) &&
        p.minimumRatingTenths >= 0 &&
        p.minimumRatingTenths <= 100)
    ) ||
    typeof p.endedSeriesOnly !== "boolean" ||
    typeof p.version !== "number" ||
    !Number.isSafeInteger(p.version) ||
    p.version < 0 ||
    p.version > 2147483647 ||
    (p.version === 0
      ? p.updatedAtMs !== null ||
        p.likedGenres.length !== 0 ||
        p.excludedGenres.length !== 0 ||
        p.minimumRatingTenths !== null ||
        p.endedSeriesOnly
      : typeof p.updatedAtMs !== "number" ||
        !Number.isSafeInteger(p.updatedAtMs) ||
        p.updatedAtMs <= 0)
  )
    return null;
  const taste: Taste = {
    likedGenres: p.likedGenres,
    excludedGenres: p.excludedGenres,
    minimumRatingTenths: p.minimumRatingTenths,
    endedSeriesOnly: p.endedSeriesOnly,
  };
  if (
    write &&
    (!r.canEdit ||
      p.version !== write.expectedVersion + 1 ||
      !identical(taste, write.preference))
  )
    return null;
  return { preference: taste, version: p.version, canEdit: r.canEdit };
}
export function BusinessTaste({
  context,
  t,
  locale,
  onDenied,
  beginRead,
}: {
  context: BusinessContext;
  t: Copy;
  locale: Locale;
  onDenied: () => void;
  beginRead: () => () => void;
}) {
  const [source, setSource] = useState(context.items[0]?.id ?? "");
  const [current, setCurrent] = useState<Profile | null>(null),
    [draft, setDraft] = useState<Taste | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<Message | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  async function act(write?: { preference: Taste; expectedVersion: number }) {
    if (
      pending.current ||
      !context.capabilities.taste ||
      !context.items.some((s) => s.id === source)
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    const finish = beginRead();
    setCurrent(null);
    setDraft(null);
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
        body: JSON.stringify({
          action: write ? "taste-save" : "taste-read",
          draftId: source,
          ...(write ? { ...write, confirmedByUser: true } : {}),
        }),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setMessage("businessDenied");
        onDenied();
        return;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (
        record(raw) &&
        (raw.state === "denied" || raw.state === "not-approved")
      ) {
        setMessage("businessDenied");
        onDenied();
        return;
      }
      const result = parseBusinessTaste(raw, source, write);
      if (result === "conflict") {
        setMessage("businessTasteConflict");
        return;
      }
      if (!result) {
        setMessage(write ? "businessTasteUnconfirmed" : "businessError");
        return;
      }
      setCurrent(result);
      setDraft(result.preference);
      setMessage(write ? "businessTasteSaved" : null);
    } catch {
      if (!controller.signal.aborted)
        setMessage(write ? "businessTasteUnconfirmed" : "businessError");
    } finally {
      finish();
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  const editable = current?.canEdit === true && current.version < 2147483647;
  const valid =
    draft !== null &&
    !draft.likedGenres.some((g) => draft.excludedGenres.includes(g));
  return (
    <Panel title={t("businessTaste")} note={t("businessTasteNote")}>
      <div className="business-filters">
        <label>
          {t("instance")}
          <select
            disabled={busy}
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setCurrent(null);
              setDraft(null);
              setMessage(null);
            }}
          >
            {context.items.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={busy || !source} onClick={() => void act()}>
          {t("businessTasteRead")}
        </Button>
      </div>
      {busy && <p role="status">{t("businessLoading")}</p>}
      {message && <p role="status">{t(message)}</p>}
      {current && draft && (
        <div className="business-taste">
          <label>
            {t("businessTasteLiked")}
            <select
              multiple
              size={5}
              disabled={!editable}
              value={draft.likedGenres}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  likedGenres: Array.from(e.target.selectedOptions)
                    .map((o) => o.value)
                    .filter(genre),
                })
              }
            >
              {genres.map(([g, fr, en]) => (
                <option key={g} value={g}>
                  {locale === "fr" ? fr : en}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessTasteExcluded")}
            <select
              multiple
              size={5}
              disabled={!editable}
              value={draft.excludedGenres}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  excludedGenres: Array.from(e.target.selectedOptions)
                    .map((o) => o.value)
                    .filter(genre),
                })
              }
            >
              {genres.map(([g, fr, en]) => (
                <option key={g} value={g}>
                  {locale === "fr" ? fr : en}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("businessTasteRating")}
            <input
              type="number"
              min="0"
              max="10"
              step="0.1"
              disabled={!editable}
              value={
                draft.minimumRatingTenths === null
                  ? ""
                  : draft.minimumRatingTenths / 10
              }
              onChange={(e) => {
                const n = e.target.value === "" ? null : Number(e.target.value);
                if (n === null || (Number.isFinite(n) && n >= 0 && n <= 10))
                  setDraft({
                    ...draft,
                    minimumRatingTenths: n === null ? null : Math.round(n * 10),
                  });
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!editable}
              checked={draft.endedSeriesOnly}
              onChange={(e) =>
                setDraft({ ...draft, endedSeriesOnly: e.target.checked })
              }
            />
            {t("businessTasteEnded")}
          </label>
          {!valid && <p role="alert">{t("businessTasteOverlap")}</p>}
          {editable && (
            <Button
              disabled={!valid || busy || identical(draft, current.preference)}
              onClick={() => {
                if (window.confirm(t("businessTasteConfirm")))
                  void act({
                    preference: draft,
                    expectedVersion: current.version,
                  });
              }}
            >
              {t("businessTasteSave")}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
