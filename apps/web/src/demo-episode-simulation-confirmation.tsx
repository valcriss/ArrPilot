import {
  demoEpisodeReleaseReceiptPath,
  demoEpisodeReleaseSimulationPath,
  demoEpisodeReviewBlockReasons,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";
import { DemoEpisodeSimulationFollowup } from "./demo-episode-simulation-followup";

export type EpisodeSimulationChoice = {
  source: string;
  seriesId: number;
  season: number;
  episode: number;
  sessionId: string;
  candidateId: string;
  reviewRef: string;
  simulationRef: string;
};

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
type Status =
  | { kind: "pending" | "uncertain" | "missing" | "refused" }
  | { kind: "blocked"; reason: (typeof demoEpisodeReviewBlockReasons)[number] }
  | { kind: "simulated"; receiptId: string };

export function DemoEpisodeSimulationConfirmation({
  choice,
  t,
}: {
  choice: EpisodeSimulationChoice;
  t: Copy;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [requestId, setRequestId] = useState<string>();
  const [status, setStatus] = useState<Status>();
  const request = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function send(lookup: boolean) {
    if (
      (!lookup && !confirmed) ||
      pending.current ||
      status?.kind === "simulated"
    )
      return;
    if (lookup && request.current === null) return;
    const id = request.current ?? globalThis.crypto.randomUUID();
    request.current = id;
    setRequestId(id);
    const controller = new AbortController();
    pending.current = controller;
    setStatus({ kind: "pending" });
    try {
      const { source, seriesId, season, episode, candidateId } = choice;
      const response = await fetch(
        lookup
          ? demoEpisodeReleaseReceiptPath
          : demoEpisodeReleaseSimulationPath,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify(
            lookup
              ? { source, seriesId, season, episode, requestId: id }
              : { ...choice, requestId: id, confirmed: true },
          ),
        },
      );
      if (!response.ok) throw new Error("Uncertain outcome");
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (typeof data !== "object" || data === null || !("status" in data))
        throw new Error("Invalid receipt");
      if (data.status !== "simulated") {
        if (lookup && data.status === "unavailable")
          setStatus({ kind: "missing" });
        else if (!lookup && data.status === "blocked" && "reason" in data) {
          const reason = demoEpisodeReviewBlockReasons.find(
            (item) => item === data.reason,
          );
          if (!reason) throw new Error("Invalid reason");
          setStatus({ kind: "blocked", reason });
        } else if (
          !lookup &&
          (data.status === "unavailable" ||
            data.status === "expired" ||
            data.status === "capacity" ||
            data.status === "request-conflict" ||
            data.status === "confirmation-used")
        )
          setStatus({ kind: "refused" });
        else throw new Error("Uncertain outcome");
        return;
      }
      if (
        !("receiptId" in data) ||
        typeof data.receiptId !== "string" ||
        !uuid.test(data.receiptId) ||
        !("requestId" in data) ||
        data.requestId !== id ||
        !("mode" in data) ||
        data.mode !== "fixture-only" ||
        !("effect" in data) ||
        data.effect !== "none" ||
        !("source" in data) ||
        data.source !== source ||
        !("seriesId" in data) ||
        data.seriesId !== seriesId ||
        !("season" in data) ||
        data.season !== season ||
        !("episode" in data) ||
        data.episode !== episode ||
        !("candidateId" in data) ||
        data.candidateId !== candidateId
      )
        throw new Error("Invalid receipt");
      setStatus({ kind: "simulated", receiptId: data.receiptId });
    } catch {
      if (!controller.signal.aborted) setStatus({ kind: "uncertain" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <fieldset>
      <legend>{t("demoEpisodeSimulationTitle")}</legend>
      {!status && (
        <>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />{" "}
            {t("demoEpisodeSimulationConfirm")}
          </label>{" "}
          <button
            type="button"
            disabled={!confirmed}
            onClick={() => void send(false)}
          >
            {t("demoEpisodeSimulationRun")}
          </button>
        </>
      )}
      {status?.kind === "pending" && (
        <p role="status">{t("demoWorksLoading")}</p>
      )}
      {requestId && status && status.kind !== "pending" && (
        <p>
          {t("demoEpisodeSimulationRequestId")} <code>{requestId}</code>
        </p>
      )}
      {status?.kind === "simulated" && (
        <p role="status">
          {t("demoEpisodeSimulationReceipt")} <code>{status.receiptId}</code>
        </p>
      )}
      {status?.kind === "simulated" && requestId && (
        <DemoEpisodeSimulationFollowup
          receipt={{
            source: choice.source,
            seriesId: choice.seriesId,
            season: choice.season,
            episode: choice.episode,
            candidateId: choice.candidateId,
            requestId,
            receiptId: status.receiptId,
          }}
          t={t}
        />
      )}
      {status?.kind === "refused" && (
        <p role="alert">{t("demoEpisodeSimulationRefused")}</p>
      )}
      {status?.kind === "blocked" && (
        <p role="alert">{t(`demoEpisodeReviewBlocked-${status.reason}`)}</p>
      )}
      {status?.kind === "uncertain" && (
        <p role="alert">{t("demoEpisodeSimulationUncertain")}</p>
      )}
      {status?.kind === "missing" && (
        <p role="alert">{t("demoEpisodeSimulationMissing")}</p>
      )}
      {(status?.kind === "uncertain" ||
        status?.kind === "missing" ||
        status?.kind === "refused" ||
        status?.kind === "blocked") && (
        <button type="button" onClick={() => void send(true)}>
          {t("demoEpisodeSimulationFind")}
        </button>
      )}
      {status?.kind === "missing" && (
        <button type="button" onClick={() => void send(false)}>
          {t("demoEpisodeSimulationRetry")}
        </button>
      )}
    </fieldset>
  );
}
