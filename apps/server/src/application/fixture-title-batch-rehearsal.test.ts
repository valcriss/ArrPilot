import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import {
  createFixtureTitleBatchRehearsal,
  fixtureTitleBatchRehearsalResult,
} from "./fixture-title-batch-rehearsal.js";
import { fixtureTitleBatchResult } from "./fixture-title-discovery-batch.js";

const source = "radarr-test";
const kind = "radarr";
const profile = { id: 2, name: "HD" };
const folder = { id: 3, path: "/films" };
const item = (id: number) => ({
  searchId: "15109fc1-0dd8-4451-b5af-6a83633d520e",
  source,
  kind,
  query: { title: "Test" },
  profile,
  folder,
  selected: {
    service: "tmdb",
    id,
    title: "Test",
    originalTitle: null,
    year: 2020,
    seasons: null,
  },
  intent: { kind, mode: "manual-later" },
});
const choice = { items: [item(10), item(20)] };
const report = (id: number) => ({
  source,
  kind,
  state: "selected",
  candidate: item(id).selected,
  destination: {
    source,
    kind,
    state: "confirmed",
    profile: { state: "confirmed", value: profile },
    folder: { state: "confirmed", value: folder },
  },
  registration: { state: "not-observed" },
  intent: {
    kind,
    state: "described",
    intent: { mode: "manual-later", monitored: true, initialSearch: false },
  },
  mode: "preview-only",
});
const observed = fixtureTitleBatchResult.parse({
  mode: "preview-only",
  items: [
    { ordinal: 1, state: "preview", report: report(10) },
    { ordinal: 2, state: "preview", report: report(20) },
  ],
});
const raw = () => ({
  choice,
  observed,
  requestId: randomUUID(),
  confirmed: true,
});
const signal = () => new AbortController().signal;

test("rehearses only unchanged, eligible rows and returns the same scoped receipt for identical retries", async () => {
  const rehearse = createFixtureTitleBatchRehearsal();
  const current = fixtureTitleBatchResult.parse({
    ...observed,
    items: [observed.items[0], { ordinal: 2, state: "changed" }],
  });
  const read = vi.fn(async () => current);
  const input = raw();
  const first = fixtureTitleBatchRehearsalResult.parse(
    await rehearse("account-a", input, read, signal()),
  );
  expect(first).toMatchObject({
    state: "simulated",
    repeated: false,
    items: [
      { ordinal: 1, state: "simulated" },
      { ordinal: 2, state: "changed" },
    ],
  });
  const repeated = await rehearse("account-a", input, read, signal());
  expect(repeated).toEqual({ ...first, repeated: true });
  const other = await rehearse("account-b", input, read, signal());
  expect(other).not.toEqual(first);
  expect(read).toHaveBeenCalledTimes(3);
  read.mockResolvedValueOnce(observed);
  const changedEvidence = await rehearse("account-a", input, read, signal());
  expect(changedEvidence).toMatchObject({
    state: "changed",
    items: [{ state: "ready" }, { state: "ready" }],
  });
  expect(changedEvidence).not.toHaveProperty("receipt");
  expect(
    await rehearse(
      "account-a",
      { ...input, choice: { items: [item(10), item(30)] } },
      read,
      signal(),
    ),
  ).toMatchObject({ state: "request-conflict" });
});

test("does not simulate a blocked row or return a prior receipt after a grant withdrawal", async () => {
  const rehearse = createFixtureTitleBatchRehearsal();
  const input = raw();
  expect(
    await rehearse("owner", input, async () => observed, signal()),
  ).toMatchObject({ state: "simulated" });
  const current = fixtureTitleBatchResult.parse({
    ...observed,
    items: [
      { ordinal: 1, state: "not-visible" },
      { ordinal: 2, state: "unavailable" },
    ],
  });
  expect(await rehearse("owner", input, async () => current, signal())).toEqual(
    {
      mode: "simulation-only",
      state: "changed",
      items: current.items,
    },
  );
  const incomplete = fixtureTitleBatchResult.parse({
    ...observed,
    items: [
      {
        ordinal: 1,
        state: "preview",
        report: {
          ...report(10),
          registration: { state: "existing", nativeId: 3 },
        },
      },
      { ordinal: 2, state: "duplicate" },
    ],
  });
  expect(
    await rehearse(
      "owner",
      { ...raw(), observed: incomplete },
      async () => incomplete,
      signal(),
    ),
  ).toMatchObject({
    state: "not-ready",
    items: [{ state: "not-ready" }, { state: "duplicate" }],
  });
});

test("requires explicit confirmation and matching ordinals, rejects cancellation and faulty observations", async () => {
  const rehearse = createFixtureTitleBatchRehearsal();
  const read = vi.fn(async () => observed);
  const input = raw();
  expect(
    await rehearse("owner", { ...input, confirmed: false }, read, signal()),
  ).toBeNull();
  expect(
    await rehearse(
      "owner",
      {
        ...input,
        observed: { ...observed, items: [...observed.items].reverse() },
      },
      read,
      signal(),
    ),
  ).toBeNull();
  expect(read).not.toHaveBeenCalled();
  expect(
    await rehearse(
      "owner",
      input,
      async () => {
        throw new Error("offline");
      },
      signal(),
    ),
  ).toBeNull();
  const stop = new AbortController();
  expect(
    await rehearse(
      "owner",
      input,
      async () => {
        stop.abort();
        return observed;
      },
      stop.signal,
    ),
  ).toBeNull();
});

test("limits the receipt store without evicting valid receipts and frees expired capacity", async () => {
  let at = 0;
  const rehearse = createFixtureTitleBatchRehearsal(() => at);
  const first = raw();
  const read = async () => observed;
  expect(await rehearse("owner", first, read, signal())).toMatchObject({
    state: "simulated",
    repeated: false,
  });
  for (let i = 1; i < 64; i++)
    expect(await rehearse("owner", raw(), read, signal())).toMatchObject({
      state: "simulated",
    });
  expect(await rehearse("owner", raw(), read, signal())).toMatchObject({
    state: "capacity",
  });
  expect(await rehearse("owner", first, read, signal())).toMatchObject({
    state: "simulated",
    repeated: true,
  });
  at = 600000;
  expect(await rehearse("owner", first, read, signal())).toMatchObject({
    state: "simulated",
    repeated: false,
  });
});
