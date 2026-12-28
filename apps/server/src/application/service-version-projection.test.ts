import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import {
  branchFamily,
  projectArrVersionStatus,
  projectArrUpdate,
  testedReadReference,
} from "./service-version-projection.js";
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
test("status projection admits only expected product, valid version and known configured branch; no raw metadata", async () => {
  expect(
    projectArrVersionStatus(
      "Sonarr",
      bytes({
        appName: "Sonarr",
        version: "4.0.20.3014",
        branch: "main",
        startupPath: "private-fixture",
        instanceName: "secret",
      }),
    ),
  ).toEqual({ state: "reachable", version: "4.0.20.3014", branch: "main" });
  expect(
    projectArrVersionStatus(
      "Radarr",
      bytes({
        appName: "Radarr",
        version: "7.0.3.10918",
        branch: "untrusted secret",
      }),
    ),
  ).toEqual({ state: "reachable", version: "7.0.3.10918", branch: "unknown" });
  expect(
    projectArrVersionStatus(
      "Sonarr",
      bytes({ appName: "Radarr", version: "4.0.20.3014" }),
    ),
  ).toEqual({ state: "unexpected-service" });
  expect(branchFamily("main")).toBe("stable");
  expect(branchFamily("master")).toBe("stable");
  expect(branchFamily("develop")).toBe("beta");
  expect(branchFamily("nightly")).toBe("development");
  const matrix = JSON.parse(
    await readFile(
      new URL("../../test/arr-compatibility-matrix.json", import.meta.url),
      "utf8",
    ),
  ) as {
    adapters: Record<"sonarr" | "radarr", { applicationVersion: string }>;
  };
  expect(testedReadReference).toEqual({
    sonarr: matrix.adapters.sonarr.applicationVersion,
    radarr: matrix.adapters.radarr.applicationVersion,
  });
});
test("updates require one unambiguous latest same-branch native candidate newer than observed version", () => {
  const installed = "7.0.3.10918",
    newer = {
      version: "7.0.10.1",
      branch: "master",
      latest: true,
      installed: false,
      installable: true,
      url: "https://fixture.invalid/token",
      changes: { private: "fixture" },
    };
  const old = {
    version: installed,
    branch: "master",
    latest: false,
    installed: true,
    installable: false,
  };
  const unknown = { state: "unknown", candidateVersion: null };
  expect(projectArrUpdate(installed, "master", bytes([newer, old]))).toEqual({
    state: "available",
    candidateVersion: newer.version,
  });
  expect(
    projectArrUpdate(installed, "master", bytes([{ ...old, latest: true }])),
  ).toEqual({ state: "current", candidateVersion: null });
  for (const rows of [
    [],
    [{ ...newer, branch: "develop" }],
    [newer, { ...old, latest: true }],
    [{ ...newer, version: "7.0.2.999" }],
    [{ ...newer, installable: false }],
    [{ ...newer, installed: true }],
    [newer, { ...old, version: "7.0.2.1" }],
    [{ ...newer, url: "secret", latest: undefined }],
  ])
    expect(projectArrUpdate(installed, "master", bytes(rows))).toEqual(unknown);
  expect(projectArrUpdate(installed, "unknown", bytes([newer]))).toEqual(
    unknown,
  );
});
