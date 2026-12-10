import {
  demoCandidateDecisions,
  demoCandidateId,
  demoReleasePagePath,
  demoReleaseSessionPattern,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";

type Page = {
  sessionId: string;
  number: number;
  hasNext: boolean;
  id: string;
  decision: (typeof demoCandidateDecisions)[number];
};

export function DemoReleasePages({
  source,
  filmId,
  t,
}: {
  source: string;
  filmId: number;
  t: Copy;
}) {
  const [result, setResult] = useState<Page | "pending" | "unavailable" | null>(
    null,
  );
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load(number: number, sessionId?: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setResult("pending");
    try {
      const response = await fetch(demoReleasePagePath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          source,
          filmId,
          page: number,
          pageSize: 1,
          sessionId,
        }),
      });
      if (!response.ok) throw new Error("Page unavailable");
      const data: unknown = await response.json();
      if (
        typeof data !== "object" ||
        data === null ||
        !("status" in data) ||
        data.status !== "available" ||
        !("source" in data) ||
        data.source !== source ||
        !("filmId" in data) ||
        data.filmId !== filmId ||
        !("page" in data) ||
        data.page !== number ||
        !("pageSize" in data) ||
        data.pageSize !== 1 ||
        !("sessionId" in data) ||
        typeof data.sessionId !== "string" ||
        !demoReleaseSessionPattern.test(data.sessionId) ||
        (sessionId !== undefined && data.sessionId !== sessionId) ||
        !("hasNext" in data) ||
        typeof data.hasNext !== "boolean" ||
        !("candidates" in data) ||
        !Array.isArray(data.candidates) ||
        data.candidates.length !== 1
      )
        throw new Error("Invalid page");
      const row: unknown = data.candidates[0];
      if (
        typeof row !== "object" ||
        row === null ||
        !("id" in row) ||
        typeof row.id !== "string" ||
        !demoCandidateId.test(row.id) ||
        !("decision" in row)
      )
        throw new Error("Invalid candidate");
      const decision = demoCandidateDecisions.find((id) => id === row.decision);
      if (decision === undefined) throw new Error("Invalid decision");
      if (!controller.signal.aborted)
        setResult({
          sessionId: data.sessionId,
          number,
          hasNext: data.hasNext,
          id: row.id,
          decision,
        });
    } catch {
      if (!controller.signal.aborted) setResult("unavailable");
    }
  }

  return (
    <div>
      {(result === null || result === "unavailable") && (
        <button type="button" onClick={() => void load(1)}>
          {t("demoReleasePageOpen")}
        </button>
      )}
      {result === "pending" && (
        <p aria-live="polite">{t("demoWorksLoading")}</p>
      )}
      {result === "unavailable" && (
        <p role="alert">{t("demoReleasePageUnavailable")}</p>
      )}
      {typeof result === "object" && result !== null && (
        <>
          <p aria-live="polite">
            {t("demoReleasePageNumber", { value: result.number })}
            {" · "}
            {result.id} · {t(`demoFilmCandidateState-${result.decision}`)}
          </p>
          <button
            type="button"
            disabled={result.number === 1}
            onClick={() => void load(result.number - 1, result.sessionId)}
          >
            {t("demoReleasePagePrevious")}
          </button>
          <button
            type="button"
            disabled={!result.hasNext}
            onClick={() => void load(result.number + 1, result.sessionId)}
          >
            {t("demoReleasePageNext")}
          </button>
        </>
      )}
    </div>
  );
}
