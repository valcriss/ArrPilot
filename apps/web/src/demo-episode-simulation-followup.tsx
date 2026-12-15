import {
  demoEpisodeFollowupMilestones,
  demoEpisodeReleaseFollowupPath,
  demoFilmFollowupPath,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { EpisodeSimulationChoice } from "./demo-episode-simulation-confirmation";
import type { Copy } from "./i18n";

type Milestone = (typeof demoEpisodeFollowupMilestones)[number];
export type FollowupObservation = {
  status: "available";
  timeline: "observed" | "unknown" | "conflict";
  milestones: Milestone[];
  file: "verified" | "not-observed" | "unknown";
  queue?: "observed" | "empty" | "other-request" | "unknown";
  from: string;
  before: string;
};
type Followup = { status: "pending" | "unavailable" } | FollowupObservation;
type EpisodeReceipt = Pick<
  EpisodeSimulationChoice,
  "source" | "seriesId" | "season" | "episode" | "candidateId"
> & {
  requestId: string;
  receiptId: string;
};
type FilmReceipt = {
  source: string;
  filmId: number;
  tmdbId: number;
  candidateId: string;
  requestId: string;
  receiptId: string;
};
type Receipt = EpisodeReceipt | FilmReceipt;
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
const isMilestone = (value: unknown): value is Milestone =>
  demoEpisodeFollowupMilestones.some((kind) => kind === value);
const unavailable = { status: "unavailable" } as const;

function readFollowup(value: unknown, receipt: Receipt): Followup {
  const data = record(value);
  if (
    data?.status !== "followup" ||
    data.mode !== "fixture-only" ||
    data.effect !== "none" ||
    Object.entries(receipt).some(([key, match]) => data[key] !== match)
  )
    return unavailable;
  const observation = decodeFollowupObservation(data.observation);
  if (!observation || ("filmId" in receipt && !observation.queue))
    return unavailable;
  return observation;
}

export function decodeFollowupObservation(
  raw: unknown,
): FollowupObservation | null {
  const proof = record(raw);
  const iso = /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/u;
  if (
    !proof ||
    (proof.timeline !== "observed" &&
      proof.timeline !== "unknown" &&
      proof.timeline !== "conflict") ||
    (proof.file !== "verified" &&
      proof.file !== "not-observed" &&
      proof.file !== "unknown") ||
    !Array.isArray(proof.milestones) ||
    proof.milestones.length > demoEpisodeFollowupMilestones.length ||
    !proof.milestones.every(isMilestone) ||
    new Set(proof.milestones).size !== proof.milestones.length ||
    (proof.timeline !== "observed" && proof.milestones.length !== 0) ||
    (proof.timeline === "conflict" && proof.file !== "unknown") ||
    (proof.queue !== undefined &&
      proof.queue !== "observed" &&
      proof.queue !== "empty" &&
      proof.queue !== "other-request" &&
      proof.queue !== "unknown") ||
    typeof proof.from !== "string" ||
    typeof proof.before !== "string" ||
    !iso.test(proof.from) ||
    !iso.test(proof.before) ||
    Date.parse(proof.before) - Date.parse(proof.from) !== 86_400_000
  )
    return null;
  return {
    status: "available",
    timeline: proof.timeline,
    milestones: proof.milestones,
    file: proof.file,
    ...(proof.queue === undefined ? {} : { queue: proof.queue }),
    from: proof.from,
    before: proof.before,
  };
}

export function DemoEpisodeSimulationFollowup(props: {
  receipt: EpisodeReceipt;
  t: Copy;
}) {
  return <DemoSimulationFollowup {...props} />;
}

export function DemoSimulationFollowup({
  receipt,
  t,
}: {
  receipt: Receipt;
  t: Copy;
}) {
  const film = "filmId" in receipt;
  const [followup, setFollowup] = useState<Followup>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setFollowup({ status: "pending" });
    try {
      const { source, requestId } = receipt;
      const payload =
        "filmId" in receipt
          ? { requestId }
          : {
              source,
              seriesId: receipt.seriesId,
              season: receipt.season,
              episode: receipt.episode,
              requestId,
            };
      const response = await fetch(
        film ? demoFilmFollowupPath : demoEpisodeReleaseFollowupPath,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify(payload),
        },
      );
      const result = response.ok
        ? readFollowup(await response.json(), receipt)
        : unavailable;
      if (!controller.signal.aborted) setFollowup(result);
    } catch {
      if (!controller.signal.aborted) setFollowup(unavailable);
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <section aria-label={t("demoEpisodeFollowupTitle")}>
      <button
        type="button"
        disabled={followup?.status === "pending"}
        onClick={() => void load()}
      >
        {t("demoEpisodeFollowupButton")}
      </button>
      {followup?.status === "pending" && (
        <p role="status">{t("demoWorksLoading")}</p>
      )}
      {followup?.status === "unavailable" && (
        <p role="alert">{t("demoEpisodeFollowupUnavailable")}</p>
      )}
      {followup?.status === "available" && (
        <DemoFollowupEvidence followup={followup} film={film} t={t} />
      )}
    </section>
  );
}

export function DemoFollowupEvidence({
  followup,
  film = false,
  t,
}: {
  followup: FollowupObservation;
  film?: boolean;
  t: Copy;
}) {
  return (
    <>
      <p role="status">
        {t(film ? "demoFilmFollowupWindow" : "demoEpisodeFollowupWindow", {
          historyFrom: followup.from.slice(0, 10),
          historyBefore: followup.before.slice(0, 10),
        })}
      </p>
      {followup.timeline === "observed" ? (
        <dl>
          {demoEpisodeFollowupMilestones.map((kind) => (
            <div key={kind}>
              <dt>{t(`demoEpisodeFollowup-${kind}`)}</dt>
              <dd>
                {t(
                  followup.milestones.includes(kind)
                    ? "demoEpisodeFollowupObserved"
                    : "demoEpisodeFollowupNotObserved",
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p role="alert">
          {t(
            followup.timeline === "conflict"
              ? "demoEpisodeFollowupConflict"
              : "demoEpisodeFollowupTimelineUnknown",
          )}
        </p>
      )}
      {film && followup.queue && (
        <p>{t(`demoFilmFollowupQueue-${followup.queue}`)}</p>
      )}
      <p>{t(`demoEpisodeFollowupFile-${followup.file}`)}</p>
    </>
  );
}
