import {
  demoCandidateDecisions,
  demoCandidateId,
  demoReleasePagePath,
  demoFilmReleaseReviewPath,
  demoReleaseSessionPattern,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import { DemoFilmSimulation } from "./demo-film-simulation";
import { readInterruption, type DemoReadStatus } from "./demo-read-message";
import type { Copy } from "./i18n";

type Page = {
  sessionId: string;
  number: number;
  hasNext: boolean;
  id: string;
  reviewRef?: string;
  decision: (typeof demoCandidateDecisions)[number];
};

const observations = [
  "clear",
  "active-transfer",
  "queue-unavailable",
  "history-unavailable",
  "requested",
  "imported",
  "failed",
] as const;
type Review =
  DemoReadStatus | "pending" | "unavailable" | (typeof observations)[number];

export function DemoReleasePages({
  source,
  filmId,
  t,
}: {
  source: string;
  filmId: number;
  t: Copy;
}) {
  const [result, setResult] = useState<
    Page | DemoReadStatus | "pending" | "unavailable" | null
  >(null);
  const [review, setReview] = useState<Review | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load(number: number, sessionId?: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setResult("pending");
    setReview(null);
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
      const interruption = readInterruption(data);
      if (interruption) {
        if (!controller.signal.aborted) setResult(interruption);
        return;
      }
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
      const references: unknown =
        "reviewRefs" in data ? data.reviewRefs : undefined;
      const reference: unknown =
        Array.isArray(references) && references.length === 1
          ? references[0]
          : null;
      const reviewRef =
        decision === "approved" &&
        typeof reference === "object" &&
        reference !== null &&
        "id" in reference &&
        reference.id === row.id &&
        "reviewRef" in reference &&
        typeof reference.reviewRef === "string" &&
        demoReleaseSessionPattern.test(reference.reviewRef)
          ? reference.reviewRef
          : undefined;
      if (!controller.signal.aborted)
        setResult({
          sessionId: data.sessionId,
          number,
          hasNext: data.hasNext,
          id: row.id,
          decision,
          ...(reviewRef === undefined ? {} : { reviewRef }),
        });
    } catch {
      if (!controller.signal.aborted) setResult("unavailable");
    }
  }

  async function reviewShown(shown: Page) {
    if (shown.reviewRef === undefined) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setReview("pending");
    try {
      const response = await fetch(demoFilmReleaseReviewPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          source,
          filmId,
          sessionId: shown.sessionId,
          reviewRef: shown.reviewRef,
        }),
      });
      if (!response.ok) throw new Error("Review unavailable");
      const data: unknown = await response.json();
      const interruption = readInterruption(data);
      if (interruption) {
        if (!controller.signal.aborted) setReview(interruption);
        return;
      }
      if (
        typeof data !== "object" ||
        data === null ||
        !(
          "status" in data &&
          "source" in data &&
          "filmId" in data &&
          "candidateId" in data &&
          "evidence" in data &&
          "fileObserved" in data &&
          "provenance" in data
        ) ||
        data.status !== "reviewed" ||
        data.source !== source ||
        data.filmId !== filmId ||
        data.candidateId !== shown.id ||
        data.fileObserved !== true ||
        data.provenance !== "synthetic-release"
      )
        throw new Error("Invalid review");
      const evidence = observations.find((value) => value === data.evidence);
      if (!evidence) throw new Error("Unknown evidence");
      if (!controller.signal.aborted) setReview(evidence);
    } catch {
      if (!controller.signal.aborted) setReview("unavailable");
    }
  }

  return (
    <div>
      {(result === null ||
        (typeof result === "string" && result !== "pending")) && (
        <button type="button" onClick={() => void load(1)}>
          {t("demoReleasePageOpen")}
        </button>
      )}
      {result === "pending" && (
        <>
          <p aria-live="polite">{t("demoWorksLoading")}</p>
          <button
            type="button"
            onClick={() => {
              pending.current?.abort();
              setResult("cancelled");
            }}
          >
            {t("demoReadCancel")}
          </button>
        </>
      )}
      {(result === "limited" ||
        result === "cancelled" ||
        result === "timed-out") && (
        <p role="alert">{t(`demoRead-${result}`)}</p>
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
          {result.reviewRef !== undefined && (
            <button
              type="button"
              disabled={review === "pending"}
              onClick={() => void reviewShown(result)}
            >
              {t("demoFilmReviewOpen")}
            </button>
          )}
          {review === "pending" && (
            <>
              <p role="status">{t("demoWorksLoading")}</p>
              <button
                type="button"
                onClick={() => {
                  pending.current?.abort();
                  setReview("cancelled");
                }}
              >
                {t("demoReadCancel")}
              </button>
            </>
          )}
          {(review === "limited" ||
            review === "cancelled" ||
            review === "timed-out") && (
            <p role="alert">{t(`demoRead-${review}`)}</p>
          )}
          {review === "unavailable" && (
            <p role="alert">{t("demoFilmReviewUnavailable")}</p>
          )}
          {review &&
            review !== "pending" &&
            review !== "unavailable" &&
            review !== "limited" &&
            review !== "cancelled" &&
            review !== "timed-out" && (
              <p role="status">
                {t(`demoFilmReview-${review}`)} {t("demoFilmReviewReadOnly")}
              </p>
            )}
          {review === "clear" && result.reviewRef !== undefined && (
            <DemoFilmSimulation
              key={result.reviewRef}
              t={t}
              candidateId={result.id}
              choice={{
                source,
                filmId,
                sessionId: result.sessionId,
                reviewRef: result.reviewRef,
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
