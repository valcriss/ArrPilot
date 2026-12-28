import { expect, test, vi } from "vitest";
import {
  createPrivateSourceIncidents,
  privateSourceIncidentsOutput,
} from "./private-source-incidents.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  now = 1800000000000;
const report = {
  source,
  observedAtMs: now,
  days: 1 as const,
  fromMs: now - 86400000,
  total: 1,
  truncated: false,
  basis: "retained-alert-episodes-current-activation" as const,
  incidents: [
    {
      id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      code: "source-incident" as const,
      severity: "critical" as const,
      openedAtMs: now - 60000,
      lastSeenMs: now,
      acknowledgedAtMs: now,
      closedAtMs: null,
      resolution: null,
      status: "acknowledged" as const,
      stale: false,
    },
  ],
  groups: [
    {
      code: "source-incident" as const,
      episodes: 1,
      open: 1,
      acknowledgedOpen: 1,
    },
  ],
};
test("acknowledgment is not resolution, reports fail closed on false evidence or leaked actor", () => {
  expect(privateSourceIncidentsOutput.safeParse(report).success).toBe(true);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...report,
      incidents: [{ ...report.incidents[0], status: "resolved" }],
    }).success,
  ).toBe(false);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...report,
      incidents: [{ ...report.incidents[0], actorId: "private" }],
    }).success,
  ).toBe(false);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...report,
      groups: [{ ...report.groups[0], acknowledgedOpen: 0 }],
    }).success,
  ).toBe(false);
});
test("current source, day, session and abort are required", async () => {
  const readSourceIncidents = vi.fn(async () => report),
    service = createPrivateSourceIncidents({ readSourceIncidents }),
    p = {
      signal: new AbortController().signal,
      stillSignedIn: vi.fn(async () => true),
    };
  expect(await service("owner", { source, days: 1 }, p)).toEqual(report);
  expect(await service("owner", { source, days: 7 }, p)).toBeNull();
  p.stillSignedIn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await service("owner", { source, days: 1 }, p)).toBeNull();
  expect(
    await service("owner", { source, days: 1, acknowledge: true }, p),
  ).toBeNull();
});

test("filter results are exact and mismatch or extra instructions denied", async () => {
  const filter = { severity: "critical", status: "acknowledged" } as const;
  const filtered = { ...report, filter };
  const readSourceIncidents = vi.fn(async () => filtered);
  const service = createPrivateSourceIncidents({ readSourceIncidents });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  expect(await service("owner", { source, days: 1, filter }, p)).toEqual(
    filtered,
  );
  expect(readSourceIncidents).toHaveBeenLastCalledWith(
    "owner",
    source,
    1,
    filter,
  );
  expect(
    await service("owner", { source, days: 1, filter: { status: "open" } }, p),
  ).toBeNull();
  expect(
    await service(
      "owner",
      { source, days: 1, filter: { ...filter, secret: true } },
      p,
    ),
  ).toBeNull();
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...filtered,
      filter: { severity: "warning" },
    }).success,
  ).toBe(false);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...filtered,
      filter: { status: "resolved" },
    }).success,
  ).toBe(false);
});

test("masked transfer scope cannot expose HMAC or masquerade as an aggregate count", () => {
  const transfer = {
    ...report,
    filter: { scope: "transfer" },
    incidents: [
      {
        ...report.incidents[0],
        scope: "transfer",
        code: "download-queue-blocked",
        severity: "warning",
        lastObservedCount: 1,
      },
    ],
    groups: [
      {
        code: "download-queue-blocked",
        episodes: 1,
        open: 1,
        acknowledgedOpen: 1,
      },
    ],
  };
  expect(privateSourceIncidentsOutput.safeParse(transfer).success).toBe(true);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...transfer,
      incidents: [{ ...transfer.incidents[0], transferHash: "a".repeat(64) }],
    }).success,
  ).toBe(false);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...transfer,
      incidents: [{ ...transfer.incidents[0], lastObservedCount: 2 }],
    }).success,
  ).toBe(false);
  expect(
    privateSourceIncidentsOutput.safeParse({
      ...transfer,
      filter: { scope: "source" },
    }).success,
  ).toBe(false);
});
