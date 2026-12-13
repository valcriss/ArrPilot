import { expect, test, vi } from "vitest";
import { checkLocalFixtureMcpConnection } from "./local-mcp-connection-check.js";

test("successful local evidence does not certify external clients", async () => {
  const discovery = vi.fn(async () => true);
  const protectedRead = vi.fn(async () => true);
  const catalogueRead = vi.fn(async () => true);
  expect(
    await checkLocalFixtureMcpConnection({
      discovery,
      protectedRead,
      catalogueRead,
    }),
  ).toEqual({
    environment: "local_fixture",
    realHost: "not_tested",
    results: [
      { stage: "discovery", outcome: "passed" },
      { stage: "protectedRead", outcome: "passed" },
      { stage: "catalogueRead", outcome: "passed" },
    ],
  });
  expect(discovery).toHaveBeenCalledBefore(protectedRead);
  expect(protectedRead).toHaveBeenCalledBefore(catalogueRead);
});

test("dependency failure reports no exception details and skips the gated call", async () => {
  const catalogueRead = vi.fn(async () => true);
  const report = await checkLocalFixtureMcpConnection({
    discovery: async () => true,
    protectedRead: async () => {
      throw new Error("private fixture request details");
    },
    catalogueRead,
  });
  expect(report.results).toEqual([
    { stage: "discovery", outcome: "passed" },
    { stage: "protectedRead", outcome: "failed" },
    { stage: "catalogueRead", outcome: "not_run" },
  ]);
  expect(catalogueRead).not.toHaveBeenCalled();
  expect(JSON.stringify(report)).not.toContain(
    "private fixture request details",
  );
});
