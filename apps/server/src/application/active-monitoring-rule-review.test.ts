import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveMonitoringRuleReview } from "./active-monitoring-rule-review.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import { parseReviewedMonitoringRule } from "./monitoring-rule-contract.js";

const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  baseUrl = "https://radarr.lan:9443/arr/",
  address = "10.8.4.2";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: source, baseUrl, address, keySha256: "ab".repeat(32) }],
});
type Store = Parameters<typeof createActiveMonitoringRuleReview>[0]["store"];
type Read = Awaited<ReturnType<VerifiedArrConnect>>;
function fixture() {
  let now = Date.parse("2026-12-24T00:00:00Z"),
    clock = 0,
    qualified = true,
    enabled = true,
    decisionFence = "b".repeat(64),
    signed = true;
  const target = {
    kind: "radarr-movie" as const,
    nativeMovieId: 81,
    tmdbId: 420,
  };
  const movie = {
    id: 81,
    tmdbId: 420,
    title: "Fictional movie",
    year: 2020,
    monitored: false,
    qualityProfileId: 2,
    minimumAvailability: "released",
    path: "/fixture/movie",
    rootFolderPath: "/fixture",
    hasFile: false,
    tags: [],
  };
  const cap = {
    actor: "owner",
    scope: "exact-movie",
    channel: "web" as const,
    sessionDigest: createWebSessionToken().digest,
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: async () => signed,
    },
  };
  const run = vi.fn<Store["runMonitoringAutomation"]>(
    async (actor, action, raw, token) => {
      expect(actor).toBe("owner");
      expect(Buffer.from(token as Uint8Array)).toEqual(
        Buffer.from(cap.sessionDigest),
      );
      if (action === "review-authority")
        return enabled
          ? { state: "review-authorized", decisionFence }
          : { state: "not-authorized" };
      if (action === "register") {
        const confirmed = raw as { confirmedByUser: unknown; rule: unknown };
        const r = parseReviewedMonitoringRule(confirmed.rule);
        expect(confirmed.confirmedByUser).toBe(true);
        if (!r || r.decisionFence !== decisionFence || !enabled)
          return { state: "not-authorized" };
        return {
          state: "rule-recorded",
          ruleId: r.ruleId,
          source: r.source,
          target: r.target,
          channel: r.channel,
          status: "scheduled",
          reason: "confirmed",
          initialMonitored: r.initialMonitored,
          desiredMonitored: r.desiredMonitored,
          startAtMs: r.startAtMs,
          finalPolicy: r.finalPolicy,
          nextCheckMs: r.startAtMs,
          approvedAtMs: now,
          updatedAtMs: now,
          runs: [],
          runsTruncated: false,
        };
      }
      throw Error("Unexpected action");
    },
  );
  const store: Store = {
    runMonitoringAutomation: run,
    readActiveMovieMonitoringBinding: vi.fn<
      Store["readActiveMovieMonitoringBinding"]
    >(async () =>
      enabled
        ? {
            id: source,
            kind: "radarr",
            baseUrl,
            revision,
            activationId,
            writeEpoch,
          }
        : null,
    ),
    readActiveMovieMonitoringKey: vi.fn<Store["readActiveMovieMonitoringKey"]>(
      async () => Buffer.from("fictional-key"),
    ),
    readActiveSeriesMonitoringPolicyBinding: vi.fn(async () => null),
    readActiveSeriesMonitoringPolicyKey: vi.fn(async () => null),
  };
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: "radarr.lan", protocol: "TLSv1.3" },
  });
  const response = (body: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(body)),
  });
  const exchange = vi.fn<Read["exchange"]>(async (q) => {
    if (q.path.endsWith("/system/status"))
      return response({ appName: "Radarr", version: "7.0.3.10918" });
    if (q.path.endsWith("/movie?tmdbId=420")) return response([movie]);
    throw Error("Unexpected native path");
  });
  const review = createActiveMonitoringRuleReview({
    store,
    approval,
    openEnvelope: () => null,
    nativeQualified: () => qualified,
    connect: async () => ({ peer, exchange, close: () => {} }),
    now: () => now,
    monotonic: () => clock,
  });
  const query = {
    source,
    target,
    startAtMs: now + 60000,
    desiredMonitored: true,
    finalPolicy: { kind: "duration", durationMs: 120000 },
  };
  async function prepare() {
    const result = await review.prepare(cap, query);
    if (result.state !== "monitoring-rule-preview")
      throw Error("Expected review: " + JSON.stringify(result));
    return { source, proof: result.proof, confirmedByUser: true };
  }
  return {
    review,
    query,
    cap,
    run,
    exchange,
    movie,
    prepare,
    advance: (ms: number) => {
      now += ms;
      clock += ms;
    },
    fence: () => {
      decisionFence = "c".repeat(64);
    },
    revoke: () => {
      enabled = false;
    },
    unqualify: () => {
      qualified = false;
    },
    signOut: () => {
      signed = false;
    },
  };
}
test("a fresh one-use explicit approval records precisely the originally observed rule; no native mutation", async () => {
  const f = fixture(),
    q = await f.prepare();
  expect(f.run.mock.calls.every((c) => c[1] === "review-authority")).toBe(true);
  expect(
    await f.review.confirm(f.cap, { ...q, confirmedByUser: false }),
  ).toEqual({ state: "not-submitted" });
  expect(await f.review.confirm(f.cap, q)).toMatchObject({
    state: "rule-recorded",
    status: "scheduled",
    initialMonitored: false,
    desiredMonitored: true,
  });
  expect(await f.review.confirm(f.cap, q)).toEqual({ state: "stale-review" });
  expect(f.run.mock.calls.filter((c) => c[1] === "register")).toHaveLength(1);
  expect(
    f.exchange.mock.calls.filter((c) =>
      c[0].path.endsWith("/movie?tmdbId=420"),
    ),
  ).toHaveLength(2);
  expect(f.movie.monitored).toBe(false);
});
test("different actor, scope, session, source or channel cannot consume the review", async () => {
  const f = fixture(),
    q = await f.prepare();
  for (const cap of [
    { ...f.cap, actor: "intruder" },
    { ...f.cap, scope: "another" },
    { ...f.cap, channel: "mcp" as const },
    { ...f.cap, sessionDigest: createWebSessionToken().digest },
  ])
    expect(await f.review.confirm(cap, q)).toEqual({ state: "stale-review" });
  expect(
    await f.review.confirm(f.cap, {
      ...q,
      source: "arr-66666666-7777-4888-8999-aaaaaaaaaaaa",
    }),
  ).toEqual({ state: "stale-review" });
  expect(await f.review.confirm(f.cap, q)).toMatchObject({
    state: "rule-recorded",
  });
});
test("changed live context, later decision, expired proof, revoked grant or cancelled review fail closed", async () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => {
      f.movie.qualityProfileId = 5;
    },
    (f: ReturnType<typeof fixture>) => f.fence(),
    (f: ReturnType<typeof fixture>) => f.advance(120001),
    (f: ReturnType<typeof fixture>) => f.revoke(),
    (f: ReturnType<typeof fixture>) => f.unqualify(),
    (f: ReturnType<typeof fixture>) => f.signOut(),
  ]) {
    const f = fixture(),
      q = await f.prepare();
    change(f);
    expect((await f.review.confirm(f.cap, q)).state).not.toBe("rule-recorded");
    expect(f.run.mock.calls.filter((c) => c[1] === "register")).toHaveLength(0);
  }
  const f = fixture(),
    q = await f.prepare();
  expect(await f.review.discard(f.cap, { source, proof: q.proof })).toEqual({
    state: "discarded",
  });
  expect(await f.review.confirm(f.cap, q)).toEqual({ state: "stale-review" });
});
test("disabled runtime and unqualified quality cutoff never access native data", async () => {
  const f = fixture();
  expect(
    await f.review.prepare(f.cap, {
      ...f.query,
      finalPolicy: {
        kind: "condition",
        condition: { kind: "movie-profile-cutoff" },
        pollMs: 900000,
      },
    }),
  ).toEqual({ state: "not-submitted" });
  f.unqualify();
  expect(await f.review.prepare(f.cap, f.query)).toEqual({
    state: "not-submitted",
  });
  expect(f.exchange).not.toHaveBeenCalled();
});

