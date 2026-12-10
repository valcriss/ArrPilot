import { demoSourceIdPattern, type DemoCalendar } from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy, Locale } from "./i18n";

const managePath = "/api/v1/demo/library/calendar-feeds";
const readPath = "/api/v1/demo/library/calendar-feed.ics";
const horizons = [30, 90, 180, 365] as const;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
type Selection = {
  source: string;
  horizonDays: (typeof horizons)[number];
  lifetimeDays: number;
};
type Feed = { id: string; selection: Selection; expiresAt: number };
type Listing = { csrf: string; feeds: Feed[] };

function fields(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function readFeed(input: unknown): Feed | null {
  const value = fields(input);
  const selection = fields(value?.selection);
  const source = selection?.source;
  const horizon = horizons.find((days) => days === selection?.horizonDays);
  const lifetime = selection?.lifetimeDays;
  const id = value?.id;
  const expiresAt = value?.expiresAt;
  // The screen manages all returned IDs, including feeds issued by the demo
  // API with no explicit source; those rows show the saved general selection.
  return typeof id === "string" &&
    /^[a-f0-9]{32}$/u.test(id) &&
    selection !== null &&
    (source === undefined ||
      (typeof source === "string" && demoSourceIdPattern.test(source))) &&
    horizon !== undefined &&
    typeof lifetime === "number" &&
    Number.isInteger(lifetime) &&
    lifetime >= 1 &&
    lifetime <= 365 &&
    typeof expiresAt === "number" &&
    Number.isSafeInteger(expiresAt) &&
    expiresAt >= 0 &&
    expiresAt < Date.UTC(10000, 0, 1)
    ? {
        id,
        selection: {
          source: source ?? "",
          horizonDays: horizon,
          lifetimeDays: lifetime,
        },
        expiresAt,
      }
    : null;
}

const noStore = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;

async function listFeeds(signal: AbortSignal): Promise<Listing> {
  const response = await fetch(managePath, { ...noStore, signal });
  if (!response.ok) throw new Error("List unavailable");
  const value = fields(await response.json());
  const csrf = value?.csrf;
  const feeds: unknown = value?.feeds;
  if (
    typeof csrf !== "string" ||
    !tokenPattern.test(csrf) ||
    !Array.isArray(feeds) ||
    feeds.length > 5
  )
    throw new Error("Invalid listing");
  return {
    csrf,
    feeds: feeds.map((entry: unknown) => {
      const feed = readFeed(entry);
      if (feed === null) throw new Error("Invalid feed");
      return feed;
    }),
  };
}

export function DemoCalendarFeeds({
  sources,
  t,
  locale,
}: {
  sources: DemoCalendar["sources"];
  t: Copy;
  locale: Locale;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      className="demo-calendar-feeds"
      aria-labelledby="demo-calendar-feeds-title"
    >
      <h3 id="demo-calendar-feeds-title">{t("demoFeedsTitle")}</h3>
      <p>{t("demoFeedsNote")}</p>
      <button
        type="button"
        className="link"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(open ? "demoFeedsClose" : "demoFeedsOpen")}
      </button>
      {open && <FeedManager sources={sources} t={t} locale={locale} />}
    </section>
  );
}

