import { expect, test } from "vitest";
import {
  projectReleaseGrabOutput,
  releaseGrabConfirmInput,
  releaseGrabOutput,
} from "./active-release-grab-workflow.js";
import type { CommandReceipt } from "@arrpilot/database";

const source = "arr-11111111-2222-4333-8444-555555555555",
  sessionId = "22222222-3333-4444-8555-666666666666",
  preparationRef = "33333333-4444-4555-8666-777777777777",
  operationId = "44444444-5555-4666-8777-888888888888",
  time = "2026-12-24T05:30:00Z";
const film = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode" as const,
  seriesId: 9,
  seasonNumber: 0,
  episodeNumber: 3,
  episodeId: 31,
};
const input = (target: unknown = film) =>
  releaseGrabConfirmInput.parse({
    source,
    target,
    sessionId,
    preparationRef,
    confirmed: true,
  });
function receipt(
  target: CommandReceipt["target"] = film,
  state: CommandReceipt["state"] = "accepted",
  reason: CommandReceipt["reason"] = "adapter-accepted",
): CommandReceipt {
  return {
    operationId,
    sourceId: source,
    operation: "release-grab",
    channel: "web",
    target,
    state,
    reason,
    createdAt: time,
    updatedAt: time,
    dispatchAdmittedAt: state === "cancelled-before-dispatch" ? null : time,
    nativeCommandId: null,
    transfer: "not-checked",
    file: "not-checked",
    events: [
      { sequence: 1, state, reason, origin: "adapter", observedAt: time },
    ],
  };
}
const staged = (outcome: unknown) => ({
  state: "staged",
  operationId,
  outcome,
});
const result = (
  r: CommandReceipt,
  state: "recorded" | "replayed" = "recorded",
) => staged({ state: "journal-result", result: { state, receipt: r } });
const acknowledgment = (a: string) => ({
  state: "staged",
  operationId,
  acknowledgment: a,
  transfer: "not-checked",
  file: "not-checked",
});

test("projection acknowledges only exact film or episode with matching durable final event", () => {
  expect(projectReleaseGrabOutput(result(receipt()), input(), "web")).toEqual(
    acknowledgment("accepted"),
  );
  expect(
    projectReleaseGrabOutput(
      result(receipt(), "replayed"),
      input({ kind: "film", movieId: 8 }),
      "web",
    ),
  ).toEqual(acknowledgment("accepted"));
  expect(
    projectReleaseGrabOutput(result(receipt(episode)), input(episode), "web"),
  ).toEqual(acknowledgment("accepted"));
  expect(
    projectReleaseGrabOutput(
      result(receipt(episode)),
      input({
        kind: "episode",
        seriesId: 9,
        seasonNumber: 0,
        episodeNumber: 3,
      }),
      "web",
    ),
  ).toEqual(acknowledgment("accepted"));
  for (const [request, raw, channel] of [
    [input({ ...film, movieId: 9 }), result(receipt()), "web"],
    [input({ ...film, tmdbId: 402 }), result(receipt()), "web"],
    [input(episode), result(receipt()), "web"],
    [input(film), result(receipt(episode)), "web"],
    [input({ ...episode, seriesId: 10 }), result(receipt(episode)), "web"],
    [input({ ...episode, seasonNumber: 1 }), result(receipt(episode)), "web"],
    [input({ ...episode, episodeNumber: 4 }), result(receipt(episode)), "web"],
    [input({ ...episode, episodeId: 32 }), result(receipt(episode)), "web"],
    [
      input(),
      result({
        ...receipt(),
        sourceId: "arr-55555555-6666-4777-8888-999999999999",
      }),
      "web",
    ],
    [input(), result({ ...receipt(), operationId: sessionId }), "web"],
    [input(), result({ ...receipt(), operation: "targeted-search" }), "web"],
    [input(), result({ ...receipt(), nativeCommandId: 12 }), "web"],
    [input(), result(receipt()), "mcp"],
  ] as const)
    expect(projectReleaseGrabOutput(raw, request, channel)).toBeNull();
});
test("projection never equates unknown, unadmitted or contradictory journal state with acceptance", () => {
  expect(
    projectReleaseGrabOutput({ state: "not-qualified" }, input(), "web"),
  ).toEqual({ state: "not-qualified" });
  expect(
    projectReleaseGrabOutput(
      { state: "already-staged", operationId },
      input(),
      "web",
    ),
  ).toEqual({ state: "already-staged", operationId });
  for (const raw of [
    null,
    {},
    { state: "staged", operationId: "wrong", outcome: null },
    { state: "not-qualified", secret: "private" },
  ])
    expect(projectReleaseGrabOutput(raw, input(), "web")).toBeNull();
  expect(
    projectReleaseGrabOutput(
      staged({ state: "not-submitted" }),
      input(),
      "web",
    ),
  ).toEqual(acknowledgment("not-submitted"));
  expect(
    projectReleaseGrabOutput(
      result(receipt(film, "rejected", "adapter-rejected")),
      input(),
      "web",
    ),
  ).toEqual(acknowledgment("rejected"));
  expect(
    projectReleaseGrabOutput(
      result(receipt(film, "cancelled-before-dispatch", "actor-cancelled")),
      input(),
      "web",
    ),
  ).toEqual(acknowledgment("cancelled-before-dispatch"));
  for (const raw of [
    staged(null),
    staged({ state: "needs-reconciliation" }),
    staged({ state: "journal-result", result: { state: "unavailable" } }),
    result(receipt(film, "outcome-unknown", "ambiguous-response")),
    result({ ...receipt(), dispatchAdmittedAt: null }),
    result({ ...receipt(), reason: "confirmed-intent" }),
    result({
      ...receipt(),
      events: [
        {
          sequence: 1,
          state: "reserved",
          reason: "confirmed-intent",
          origin: "actor",
          observedAt: time,
        },
      ],
    }),
    result({
      ...receipt(film, "rejected", "adapter-rejected"),
      dispatchAdmittedAt: null,
    }),
    result({
      ...receipt(film, "cancelled-before-dispatch", "actor-cancelled"),
      dispatchAdmittedAt: time,
    }),
  ]) {
    const projected = projectReleaseGrabOutput(raw, input(), "web");
    expect(projected).toEqual(acknowledgment("needs-reconciliation"));
    expect(releaseGrabOutput.safeParse(projected).success).toBe(true);
  }
  expect(
    JSON.stringify(projectReleaseGrabOutput(result(receipt()), input(), "web")),
  ).not.toContain("receipt");
});
