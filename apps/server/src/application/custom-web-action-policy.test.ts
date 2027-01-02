import { test, expect } from "vitest";
import {
  customWebReadPermissions,
  customWebRoleAllows,
  productionNativeMonitoringRoleAllows,
  projectProductionBusinessCapabilities,
} from "./custom-web-action-policy.js";
test("custom Web action policy allows only the explicitly wired operation and permission dependencies", () => {
  expect(customWebReadPermissions({ action: "list" })).toEqual([
    "library:read",
  ]);
  expect(customWebReadPermissions({ action: "read" })).toEqual([
    "library:read",
    "health:read",
  ]);
  expect(
    customWebReadPermissions({ action: "review", review: "queue" }),
  ).toEqual(["library:read", "downloads:read"]);
  expect(
    customWebRoleAllows(["library:read", "downloads:read"], ["downloads:read"]),
  ).toBe(true);
  expect(customWebRoleAllows(["downloads:read"], ["downloads:read"])).toBe(
    false,
  );
  for (const payload of [
    { action: "activate" },
    { action: "disable" },
    { action: "targeted-search-execute" },
    { action: "review", review: "wanted", query: { targetedSearch: true } },

    { action: "unknown" },
    null,
  ])
    expect(customWebReadPermissions(payload)).toBeNull();
});

test("aggregate and stored reports have their own permissions; no mutation or unknown action inherits library authority", () => {
  for (const [action, required] of [
    ["library-growth", ["library:read", "statistics:read"]],
    ["health-history", ["library:read", "health:read"]],
    [
      "download-observations",
      ["library:read", "downloads:read", "history:read"],
    ],
    [
      "source-diagnostics",
      [
        "library:read",
        "diagnostics:read",
        "health:read",
        "downloads:read",
        "history:read",
      ],
    ],
    ["calendar-export", ["library:read", "calendar:read"]],
    ["season-calendar", ["library:read", "calendar:read"]],
    ["quality-goal-read", ["library:read", "preferences:read", "quality:read"]],
    ["library-media-versions", ["library:read", "quality:read"]],
  ])
    expect(customWebReadPermissions({ action })).toEqual(required);
  for (const review of [
    "quality",
    "wanted",
    "history",
    "download-diagnostics",
    "media-evidence",
    "media-diagnostics",
    "radarr-collections",
    "monitoring-summary",
    "radarr-page",
  ])
    expect(
      customWebReadPermissions({ action: "review", review, query: {} }),
    ).not.toBeNull();
  expect(
    customWebReadPermissions({
      action: "review",
      review: "radarr-page",
      query: { includeStatistics: true },
    }),
  ).toContain("statistics:read");
  expect(
    customWebReadPermissions({
      action: "review",
      review: "radarr-page",
      query: {},
    }),
  ).not.toContain("statistics:read");
  for (const bad of [
    [],
    {},
    null,
    { action: "release-grab-execute" },
    { action: "dashboard-layout-save" },
    { action: "notification-mark" },
  ])
    expect(customWebReadPermissions(bad)).toBeNull();
});

test("native custom proof is Web-only and requires exact session and classified permission", async () => {
  const { customNativeWebProof } =
    await import("./custom-web-action-policy.js");
  const digest = Buffer.alloc(32, 5),
    proof = {
      sessionDigest: digest,
      roleKey: "custom:family",
      roleRevision: 1,
      assignmentRevision: 2,
      permissions: ["library:read", "media:search", "media:add"] as const,
    };
  expect(
    customNativeWebProof(undefined, "web", digest, "media:add"),
  ).toBeUndefined();
  expect(customNativeWebProof(proof, "web", digest, "media:add")).toEqual({
    channel: "web",
    roleKey: proof.roleKey,
    roleRevision: 1,
    assignmentRevision: 2,
  });
  expect(customNativeWebProof(proof, "mcp", digest, "media:add")).toBeNull();
  expect(
    customNativeWebProof(proof, "web", digest, "downloads:write"),
  ).toBeNull();
  expect(
    customNativeWebProof(proof, "web", Buffer.alloc(32, 1), "media:add"),
  ).toBeNull();
  expect(
    customNativeWebProof(
      {
        channel: "mcp",
        grantDigest: "a".repeat(64),
        roleKey: proof.roleKey,
        roleRevision: 1,
        assignmentRevision: 2,
        permissions: proof.permissions,
        scopes: ["library:read"],
      },
      "web",
      digest,
      "media:add",
    ),
  ).toBeNull();
});

