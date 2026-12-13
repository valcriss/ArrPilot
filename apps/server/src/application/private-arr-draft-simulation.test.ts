import { randomUUID } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { createPrivateAdditionSimulation } from "./private-arr-draft-simulation.js";

const destination = {
  source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  kind: "radarr" as const,
  profile: { id: 8, name: "Profil de test" },
  folder: { id: 9, path: "/films-test" },
};
const choice = {
  ...destination,
  candidate: { service: "tmdb" as const, id: 401 },
  intent: { kind: "radarr" as const, mode: "monitor-only" as const },
};
const observed = {
  mode: "preview-only" as const,
  candidate: { ...choice.candidate, title: "Film fictif", year: 2025 },
  destination: {
    ...destination,
    state: "confirmed" as const,
    profile: { state: "confirmed" as const, value: destination.profile },
    folder: { state: "confirmed" as const, value: destination.folder },
  },
  registration: { state: "not-observed" as const },
  intent: {
    kind: "radarr" as const,
    state: "described" as const,
    intent: {
      mode: "monitor-only" as const,
      monitored: true,
      initialSearch: false,
    },
  },
};
const request = () => ({
  requestId: randomUUID(),
  confirmed: true,
  choice,
  observed,
});

describe("explicit private Arr addition rehearsal", () => {
  test("requires confirmation and a fresh authorized observation", async () => {
    const simulate = createPrivateAdditionSimulation();
    const input = request();
    const check = vi.fn(async () => observed);
    expect(
      await simulate("web", { ...input, confirmed: false }, check),
    ).toBeNull();
    expect(await simulate("", input, check)).toBeNull();
    expect(check).not.toHaveBeenCalled();
    expect(await simulate("web", input, async () => null)).toBeNull();
    expect(
      await simulate("web", input, async () => {
        throw new Error("test");
      }),
    ).toBeNull();
    const changed = {
      ...observed,
      registration: { state: "existing" as const, nativeId: 7 },
    };
    expect(await simulate("web", input, async () => changed)).toEqual({
      mode: "simulation-only",
      state: "changed",
    });
    expect(
      await simulate(
        "web",
        { ...input, observed: changed },
        async () => changed,
      ),
    ).toEqual({
      mode: "simulation-only",
      state: "not-ready",
    });
    expect(await simulate("web", input, check)).toMatchObject({
      state: "simulated",
      repeated: false,
    });
  });

  test("returns one receipt, binds its request ID and never bypasses a recheck", async () => {
    const simulate = createPrivateAdditionSimulation();
    const input = request();
    const check = vi.fn(async () => observed);
    const [first, repeated] = await Promise.all([
      simulate("web", input, check),
      simulate("web", input, check),
    ]);
    expect(first).toMatchObject({ state: "simulated", repeated: false });
    expect(repeated).toEqual({ ...first, repeated: true });
    expect(check).toHaveBeenCalledTimes(2);
    expect(
      await simulate(
        "web",
        { ...input, choice: { ...choice, folder: { id: 9, path: "/other" } } },
        check,
      ),
    ).toMatchObject({
      state: "request-conflict",
    });
    expect(await simulate("web", input, async () => null)).toBeNull();
    expect(await simulate("mcp", input, check)).toMatchObject({
      state: "simulated",
      repeated: false,
    });
  });

  test("bounds rehearsals for ten minutes without evicting valid receipts", async () => {
    let now = 15;
    const simulate = createPrivateAdditionSimulation(() => now);
    const check = async () => observed;
    const first = request();
    for (const input of [first, ...Array.from({ length: 63 }, request)])
      expect(await simulate("web", input, check)).toMatchObject({
        state: "simulated",
        repeated: false,
      });
    now += 10 * 60 * 1000 - 1;
    expect(await simulate("web", request(), check)).toMatchObject({
      state: "capacity",
    });
    expect(await simulate("web", first, check)).toMatchObject({
      state: "simulated",
      repeated: true,
    });
    now++;
    expect(await simulate("web", first, check)).toMatchObject({
      state: "simulated",
      repeated: false,
    });
    now = Number.NaN;
    expect(await simulate("web", first, check)).toBeNull();
  });
});
