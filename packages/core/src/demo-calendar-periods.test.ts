import { expect, test } from "vitest";
import { resolveDemoCalendarPeriod as range } from "./demo-calendar-periods.js";

test("today and tomorrow are relative to the scenario, including year and leap-day boundaries", () => {
  expect(range("2026-12-31", "today")).toEqual({
    from: "2026-12-31",
    to: "2026-12-31",
  });
  expect(range("2026-12-31", "tomorrow")).toEqual({
    from: "2027-01-01",
    to: "2027-01-01",
  });
  expect(range("2024-02-28", "tomorrow")).toEqual({
    from: "2024-02-29",
    to: "2024-02-29",
  });
  expect(range("2024-02-28", "tomorrow", -1)).toEqual({
    from: "2024-02-28",
    to: "2024-02-28",
  });
});

test("weeks begin Monday, shift seven calendar days, and keep their bounds across daylight changes", () => {
  expect(range("2026-03-29", "week")).toEqual({
    from: "2026-03-23",
    to: "2026-03-29",
  });
  expect(range("2026-03-29", "week", 1)).toEqual({
    from: "2026-03-30",
    to: "2026-04-05",
  });
  expect(range("2026-10-25", "week")).toEqual({
    from: "2026-10-19",
    to: "2026-10-25",
  });
  expect(range("2027-01-01", "week")).toEqual({
    from: "2026-12-28",
    to: "2027-01-03",
  });
});

test("month navigation does not roll day 31 over shorter months", () => {
  expect(range("2026-01-31", "month", 1)).toEqual({
    from: "2026-02-01",
    to: "2026-02-28",
  });
  expect(range("2024-01-31", "month", 1)).toEqual({
    from: "2024-02-01",
    to: "2024-02-29",
  });
  expect(range("2026-12-31", "month", 1)).toEqual({
    from: "2027-01-01",
    to: "2027-01-31",
  });
  expect(range("2026-01-31", "month", -1)).toEqual({
    from: "2025-12-01",
    to: "2025-12-31",
  });
});

test("rejects malformed, unrepresentable or out-of-range periods", () => {
  expect(range("2026-02-29", "today")).toBeNull();
  expect(range("2026-12-01", "month", 0.5)).toBeNull();
  expect(range("2026-12-01", "today", -121)).toBeNull();
  expect(range("9999-12-31", "tomorrow")).toBeNull();
  expect(range("0000-01-01", "today", -1)).toBeNull();
});