test("owner may list, read, pause and cancel recorded rules without a running worker, never across source or scope", async () => {
  const f = fixture(),
    q = await f.prepare(),
    saved = await f.review.confirm(f.cap, q);
  if (saved.state !== "rule-recorded") throw Error("fixture");
  const list = { source, targetKind: "radarr-movie", limit: 10, before: null };
  f.unqualify();
  f.run.mockImplementation(async (_a, action) => {
    if (action === "list")
      return {
        state: "rule-list",
        source,
        targetKind: "radarr-movie",
        entries: [saved],
        next: null,
      };
    if (action === "read") return saved;
    if (action === "pause")
      return {
        ...saved,
        status: "suspended",
        reason: "operator-pause",
        nextCheckMs: null,
      };
    if (action === "cancel")
      return {
        ...saved,
        status: "cancelled",
        reason: "operator",
        nextCheckMs: null,
      };
    return { state: "not-authorized" };
  });
  expect(await f.review.list(f.cap, list)).toMatchObject({
    state: "rule-list",
    automationAvailable: false,
  });
  expect(await f.review.list(f.cap, { ...list, limit: 51 })).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.review.list(f.cap, {
      ...list,
      source: "arr-66666666-7777-4888-8999-aaaaaaaaaaaa",
    }),
  ).toEqual({ state: "not-submitted" });
  const identity = { source, targetKind: "radarr-movie", ruleId: saved.ruleId };
  expect(await f.review.read(f.cap, identity)).toMatchObject({
    state: "rule-recorded",
  });
  expect(
    await f.review.read(f.cap, { ...identity, targetKind: "sonarr-series" }),
  ).toEqual({ state: "not-submitted" });
  expect(await f.review.cancel(f.cap, identity)).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.review.pause(f.cap, { ...identity, confirmedByUser: true }),
  ).toMatchObject({ state: "rule-recorded", status: "suspended" });
  expect(
    await f.review.cancel(f.cap, { ...identity, confirmedByUser: true }),
  ).toMatchObject({ state: "rule-recorded", status: "cancelled" });
  f.signOut();
  expect(await f.review.list(f.cap, list)).toEqual({ state: "not-submitted" });
  expect(await f.review.read(f.cap, identity)).toEqual({
    state: "not-submitted",
  });
});
