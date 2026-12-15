import {
  demoFilmConfirmPath,
  demoFilmPreparePath,
  demoFilmReceiptPath,
  demoReleaseSessionPattern,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import { DemoSimulationFollowup } from "./demo-episode-simulation-followup";
import type { Copy } from "./i18n";

type Choice = {
  source: string;
  filmId: number;
  sessionId: string;
  reviewRef: string;
};
type Stage =
  | { kind: "idle" | "preparing" | "blocked" }
  | {
      kind: "prepared" | "confirming" | "lost" | "looking";
      confirmationRef: string;
      requestId: string;
    }
  | { kind: "receipt"; receiptId: string; requestId: string; tmdbId: number };

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function DemoFilmSimulation({
  choice,
  candidateId,
  t,
}: {
  choice: Choice;
  candidateId: string;
  t: Copy;
}) {
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function send(path: string, payload: object) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
      if (!response.ok) return null;
      const data: unknown = await response.json();
      return typeof data === "object" && data !== null ? data : null;
    } catch {
      return null;
    }
  }

  async function prepare() {
    setStage({ kind: "preparing" });
    const data = await send(demoFilmPreparePath, choice);
    if (active.current?.signal.aborted) return;
    if (
      data &&
      "status" in data &&
      data.status === "prepared" &&
      "confirmationRef" in data &&
      typeof data.confirmationRef === "string" &&
      demoReleaseSessionPattern.test(data.confirmationRef)
    ) {
      setStage({
        kind: "prepared",
        confirmationRef: data.confirmationRef,
        requestId: crypto.randomUUID(),
      });
    } else setStage({ kind: "blocked" });
  }

  async function finish(
    kind: "confirming" | "looking",
    confirmationRef: string,
    requestId: string,
  ) {
    setStage({ kind, confirmationRef, requestId });
    const data =
      kind === "confirming"
        ? await send(demoFilmConfirmPath, {
            ...choice,
            confirmationRef,
            requestId,
            confirmed: true,
          })
        : await send(demoFilmReceiptPath, { requestId });
    if (active.current?.signal.aborted) return;
    if (
      data &&
      "status" in data &&
      data.status === "simulated" &&
      "requestId" in data &&
      data.requestId === requestId &&
      "receiptId" in data &&
      typeof data.receiptId === "string" &&
      uuid.test(data.receiptId) &&
      "mode" in data &&
      data.mode === "fixture-only" &&
      "effect" in data &&
      data.effect === "none" &&
      "source" in data &&
      data.source === choice.source &&
      "filmId" in data &&
      data.filmId === choice.filmId &&
      "tmdbId" in data &&
      typeof data.tmdbId === "number" &&
      Number.isSafeInteger(data.tmdbId) &&
      data.tmdbId > 0 &&
      "candidateId" in data &&
      data.candidateId === candidateId
    ) {
      setStage({
        kind: "receipt",
        receiptId: data.receiptId,
        requestId,
        tmdbId: data.tmdbId,
      });
    } else if (
      kind === "confirming" &&
      data &&
      "status" in data &&
      [
        "blocked",
        "unavailable",
        "conflict",
        "already-confirmed",
        "capacity",
      ].some((s) => s === data.status)
    ) {
      setStage({ kind: "blocked" });
    } else {
      setStage({ kind: "lost", confirmationRef, requestId });
    }
  }

  return (
    <section aria-label={t("demoFilmSimulationTitle")}>
      {(stage.kind === "idle" || stage.kind === "blocked") && (
        <button type="button" onClick={() => void prepare()}>
          {t("demoFilmSimulationPrepare")}
        </button>
      )}
      {stage.kind === "blocked" && (
        <p role="alert">{t("demoFilmSimulationBlocked")}</p>
      )}
      {(stage.kind === "preparing" ||
        stage.kind === "confirming" ||
        stage.kind === "looking") && (
        <p role="status">{t("demoWorksLoading")}</p>
      )}
      {stage.kind === "prepared" && (
        <>
          <p>{t("demoFilmSimulationExplain")}</p>
          <button
            type="button"
            onClick={() =>
              void finish("confirming", stage.confirmationRef, stage.requestId)
            }
          >
            {t("demoFilmSimulationConfirm")}
          </button>
          <button type="button" onClick={() => setStage({ kind: "idle" })}>
            {t("demoFilmSimulationCancel")}
          </button>
        </>
      )}
      {stage.kind === "lost" && (
        <>
          <p role="alert">{t("demoFilmSimulationLost")}</p>
          <p>
            {t("demoFilmSimulationRequest")} <code>{stage.requestId}</code>
          </p>
          <button
            type="button"
            onClick={() =>
              void finish("looking", stage.confirmationRef, stage.requestId)
            }
          >
            {t("demoFilmSimulationFind")}
          </button>
          <button
            type="button"
            onClick={() =>
              void finish("confirming", stage.confirmationRef, stage.requestId)
            }
          >
            {t("demoFilmSimulationRetry")}
          </button>
        </>
      )}
      {stage.kind === "receipt" && (
        <>
          <p role="status">
            {t("demoFilmSimulationReceipt")} <code>{stage.receiptId}</code>
          </p>
          <p>
            {t("demoFilmSimulationRequest")} <code>{stage.requestId}</code>
          </p>
          <DemoSimulationFollowup
            t={t}
            receipt={{
              source: choice.source,
              filmId: choice.filmId,
              tmdbId: stage.tmdbId,
              candidateId,
              receiptId: stage.receiptId,
              requestId: stage.requestId,
            }}
          />
        </>
      )}
    </section>
  );
}
