import { expect, test, vi } from "vitest";
import { createPrivateMcpStatistics } from "./private-mcp-statistics.js";
const now = 1800000000000;
const values = {
  calls: 2,
  errors: 1,
  latencyTotalMs: 40,
  latencyMinMs: 10,
  latencyMaxMs: 30,
  latencyMeanMs: 20,
};
const result = {
  basis: "executed-tool-callbacks-only" as const,
  days: 1 as const,
  fromMs: Math.floor(now / 86400000) * 86400000,
  toMs: now,
  summary: values,
  tools: [{ key: "get_instance_health", ...values }],
  actors: [{ key: "owner", ...values }],
  clients: [{ key: "sdk", ...values }],
  truncated: { tools: false, actors: false, clients: false },
};
test("administrative statistics validate exact counts and scope revalidation without reporting nonexistent coverage", async () => {
  const read = vi
    .fn<
      Parameters<typeof createPrivateMcpStatistics>[0]["readLocalMcpStatistics"]
    >()
    .mockResolvedValue(result);
  const service = createPrivateMcpStatistics({ readLocalMcpStatistics: read });
  const signal = new AbortController().signal,
    stillSignedIn = vi.fn(async () => true);
  expect(
    await service(
      "owner",
      new Uint8Array(32).fill(7),
      { days: 1 },
      { signal, stillSignedIn },
    ),
  ).toEqual(result);
  read.mockResolvedValueOnce({ ...result, tools: [] });
  expect(
    await service(
      "owner",
      new Uint8Array(32),
      { days: 1 },
      { signal, stillSignedIn },
    ),
  ).toBeNull();
  stillSignedIn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(
    await service(
      "owner",
      new Uint8Array(32),
      { days: 1 },
      { signal, stillSignedIn },
    ),
  ).toBeNull();
});
