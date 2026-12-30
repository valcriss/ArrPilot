import { expect, test, vi } from "vitest";
import {
  createPrivateSourceDiagnostics,
  projectPrivateSourceDiagnostics as project,
} from "./private-source-diagnostics.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  now = 1800000000000,
  at = now;
const health = {
  source,
  observedAtMs: now,
  days: 1 as const,
  statistics: {
    fromMs: now - 86400000,
    toMs: now,
    duration: {
      operational: 0,
      degraded: 0,
      unavailable: 0,
      "auth-rejected": 0,
      incompatible: 0,
      maintenance: 0,
      unknown: 86400000,
    },
    coverageRatio: 0,
    availableRatio: null,
    operationalRatio: null,
    eligibleObservedMs: 0,
    observedChecks: 0,
    errorRatio: null,
    latency: null,
  },
  latest: null,
  incidents: [],
  incidentsTruncated: false,
};
const queue = {
  total: 30,
  rows: 25,
  waiting: 10,
  downloading: 8,
  paused: 2,
  importing: 1,
  blocked: 1,
  failed: 1,
  other: 2,
  sizeKnown: 20,
  sizeBytes: 1000,
  remainingKnown: 10,
  remainingBytes: 500,
};
const latest = {
  observedAtMs: at - 60000,
  state: "observed",
  queue,
  history: null,
};
const report = {
  source,
  observedAtMs: at,
  days: 1,
  intervalMs: 60000,
  fromMs: at - 86400000,
  toMs: at,
  expectedSlots: 1440,
  recordedSlots: 1,
  maintenanceSlots: 0,
  missingSlots: 1439,
  queue: {
    complete: 0,
    partial: 1,
    unavailable: 0,
    peakReportedTotal: 30,
    peakDownloadingInPage: 8,
  },
  history: { complete: 0, partial: 0, unavailable: 1 },
  latest,
  latestStale: false,
  recent: [latest],
  basis: "sampled-page-counts-not-transfer-totals",
};
const evidence = { health, downloads: report };
test("partial evidence is explicit; blocked rows are facts, not causes", () => {
  const v = project({ source }, evidence, now)!;
  expect(v.evidenceState).toBe("partial");
  expect(v.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "health-missing", certainty: "unknown" }),
      expect.objectContaining({
        code: "queue-incomplete",
        certainty: "unknown",
      }),
      expect.objectContaining({
        code: "queue-blocked",
        certainty: "reported",
        count: 1,
      }),
    ]),
  );
  expect(JSON.stringify(v)).not.toContain("sizeBytes");
  expect(project({ source }, evidence, now + 180001)?.findings).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "queue-blocked" }),
    ]),
  );
});
test("rejects foreign source, future or mismatched snapshot, private/extra fields", () => {
  expect(project({ source }, null, now)).toBeNull();
  expect(project({ source }, evidence, now - 1)).toBeNull();
  expect(
    project(
      { source },
      {
        ...evidence,
        downloads: {
          ...report,
          source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
        },
      },
      now,
    ),
  ).toBeNull();
  expect(project({ source, action: "search" }, evidence, now)).toBeNull();
  expect(
    project({ source }, { ...evidence, secret: "private" }, now),
  ).toBeNull();
  expect(
    project(
      { source },
      { ...evidence, health: { ...health, observedAtMs: now - 1 } },
      now,
    ),
  ).toBeNull();
});
test("reader denies revoked or aborted requests even with stored observations", async () => {
  const readSourceDiagnosticEvidence = vi.fn(async () => null);
  const service = createPrivateSourceDiagnostics({
    readSourceDiagnosticEvidence,
  });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  expect(await service("owner", { source }, p)).toBeNull();
  expect(readSourceDiagnosticEvidence).toHaveBeenCalledWith("owner", source);
  p.stillSignedIn.mockResolvedValueOnce(false);
  await service("owner", { source }, p);
  expect(readSourceDiagnosticEvidence).toHaveBeenCalledTimes(1);
  const controller = new AbortController();
  controller.abort();
  expect(
    await service("owner", { source }, { ...p, signal: controller.signal }),
  ).toBeNull();
  expect(readSourceDiagnosticEvidence).toHaveBeenCalledTimes(1);
});

test("complete queue yields only possible stagnation, and no fabricated causal claim", () => {
  const sample = {
    ...latest,
    queue: {
      ...queue,
      total: 25,
      stagnation: { thresholdMinutes: 120, eligible: 2, possible: 1 },
    },
    history: {
      total: 0,
      rows: 0,
      grabs: 0,
      imports: 0,
      failures: 0,
      other: 0,
      dated: 0,
    },
  };
  const full = {
    health: {
      ...health,
      latest: {
        state: "operational",
        observedAtMs: now,
        latencyMs: 4,
        stale: false,
      },
    },
    downloads: {
      ...report,
      latest: sample,
      recent: [sample],
      queue: {
        ...report.queue,
        complete: 1,
        partial: 0,
        peakReportedTotal: 25,
      },
      history: { complete: 1, partial: 0, unavailable: 0 },
    },
  };
  const value = project({ source }, full, now)!;
  expect(value.evidenceState).toBe("observed");
  expect(value.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "source-operational",
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "possible-stagnation",
        certainty: "possible",
        count: 1,
        thresholdMinutes: 120,
      }),
    ]),
  );
  expect(value.limitations).toContain("no-disk-or-causal-proof");
  const stale = project({ source }, full, now + 120001)!;
  expect(stale.evidenceState).toBe("partial");
  expect(stale.findings.map((x) => x.code)).toEqual([
    "health-stale",
    "downloads-stale",
  ]);
});