test("personal data is classified independently of native writes and the command proof cannot be sourced from MCP", async () => {
  const {
    customCommandWebProof,
    customPreferenceReadArgs,
    customPreferenceWriteArgs,
    customWebOptionalReadPermissions,
  } = await import("./custom-web-action-policy.js");
  for (const a of [
    "watch-read",
    "watch-series",
    "lists-read",
    "lists-presence",
    "taste-read",
    "taste-candidates",
    "preference-read",
  ])
    expect(customWebReadPermissions({ action: a })).toEqual([
      "library:read",
      "preferences:read",
    ]);
  for (const a of ["watch-save", "lists-save", "taste-save", "preference-save"])
    expect(customWebReadPermissions({ action: a })).toEqual([
      "library:read",
      "preferences:read",
      "preferences:write",
    ]);
  expect(customWebReadPermissions({ action: "watch-calendar" })).toEqual([
    "library:read",
    "calendar:read",
    "preferences:read",
  ]);
  expect(
    customWebOptionalReadPermissions({ action: "review", review: "wanted" }, [
      "library:read",
    ]).length,
  ).toBe(0);
  expect(
    customWebOptionalReadPermissions({ action: "review", review: "wanted" }, [
      "preferences:read",
    ]),
  ).toEqual(["preferences:read"]);
  expect(
    customWebOptionalReadPermissions({ action: "watch-read" }, [
      "library:read",
      "preferences:read",
    ]),
  ).toEqual([]);
  expect(
    customWebOptionalReadPermissions({ action: "watch-read" }, [
      "library:read",
      "preferences:read",
      "preferences:write",
    ]),
  ).toEqual(["preferences:write"]);
  expect(
    customWebOptionalReadPermissions({ action: "watch-read" }, [
      "preferences:read",
      "preferences:write",
    ]),
  ).toEqual([]);
  expect(
    customWebOptionalReadPermissions({ action: "taste-read" }, [
      "library:read",
      "preferences:read",
    ]),
  ).toEqual([]);
  expect(
    customWebOptionalReadPermissions({ action: "taste-read" }, [
      "library:read",
      "preferences:read",
      "preferences:write",
    ]),
  ).toEqual(["preferences:write"]);
  const digest = Buffer.alloc(32, 5),
    proof = {
      sessionDigest: digest,
      roleKey: "custom:family",
      roleRevision: 1,
      assignmentRevision: 2,
      permissions: [
        "library:read",
        "preferences:read",
        "releases:search",
        "downloads:write",
      ] as const,
    };
  expect(customCommandWebProof(proof, "mcp", "targeted-search")).toBeNull();
  expect(customCommandWebProof(proof, "web", "release-grab")).toBeNull();
  expect(customCommandWebProof(proof, "web", "targeted-search")).toMatchObject({
    channel: "web",
    operation: "targeted-search",
    roleKey: proof.roleKey,
    sessionDigest: digest,
  });
  expect(customPreferenceReadArgs(undefined)).toEqual([]);
  expect(customPreferenceReadArgs(proof)).toEqual([
    undefined,
    undefined,
    proof,
  ]);
  expect(customPreferenceWriteArgs(undefined, proof)).toEqual([
    undefined,
    proof,
  ]);
});

