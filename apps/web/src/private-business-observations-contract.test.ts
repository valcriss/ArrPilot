import { expect, test } from "vitest";
import {
  parseBusinessHistory,
  parseBusinessDiagnostics,
  parseBusinessIncidents,
  historyEvents,
} from "./private-business-observations-contract";
const id = "arr-11111111-1111-4111-8111-111111111111",
  source = { id, name: "Fixture", kind: "radarr" as const },
  other = "arr-22222222-2222-4222-8222-222222222222",
  date = "2027-01-01T12:00:00.000Z",
  now = Date.parse(date);
const row = {
  eventId: 1,
  event: "import-recorded",
  occurredAt: date,
  media: { kind: "movie", movieId: 7, title: "Fixture film" },
  reportedResolution: 1080,
};
const history = {
  state: "observed",
  kind: "radarr",
  page: 1,
  totalRecords: 1,
  nextPage: null,
  beyondPageLimit: false,
  observedAt: date,
  fileEvidence: "not-checked",
  receiptCorrelation: "not-established",
  rows: [row],
  pageSummary: {
    scope: "current-page-events",
    entries: 1,
    events: Object.fromEntries(
      historyEvents.map((e) => [e, e === "import-recorded" ? 1 : 0]),
    ),
    datedEntries: 1,
    earliestOccurredAt: date,
    latestOccurredAt: date,
  },
};
test("history page has exact filter, kind, bounded paging and only declared evidence", () => {
  expect(parseBusinessHistory(history, source, 1, null)).toMatchObject({
    total: 1,
    rows: [{ eventId: 1, title: "Fixture film" }],
    counts: { "import-recorded": 1 },
  });
  expect(
    parseBusinessHistory(
      { ...history, appliedFilters: { event: "import-recorded" } },
      source,
      1,
      "import-recorded",
    ),
  ).not.toBeNull();
  for (const raw of [
    { ...history, kind: "sonarr" },
    { ...history, nextPage: 2 },
    { ...history, rows: [{ ...row, sourceTitle: "/private/path" }] },
    { ...history, rows: [{ ...row, media: { ...row.media, movieId: null } }] },
    { ...history, pageSummary: { ...history.pageSummary, entries: 2 } },
    { ...history, relatedHistory: {} },
  ])
    expect(parseBusinessHistory(raw, source, 1, null)).toBeNull();
  expect(
    parseBusinessHistory(history, source, 1, "failure-recorded"),
  ).toBeNull();
});
const finding = {
  code: "health-missing",
  severity: "warning",
  certainty: "unknown",
  evidence: "health",
  observedAtMs: null,
  recommendation: "wait-for-observation",
};
const diag = {
  state: "source-diagnostics",
  result: {
    source: id,
    observedAtMs: now,
    evidenceState: "partial",
    findings: [finding],
    basis: "stored-observations-only",
    limitations: [
      "no-direct-indexer-or-client-query",
      "no-disk-or-causal-proof",
      "no-search-download-or-write",
    ],
  },
};
test("diagnostics stays exact source and preserves uncertainty, never causal proof", () => {
  expect(parseBusinessDiagnostics(diag, id)).toMatchObject({
    partial: true,
    findings: [finding],
  });
  for (const result of [
    { ...diag.result, source: other },
    { ...diag.result, limitations: [] },
    { ...diag.result, findings: [{ ...finding, certainty: "certain" }] },
    { ...diag.result, findings: [{ ...finding, observedAtMs: now + 1 }] },
    { ...diag.result, findings: [{ ...finding, command: "restart" }] },
  ])
    expect(parseBusinessDiagnostics({ ...diag, result }, id)).toBeNull();
});
const incident = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "source-incident",
  severity: "critical",
  openedAtMs: now - 6000,
  lastSeenMs: now - 1000,
  acknowledgedAtMs: null,
  closedAtMs: null,
  resolution: null,
  status: "open",
  stale: false,
};
const incidents = {
  state: "source-incidents",
  result: {
    source: id,
    days: 1,
    observedAtMs: now,
    fromMs: now - 86400000,
    total: 1,
    truncated: false,
    incidents: [incident],
    groups: [
      { code: "source-incident", episodes: 1, open: 1, acknowledgedOpen: 0 },
    ],
    basis: "retained-alert-episodes-current-activation",
  },
};
test("incident status, source, totals and stale state are checked", () => {
  expect(parseBusinessIncidents(incidents, id, 1)).toMatchObject({
    open: 1,
    acknowledged: 0,
    incidents: [{ status: "open" }],
  });
  for (const result of [
    { ...incidents.result, source: other },
    { ...incidents.result, truncated: true },
    { ...incidents.result, incidents: [{ ...incident, status: "resolved" }] },
    { ...incidents.result, incidents: [{ ...incident, stale: true }] },
    {
      ...incidents.result,
      groups: [{ ...incidents.result.groups[0], open: 0 }],
    },
  ])
    expect(parseBusinessIncidents({ ...incidents, result }, id, 1)).toBeNull();
});

