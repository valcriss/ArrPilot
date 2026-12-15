import { demoEpisodeBatchFollowupPath } from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import {
  decodeFollowupObservation,
  DemoFollowupEvidence,
  type FollowupObservation,
} from "./demo-episode-simulation-followup";
import type { Copy } from "./i18n";

type Choice = { source: string; season: number; episode: number };
type Receipt = { requestId: string; receiptId: string };
type Result = "pending" | "unavailable" | FollowupObservation[];

function record(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function read(raw: unknown, receipt: Receipt, count: number): Result {
  const data = record(raw);
  if (
    data?.status !== "followup" ||
    data.mode !== "fixture-only" ||
    data.effect !== "none" ||
    data.requestId !== receipt.requestId ||
    data.receiptId !== receipt.receiptId ||
    data.count !== count ||
    !Array.isArray(data.rows) ||
    data.rows.length !== count
  )
    return "unavailable";
  const result = [];
  for (const [index, rawRow] of (data.rows as unknown[]).entries()) {
    const row = record(rawRow);
    const observation = decodeFollowupObservation(row?.observation);
    if (row?.index !== index || !observation?.queue) return "unavailable";
    result.push(observation);
  }
  return result;
}

export function DemoEpisodeBatchFollowup({
  choices,
  receipt,
  t,
}: {
  choices: readonly Choice[];
  receipt: Receipt;
  t: Copy;
}) {
  const [result, setResult] = useState<Result>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setResult("pending");
    try {
      const response = await fetch(demoEpisodeBatchFollowupPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ requestId: receipt.requestId }),
      });
      const outcome = response.ok
        ? read(await response.json(), receipt, choices.length)
        : "unavailable";
      if (!controller.signal.aborted) setResult(outcome);
    } catch {
      if (!controller.signal.aborted) setResult("unavailable");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <section aria-label={t("demoEpisodeBatchFollowupTitle")}>
      <button
        type="button"
        disabled={result === "pending"}
        onClick={() => void load()}
      >
        {t("demoEpisodeBatchFollowupButton")}
      </button>
      {result === "pending" && <p role="status">{t("demoWorksLoading")}</p>}
      {result === "unavailable" && (
        <p role="alert">{t("demoEpisodeFollowupUnavailable")}</p>
      )}
      {Array.isArray(result) && (
        <ol>
          {choices.map(({ source, season, episode }, index) => {
            const followup = result[index];
            if (!followup) return null;
            return (
              <li key={index}>
                <p>
                  <strong>
                    {source} · S{String(season).padStart(2, "0")}E
                    {String(episode).padStart(2, "0")}
                  </strong>
                </p>
                <DemoFollowupEvidence followup={followup} t={t} />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