test("production business capability hints expose no administrator or native mutation rights to custom users", async () => {
  const { projectProductionBusinessCapabilities } =
    await import("./custom-web-action-policy.js");
  const role = {
    kind: "custom" as const,
    roleKey: "custom:reader",
    roleRevision: 1,
    assignmentRevision: 3,
    permissions: ["library:read"] as const,
  };
  expect(projectProductionBusinessCapabilities(role, true)).toEqual({
    administrator: false,
    configured: true,
    sources: true,
    catalogue: false,
    metadataSearch: false,
    releaseSearch: false,
    nativeMovieMonitoring: false,
    nativeEpisodeMonitoring: false,
    nativeGroupMonitoring: false,
    wantedReview: false,
    wantedPreferences: false,
    wantedPreferencesWrite: false,
    nativeTargetedSearch: false,
    nativeReleaseGrab: false,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
    statistics: false,
    queue: false,
    history: false,
    journal: false,
    notificationsHealth: false,
    notificationsDownload: false,
    notificationsCalendar: false,
    diagnostics: false,
    incidents: false,
    calendar: false,
    watch: false,
    taste: false,
    lists: false,
    goals: false,
    goalsWrite: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      { ...role, permissions: ["library:read", "quality:read"] },
      true,
    ),
  ).toEqual({
    administrator: false,
    configured: true,
    sources: true,
    catalogue: true,
    metadataSearch: false,
    releaseSearch: false,
    nativeMovieMonitoring: false,
    nativeEpisodeMonitoring: false,
    nativeGroupMonitoring: false,
    wantedReview: true,
    wantedPreferences: false,
    wantedPreferencesWrite: false,
    nativeTargetedSearch: false,
    nativeReleaseGrab: false,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
    statistics: false,
    queue: false,
    history: false,
    journal: false,
    notificationsHealth: false,
    notificationsDownload: false,
    notificationsCalendar: false,
    diagnostics: false,
    incidents: false,
    calendar: false,
    watch: false,
    taste: false,
    lists: false,
    goals: false,
    goalsWrite: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      { kind: "builtin", roleKey: "administrator" },
      false,
    ),
  ).toEqual({
    administrator: true,
    configured: false,
    sources: false,
    catalogue: false,
    metadataSearch: false,
    releaseSearch: false,
    nativeMovieMonitoring: false,
    nativeEpisodeMonitoring: false,
    nativeGroupMonitoring: false,
    wantedReview: false,
    wantedPreferences: false,
    wantedPreferencesWrite: false,
    nativeTargetedSearch: false,
    nativeReleaseGrab: false,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
    statistics: false,
    queue: false,
    history: false,
    journal: false,
    notificationsHealth: false,
    notificationsDownload: false,
    notificationsCalendar: false,
    diagnostics: false,
    incidents: false,
    calendar: false,
    watch: false,
    taste: false,
    lists: false,
    goals: false,
    goalsWrite: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      { kind: "builtin", roleKey: "observer" },
      true,
    ).administrator,
  ).toBe(false);
});

test("queue and grouped calendar are independently classified for business readers", () => {
  expect(
    customWebReadPermissions({ action: "review", review: "queue" }),
  ).toEqual(["library:read", "downloads:read"]);
  expect(customWebReadPermissions({ action: "grouped-calendar" })).toEqual([
    "library:read",
    "calendar:read",
  ]);
});

test("owner lists and single film goal write hints require their exact permissions", async () => {
  const {
    projectProductionBusinessCapabilities,
    customWebOptionalReadPermissions,
  } = await import("./custom-web-action-policy.js");
  const role = {
    kind: "custom" as const,
    roleKey: "custom:reader",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "preferences:read", "quality:read"] as const,
  };
  expect(projectProductionBusinessCapabilities(role, true)).toMatchObject({
    lists: true,
    goals: true,
    goalsWrite: false,
  });
  const permissions = [...role.permissions, "preferences:write" as const];
  expect(
    projectProductionBusinessCapabilities({ ...role, permissions }, true),
  ).toMatchObject({ lists: true, goals: true, goalsWrite: true });
  expect(
    projectProductionBusinessCapabilities(
      { kind: "builtin", roleKey: "observer" },
      true,
    ),
  ).toMatchObject({ goals: true, goalsWrite: false });
  for (const action of [
    "lists-read",
    "quality-goal-list",
    "quality-goal-read",
  ]) {
    expect(
      customWebOptionalReadPermissions({ action }, role.permissions),
    ).toEqual([]);
    expect(customWebOptionalReadPermissions({ action }, permissions)).toEqual([
      "preferences:write",
    ]);
  }
});

test("observation panels have independent history and full diagnostic permission gates", async () => {
  const { projectProductionBusinessCapabilities } =
    await import("./custom-web-action-policy.js");
  const role = {
    kind: "custom" as const,
    roleKey: "custom:observations",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "history:read"] as const,
  };
  expect(projectProductionBusinessCapabilities(role, true)).toMatchObject({
    history: true,
    diagnostics: false,
    incidents: false,
    queue: false,
  });
  const permissions = [
    "library:read",
    "history:read",
    "downloads:read",
    "health:read",
    "diagnostics:read",
  ] as const;
  expect(
    projectProductionBusinessCapabilities({ ...role, permissions }, true),
  ).toMatchObject({
    history: true,
    diagnostics: true,
    incidents: true,
    queue: true,
  });
  expect(customWebReadPermissions({ action: "source-diagnostics" })).toEqual([
    "library:read",
    "diagnostics:read",
    "health:read",
    "downloads:read",
    "history:read",
  ]);
  expect(customWebReadPermissions({ action: "source-incidents" })).toEqual(
    customWebReadPermissions({ action: "source-diagnostics" }),
  );
  expect(
    customWebReadPermissions({ action: "review", review: "history" }),
  ).toEqual(["library:read", "history:read"]);
  expect(
    customWebReadPermissions({ action: "acknowledge-incident" }),
  ).toBeNull();
});