test("Sonarr history preserves separate series and episode identity and the final-page bound", () => {
  const sonarr = { ...source, kind: "sonarr" as const };
  const episode = {
    eventId: 2,
    event: "grab-recorded",
    occurredAt: null,
    media: {
      kind: "episode",
      seriesId: 10,
      episodeId: 11,
      seriesTitle: "Fixture series",
      episodeTitle: "Fixture episode",
    },
    reportedResolution: null,
  };
  const { pageSummary: _, ...base } = history;
  void _;
  expect(
    parseBusinessHistory(
      { ...base, kind: "sonarr", rows: [episode] },
      sonarr,
      1,
      null,
    ),
  ).toMatchObject({
    rows: [
      {
        title: "Fixture series",
        episode: "Fixture episode",
        nativeId: 11,
        occurredAt: null,
      },
    ],
  });
  expect(
    parseBusinessHistory(
      { ...base, kind: "sonarr", rows: [row] },
      sonarr,
      1,
      null,
    ),
  ).toBeNull();
  const last = Array.from({ length: 25 }, (_, i) => ({
    ...row,
    eventId: i + 1,
  }));
  expect(
    parseBusinessHistory(
      {
        ...base,
        page: 100,
        totalRecords: 2501,
        nextPage: null,
        beyondPageLimit: true,
        rows: last,
      },
      source,
      100,
      null,
    ),
  ).toMatchObject({ page: 100, beyondPageLimit: true, nextPage: null });
  expect(
    parseBusinessHistory(
      {
        ...base,
        page: 100,
        totalRecords: 2501,
        nextPage: 101,
        beyondPageLimit: true,
        rows: last,
      },
      source,
      100,
      null,
    ),
  ).toBeNull();
});
test("acknowledgment is not resolution and a disappeared transfer condition does not prove success", () => {
  const ack = {
    ...incident,
    acknowledgedAtMs: now - 500,
    status: "acknowledged",
  };
  expect(
    parseBusinessIncidents(
      {
        ...incidents,
        result: {
          ...incidents.result,
          incidents: [ack],
          groups: [
            {
              code: "source-incident",
              episodes: 1,
              open: 1,
              acknowledgedOpen: 1,
            },
          ],
        },
      },
      id,
      1,
    ),
  ).toMatchObject({
    open: 1,
    acknowledged: 1,
    incidents: [{ status: "acknowledged", closedAtMs: null }],
  });
  const ended = {
    ...incident,
    code: "download-queue-blocked",
    severity: "warning",
    status: "condition-ended",
    resolution: "condition-not-observed",
    closedAtMs: now,
    scope: "transfer",
    lastObservedCount: 1,
  };
  const result = {
    ...incidents.result,
    incidents: [ended],
    groups: [
      {
        code: "download-queue-blocked",
        episodes: 1,
        open: 0,
        acknowledgedOpen: 0,
      },
    ],
  };
  expect(parseBusinessIncidents({ ...incidents, result }, id, 1)).toMatchObject(
    { open: 0, incidents: [{ status: "condition-ended", transfer: true }] },
  );
  expect(
    parseBusinessIncidents(
      {
        ...incidents,
        result: { ...result, incidents: [{ ...ended, status: "resolved" }] },
      },
      id,
      1,
    ),
  ).toBeNull();
});
