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
