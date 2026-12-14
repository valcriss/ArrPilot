import {
  demoEpisodeBatchKey,
  demoEpisodeReleaseBatchPath,
  demoEpisodeReviewBlockReasons,
  maxDemoEpisodeReleaseBatch,
} from "@arrpilot/core";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { DemoEpisodeBatchSimulation } from "./demo-episode-batch-simulation";
import type { EpisodeSimulationChoice } from "./demo-episode-simulation-confirmation";
import type { Copy, Message } from "./i18n";

type Choice = Omit<EpisodeSimulationChoice, "simulationRef">;
type Slot = { choice: Choice; label: string };
type Row =
  | { status: "ready"; potentialReplacement: boolean }
  | {
      status:
        | "duplicate"
        | "expired"
        | "unavailable"
        | "timed-out"
        | "cancelled"
        | "limited";
    }
  | {
      status: "blocked";
      reason: (typeof demoEpisodeReviewBlockReasons)[number];
    };
type View =
  | { status: "pending" | "unavailable" }
  | { status: "batch"; rows: Row[]; allReady: boolean };
const Context = createContext<{
  slots: readonly Slot[];
  toggle: (slot: Slot) => void;
} | null>(null);
const record = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function readBatch(value: unknown, length: number): View {
  const data = record(value);
  if (
    data?.status !== "batch" ||
    data.mode !== "fixture-only" ||
    data.effect !== "none" ||
    typeof data.allReady !== "boolean" ||
    !Array.isArray(data.rows) ||
    data.rows.length !== length
  )
    return { status: "unavailable" };
  const rows: Row[] = [];
  for (const [index, raw] of data.rows.entries()) {
    const row = record(raw);
    if (!row || row.index !== index) return { status: "unavailable" };
    switch (row.status) {
      case "ready":
        if (typeof row.potentialReplacement !== "boolean")
          return { status: "unavailable" };
        rows.push({
          status: "ready",
          potentialReplacement: row.potentialReplacement,
        });
        break;
      case "duplicate":
      case "expired":
      case "limited":
        if (
          row.reason !== "account-limit" &&
          row.reason !== "source-limit" &&
          row.reason !== "service-limit"
        )
          return { status: "unavailable" };
        rows.push({ status: "limited" });
        break;
      case "timed-out":
      case "cancelled":
      case "unavailable":
        rows.push({ status: row.status });
        break;
      case "blocked": {
        const reason = demoEpisodeReviewBlockReasons.find(
          (reason) => row.reason === reason,
        );
        if (!reason) return { status: "unavailable" };
        rows.push({ status: "blocked", reason });
        break;
      }
      default:
        return { status: "unavailable" };
    }
  }
  if (data.allReady !== rows.every(({ status }) => status === "ready"))
    return { status: "unavailable" };
  return { status: "batch", rows, allReady: data.allReady };
}

function rowMessage(row: Row): Message {
  return row.status === "blocked"
    ? `demoEpisodeReviewBlocked-${row.reason}`
    : `demoEpisodeBatchRow-${row.status}`;
}

