import { expect, test } from "vitest";
import {
  createProductionReleaseGroupPlans,
  releaseGroupExecuteInput,
  releaseGroupChildId,
} from "./production-release-group-plan.js";
const source = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222",
  ref = (n: number) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n).padStart(12, "0"),
  at = Date.parse("2027-01-02T00:00:00Z");
const identity = {
  actor: "owner",
  scope: "fictional-original-grant",
  source,
  revision: "a".repeat(64),
  activationId: ref(1),
  writeEpoch: ref(2),
};
const items = [
  {
    target: { kind: "film" as const, movieId: 42, tmdbId: 12345 },
    sessionId: ref(3),
    preparationRef: ref(4),
    rank: 1,
  },
  {
    target: { kind: "film" as const, movieId: 43, tmdbId: 12348 },
    sessionId: ref(5),
    preparationRef: ref(6),
    rank: 2,
  },
];
const input = { source, items },
  verified = items.map((selection, i) => ({
    selection,
    expiresAt: new Date(at + (i + 1) * 60000).toISOString(),
    evidenceDigest: String(i + 1).repeat(64),
    releaseIdentityDigest: String(i + 3).repeat(64),
  }));
test("exact group review exposes only public selections then consumes one unchanged ordered plan", () => {
  const group = createProductionReleaseGroupPlans(
    () => at,
    () => ref(7),
  );
  const review = group.prepare(identity, input, verified)!;
  expect(review.items).toEqual(items);
  expect(review.expiresAt).toBe(verified[0]!.expiresAt);
  expect(review.planDigest).toMatch(/^[a-f0-9]{64}$/u);
  expect(review).not.toHaveProperty("entries");
  expect(review.childIds).toEqual(
    items.map((item, n) =>
      releaseGroupChildId(review.groupRef, source, n + 1, item),
    ),
  );
  expect(new Set(review.childIds).size).toBe(2);
  expect(releaseGroupChildId(review.groupRef, source, 2, items[0])).not.toBe(
    review.childIds[0],
  );
  expect(releaseGroupChildId(review.groupRef, source, 0, items[0])).toBeNull();
  expect(
    releaseGroupChildId(review.groupRef, source, 1, {
      ...items[0],
      guid: "untrusted",
    }),
  ).toBeNull();
  const execute = {
    ...input,
    groupRef: review.groupRef,
    planDigest: review.planDigest,
    confirmedByUser: true,
  };
  expect(
    releaseGroupExecuteInput.safeParse({ ...execute, confirmedByUser: false })
      .success,
  ).toBe(false);
  expect(
    group.consume(identity, { ...execute, confirmedByUser: false }),
  ).toBeNull();
  for (const wrong of [
    { ...identity, actor: "foreign" },
    { ...identity, scope: "another-grant" },
    { ...identity, source: foreign },
    { ...identity, revision: "b".repeat(64) },
    { ...identity, activationId: ref(8) },
    { ...identity, writeEpoch: ref(9) },
  ])
    expect(group.consume(wrong, execute)).toBeNull();
  for (const wrong of [
    { ...execute, groupRef: ref(9) },
    { ...execute, planDigest: "f".repeat(64) },
    { ...execute, items: [...items].reverse() },
    { ...execute, items: [{ ...items[0], rank: 2 }, items[1]] },
    { ...execute, source: foreign },
  ])
    expect(group.consume(identity, wrong)).toBeNull();
  const consumed = group.consume(identity, execute)!;
  expect(consumed.entries).toEqual(verified);
  expect(consumed.childIds).toEqual(review.childIds);
  expect(Object.isFrozen(consumed.entries[0]!.selection.target)).toBe(true);
  expect(group.consume(identity, execute)).toBeNull();
  expect(group.prepare(identity, input, verified)).toBeNull();
  expect(
    group.cancel(identity, {
      source,
      groupRef: review.groupRef,
      planDigest: review.planDigest,
    }),
  ).toBe(false);
});
test("no missing/wider/duplicate/reused or stale reviewed native selection is accepted; cancel has no reactivation", () => {
  let now = at,
    number = 20;
  const group = createProductionReleaseGroupPlans(
    () => now,
    () => ref(number++),
  );
  for (const wrong of [
    { ...input, items: [items[0]] },
    { ...input, items: [items[0], items[0]] },
    {
      ...input,
      items: [
        items[0],
        { ...items[1], target: { kind: "film", movieId: 42, tmdbId: 999 } },
      ],
    },
    {
      ...input,
      items: [
        items[0],
        {
          ...items[1],
          target: {
            kind: "episode",
            seriesId: 1,
            episodeId: 2,
            seasonNumber: 0,
            episodeNumber: 1,
          },
        },
      ],
    },
    { ...input, items: [items[0], { ...items[1], guid: "untrusted" }] },
  ])
    expect(group.prepare(identity, wrong, verified)).toBeNull();
  for (const wrong of [
    [verified[0]],
    [...verified].reverse(),
    [
      verified[0]!,
      {
        ...verified[1]!,
        releaseIdentityDigest: verified[0]!.releaseIdentityDigest,
      },
    ],
    [{ ...verified[0]!, expiresAt: new Date(at).toISOString() }, verified[1]!],
    [
      { ...verified[0]!, expiresAt: new Date(at + 900001).toISOString() },
      verified[1]!,
    ],
    [{ ...verified[0]!, evidenceDigest: "raw-guid" }, verified[1]!],
  ])
    expect(group.prepare(identity, input, wrong)).toBeNull();
  const plan = group.prepare(identity, input, verified)!;
  const cancel = {
    source,
    groupRef: plan.groupRef,
    planDigest: plan.planDigest,
  };
  expect(
    group.cancel(identity, { ...cancel, planDigest: "b".repeat(64) }),
  ).toBe(false);
  expect(group.cancel(identity, cancel)).toBe(true);
  expect(group.cancel(identity, cancel)).toBe(false);
  expect(
    group.consume(identity, { ...input, ...cancel, confirmedByUser: true }),
  ).toBeNull();
  expect(group.prepare(identity, input, verified)).toBeNull();
  now = at + 120000;
  expect(group.prepare(identity, input, verified)).toBeNull();
  // A genuinely fresh selection requires new references and renewed evidence.
  const newItems = items.map((s, i) => ({
    ...s,
    sessionId: ref(30 + i),
    preparationRef: ref(40 + i),
  }));
  const newProof = verified.map((v, i) => ({
    ...v,
    selection: newItems[i]!,
    expiresAt: new Date(now + 60000).toISOString(),
  }));
  const fresh = group.prepare(identity, { source, items: newItems }, newProof)!;
  now += 60001;
  expect(
    group.consume(identity, {
      source,
      items: newItems,
      groupRef: fresh.groupRef,
      planDigest: fresh.planDigest,
      confirmedByUser: true,
    }),
  ).toBeNull();
});
test("live review capacity fails closed rather than evicting valid approvals or recycling claimed references", () => {
  let now = at,
    number = 10000;
  const group = createProductionReleaseGroupPlans(
    () => now,
    () => ref(number++),
  );
  let first: NonNullable<ReturnType<typeof group.prepare>> | null = null;
  for (let n = 0; n < 128; n++) {
    const groupItems = items.map((s, i) => ({
      ...s,
      sessionId: ref(20000 + 4 * n + i),
      preparationRef: ref(20002 + 4 * n + i),
    }));
    const evidence = verified.map((v, i) => ({
      ...v,
      selection: groupItems[i]!,
    }));
    const plan = group.prepare(
      identity,
      { source, items: groupItems },
      evidence,
    );
    expect(plan).not.toBeNull();
    if (n === 0) first = plan;
  }
  const nextItems = items.map((s, i) => ({
    ...s,
    sessionId: ref(30000 + i),
    preparationRef: ref(30002 + i),
  }));
  const nextEvidence = verified.map((v, i) => ({
    ...v,
    selection: nextItems[i]!,
  }));
  expect(
    group.prepare(identity, { source, items: nextItems }, nextEvidence),
  ).toBeNull();
  expect(
    group.consume(identity, {
      source,
      items: first!.items,
      groupRef: first!.groupRef,
      planDigest: first!.planDigest,
      confirmedByUser: true,
    }),
  ).not.toBeNull();
  expect(
    group.prepare(identity, { source, items: nextItems }, nextEvidence),
  ).toBeNull();
  now = at + 120001;
  const renewed = nextEvidence.map((v) => ({
    ...v,
    expiresAt: new Date(now + 60000).toISOString(),
  }));
  expect(
    group.prepare(identity, { source, items: nextItems }, renewed),
  ).not.toBeNull();
});