test("owner receipt and notification reads require their independent dependencies, never inherit write authority", async () => {
  const { projectProductionBusinessCapabilities } =
    await import("./custom-web-action-policy.js");
  expect(customWebReadPermissions({ action: "journal" })).toEqual([
    "library:read",
    "history:read",
    "supervision:read",
  ]);
  expect(
    customWebReadPermissions({
      action: "source-notification-inbox",
      category: "health",
    }),
  ).toEqual(["library:read", "health:read"]);
  expect(
    customWebReadPermissions({
      action: "source-notification-inbox",
      category: "download",
    }),
  ).toEqual(["library:read", "downloads:read", "history:read"]);
  expect(
    customWebReadPermissions({
      action: "source-notification-inbox",
      category: "calendar",
    }),
  ).toEqual(["library:read", "calendar:read"]);
  for (const category of ["system", "version", null, undefined])
    expect(
      customWebReadPermissions({
        action: "source-notification-inbox",
        category,
      }),
    ).toBeNull();
  for (const action of [
    "command-reconcile",
    "notification-mark",
    "notification-preference",
    "notification-delivery-test",
  ])
    expect(customWebReadPermissions({ action })).toBeNull();
  const role = {
    kind: "custom" as const,
    roleKey: "custom:reader",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "history:read", "health:read"] as const,
  };
  expect(projectProductionBusinessCapabilities(role, true)).toMatchObject({
    journal: false,
    notificationsHealth: true,
    notificationsDownload: false,
    notificationsCalendar: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      { ...role, permissions: [...role.permissions, "supervision:read"] },
      true,
    ),
  ).toMatchObject({ journal: true });
});

test("metadata lookup and consultative preparation require the exact verified live role and never confer write authority", async () => {
  const {
    productionMetadataRoleAllows,
    projectProductionBusinessCapabilities,
  } = await import("./custom-web-action-policy.js");
  const digest = Buffer.alloc(32, 7),
    identity = {
      kind: "custom" as const,
      roleKey: "custom:metadata",
      roleRevision: 2,
      assignmentRevision: 3,
      permissions: ["library:read", "media:search"] as const,
    };
  const proof = {
    sessionDigest: digest,
    roleKey: identity.roleKey,
    roleRevision: 2,
    assignmentRevision: 3,
    permissions: identity.permissions,
  };
  expect(productionMetadataRoleAllows(identity, proof, digest)).toBe(true);
  for (const role of ["administrator", "user", "observer"] as const) {
    expect(
      productionMetadataRoleAllows(
        { kind: "builtin", roleKey: role },
        undefined,
        digest,
      ),
    ).toBe(role !== "observer");
    expect(
      projectProductionBusinessCapabilities(
        { kind: "builtin", roleKey: role },
        true,
      ).metadataSearch,
    ).toBe(role !== "observer");
  }
  expect(productionMetadataRoleAllows(null, proof, digest)).toBe(false);
  expect(productionMetadataRoleAllows(identity, undefined, digest)).toBe(false);
  expect(
    productionMetadataRoleAllows(
      { ...identity, roleRevision: 3 },
      proof,
      digest,
    ),
  ).toBe(false);
  expect(
    productionMetadataRoleAllows(
      { ...identity, assignmentRevision: 4 },
      proof,
      digest,
    ),
  ).toBe(false);
  expect(
    productionMetadataRoleAllows(identity, proof, Buffer.alloc(32, 8)),
  ).toBe(false);
  expect(
    productionMetadataRoleAllows(
      { ...identity, permissions: ["library:read"] },
      proof,
      digest,
    ),
  ).toBe(false);
  expect(projectProductionBusinessCapabilities(identity, true)).toMatchObject({
    metadataSearch: true,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
    catalogue: false,
    administrator: false,
  });
  for (const review of [
    "radarr-lookup",
    "sonarr-lookup",
    "radarr-prepare-addition",
    "sonarr-prepare-addition",
  ])
    expect(customWebReadPermissions({ action: "review", review })).toEqual([
      "library:read",
      "media:search",
    ]);
  for (const action of [
    "movie-addition-confirm",
    "series-addition-confirm",
    "movie-addition-batch-confirm",
    "series-addition-batch-confirm",
  ])
    expect(customWebReadPermissions({ action })).toBeNull();
});