test("two-source diagnostics apply independent OAuth restrictions before and after a single stored snapshot", async () => {
  const {
    createPrivateSourceDiagnosticsGroup,
    matchesSourceDiagnosticsGroup,
    privateSourceDiagnosticsGroupOutput,
  } = await import("./private-source-diagnostics-group.js");
  const other = "arr-85c70004-a050-48dd-a8fa-410f31be87f1";
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const items = [
      { source, evidence },
      {
        source: other,
        evidence: {
          health: { ...health, source: other },
          downloads: { ...report, source: other },
        },
      },
    ];
    const readSourceDiagnosticEvidenceGroup = vi
      .fn<
        Parameters<
          typeof createPrivateSourceDiagnosticsGroup
        >[0]["readSourceDiagnosticEvidenceGroup"]
      >()
      .mockResolvedValue({ observedAtMs: now, items } as unknown as Awaited<
        ReturnType<
          Parameters<
            typeof createPrivateSourceDiagnosticsGroup
          >[0]["readSourceDiagnosticEvidenceGroup"]
        >
      >);
    const service = createPrivateSourceDiagnosticsGroup({
      readSourceDiagnosticEvidenceGroup,
    });
    const readRestriction = vi.fn(async () => new Set([source, other]));
    const p = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      readRestriction,
    };
    const input = { sources: [source, other] as [string, string] };
    const result = await service("owner", input, p);
    expect(result?.observedSources).toBe(2);
    expect(result?.partialSources).toBe(2);
    expect(result?.sources.map((s) => s.source)).toEqual([source, other]);
    expect(readSourceDiagnosticEvidenceGroup).toHaveBeenLastCalledWith(
      "owner",
      [source, other],
    );
    expect(matchesSourceDiagnosticsGroup(result!, input)).toBe(true);
    expect(
      privateSourceDiagnosticsGroupOutput.safeParse({
        ...result,
        observedSources: 1,
      }).success,
    ).toBe(false);
    readRestriction
      .mockResolvedValueOnce(new Set([source, other]))
      .mockResolvedValueOnce(new Set([other]));
    const revoked = await service("owner", input, p);
    expect(revoked?.sources[0]).toEqual({ source, state: "unavailable" });
    expect(revoked?.observedSources).toBe(1);
    readRestriction
      .mockResolvedValueOnce(new Set([source]))
      .mockResolvedValueOnce(new Set([source]));
    readSourceDiagnosticEvidenceGroup.mockResolvedValueOnce({
      observedAtMs: now,
      items: [items[0]!],
    } as unknown as Awaited<
      ReturnType<
        Parameters<
          typeof createPrivateSourceDiagnosticsGroup
        >[0]["readSourceDiagnosticEvidenceGroup"]
      >
    >);
    expect((await service("owner", input, p))?.sources[1]).toEqual({
      source: other,
      state: "unavailable",
    });
    expect(readSourceDiagnosticEvidenceGroup).toHaveBeenLastCalledWith(
      "owner",
      [source],
    );
    const more = Array.from(
      { length: 6 },
      (_, i) => "arr-00000000-0000-0000-0000-" + String(i).padStart(12, "0"),
    );
    const group = [source, other, ...more];
    readRestriction
      .mockResolvedValueOnce(new Set([source, other]))
      .mockResolvedValueOnce(new Set([source]));
    const expanded = await service("owner", { sources: group }, p);
    expect(expanded?.sources.map((s) => s.source)).toEqual(group);
    expect(expanded?.observedSources).toBe(1);
    expect(expanded?.unavailableSources).toBe(7);
    expect(expanded?.basis).toBe("selected-sources-same-stored-snapshot");
    expect(matchesSourceDiagnosticsGroup(expanded!, { sources: group })).toBe(
      true,
    );
    expect(matchesSourceDiagnosticsGroup(result!, { sources: group })).toBe(
      false,
    );
    expect(
      privateSourceDiagnosticsGroupOutput.safeParse({
        ...expanded,
        basis: "two-selected-sources-same-stored-snapshot",
      }).success,
    ).toBe(false);
    expect(
      await service(
        "owner",
        { sources: [...group, "arr-00000000-0000-0000-0000-000000000099"] },
        p,
      ),
    ).toBeNull();
    readRestriction.mockResolvedValueOnce(new Set());
    expect(await service("owner", input, p)).toBeNull();
    expect(await service("owner", { sources: [source, source] }, p)).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

test("deep diagnostic report uses one current and seven-day snapshot and never assumes missing coverage is healthy", async () => {
  const {
    projectPrivateDiagnosticReport: reportProject,
    createPrivateDiagnosticReport,
  } = await import("./private-diagnostic-report.js");
  const period = {
    health: {
      ...health,
      days: 7,
      statistics: {
        ...health.statistics,
        fromMs: now - 7 * 86400000,
        duration: { ...health.statistics.duration, unknown: 7 * 86400000 },
      },
    },
    downloads: {
      ...report,
      days: 7,
      fromMs: now - 7 * 86400000,
      expectedSlots: 10080,
      missingSlots: 10079,
    },
  };
  const incident = {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    code: "storage-warning",
    severity: "warning",
    openedAtMs: now - 1000,
    lastSeenMs: now,
    acknowledgedAtMs: now,
    closedAtMs: null,
    resolution: null,
    status: "acknowledged",
    stale: false,
  };
  const incidents = {
    source,
    days: 7,
    observedAtMs: now,
    fromMs: now - 7 * 86400000,
    total: 1,
    truncated: false,
    incidents: [incident],
    groups: [
      { code: "storage-warning", episodes: 1, open: 1, acknowledgedOpen: 1 },
    ],
    basis: "retained-alert-episodes-current-activation",
  };
  const snapshot = { current: evidence, period, incidents };
  const query = { source, days: 7 };
  const result = reportProject(query, snapshot, now)!;
  expect(result).toMatchObject({
    source,
    days: 7,
    observedAtMs: now,
    evidenceState: "partial",
    current: { source, observedAtMs: now, evidenceState: "partial" },
    health: { coverageRatio: 0, availableRatio: null },
    downloads: { recordedSlots: 1, missingSlots: 10079, expectedSlots: 10080 },
    incidents: {
      total: 1,
      open: 1,
      acknowledgedOpen: 1,
      groups: [{ code: "storage-warning", episodes: 1 }],
    },
  });
  expect(JSON.stringify(result)).not.toMatch(/aaaaaaaa-bbbb|actorId|sizeBytes/);
  const scheduled = {
    basis: "captured-utc-slots-no-backfill",
    hour: [
      {
        period: "hour",
        slotStartMs: Math.floor(now / 3600000) * 3600000,
        capturedAtMs: now,
        healthState: "unknown",
        healthObservedAtMs: now,
        downloadState: "unknown",
        downloadObservedAtMs: null,
        openIncidents: 0,
        coverage: null,
      },
    ],
    day: [],
  };
  expect(
    reportProject(query, { ...snapshot, scheduled }, now)?.scheduled,
  ).toEqual(scheduled);
  expect(
    reportProject(
      query,
      {
        ...snapshot,
        scheduled: {
          ...scheduled,
          hour: [{ ...scheduled.hour[0], capturedAtMs: now + 1 }],
        },
      },
      now,
    ),
  ).toBeNull();
  expect(
    reportProject(
      query,
      {
        ...snapshot,
        scheduled: {
          ...scheduled,
          hour: [{ ...scheduled.hour[0], title: "private" }],
        },
      },
      now,
    ),
  ).toBeNull();

  expect(
    reportProject(
      query,
      { ...snapshot, incidents: { ...incidents, observedAtMs: now - 1 } },
      now,
    ),
  ).toBeNull();
  expect(
    reportProject(
      query,
      {
        ...snapshot,
        period: {
          ...period,
          health: {
            ...period.health,
            source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
          },
        },
      },
      now,
    ),
  ).toBeNull();
  expect(reportProject(query, snapshot, now + 10001)).toBeNull();
  expect(reportProject({ ...query, refresh: true }, snapshot, now)).toBeNull();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const readSourceDiagnosticReport = vi
      .fn<
        Parameters<
          typeof createPrivateDiagnosticReport
        >[0]["readSourceDiagnosticReport"]
      >()
      .mockResolvedValue(
        snapshot as unknown as Awaited<
          ReturnType<
            Parameters<
              typeof createPrivateDiagnosticReport
            >[0]["readSourceDiagnosticReport"]
          >
        >,
      );
    const service = createPrivateDiagnosticReport({
      readSourceDiagnosticReport,
    });
    const p = {
      signal: new AbortController().signal,
      stillSignedIn: vi.fn(async () => true),
    };
    expect(await service("owner", query, p)).toEqual(result);
    expect(readSourceDiagnosticReport).toHaveBeenLastCalledWith(
      "owner",
      source,
      7,
    );
    p.stillSignedIn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await service("owner", query, p)).toBeNull();
    p.stillSignedIn.mockResolvedValueOnce(false);
    expect(await service("owner", query, p)).toBeNull();
    expect(readSourceDiagnosticReport).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});
