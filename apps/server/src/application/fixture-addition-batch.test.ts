import { expect, test, vi } from "vitest";
import { createFixtureAdditionBatchPreview } from "./fixture-addition-batch.js";

const choice = {
  source: "radarr-test",
  kind: "radarr" as const,
  profile: { id: 11, name: "HD" },
  folder: { id: 31, path: "/demo/radarr" },
  candidate: { service: "tmdb" as const, id: 402 },
};
const report = {
  candidate: { ...choice.candidate, title: "Test", year: 2026 },
  destination: {
    source: choice.source,
    kind: choice.kind,
    state: "confirmed" as const,
    profile: { state: "confirmed" as const, value: choice.profile },
    folder: { state: "confirmed" as const, value: choice.folder },
  },
  registration: { state: "not-observed" as const },
  mode: "preview-only" as const,
};

test("rejects every copy of a repeated request but allows the same title on another source", async () => {
  const other = { ...choice, source: "radarr-other" };
  const prepare = vi.fn(async () => () => ({
    ...report,
    destination: { ...report.destination, source: other.source },
  }));
  const result = await createFixtureAdditionBatchPreview(prepare)("admin", {
    items: [choice, other, { ...choice, profile: { id: 12, name: "4K" } }],
  });
  expect(prepare).toHaveBeenCalledExactlyOnceWith("admin", other);
  expect(result?.items).toMatchObject([
    { ordinal: 1, state: "duplicate" },
    { ordinal: 2, state: "preview" },
    { ordinal: 3, state: "duplicate" },
  ]);
});

test("discards a previously prepared observation when its final check no longer allows it", async () => {
  let allowed = true;
  const prepare = vi.fn(async (_subject, current) => {
    if (current.source === choice.source)
      return () => (allowed ? report : null);
    allowed = false;
    throw new Error("not available");
  });
  const result = await createFixtureAdditionBatchPreview(prepare)("observer", {
    items: [choice, { ...choice, source: "radarr-other" }],
  });
  expect(result?.items).toEqual([
    { ordinal: 1, state: "unavailable" },
    { ordinal: 2, state: "unavailable" },
  ]);
});

test("rejects malformed or oversized submissions before invoking the reader", async () => {
  const prepare = vi.fn(async () => null);
  const preview = createFixtureAdditionBatchPreview(prepare);
  expect(await preview("admin", { items: [] })).toBeNull();
  expect(
    await preview("admin", { items: Array.from({ length: 9 }, () => choice) }),
  ).toBeNull();
  expect(
    await preview("admin", { items: [{ ...choice, url: "unexpected" }] }),
  ).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

test("rechecks access only after preparation of the whole batch", async () => {
  const other = { ...choice, source: "radarr-other" };
  let granted = true;
  const prepare = vi.fn(async (_subject, current) => {
    if (current.source === other.source) granted = false;
    return () => ({
      ...report,
      destination: { ...report.destination, source: current.source },
    });
  });
  const revalidate = vi.fn(
    async (_subject, current) => current.source !== choice.source || granted,
  );
  const result = await createFixtureAdditionBatchPreview(prepare, revalidate)(
    "observer",
    { items: [choice, other] },
  );
  expect(result?.items).toMatchObject([
    { ordinal: 1, state: "unavailable" },
    { ordinal: 2, state: "preview" },
  ]);
  expect(revalidate).toHaveBeenCalledTimes(2);
});