test("production addition authorization is separate from ordinary source reads and management", async () => {
  const {
    productionNativeAdditionPermissions,
    productionNativeAdditionRoleAllows,
    projectProductionBusinessCapabilities,
  } = await import("./custom-web-action-policy.js");
  const role = {
    kind: "custom" as const,
    roleKey: "custom:film",
    roleRevision: 2,
    assignmentRevision: 1,
    permissions: ["library:read", "media:search", "media:add"] as const,
  };
  const film = { action: "movie-addition-confirm" },
    series = { action: "series-addition-confirm" },
    grant = { action: "movie-addition-access-confirm" };
  expect(customWebReadPermissions(film)).toBeNull();
  expect(productionNativeAdditionPermissions(film)).toEqual([
    "library:read",
    "media:search",
    "media:add",
  ]);
  expect(productionNativeAdditionPermissions(series)).toEqual([
    "library:read",
    "media:search",
    "series:add",
  ]);
  expect(productionNativeAdditionPermissions(grant)).toBeNull();
  expect(productionNativeAdditionRoleAllows(role, film)).toBe(true);
  expect(productionNativeAdditionRoleAllows(role, series)).toBe(false);
  expect(productionNativeAdditionRoleAllows(role, grant)).toBe(false);
  expect(
    productionNativeAdditionRoleAllows(
      { ...role, permissions: ["library:read", "media:search"] },
      film,
    ),
  ).toBe(false);
  for (const roleKey of ["administrator", "user", "observer"] as const)
    expect(
      productionNativeAdditionRoleAllows({ kind: "builtin", roleKey }, film),
    ).toBe(roleKey === "administrator");
  expect(projectProductionBusinessCapabilities(role, true)).toMatchObject({
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
  });
  expect(projectProductionBusinessCapabilities(role, true, true)).toMatchObject(
    { nativeMovieAddition: true, nativeSeriesAddition: false },
  );
  expect(
    projectProductionBusinessCapabilities(role, false, true),
  ).toMatchObject({ nativeMovieAddition: false, nativeSeriesAddition: false });
});

test("consultative release permission is distinct from metadata and native commands", async () => {
  const { productionReleaseRoleAllows, projectProductionBusinessCapabilities } =
    await import("./custom-web-action-policy.js");
  const digest = Buffer.alloc(32, 7);
  const permissions = [
    "library:read",
    "quality:read",
    "releases:search",
  ] as const;
  const role = {
    kind: "custom" as const,
    roleKey: "custom:reviewer",
    roleRevision: 1,
    assignmentRevision: 2,
    permissions,
  };
  const proof = {
    sessionDigest: digest,
    roleKey: role.roleKey,
    roleRevision: 1,
    assignmentRevision: 2,
    permissions,
  };
  expect(
    customWebReadPermissions({ action: "review", review: "releases" }),
  ).toEqual(["library:read", "releases:search"]);
  expect(productionReleaseRoleAllows(role, proof, digest)).toBe(true);
  expect(
    productionReleaseRoleAllows(
      { ...role, assignmentRevision: 3 },
      proof,
      digest,
    ),
  ).toBe(false);
  expect(
    productionReleaseRoleAllows(
      { ...role, permissions: ["library:read", "media:search"] },
      proof,
      digest,
    ),
  ).toBe(false);
  expect(productionReleaseRoleAllows(role, undefined, digest)).toBe(false);
  expect(
    productionReleaseRoleAllows(
      { kind: "builtin", roleKey: "observer" },
      undefined,
      digest,
    ),
  ).toBe(false);
  expect(projectProductionBusinessCapabilities(role, true)).toMatchObject({
    releaseSearch: true,
    metadataSearch: false,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
  });
});

