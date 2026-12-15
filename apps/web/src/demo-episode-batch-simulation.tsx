import {
  demoEpisodeBatchConfirmPath,
  demoEpisodeBatchPreparePath,
  demoEpisodeBatchReceiptPath,
  demoReleaseSessionPattern,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { EpisodeSimulationChoice } from "./demo-episode-simulation-confirmation";
import { DemoEpisodeBatchFollowup } from "./demo-episode-batch-followup";
import type { Copy } from "./i18n";

type Choice = Omit<EpisodeSimulationChoice, "simulationRef">;
type Operation = "prepare" | "confirm" | "read";
type Outcome =
  | { kind: "pending" | "refused" | "uncertain" | "missing" }
  | { kind: "received"; receiptId: string };
const routes: Record<Operation, string> = {
  prepare: demoEpisodeBatchPreparePath,
  confirm: demoEpisodeBatchConfirmPath,
  read: demoEpisodeBatchReceiptPath,
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export function DemoEpisodeBatchSimulation({
  choices,
  t,
}: {
  choices: readonly Choice[];
  t: Copy;
}) {
  const [confirmationRef, setConfirmationRef] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const [requestId, setRequestId] = useState<string>();
  const original = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function send(operation: Operation) {
    if (pending.current || outcome?.kind === "received") return;
    if (operation === "confirm" && (!checked || confirmationRef === undefined))
      return;
    if (operation === "read" && original.current === null) return;
    const id =
      operation === "prepare"
        ? null
        : (original.current ?? globalThis.crypto.randomUUID());
    original.current = id;
    setRequestId(id ?? undefined);
    if (operation === "prepare") {
      setChecked(false);
      setConfirmationRef(undefined);
    }
    const controller = new AbortController();
    pending.current = controller;
    setOutcome({ kind: "pending" });
    try {
      const response = await fetch(routes[operation], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify(
          operation === "prepare"
            ? { choices }
            : operation === "read"
              ? { requestId: id }
              : { choices, confirmationRef, requestId: id, confirmed: true },
        ),
      });
      if (!response.ok) throw new Error("Request not verified");
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (data === null || typeof data !== "object" || !("status" in data))
        throw new Error("Invalid response");
      if (operation === "prepare") {
        if (
          data.status === "prepared" &&
          "confirmationRef" in data &&
          typeof data.confirmationRef === "string" &&
          demoReleaseSessionPattern.test(data.confirmationRef) &&
          "count" in data &&
          data.count === choices.length
        ) {
          setConfirmationRef(data.confirmationRef);
          setOutcome(undefined);
        } else setOutcome({ kind: "refused" });
        return;
      }
      if (
        data.status === "simulated" &&
        "receiptId" in data &&
        typeof data.receiptId === "string" &&
        uuid.test(data.receiptId) &&
        "mode" in data &&
        data.mode === "fixture-only" &&
        "effect" in data &&
        data.effect === "none" &&
        "requestId" in data &&
        data.requestId === id &&
        "count" in data &&
        data.count === choices.length
      ) {
        setOutcome({ kind: "received", receiptId: data.receiptId });
        return;
      }
      if (operation === "read" && data.status === "unavailable") {
        setOutcome({ kind: "missing" });
      } else if (
        operation === "confirm" &&
        [
          "blocked",
          "unavailable",
          "expired",
          "conflict",
          "already-confirmed",
          "capacity",
        ].includes(String(data.status))
      ) {
        setOutcome({ kind: "refused" });
      } else throw new Error("Invalid receipt");
    } catch {
      if (!controller.signal.aborted)
        setOutcome({ kind: operation === "prepare" ? "refused" : "uncertain" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <fieldset>
      <legend>{t("demoEpisodeBatchSimulationTitle")}</legend>
      {((!outcome && !confirmationRef) || outcome?.kind === "refused") && (
        <button type="button" onClick={() => void send("prepare")}>
          {t("demoEpisodeBatchPrepareSimulation")}
        </button>
      )}
      {!outcome && confirmationRef && (
        <>
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
            />{" "}
            {t("demoEpisodeBatchSimulationConsent")}
          </label>{" "}
          <button
            type="button"
            disabled={!checked}
            onClick={() => void send("confirm")}
          >
            {t("demoEpisodeBatchConfirmSimulation")}
          </button>
        </>
      )}
      {outcome?.kind === "pending" && (
        <p role="status">{t("demoWorksLoading")}</p>
      )}
      {requestId && outcome && outcome.kind !== "pending" && (
        <p>
          {t("demoEpisodeSimulationRequestId")} <code>{requestId}</code>
        </p>
      )}
      {outcome?.kind === "received" && requestId && (
        <>
          <p role="status">
            {t("demoEpisodeBatchReceiptLabel")} <code>{outcome.receiptId}</code>
          </p>
          <DemoEpisodeBatchFollowup
            choices={choices}
            receipt={{ receiptId: outcome.receiptId, requestId }}
            t={t}
          />
        </>
      )}
      {outcome?.kind === "refused" && (
        <p role="alert">{t("demoEpisodeBatchSimulationRefused")}</p>
      )}
      {outcome?.kind === "uncertain" && (
        <p role="alert">{t("demoEpisodeSimulationUncertain")}</p>
      )}
      {outcome?.kind === "missing" && (
        <p role="alert">{t("demoEpisodeSimulationMissing")}</p>
      )}
      {(outcome?.kind === "uncertain" || outcome?.kind === "missing") && (
        <button type="button" onClick={() => void send("read")}>
          {t("demoEpisodeSimulationFind")}
        </button>
      )}
      {outcome?.kind === "missing" && (
        <button type="button" onClick={() => void send("confirm")}>
          {t("demoEpisodeSimulationRetry")}
        </button>
      )}
    </fieldset>
  );
}
