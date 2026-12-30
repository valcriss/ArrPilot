import { expect, test, vi } from "vitest";
import { createProductionObservationCycle } from "./production-observation-cycle.js";

const mock = vi.hoisted(() => ({
  health: vi.fn(),
  downloads: vi.fn(),
  library: vi.fn(),
  order: [] as string[],
}));
vi.mock("./active-arr-health-collector.js", () => ({
  createActiveArrHealthCollector: mock.health,
}));
vi.mock("./active-arr-download-collector.js", () => ({
  createActiveArrDownloadCollector: mock.downloads,
}));
vi.mock("./active-arr-library-collector.js", () => ({
  createActiveArrLibraryCollector: mock.library,
}));

test("production observations are serialized, pinned, bounded, and stop on loss of readiness", async () => {
  mock.order.length = 0;
  let clock = 1,
    admitted = true;
  const controller = new AbortController();
  const maintain = vi.fn(async () => {
    mock.order.push("maintain");
  });
  const health = vi.fn(async () => {
    mock.order.push("health");
  });
  const downloads = vi.fn(async () => {
    mock.order.push("downloads");
  });
  const library = vi.fn(async () => {
    mock.order.push("library");
  });
  mock.health.mockReturnValue(health);
  mock.downloads.mockReturnValue(downloads);
  mock.library.mockReturnValue(library);
  const options = {
    store: { maintainHealthRollups: maintain },
    approval: { find: vi.fn() },
    openEnvelope: vi.fn(),
    ready: async () => admitted,
    now: () => clock,
  };
  const cycle = createProductionObservationCycle(
    options as unknown as Parameters<
      typeof createProductionObservationCycle
    >[0],
  );
  for (const creator of [mock.health, mock.downloads, mock.library]) {
    expect(creator).toHaveBeenCalledWith(
      expect.objectContaining({
        approval: options.approval,
        productionPlainHttpRead: true,
        openEnvelope: options.openEnvelope,
      }),
    );
    expect(creator).toHaveBeenCalledWith(
      expect.not.objectContaining({ checkUpdates: true }),
    );
  }
  await Promise.all([cycle(controller.signal), cycle(controller.signal)]);
  expect(mock.order).toEqual(["maintain", "health", "downloads", "library"]);
  clock += 1000;
  await cycle(controller.signal);
  expect(mock.order.slice(4)).toEqual(["maintain", "health", "downloads"]);
  clock += 60 * 60_000;
  health.mockImplementationOnce(async () => {
    admitted = false;
    mock.order.push("health");
  });
  await cycle(controller.signal);
  expect(mock.order.slice(7)).toEqual(["maintain", "health"]);
  admitted = true;
  await cycle(controller.signal);
  expect(mock.order.slice(9)).toEqual([
    "maintain",
    "health",
    "downloads",
    "library",
  ]);
  controller.abort();
  await cycle(controller.signal);
  expect(mock.order).toHaveLength(13);
});