test("native monitoring permission is independent from addition and releases", async () => {
  const {
    productionNativeMonitoringRoleAllows,
    productionNativeMonitoringPermissions,
    projectProductionBusinessCapabilities,
  } = await import("./custom-web-action-policy.js");
  const role = {
    kind: "custom" as const,
    roleKey: "custom:monitor",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "movie:monitor"] as const,
  };
  expect(
    productionNativeMonitoringPermissions({
      action: "episode-monitoring-prepare",
    }),
  ).toEqual(["library:read", "series:monitor"]);
  expect(
    productionNativeMonitoringRoleAllows(role, {
      action: "movie-monitoring-prepare",
    }),
  ).toBe(true);
  expect(
    productionNativeMonitoringRoleAllows(role, {
      action: "episode-monitoring-prepare",
    }),
  ).toBe(false);
  expect(
    productionNativeMonitoringRoleAllows(role, {
      action: "movie-monitoring-access-confirm",
    }),
  ).toBe(false);
  expect(
    productionNativeMonitoringRoleAllows(
      { kind: "builtin", roleKey: "observer" },
      { action: "movie-monitoring-inspect" },
    ),
  ).toBe(false);
  expect(
    projectProductionBusinessCapabilities(role, true, true, false),
  ).toMatchObject({
    nativeMovieMonitoring: false,
    nativeEpisodeMonitoring: false,
    nativeGroupMonitoring: false,
  });
  expect(
    projectProductionBusinessCapabilities(role, true, false, true),
  ).toMatchObject({
    nativeMovieMonitoring: true,
    nativeEpisodeMonitoring: false,
    nativeGroupMonitoring: false,
    nativeMovieAddition: false,
    nativeSeriesAddition: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      role,
      true,
      false,
      true,
      false,
      false,
      true,
    ),
  ).toMatchObject({
    nativeGroupMonitoring: true,
    nativeMovieMonitoring: true,
    nativeEpisodeMonitoring: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      role,
      true,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toMatchObject({ nativeGroupMonitoring: false });
  expect(
    productionNativeMonitoringRoleAllows(role, {
      action: "movie-monitoring-batch-confirm",
    }),
  ).toBe(true);
  expect(
    productionNativeMonitoringRoleAllows(
      { ...role, permissions: ["library:read"] },
      { action: "movie-monitoring-batch-confirm" },
    ),
  ).toBe(false);
});

test("production targeted singleton search requires all role permissions and independent opt-in, never administrative grants", async () => {
  const {
    productionTargetedSearchPermissions,
    productionTargetedSearchRoleAllows,
    projectProductionBusinessCapabilities,
  } = await import("./custom-web-action-policy.js");
  const action = { action: "targeted-search-execute" };
  const permissions = productionTargetedSearchPermissions(action)!;
  const role = {
    kind: "custom" as const,
    roleKey: "custom:search",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions,
  };
  expect(permissions).toEqual([
    "library:read",
    "quality:read",
    "preferences:read",
    "releases:search",
    "downloads:write",
  ]);
  expect(productionTargetedSearchRoleAllows(role, action)).toBe(true);
  for (const missing of permissions)
    expect(
      productionTargetedSearchRoleAllows(
        { ...role, permissions: permissions.filter((p) => p !== missing) },
        action,
      ),
    ).toBe(false);
  expect(
    productionTargetedSearchRoleAllows(role, {
      action: "targeted-access-confirm",
    }),
  ).toBe(false);
  expect(
    productionTargetedSearchRoleAllows(
      { kind: "builtin", roleKey: "observer" },
      action,
    ),
  ).toBe(false);
  expect(
    projectProductionBusinessCapabilities(role, true, true, true, false),
  ).toMatchObject({ wantedReview: true, nativeTargetedSearch: false });
  expect(
    projectProductionBusinessCapabilities(role, true, false, false, true),
  ).toMatchObject({
    wantedReview: true,
    nativeTargetedSearch: true,
    nativeMovieMonitoring: false,
    nativeMovieAddition: false,
  });
});

test("wanted preference read and local write are distinct and never confer native search rights", async () => {
  const {
    projectProductionBusinessCapabilities,
    customWebOptionalReadPermissions,
  } = await import("./custom-web-action-policy.js");
  const readRole = {
    kind: "custom" as const,
    roleKey: "custom:prefs",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "preferences:read"] as const,
  };
  const writeRole = {
    ...readRole,
    permissions: [...readRole.permissions, "preferences:write"] as const,
  };
  expect(
    projectProductionBusinessCapabilities(readRole, true, false, false, true),
  ).toMatchObject({
    wantedPreferences: true,
    wantedPreferencesWrite: false,
    nativeTargetedSearch: false,
    nativeReleaseGrab: false,
  });
  expect(
    projectProductionBusinessCapabilities(writeRole, true, false, false, true),
  ).toMatchObject({
    wantedPreferences: true,
    wantedPreferencesWrite: true,
    nativeTargetedSearch: false,
    nativeReleaseGrab: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      { kind: "builtin", roleKey: "observer" },
      true,
    ),
  ).toMatchObject({ wantedPreferences: true, wantedPreferencesWrite: false });
  expect(
    customWebOptionalReadPermissions(
      { action: "preference-read" },
      readRole.permissions,
    ),
  ).toEqual([]);
  expect(
    customWebOptionalReadPermissions(
      { action: "preference-read" },
      writeRole.permissions,
    ),
  ).toEqual(["preferences:write"]);
});

