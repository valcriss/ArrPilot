import { expect, test } from "vitest";
import { readDemoInstallationDiagnostics } from "./demo-installation-diagnostics.js";

const good = {
  database: "verified",
  administrator: "configured",
  secondFactor: "confirmed",
  readiness: "not-assessed",
} as const;

test("rebuilds the exact redactable installation flags", () => {
  expect(readDemoInstallationDiagnostics(good)).toEqual(good);
  expect(
    readDemoInstallationDiagnostics({
      database: "wal-required",
      administrator: "unchecked",
      secondFactor: "unchecked",
      readiness: "not-assessed",
    }),
  ).toEqual({
    database: "wal-required",
    administrator: "unchecked",
    secondFactor: "unchecked",
    readiness: "not-assessed",
  });
});

test("rejects extra details, unsafe output and contradictory flags", () => {
  for (const malformed of [
    null,
    "payload",
    [],
    { ...good, path: "/fixture/should-not-be-sent.sqlite" },
    { ...good, database: "unknown" },
    { ...good, administrator: "not-an-enum" },
    { ...good, secondFactor: "waiting" },
    { ...good, readiness: "ready" },
    { ...good, database: "wal-required" },
    { ...good, administrator: "missing" },
    { ...good, secondFactor: "unchecked" },
  ])
    expect(readDemoInstallationDiagnostics(malformed)).toBeNull();
});