export function DemoEpisodeBatchProvider({
  children,
  t,
}: {
  children: ReactNode;
  t: Copy;
}) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [view, setView] = useState<View>();
  const [masked, setMasked] = useState<ReadonlySet<string>>(new Set());
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function clearReview() {
    pending.current?.abort();
    pending.current = null;
    setView(undefined);
  }
  function toggle(slot: Slot) {
    clearReview();
    if (masked.has(slot.choice.reviewRef))
      setMasked((before) => {
        const updated = new Set(before);
        updated.delete(slot.choice.reviewRef);
        return updated;
      });
    setSlots((current) => {
      if (
        current.some(({ choice }) => choice.reviewRef === slot.choice.reviewRef)
      )
        return current.filter(
          ({ choice }) => choice.reviewRef !== slot.choice.reviewRef,
        );
      if (
        current.length >= maxDemoEpisodeReleaseBatch ||
        current.some(
          ({ choice }) =>
            demoEpisodeBatchKey(choice) === demoEpisodeBatchKey(slot.choice),
        )
      )
        return current;
      return [...current, slot];
    });
  }

  async function check() {
    if (pending.current || slots.length === 0) return;
    const controller = new AbortController();
    pending.current = controller;
    setView({ status: "pending" });
    const choices = slots.map(({ choice }) => choice);
    let next: View;
    try {
      const response = await fetch(demoEpisodeReleaseBatchPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ choices }),
      });
      next = response.ok
        ? readBatch(await response.json(), choices.length)
        : { status: "unavailable" };
    } catch {
      next = { status: "unavailable" };
    } finally {
      if (pending.current === controller) pending.current = null;
    }
    if (controller.signal.aborted) return;
    setMasked((before) => {
      const result = new Set(before);
      choices.forEach(({ reviewRef }, index) => {
        if (
          next.status !== "batch" ||
          next.rows[index]?.status === "unavailable"
        )
          result.add(reviewRef);
        else result.delete(reviewRef);
      });
      return result;
    });
    setView(next);
  }
  return (
    <Context.Provider value={{ slots, toggle }}>
      {slots.length > 0 && (
        <section className="panel" aria-label={t("demoEpisodeBatchTitle")}>
          <h2>{t("demoEpisodeBatchTitle")}</h2>
          <p>{t("demoEpisodeBatchNote", { count: slots.length })}</p>
          <ol>
            {slots.map((slot, index) => {
              const row =
                view?.status === "batch" ? view.rows[index] : undefined;
              return (
                <li key={slot.choice.reviewRef}>
                  <strong>
                    {masked.has(slot.choice.reviewRef)
                      ? t("demoEpisodeBatchSlot", { number: index + 1 })
                      : slot.label}
                  </strong>{" "}
                  <button type="button" onClick={() => toggle(slot)}>
                    {t("demoEpisodeBatchRemove", { number: index + 1 })}
                  </button>
                  {row && <p>{t(rowMessage(row))}</p>}
                  {row?.status === "ready" && row.potentialReplacement && (
                    <p>{t("demoEpisodeReviewReplacement")}</p>
                  )}
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            disabled={view?.status === "pending"}
            onClick={() => void check()}
          >
            {t("demoEpisodeBatchCheck")}
          </button>
          {view?.status === "pending" && (
            <>
              <p role="status">{t("demoWorksLoading")}</p>
              <button type="button" onClick={clearReview}>
                {t("demoReadCancel")}
              </button>
            </>
          )}
          {view?.status === "unavailable" && (
            <p role="alert">{t("demoEpisodeBatchUnavailable")}</p>
          )}
          {view?.status === "batch" && (
            <p role="status">
              {t(
                view.allReady
                  ? "demoEpisodeBatchAllReady"
                  : "demoEpisodeBatchPartial",
              )}
            </p>
          )}
          {view?.status === "batch" && view.allReady && slots.length > 1 && (
            <DemoEpisodeBatchSimulation
              key={JSON.stringify(slots.map(({ choice }) => choice.reviewRef))}
              choices={slots.map(({ choice }) => choice)}
              t={t}
            />
          )}
        </section>
      )}
      {children}
    </Context.Provider>
  );
}

export function DemoEpisodeBatchPick({ slot, t }: { slot: Slot; t: Copy }) {
  const batch = useContext(Context);
  if (!batch) return null;
  const isSelected = batch.slots.some(
    ({ choice }) => choice.reviewRef === slot.choice.reviewRef,
  );
  const sameEpisode = batch.slots.some(
    ({ choice }) =>
      demoEpisodeBatchKey(choice) === demoEpisodeBatchKey(slot.choice),
  );
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      disabled={
        !isSelected &&
        (sameEpisode || batch.slots.length >= maxDemoEpisodeReleaseBatch)
      }
      onClick={() => batch.toggle(slot)}
    >
      {t("demoEpisodeBatchPick", { title: slot.choice.candidateId })}
    </button>
  );
}
