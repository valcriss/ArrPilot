import { expect, it } from "vitest";
import { createDemoFilmReceipts } from "./demo-film-receipts.js";

const owner = "alice";
const selected = {
  source: "radarr-main",
  filmId: 38,
  sessionId: "a".repeat(32),
  reviewRef: "b".repeat(32),
};
const target = {
  source: "radarr-main",
  filmId: 38,
  tmdbId: 900078,
  candidateId: "candidate-2",
};
const evidence = { target, fileId: 402, digest: "initial capture" };
const ready = async () => evidence;
const allowed = async () => true;
const denied = async () => false;
const requestId = "9a7cb441-1795-486d-9ec6-f7d63aa14a79";
const otherId = "9a7cb441-1795-486d-9ec6-f7d63aa14a78";
const unavailable = { status: "unavailable" };
const verify = (value: string) => async () => ({ ...evidence, digest: value });

async function prepare(store: ReturnType<typeof createDemoFilmReceipts>) {
  const result = await store.prepare(owner, selected, ready);
  if (result.status !== "prepared") throw Error("not prepared");
  return {
    ...selected,
    confirmed: true,
    requestId,
    confirmationRef: result.confirmationRef,
  };
}

it("returns one exact receipt under concurrent confirmation and a lost response", async () => {
  const store = createDemoFilmReceipts(() => 0);
  const input = await prepare(store);
  const duplicatePlan = await prepare(store);
  expect(await store.read(owner, { requestId }, allowed)).toEqual(unavailable);
  const results = await Promise.all([
    store.confirm(owner, input, ready, allowed),
    store.confirm(owner, input, ready, allowed),
  ]);
  const [receipt, retry] = results;
  expect(receipt).toMatchObject({
    ...target,
    status: "simulated",
    effect: "none",
    mode: "fixture-only",
    requestId,
  });
  expect(retry).toEqual(receipt);
  expect(await store.read(owner, { requestId }, allowed)).toEqual(receipt);
  expect(
    await store.confirm(
      owner,
      { ...duplicatePlan, requestId: otherId },
      ready,
      allowed,
    ),
  ).toEqual({ status: "already-confirmed" });
  expect(
    await store.confirm(
      owner,
      { ...input, reviewRef: "d".repeat(32) },
      ready,
      allowed,
    ),
  ).toEqual({ status: "conflict" });
  expect(await store.read(owner, { requestId }, denied)).toEqual(unavailable);
  expect(await store.confirm(owner, input, ready, denied)).toEqual(unavailable);
  expect(await store.read("bob", { requestId }, allowed)).toEqual(unavailable);
});

it("requires explicit confirmation and rejects changed identity, revoked access, or stale proof", async () => {
  const store = createDemoFilmReceipts(() => 0);
  const input = await prepare(store);
  expect(
    await store.confirm(owner, { ...input, confirmed: false }, ready, allowed),
  ).toEqual(unavailable);
  expect(await store.confirm("bob", input, ready, allowed)).toEqual(
    unavailable,
  );
  expect(
    await store.confirm(
      owner,
      { ...input, source: "radarr-west" },
      ready,
      allowed,
    ),
  ).toEqual(unavailable);
  expect(
    await store.confirm(owner, input, verify("changed queue"), allowed),
  ).toEqual({ status: "blocked" });
  expect(await store.confirm(owner, input, ready, allowed)).toEqual(
    unavailable,
  );
  const next = await prepare(store);
  expect(await store.confirm(owner, next, ready, denied)).toEqual(unavailable);
  expect(await store.confirm(owner, next, ready, allowed)).toEqual(unavailable);
  expect(await store.read(owner, { requestId }, allowed)).toEqual(unavailable);
  expect(await store.prepare(owner, selected, async () => null)).toEqual({
    status: "blocked",
  });
  expect(
    await store.prepare(owner, selected, async () => {
      throw Error("changed fixture");
    }),
  ).toEqual({ status: "blocked" });
});

it("expires preparation and receipts even when checks began before the deadline", async () => {
  let now = 0;
  const store = createDemoFilmReceipts(() => now);
  const input = await prepare(store);
  now = 119_999;
  expect(
    await store.confirm(
      owner,
      input,
      async () => {
        now = 120_000;
        return evidence;
      },
      allowed,
    ),
  ).toEqual(unavailable);
  const next = await prepare(store);
  expect(await store.confirm(owner, next, ready, allowed)).toMatchObject({
    status: "simulated",
  });
  now = 719_999;
  expect(
    await store.read(owner, { requestId }, async () => {
      now++;
      return true;
    }),
  ).toEqual(unavailable);
  expect(await store.read(owner, { requestId }, allowed)).toEqual(unavailable);
});

it("fails closed when the owner reaches the preparation bound or the clock is invalid", async () => {
  let now = 0;
  const store = createDemoFilmReceipts(() => now);
  for (let i = 0; i < 8; i++) await prepare(store);
  expect(await store.prepare(owner, selected, ready)).toEqual({
    status: "capacity",
  });
  now = Number.NaN;
  expect(await store.prepare(owner, selected, ready)).toEqual(unavailable);
  expect(await store.read(owner, { requestId }, allowed)).toEqual(unavailable);
});
