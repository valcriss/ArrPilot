import { describe, expect, it, vi } from "vitest";
import { collectDemoLibraries } from "./demo-library-sources.js";

const sample = { id: 1, title: "Série de test", year: 2020, monitored: false };

function seriesSource(id: string) {
  return {
    id,
    kind: "sonarr" as const,
    read: async () => ({ series: [sample] }),
  };
}

describe("collectDemoLibraries", () => {
  it("preserves source identity even when native ids are identical", async () => {
    const read = async () => ({ movies: [] });
    expect(
      await collectDemoLibraries([
        seriesSource("sonarr-west"),
        { id: "radarr", kind: "radarr", read },
        seriesSource("sonarr-east"),
      ]),
    ).toEqual([
      {
        id: "radarr",
        kind: "radarr",
        status: "available",
        library: { movies: [] },
      },
      {
        id: "sonarr-east",
        kind: "sonarr",
        status: "available",
        library: { series: [sample] },
      },
      {
        id: "sonarr-west",
        kind: "sonarr",
        status: "available",
        library: { series: [sample] },
      },
    ]);
  });

  it("isolates unavailable sources without exposing details or reporting them empty", async () => {
    const read = vi.fn(async () => {
      throw new Error("Private upstream details");
    });
    expect(
      await collectDemoLibraries([
        { id: "failed", kind: "sonarr", read },
        { id: "empty", kind: "sonarr", read: async () => ({ series: [] }) },
      ]),
    ).toEqual([
      {
        id: "empty",
        kind: "sonarr",
        status: "available",
        library: { series: [] },
      },
      { id: "failed", kind: "sonarr", status: "unavailable" },
    ]);
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it("rejects duplicate or invalid identities before performing reads", async () => {
    const read = vi.fn(async () => ({ series: [] }));
    const source = { id: "same", kind: "sonarr" as const, read };
    await expect(collectDemoLibraries([source, source])).rejects.toThrow(
      "Invalid local demo source id",
    );
    await expect(
      collectDemoLibraries([{ ...source, id: "../invalid" }]),
    ).rejects.toThrow("Invalid local demo source id");
    await expect(
      collectDemoLibraries(
        Array.from({ length: 9 }, (_, i) => ({ ...source, id: `source-${i}` })),
      ),
    ).rejects.toThrow("Too many local demo sources");
    expect(read).not.toHaveBeenCalled();
    expect(await collectDemoLibraries([])).toEqual([]);
  });

  it("retains completed sources and skips queued reads after the deadline", async () => {
    const controller = new AbortController();
    const deadline = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    try {
      const queued = vi.fn(async () => ({ series: [] }));
      const delayed = vi.fn(async (signal: AbortSignal) => {
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
        return { series: [sample] };
      });
      const pending = collectDemoLibraries([
        seriesSource("a"),
        { id: "b", kind: "sonarr", read: delayed },
        { id: "c", kind: "sonarr", read: queued },
      ]);
      await Promise.resolve();
      expect(delayed).toHaveBeenCalledOnce();
      controller.abort();
      expect(await pending).toEqual([
        {
          id: "a",
          kind: "sonarr",
          status: "available",
          library: { series: [sample] },
        },
        { id: "b", kind: "sonarr", status: "unavailable" },
        { id: "c", kind: "sonarr", status: "unavailable" },
      ]);
      expect(queued).not.toHaveBeenCalled();
    } finally {
      deadline.mockRestore();
    }
  });

  it("limits parallel readers while retaining deterministic order", async () => {
    let peak = 0;
    let active = 0;
    const read = async () => {
      ++active;
      peak = Math.max(peak, active);
      await Promise.resolve();
      --active;
      return { series: [] };
    };
    const sources = ["d", "c", "b", "a"].map((id) => ({
      id,
      kind: "sonarr" as const,
      read,
    }));
    expect((await collectDemoLibraries(sources)).map(({ id }) => id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(peak).toBe(2);
  });
});
