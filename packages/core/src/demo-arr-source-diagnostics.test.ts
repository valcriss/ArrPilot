import { expect, test } from "vitest";
import { readDemoArrDiagnosticReport } from "./demo-arr-source-diagnostics.js";

const available = {
  id: "sonarr-fixture",
  kind: "sonarr",
  observedVersion: "4.0.20.3014",
  state: "catalogue-observed",
  itemCount: 0,
  queue: "unavailable",
};
const unavailable = {
  id: "radarr-fixture",
  kind: "radarr",
  observedVersion: null,
  state: "unavailable",
  reason: "auth-rejected",
};
const report = {
  checkedAt: "2026-12-13T07:30:00.000Z",
  sources: [available, unavailable],
};

test("keeps an empty catalogue, unknown queue and recognized error distinct", () => {
  expect(readDemoArrDiagnosticReport(report)).toEqual(report);
  expect(readDemoArrDiagnosticReport({ ...report, sources: [] })).toEqual({
    ...report,
    sources: [],
  });
  const result = readDemoArrDiagnosticReport({
    ...report,
    sources: [available, { ...unavailable, message: "do not render" }],
  });
  expect(result).toEqual(report);
});

test.each([
  null,
  { ...report, checkedAt: "2026-12-13" },
  { ...report, sources: [available, available] },
  { ...report, sources: [null] },
  { ...report, sources: [{ ...available, observedVersion: "raw response" }] },
  { ...report, sources: [{ ...available, itemCount: -1 }] },
  { ...report, sources: [{ ...available, queue: "empty" }] },
  { ...report, sources: [{ ...unavailable, reason: "untrusted diagnostic" }] },
])("rejects an invalid diagnostic report", (value) => {
  expect(readDemoArrDiagnosticReport(value)).toBeNull();
});
