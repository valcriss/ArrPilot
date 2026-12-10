import { expect, test } from "vitest";
import { projectDemoDigestOccurrence } from "./demo-digest-occurrence.js";
const defaults = {
  source: "sonarr-east",
  kind: "all",
  time: "07:45",
  cadence: "daily",
  zone: "Europe/Paris",
};

function project(overrides: unknown, reference: string) {
  return projectDemoDigestOccurrence(
    { ...defaults, ...(overrides as object) },
    Date.parse(reference),
  );
}

test("projects the next strictly future time on the local calendar including midnight and Monday", () => {
  expect(
    project({ cadence: "weekly", zone: "UTC" }, "2026-12-10T13:15:00Z"),
  ).toEqual({
    referenceAt: "2026-12-10T13:15:00.000Z",
    nextAt: "2026-12-14T07:45:00.000Z",
  });
  expect(project({ time: "00:00" }, "2026-12-11T22:59:59Z")?.nextAt).toBe(
    "2026-12-11T23:00:00.000Z",
  );
  expect(project({ time: "00:00" }, "2026-12-11T23:00:00Z")?.nextAt).toBe(
    "2026-12-12T23:00:00.000Z",
  );
  expect(
    project(
      { cadence: "weekly", time: "00:05", zone: "America/Los_Angeles" },
      "2026-12-14T06:00:00Z",
    )?.nextAt,
  ).toBe("2026-12-14T08:05:00.000Z");
  expect(
    project(
      { cadence: "weekly", time: "00:05", zone: "America/Los_Angeles" },
      "2026-12-14T08:05:01Z",
    )?.nextAt,
  ).toBe("2026-12-21T08:05:00.000Z");
});

test("skips missing spring times and never picks the second copy of a repeated fall time", () => {
  expect(project({ time: "02:30" }, "2026-03-29T00:00:00Z")?.nextAt).toBe(
    "2026-03-30T00:30:00.000Z",
  );
  expect(project({ time: "02:30" }, "2026-10-25T00:00:00Z")?.nextAt).toBe(
    "2026-10-25T00:30:00.000Z",
  );
  expect(project({ time: "02:30" }, "2026-10-25T01:00:00Z")?.nextAt).toBe(
    "2026-10-26T01:30:00.000Z",
  );
  expect(
    project(
      { time: "02:30", zone: "America/Los_Angeles" },
      "2026-03-08T09:00:00Z",
    )?.nextAt,
  ).toBe("2026-03-09T09:30:00.000Z");
  expect(
    project(
      { time: "01:30", zone: "America/Los_Angeles" },
      "2026-11-01T08:00:00Z",
    )?.nextAt,
  ).toBe("2026-11-01T08:30:00.000Z");
  expect(
    project(
      { time: "01:30", zone: "America/Los_Angeles" },
      "2026-11-01T09:00:00Z",
    )?.nextAt,
  ).toBe("2026-11-02T09:30:00.000Z");
});

test("does not invent a date when disabled or outside the simulation clock", () => {
  expect(project({ cadence: "off" }, "2026-12-10T13:15:00Z")).toEqual({
    referenceAt: "2026-12-10T13:15:00.000Z",
    nextAt: null,
  });
  expect(project({}, "not a date")).toBeNull();
  expect(project({}, "1999-12-31T23:59:00Z")).toBeNull();
  expect(project({}, "2100-01-01T00:00:00Z")).toBeNull();
  expect(project({ time: "24:00" }, "2026-12-10T13:15:00Z")).toBeNull();
});