test("release grab requires independent role permission, ordinary release read grants cannot select or execute", async () => {
  const {
    projectProductionBusinessCapabilities,
    productionReleaseGrabPermissions,
    productionReleaseGrabRoleAllows,
  } = await import("./custom-web-action-policy.js");
  const execute = { action: "release-grab-execute" };
  const readRole = {
    kind: "custom" as const,
    roleKey: "custom:reader",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "releases:search"] as const,
  };
  const writer = {
    ...readRole,
    permissions: [...readRole.permissions, "release:grab"] as const,
  };
  expect(productionReleaseGrabPermissions(execute)).toEqual([
    "library:read",
    "releases:search",
    "release:grab",
  ]);
  expect(productionReleaseGrabRoleAllows(readRole, execute)).toBe(false);
  expect(productionReleaseGrabRoleAllows(writer, execute)).toBe(true);
  expect(
    productionReleaseGrabRoleAllows(writer, {
      action: "release-grab-access-prepare",
    }),
  ).toBe(false);
  expect(
    productionReleaseGrabRoleAllows(
      { kind: "builtin", roleKey: "user" },
      execute,
    ),
  ).toBe(false);
  expect(
    projectProductionBusinessCapabilities(
      writer,
      true,
      false,
      false,
      false,
      true,
    ),
  ).toMatchObject({
    releaseSearch: true,
    nativeReleaseGrab: true,
    nativeTargetedSearch: false,
  });
  expect(
    projectProductionBusinessCapabilities(
      writer,
      true,
      true,
      true,
      true,
      false,
    ),
  ).toMatchObject({ releaseSearch: true, nativeReleaseGrab: false });
});

test("native series and season policy remains built-in administrator only until custom authority is qualified", () => {
  const admin = { kind: "builtin", roleKey: "administrator" } as const;
  const custom = {
    kind: "custom",
    roleKey: "custom:fixture",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "series:monitor"],
  } as const;
  for (const action of [
    "series-policy-access-confirm",
    "series-policy-prepare",
    "season-policy-confirm",
    "season-policy-undo-prepare",
  ]) {
    expect(productionNativeMonitoringRoleAllows(admin, { action })).toBe(true);
    expect(productionNativeMonitoringRoleAllows(custom, { action })).toBe(
      false,
    );
    expect(
      productionNativeMonitoringRoleAllows(
        { kind: "builtin", roleKey: "observer" },
        { action },
      ),
    ).toBe(false);
  }
  expect(
    projectProductionBusinessCapabilities(
      admin,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
    ),
  ).toHaveProperty("nativePolicyMonitoring", true);
  expect(
    projectProductionBusinessCapabilities(
      admin,
      true,
      false,
      true,
      false,
      false,
      false,
      false,
    ),
  ).not.toHaveProperty("nativePolicyMonitoring");
  expect(
    projectProductionBusinessCapabilities(
      custom,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
    ),
  ).not.toHaveProperty("nativePolicyMonitoring");
});