function FeedManager({
  sources,
  t,
  locale,
}: {
  sources: DemoCalendar["sources"];
  t: Copy;
  locale: Locale;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [source, setSource] = useState("");
  const [horizon, setHorizon] = useState<Selection["horizonDays"]>(30);
  const [lifetime, setLifetime] = useState("1");
  const [issued, setIssued] = useState<{
    secret: string;
    kind: "issue" | "rotate";
  } | null>(null);
  const [pendingRotation, setPendingRotation] = useState<string | null>(null);
  const [status, setStatus] = useState<"checked" | "revoked" | "error" | null>(
    null,
  );
  const [busy, setBusy] = useState(true);
  const active = useRef<AbortController | null>(null);
  // Only React state retains the returned secret; unmount on close or leave.
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void listFeeds(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) {
          active.current = null;
          setListing(value);
          setBusy(false);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          active.current = null;
          setStatus("error");
          setBusy(false);
        }
      },
    );
    return () => {
      controller.abort();
      active.current?.abort();
      active.current = null;
    };
  }, []);
  const available = sources.filter(({ status }) => status === "available");
  const selected = available.some(({ id }) => id === source)
    ? source
    : available[0]?.id;
  const days = Number(lifetime);
  const validLifetime =
    /^[0-9]{1,3}$/u.test(lifetime) && days >= 1 && days <= 365;
  const date = new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  async function act(
    action:
      | { action: "issue"; selection: Selection }
      | { action: "revoke"; id: string }
      | { action: "rotate"; id: string }
      | { action: "check" },
  ) {
    if (
      busy ||
      (active.current !== null && !active.current.signal.aborted) ||
      listing === null
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setStatus(null);
    setPendingRotation(null);
    if (action.action !== "check") setIssued(null);
    try {
      if (action.action === "check") {
        if (issued === null) return;
        const response = await fetch(readPath, {
          ...noStore,
          credentials: "omit",
          signal: controller.signal,
          headers: { Authorization: "Bearer " + issued.secret },
        });
        if (
          !response.ok ||
          response.headers.get("content-type") !==
            "text/calendar; charset=utf-8"
        )
          throw new Error("Read unavailable");
        // Do not display, download, or retain the calendar body.
        await response.body?.cancel();
        if (!controller.signal.aborted) setStatus("checked");
        return;
      }
      const response = await fetch(managePath, {
        ...noStore,
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": listing.csrf,
        },
        body: JSON.stringify(action),
      });
      if (controller.signal.aborted) return;
      if (
        (action.action === "issue" && response.status === 201) ||
        (action.action === "rotate" && response.status === 200)
      ) {
        const value = fields(await response.json());
        const feed = readFeed(value);
        const secret = value?.secret;
        if (
          feed === null ||
          (action.action === "rotate" && feed.id !== action.id) ||
          typeof secret !== "string" ||
          !tokenPattern.test(secret)
        )
          throw new Error("Invalid feed result");
        if (!controller.signal.aborted) {
          setIssued({ secret, kind: action.action });
          setListing({
            ...listing,
            feeds:
              action.action === "issue"
                ? [...listing.feeds, feed]
                : listing.feeds.map((item) =>
                    item.id === feed.id ? feed : item,
                  ),
          });
        }
      } else if (action.action === "revoke" && response.status === 204) {
        setListing({
          ...listing,
          feeds: listing.feeds.filter(({ id }) => id !== action.id),
        });
        setStatus("revoked");
      } else {
        throw new Error("Mutation unavailable");
      }
    } catch {
      if (!controller.signal.aborted) {
        if (action.action === "check") setIssued(null);
        setStatus("error");
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <div className="demo-calendar-feed-manager">
      {busy && <p role="status">{t("demoFeedsBusy")}</p>}
      {status === "error" && <p role="alert">{t("demoFeedsError")}</p>}
      {status === "revoked" && <p role="status">{t("demoFeedsRevoked")}</p>}
      {listing !== null && (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (selected !== undefined && validLifetime)
                void act({
                  action: "issue",
                  selection: {
                    source: selected,
                    horizonDays: horizon,
                    lifetimeDays: days,
                  },
                });
            }}
          >
            <fieldset disabled={busy || selected === undefined}>
              <legend>{t("demoFeedsNew")}</legend>
              <label>
                {t("demoSource")}
                <select
                  value={selected ?? ""}
                  onChange={(event) => setSource(event.currentTarget.value)}
                >
                  {available.map(({ id }) => (
                    <option key={id}>{id}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("demoFeedsHorizon")}
                <select
                  value={horizon}
                  onChange={(event) => {
                    const picked = horizons.find(
                      (item) => String(item) === event.currentTarget.value,
                    );
                    if (picked !== undefined) setHorizon(picked);
                  }}
                >
                  {horizons.map((days) => (
                    <option key={days} value={days}>
                      {days}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("demoFeedsLifetime")}
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={lifetime}
                  onChange={(event) => setLifetime(event.currentTarget.value)}
                />
              </label>
              <button type="submit" className="link" disabled={!validLifetime}>
                {t("demoFeedsCreate")}
              </button>
            </fieldset>
          </form>
          {selected === undefined && <p>{t("demoFeedsUnavailable")}</p>}
          {issued !== null && (
            <div
              className="demo-calendar-feed-receipt"
              role="group"
              aria-label={t(
                issued.kind === "issue"
                  ? "demoFeedsCreated"
                  : "demoFeedsRotated",
              )}
            >
              {issued.kind === "rotate" && (
                <p role="status">{t("demoFeedsRotatedNotice")}</p>
              )}
              <p>{t("demoFeedsSecretOnce")}</p>
              <code aria-label={t("demoFeedsSecret")}>{issued.secret}</code>
              <div>
                <button
                  type="button"
                  className="link"
                  onClick={() => void act({ action: "check" })}
                  disabled={busy}
                >
                  {t("demoFeedsCheck")}
                </button>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setIssued(null);
                    setStatus(null);
                  }}
                  disabled={busy}
                >
                  {t("demoFeedsHideSecret")}
                </button>
              </div>
              {status === "checked" && (
                <p role="status">{t("demoFeedsChecked")}</p>
              )}
            </div>
          )}
          <h4>{t("demoFeedsMine")}</h4>
          {listing.feeds.length === 0 ? (
            <p>{t("demoFeedsEmpty")}</p>
          ) : (
            <ul>
              {listing.feeds.map(({ id, selection, expiresAt }) => (
                <li key={id}>
                  <span>
                    <strong>{selection.source || t("demoFeedsGeneral")}</strong>{" "}
                    · {t("demoFeedsHorizon")}: {selection.horizonDays} ·{" "}
                    {t("demoFeedsExpires")}{" "}
                    <time dateTime={new Date(expiresAt).toISOString()}>
                      {date.format(expiresAt)}
                    </time>{" "}
                    <code>{id.slice(0, 8)}</code>
                  </span>
                  <button
                    type="button"
                    className="link"
                    aria-expanded={pendingRotation === id}
                    disabled={busy}
                    onClick={() =>
                      setPendingRotation(pendingRotation === id ? null : id)
                    }
                  >
                    {t("demoFeedsRotate", { title: id.slice(0, 8) })}
                  </button>
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => void act({ action: "revoke", id })}
                  >
                    {t("demoFeedsRevoke", { title: id.slice(0, 8) })}
                  </button>
                  {pendingRotation === id && (
                    <div
                      className="demo-calendar-feed-receipt"
                      role="group"
                      aria-label={t("demoFeedsRotationConfirm")}
                    >
                      <p>{t("demoFeedsRotateWarning")}</p>
                      <div>
                        <button
                          type="button"
                          className="link"
                          onClick={() => void act({ action: "rotate", id })}
                        >
                          {t("demoFeedsRotateApply")}
                        </button>
                        <button
                          type="button"
                          className="link"
                          onClick={() => setPendingRotation(null)}
                        >
                          {t("demoFeedsRotateCancel")}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