test("named schedule hints require separate type and scheduler options and built-in operator-qualified identity", () => {
  const admin = { kind: "builtin", roleKey: "administrator" } as const;
  const user = { kind: "builtin", roleKey: "user" } as const;
  const observer = { kind: "builtin", roleKey: "observer" } as const;
  const custom = {
    kind: "custom",
    roleKey: "custom:quality",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "preferences:write"],
  } as const;
  const caps = (
    identity: Parameters<typeof projectProductionBusinessCapabilities>[0],
    configured = true,
    scheduler = true,
    series = true,
    films = false,
    named = true,
  ) =>
    projectProductionBusinessCapabilities(
      identity,
      configured,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      scheduler,
      false,
      false,
      series,
      films,
      named,
    );
  for (const identity of [admin, user]) {
    expect(caps(identity)).toHaveProperty("qualityGoalNamedScheduler", true);
    expect(caps(identity, true, true, false, true)).toHaveProperty(
      "qualityGoalNamedScheduler",
      true,
    );
    expect(caps(identity)).not.toHaveProperty("qualityGoalGroupScheduler");
    expect(caps(identity, true, true, false, false)).not.toHaveProperty(
      "qualityGoalNamedScheduler",
    );
    expect(caps(identity, true, false)).not.toHaveProperty(
      "qualityGoalNamedScheduler",
    );
    expect(caps(identity, false)).not.toHaveProperty(
      "qualityGoalNamedScheduler",
    );
    expect(caps(identity, true, true, true, false, false)).not.toHaveProperty(
      "qualityGoalNamedScheduler",
    );
  }
  expect(caps(observer)).not.toHaveProperty("qualityGoalNamedScheduler");
  expect(caps(custom)).not.toHaveProperty("qualityGoalNamedScheduler");
});

test("aggregate series goal hints never appear for observers, custom roles or without singleton option", () => {
  const admin = { kind: "builtin", roleKey: "administrator" } as const;
  const user = { kind: "builtin", roleKey: "user" } as const;
  const observer = { kind: "builtin", roleKey: "observer" } as const;
  const custom = {
    kind: "custom",
    roleKey: "custom:quality",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "preferences:write"],
  } as const;
  const caps = (
    role: Parameters<typeof projectProductionBusinessCapabilities>[0],
    configured = true,
    series = true,
    aggregate = true,
  ) =>
    projectProductionBusinessCapabilities(
      role,
      configured,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      series,
      false,
      false,
      aggregate,
    );
  for (const role of [admin, user]) {
    expect(caps(role)).toHaveProperty("qualityGoalSeriesAggregates", true);
    expect(caps(role, true, false)).not.toHaveProperty(
      "qualityGoalSeriesAggregates",
    );
    expect(caps(role, true, true, false)).not.toHaveProperty(
      "qualityGoalSeriesAggregates",
    );
    expect(caps(role, false)).not.toHaveProperty("qualityGoalSeriesAggregates");
    expect(caps(role)).not.toHaveProperty("qualityGoalNamedScheduler");
  }
  expect(caps(observer)).not.toHaveProperty("qualityGoalSeriesAggregates");
  expect(caps(custom)).not.toHaveProperty("qualityGoalSeriesAggregates");
});

test("aggregate schedule presentation is independently gated, and never grants observers or custom roles", () => {
  const admin = { kind: "builtin", roleKey: "administrator" } as const;
  const user = { kind: "builtin", roleKey: "user" } as const;
  const observer = { kind: "builtin", roleKey: "observer" } as const;
  const custom = {
    kind: "custom",
    roleKey: "custom:quality",
    roleRevision: 1,
    assignmentRevision: 1,
    permissions: ["library:read", "quality:read", "preferences:write"],
  } as const;
  const caps = (
    role: Parameters<typeof projectProductionBusinessCapabilities>[0],
    manual = true,
    named = true,
    aggregateScheduler = true,
  ) =>
    projectProductionBusinessCapabilities(
      role,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      true,
      false,
      named,
      manual,
      aggregateScheduler,
    );
  for (const role of [admin, user]) {
    expect(caps(role)).toHaveProperty(
      "qualityGoalSeriesAggregateScheduler",
      true,
    );
    expect(caps(role, false)).not.toHaveProperty(
      "qualityGoalSeriesAggregateScheduler",
    );
    expect(caps(role, true, false)).not.toHaveProperty(
      "qualityGoalSeriesAggregateScheduler",
    );
    expect(caps(role, true, true, false)).not.toHaveProperty(
      "qualityGoalSeriesAggregateScheduler",
    );
  }
  expect(caps(observer)).not.toHaveProperty(
    "qualityGoalSeriesAggregateScheduler",
  );
  expect(caps(custom)).not.toHaveProperty(
    "qualityGoalSeriesAggregateScheduler",
  );
});
