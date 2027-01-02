import { expect, test } from "vitest";
import { readProductionWebRuntimeConfig } from "./production-web-runtime-config.js";

const env = {
  ARRPILOT_RUNTIME_MODE: "production",
  ARRPILOT_PUBLIC_URL: "https://arrpilot.example.com",
  ARRPILOT_BIND_IP: "127.0.0.1",
  ARRPILOT_PORT: "8080",
  ARRPILOT_TRUST_PROXY: "10.200.5.2",
  ARRPILOT_DATA_PATH: "/app/data",
  ARRPILOT_BACKUP_PATH: "/app/backups",
  ARRPILOT_ENCRYPTION_KEY: "a".repeat(64),
  ARRPILOT_SESSION_SECRET: "b".repeat(64),
  ARRPILOT_DEFAULT_LANGUAGE: "fr",
};
test("production runtime declaration separates the internal listener from host publication and never returns secrets", () => {
  const result = readProductionWebRuntimeConfig(env);
  expect(result).toEqual({
    mode: "production",
    origin: "https://arrpilot.example.com",
    listener: { host: "0.0.0.0", port: 8080 },
    hostBindDeclaration: "127.0.0.1",
    proxyAddresses: ["10.200.5.2"],
    language: "fr",
    logLevel: "info",
    metricsEnabled: false,
    liveBackupEnabled: false,
    releaseReady: false,
  });
  expect(JSON.stringify(result)).not.toContain(env.ARRPILOT_ENCRYPTION_KEY);
  expect(JSON.stringify(result)).not.toContain(env.ARRPILOT_SESSION_SECRET);
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_DEFAULT_LANGUAGE: undefined,
      ARRPILOT_TRUST_PROXY: "10.200.5.2, 10.200.6.2",
      ARRPILOT_LOG_LEVEL: "warn",
      ARRPILOT_METRICS_ENABLED: "false",
    }),
  ).toMatchObject({
    language: "en",
    proxyAddresses: ["10.200.5.2", "10.200.6.2"],
    logLevel: "warn",
  });
});
test("production declaration rejects inherited fixture flags, wildcard host publication, arbitrary port, invalid origins and proxy trust", () => {
  for (const invalid of [
    { ...env, ARRPILOT_RUNTIME_MODE: undefined },
    { ...env, ARRPILOT_PRIVATE_SERVICE_MODE: "active" },
    { ...env, ARRPILOT_ACTIVE_LOCAL_SOURCES: "1" },
    { ...env, ARRPILOT_BIND_IP: "0.0.0.0" },
    { ...env, ARRPILOT_PORT: "80" },
    { ...env, ARRPILOT_PUBLIC_URL: "https://arrpilot.example.test:8443" },
    { ...env, ARRPILOT_PUBLIC_URL: "http://arrpilot.example.com" },
    { ...env, ARRPILOT_TRUST_PROXY: "true" },
    { ...env, ARRPILOT_TRUST_PROXY: "0.0.0.0/0" },
    { ...env, ARRPILOT_TRUST_PROXY: "10.200.5.2,10.200.5.2" },
    { ...env, ARRPILOT_DEFAULT_LANGUAGE: "xx" },
    { ...env, ARRPILOT_LOG_LEVEL: "verbose" },
    { ...env, ARRPILOT_METRICS_ENABLED: "true" },
    { ...env, ARRPILOT_PRODUCTION_OBSERVATIONS: "1" },
    {
      ...env,
      ARRPILOT_PRODUCTION_OBSERVATIONS: "yes",
      ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "relative" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "//absolute" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/path/" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/path/../file" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/path/./file" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/path/file " },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/path/\0" },
    { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/" + "a".repeat(4096) },
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("production source approval declaration is optional and its path is not returned", () => {
  const result = readProductionWebRuntimeConfig({
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
  });
  expect(result).not.toBeNull();
  expect(JSON.stringify(result)).not.toContain("/run/private");
});

test("production observations are explicit and require a private approval file", () => {
  const withApproval = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
  };
  expect(readProductionWebRuntimeConfig(withApproval)).not.toHaveProperty(
    "observationsEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_OBSERVATIONS: "0",
    }),
  ).not.toHaveProperty("observationsEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_OBSERVATIONS: "1",
    }),
  ).toHaveProperty("observationsEnabled", true);
});

test("native additions are closed by default and require explicit opt-in plus pinned source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "nativeAdditionsEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
      ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "yes",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
      ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1",
    }),
  ).toMatchObject({ nativeAdditionsEnabled: true, releaseReady: false });
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
      ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "0",
    }),
  ).not.toHaveProperty("nativeAdditionsEnabled");
});

test("native monitoring opt-in is independent and requires pinned source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "nativeMonitoringEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
    }),
  ).toBeNull();
  const source = { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json" };
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "true",
    }),
  ).toBeNull();
  const monitor = readProductionWebRuntimeConfig({
    ...source,
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
  });
  expect(monitor).toMatchObject({
    nativeMonitoringEnabled: true,
    releaseReady: false,
  });
  expect(monitor).not.toHaveProperty("nativeAdditionsEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "0",
    }),
  ).not.toHaveProperty("nativeMonitoringEnabled");
});

test("targeted search is an independent opt-in requiring pinned source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "nativeTargetedSearchEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
    }),
  ).toBeNull();
  const source = { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json" };
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_TARGETED_SEARCH: "true",
    }),
  ).toBeNull();
  const enabled = readProductionWebRuntimeConfig({
    ...source,
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
  });
  expect(enabled).toMatchObject({
    nativeTargetedSearchEnabled: true,
    releaseReady: false,
  });
  expect(enabled).not.toHaveProperty("nativeAdditionsEnabled");
  expect(enabled).not.toHaveProperty("nativeMonitoringEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_TARGETED_SEARCH: "0",
    }),
  ).not.toHaveProperty("nativeTargetedSearchEnabled");
});

test("explicit release grab opt-in is independent and requires mounted source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "nativeReleaseGrabEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_RELEASE_GRAB: "1",
    }),
  ).toBeNull();
  const source = { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json" };
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_RELEASE_GRAB: "yes",
    }),
  ).toBeNull();
  const value = readProductionWebRuntimeConfig({
    ...source,
    ARRPILOT_PRODUCTION_RELEASE_GRAB: "1",
  });
  expect(value).toMatchObject({
    nativeReleaseGrabEnabled: true,
    releaseReady: false,
  });
  expect(value).not.toHaveProperty("nativeTargetedSearchEnabled");
  expect(value).not.toHaveProperty("nativeAdditionsEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...source,
      ARRPILOT_PRODUCTION_RELEASE_GRAB: "0",
    }),
  ).not.toHaveProperty("nativeReleaseGrabEnabled");
});

test("group monitoring requires independent opt-in, singleton capability and source approval", () => {
  const pinned = { ...env, ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json" };
  expect(readProductionWebRuntimeConfig(pinned)).not.toHaveProperty(
    "nativeGroupMonitoringEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...pinned,
      ARRPILOT_PRODUCTION_GROUP_MONITORING: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
      ARRPILOT_PRODUCTION_GROUP_MONITORING: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...pinned,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
      ARRPILOT_PRODUCTION_GROUP_MONITORING: "yes",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...pinned,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
      ARRPILOT_PRODUCTION_GROUP_MONITORING: "1",
    }),
  ).toMatchObject({
    nativeGroupMonitoringEnabled: true,
    nativeMonitoringEnabled: true,
    releaseReady: false,
  });
});

test("production personal preference write requires independent opt-in, MCP and pinned approval", () => {
  const withMcp = {
    ...env,
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
  };
  expect(readProductionWebRuntimeConfig(withMcp)).not.toHaveProperty(
    "mcpPreferenceWriteEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...withMcp,
      ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "0",
    }),
  ).not.toHaveProperty("mcpPreferenceWriteEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...withMcp,
      ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1",
    }),
  ).toHaveProperty("mcpPreferenceWriteEnabled", true);
  for (const invalid of [
    { ...env, ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1" },
    {
      ...withMcp,
      ARRPILOT_PRODUCTION_MCP: "0",
      ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1",
    },
    { ...withMcp, ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "true" },
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("production MCP goal writes require independent opt-in, MCP and pinned approval", () => {
  const withMcp = {
    ...env,
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
  };
  expect(readProductionWebRuntimeConfig(withMcp)).not.toHaveProperty(
    "mcpGoalWriteEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...withMcp,
      ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1",
    }),
  ).not.toHaveProperty("mcpGoalWriteEnabled");
  const enabled = readProductionWebRuntimeConfig({
    ...withMcp,
    ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE: "1",
  });
  expect(enabled).toHaveProperty("mcpGoalWriteEnabled", true);
  expect(enabled).not.toHaveProperty("mcpPreferenceWriteEnabled");
  for (const invalid of [
    { ...env, ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE: "1" },
    {
      ...withMcp,
      ARRPILOT_PRODUCTION_MCP: "0",
      ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE: "1",
    },
    { ...withMcp, ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE: "true" },
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("production MCP upgrade drafts need their own flag, MCP and native targeted eligibility", () => {
  const base = {
    ...env,
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
  };
  expect(readProductionWebRuntimeConfig(base)).not.toHaveProperty(
    "mcpUpgradeDraftEnabled",
  );
  const valid = readProductionWebRuntimeConfig({
    ...base,
    ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "1",
  });
  expect(valid).toHaveProperty("mcpUpgradeDraftEnabled", true);
  expect(valid).not.toHaveProperty("mcpTargetedSearchWriteEnabled");
  for (const bad of [
    { ...env, ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "1" },
    {
      ...base,
      ARRPILOT_PRODUCTION_MCP: "0",
      ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "1",
    },
    {
      ...base,
      ARRPILOT_PRODUCTION_TARGETED_SEARCH: "0",
      ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "1",
    },
    { ...base, ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT: "true" },
  ])
    expect(readProductionWebRuntimeConfig(bad)).toBeNull();
});

test("explicit Sonarr series/future/season policy is independently off by default and requires qualified monitoring and source approval", () => {
  const configured = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
  };
  expect(readProductionWebRuntimeConfig(configured)).not.toHaveProperty(
    "nativePolicyMonitoringEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...configured,
      ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "0",
    }),
  ).not.toHaveProperty("nativePolicyMonitoringEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...configured,
      ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "1",
    }),
  ).toHaveProperty("nativePolicyMonitoringEnabled", true);
  expect(
    readProductionWebRuntimeConfig({
      ...configured,
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "0",
      ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...configured,
      ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "yes",
    }),
  ).toBeNull();
});

test("native MCP singleton monitoring needs independent explicit opt-in, native monitoring, MCP and source approval", () => {
  const qualified = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/sources.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
  };
  expect(readProductionWebRuntimeConfig(qualified)).not.toHaveProperty(
    "mcpMonitoringWriteEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...qualified,
      ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE: "1",
    }),
  ).not.toHaveProperty("mcpMonitoringWriteEnabled");
  expect(
    readProductionWebRuntimeConfig({
      ...qualified,
      ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
    }),
  ).toHaveProperty("mcpMonitoringWriteEnabled", true);
  for (const invalid of [
    { ...env, ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1" },
    {
      ...qualified,
      ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
      ARRPILOT_PRODUCTION_NATIVE_MONITORING: "0",
    },
    {
      ...qualified,
      ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
      ARRPILOT_PRODUCTION_MCP: "0",
    },
    { ...qualified, ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "true" },
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("native MCP addition writes are separately opt-in and require MCP, native additions and source approval", () => {
  const base = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1",
  };
  expect(
    readProductionWebRuntimeConfig(base)?.mcpAdditionWriteEnabled,
  ).toBeUndefined();
  const qualified = { ...base, ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE: "1" };
  expect(
    readProductionWebRuntimeConfig(qualified)?.mcpAdditionWriteEnabled,
  ).toBe(true);
  for (const candidate of [
    { ...qualified, ARRPILOT_PRODUCTION_MCP: "0" },
    { ...qualified, ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "0" },
    { ...qualified, ARRPILOT_SOURCE_APPROVAL_FILE: undefined },
    { ...qualified, ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE: "true" },
  ])
    expect(readProductionWebRuntimeConfig(candidate)).toBeNull();
});

test("native MCP command scopes are separately opt-in and require the corresponding native flag", () => {
  const base = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
    ARRPILOT_PRODUCTION_RELEASE_GRAB: "1",
  };
  expect(
    readProductionWebRuntimeConfig(base)?.mcpTargetedSearchWriteEnabled,
  ).toBeUndefined();
  expect(
    readProductionWebRuntimeConfig(base)?.mcpReleaseGrabWriteEnabled,
  ).toBeUndefined();
  const target = {
    ...base,
    ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE: "1",
  };
  const grab = { ...base, ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE: "1" };
  expect(readProductionWebRuntimeConfig(target)).toMatchObject({
    mcpTargetedSearchWriteEnabled: true,
  });
  expect(
    readProductionWebRuntimeConfig(target)?.mcpReleaseGrabWriteEnabled,
  ).toBeUndefined();
  expect(readProductionWebRuntimeConfig(grab)).toMatchObject({
    mcpReleaseGrabWriteEnabled: true,
  });
  expect(
    readProductionWebRuntimeConfig(grab)?.mcpTargetedSearchWriteEnabled,
  ).toBeUndefined();
  for (const candidate of [
    { ...target, ARRPILOT_PRODUCTION_TARGETED_SEARCH: "0" },
    { ...grab, ARRPILOT_PRODUCTION_RELEASE_GRAB: "0" },
    { ...target, ARRPILOT_PRODUCTION_MCP: "0" },
    { ...grab, ARRPILOT_SOURCE_APPROVAL_FILE: undefined },
    { ...target, ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE: "true" },
    { ...grab, ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE: "true" },
  ])
    expect(readProductionWebRuntimeConfig(candidate)).toBeNull();
});

test("production MCP groups are independent default-off extensions to admitted singleton capabilities", () => {
  const withApproval = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
    ARRPILOT_PRODUCTION_NATIVE_ADDITIONS: "1",
    ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
    ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(withApproval)).not.toHaveProperty(
    "mcpMonitoringBulkEnabled",
  );
  expect(readProductionWebRuntimeConfig(withApproval)).not.toHaveProperty(
    "mcpAdditionBulkEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE: "1",
    }),
  ).toHaveProperty("mcpMonitoringBulkEnabled", true);
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE: "1",
    }),
  ).toHaveProperty("mcpAdditionBulkEnabled", true);
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "0",
      ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE: "0",
      ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE: "1",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...withApproval,
      ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE: "yes",
    }),
  ).toBeNull();
});

test("native MCP policy is explicit and independent of episode MCP write", () => {
  const withPolicy = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
    ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY: "1",
  };
  expect(readProductionWebRuntimeConfig(withPolicy)).not.toHaveProperty(
    "mcpPolicyWriteEnabled",
  );
  const optIn = { ...withPolicy, ARRPILOT_PRODUCTION_MCP_POLICY_WRITE: "1" };
  expect(readProductionWebRuntimeConfig(optIn)).toHaveProperty(
    "mcpPolicyWriteEnabled",
    true,
  );
  expect(readProductionWebRuntimeConfig(optIn)).not.toHaveProperty(
    "mcpMonitoringWriteEnabled",
  );
  for (const [key, value] of [
    ["ARRPILOT_PRODUCTION_MCP", "0"],
    ["ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY", "0"],
    ["ARRPILOT_PRODUCTION_NATIVE_MONITORING", "0"],
    ["ARRPILOT_PRODUCTION_MCP_POLICY_WRITE", "yes"],
  ])
    expect(
      readProductionWebRuntimeConfig({ ...optIn, [key!]: value }),
    ).toBeNull();
});

test("native MCP episode mode requires explicit independent opt-in", () => {
  const withMonitor = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
    ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(withMonitor)).not.toHaveProperty(
    "mcpModeWriteEnabled",
  );
  const optIn = { ...withMonitor, ARRPILOT_PRODUCTION_MCP_MODE_WRITE: "1" };
  expect(readProductionWebRuntimeConfig(optIn)).toHaveProperty(
    "mcpModeWriteEnabled",
    true,
  );
  for (const name of [
    "mcpMonitoringBulkEnabled",
    "mcpPolicyWriteEnabled",
    "mcpAdditionWriteEnabled",
  ])
    expect(readProductionWebRuntimeConfig(optIn)).not.toHaveProperty(name);
  for (const [key, value] of [
    ["ARRPILOT_PRODUCTION_MCP", "0"],
    ["ARRPILOT_PRODUCTION_NATIVE_MONITORING", "0"],
    ["ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE", "0"],
    ["ARRPILOT_PRODUCTION_MCP_MODE_WRITE", "yes"],
  ])
    expect(
      readProductionWebRuntimeConfig({ ...optIn, [key!]: value }),
    ).toBeNull();
});
test("native targeted batch requires independent opt-in and an admitted singleton targeted search", () => {
  const base = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
    ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(base)).not.toHaveProperty(
    "mcpTargetedSearchBulkEnabled",
  );
  const both = {
    ...base,
    ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(both)).toHaveProperty(
    "mcpTargetedSearchBulkEnabled",
    true,
  );
  for (const [key, value] of [
    ["ARRPILOT_PRODUCTION_MCP", "0"],
    ["ARRPILOT_PRODUCTION_TARGETED_SEARCH", "0"],
    ["ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE", "0"],
    ["ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE", "yes"],
  ])
    expect(
      readProductionWebRuntimeConfig({ ...both, [key!]: value }),
    ).toBeNull();
});

test("native release group is independently opt-in and requires qualified singleton release grab", () => {
  const base = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/approval.json",
    ARRPILOT_PRODUCTION_MCP: "1",
    ARRPILOT_PRODUCTION_RELEASE_GRAB: "1",
    ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(base)).not.toHaveProperty(
    "mcpReleaseGrabBulkEnabled",
  );
  const grouped = {
    ...base,
    ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE: "1",
  };
  expect(readProductionWebRuntimeConfig(grouped)).toHaveProperty(
    "mcpReleaseGrabBulkEnabled",
    true,
  );
  expect(readProductionWebRuntimeConfig(grouped)).not.toHaveProperty(
    "mcpTargetedSearchBulkEnabled",
  );
  for (const [key, value] of [
    ["ARRPILOT_PRODUCTION_MCP", "0"],
    ["ARRPILOT_PRODUCTION_RELEASE_GRAB", "0"],
    ["ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE", "0"],
    ["ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE", "yes"],
  ])
    expect(
      readProductionWebRuntimeConfig({ ...grouped, [key!]: value }),
    ).toBeNull();
});

test("production metrics require explicit dedicated canonical file and do not expose the path", () => {
  const file = "/run/arrpilot-metrics/token";
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_METRICS_ENABLED: "true",
      ARRPILOT_METRICS_TOKEN_FILE: file,
    }),
  ).toMatchObject({ metricsEnabled: true });
  expect(
    JSON.stringify(
      readProductionWebRuntimeConfig({
        ...env,
        ARRPILOT_METRICS_ENABLED: "true",
        ARRPILOT_METRICS_TOKEN_FILE: file,
      }),
    ),
  ).not.toContain(file);
  for (const invalid of [
    { ...env, ARRPILOT_METRICS_ENABLED: "true" },
    { ...env, ARRPILOT_METRICS_TOKEN_FILE: file },
    {
      ...env,
      ARRPILOT_METRICS_ENABLED: "false",
      ARRPILOT_METRICS_TOKEN_FILE: file,
    },
    {
      ...env,
      ARRPILOT_METRICS_ENABLED: "1",
      ARRPILOT_METRICS_TOKEN_FILE: file,
    },
    ...[
      "relative",
      "/run/../token",
      "/run/./token",
      "//run/token",
      "/run//token",
      "/run/token/",
      "/run/token\n",
    ].map((path) => ({
      ...env,
      ARRPILOT_METRICS_ENABLED: "true",
      ARRPILOT_METRICS_TOKEN_FILE: path,
    })),
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("production live backup requires explicit complete declaration and returns no private paths", () => {
  const values = {
    ...env,
    ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
    ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups/daily",
    ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: "/app/backups/journal/daily.sqlite",
    ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/run/arrpilot-live-backup",
    ARRPILOT_LIVE_BACKUP_KEY_FILE: "/run/arrpilot-archive-key/key",
  };
  const admitted = readProductionWebRuntimeConfig(values);
  expect(admitted).toMatchObject({
    liveBackupEnabled: true,
    releaseReady: false,
  });
  expect(JSON.stringify(admitted)).not.toContain("/run/arrpilot");
  for (const invalid of [
    { ...values, ARRPILOT_PRODUCTION_LIVE_BACKUP: "0" },
    { ...env, ARRPILOT_PRODUCTION_LIVE_BACKUP: "1" },
    { ...values, ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY: "13" },
    { ...values, ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/app/data/scratch" },
    { ...values, ARRPILOT_LIVE_BACKUP: "1" },
  ])
    expect(readProductionWebRuntimeConfig(invalid)).toBeNull();
});

test("production scheduler requires its own opt-in, native targeted search and source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "schedulerEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_SCHEDULER: "1",
    }),
  ).toBeNull();
  const values = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approval/sources.json",
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
  };
  expect(readProductionWebRuntimeConfig(values)).not.toHaveProperty(
    "schedulerEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...values,
      ARRPILOT_PRODUCTION_SCHEDULER: "yes",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...values,
      ARRPILOT_PRODUCTION_SCHEDULER: "1",
    }),
  ).toMatchObject({
    schedulerEnabled: true,
    nativeTargetedSearchEnabled: true,
  });
});

test("production quality evaluation is a separate read-only opt-in with private source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "qualityGoalSchedulerEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
    }),
  ).toBeNull();
  const values = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
  };
  expect(
    readProductionWebRuntimeConfig({
      ...values,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "yes",
    }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({
      ...values,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
    }),
  ).toMatchObject({ qualityGoalSchedulerEnabled: true, releaseReady: false });
});

test("selected film goals opt in independently and require pinned source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "qualityGoalGroupsEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1",
    }),
  ).toBeNull();
  const pin = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
  };
  expect(
    readProductionWebRuntimeConfig({
      ...pin,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "yes",
    }),
  ).toBeNull();
  const configured = readProductionWebRuntimeConfig({
    ...pin,
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1",
  });
  expect(configured).toMatchObject({
    qualityGoalGroupsEnabled: true,
    releaseReady: false,
  });
  expect(configured).not.toHaveProperty("qualityGoalSchedulerEnabled");
});

test("production selected group schedule requires all three independent declarations", () => {
  const pin = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
  };
  expect(
    readProductionWebRuntimeConfig({
      ...pin,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER: "1",
    }),
  ).toBeNull();
  const flags = {
    ...pin,
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
  };
  expect(readProductionWebRuntimeConfig(flags)).not.toHaveProperty(
    "qualityGoalGroupSchedulerEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...flags,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER: "1",
    }),
  ).toMatchObject({
    qualityGoalGroupSchedulerEnabled: true,
    qualityGoalSchedulerEnabled: true,
    qualityGoalGroupsEnabled: true,
    releaseReady: false,
  });
});

test("named Sonarr series goal is separate, off by default and requires explicit source approval", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "qualityGoalSeriesEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1",
    }),
  ).toBeNull();
  const pin = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
  };
  expect(
    readProductionWebRuntimeConfig({
      ...pin,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "yes",
    }),
  ).toBeNull();
  const configured = readProductionWebRuntimeConfig({
    ...pin,
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1",
  });
  expect(configured).toMatchObject({
    qualityGoalSeriesEnabled: true,
    releaseReady: false,
  });
  expect(configured).not.toHaveProperty("qualityGoalGroupsEnabled");
  expect(configured).not.toHaveProperty("qualityGoalSchedulerEnabled");
});

test("named Radarr reference goals separately default off and require approved sources", () => {
  expect(readProductionWebRuntimeConfig(env)).not.toHaveProperty(
    "qualityGoalFilmReferencesEnabled",
  );
  expect(
    readProductionWebRuntimeConfig({
      ...env,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "1",
    }),
  ).toBeNull();
  const pinned = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
  };
  expect(
    readProductionWebRuntimeConfig({
      ...pinned,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "yes",
    }),
  ).toBeNull();
  const configured = readProductionWebRuntimeConfig({
    ...pinned,
    ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "1",
  });
  expect(configured).toMatchObject({ qualityGoalFilmReferencesEnabled: true });
  expect(configured).not.toHaveProperty("qualityGoalSeriesEnabled");
  expect(configured).not.toHaveProperty("qualityGoalGroupsEnabled");
  expect(configured).not.toHaveProperty("qualityGoalSchedulerEnabled");
});

test("named schedule is independent and requires scheduler, pinned sources and at least one named reference flag", () => {
  const pin = {
      ...env,
      ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
    },
    named = { ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER: "1" },
    series = { ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1" },
    scheduler = { ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1" };
  expect(readProductionWebRuntimeConfig(pin)).not.toHaveProperty(
    "qualityGoalNamedSchedulerEnabled",
  );
  for (const values of [
    { ...pin, ...named },
    { ...pin, ...named, ...series },
    { ...pin, ...named, ...scheduler },
    { ...env, ...named, ...series, ...scheduler },
  ])
    expect(readProductionWebRuntimeConfig(values)).toBeNull();
  const config = readProductionWebRuntimeConfig({
    ...pin,
    ...named,
    ...series,
    ...scheduler,
  });
  expect(config).toMatchObject({
    qualityGoalNamedSchedulerEnabled: true,
    qualityGoalSchedulerEnabled: true,
    qualityGoalSeriesEnabled: true,
  });
  expect(config).not.toHaveProperty("qualityGoalGroupSchedulerEnabled");
  expect(config).not.toHaveProperty("qualityGoalFilmReferencesEnabled");
});

test("Sonarr aggregate goal option is separate and depends on exact-series approval", () => {
  const pin = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
  };
  const flag = { ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES: "1" };
  expect(readProductionWebRuntimeConfig({ ...pin, ...flag })).toBeNull();
  const series = { ...pin, ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1" };
  expect(readProductionWebRuntimeConfig(series)).not.toHaveProperty(
    "qualityGoalSeriesAggregatesEnabled",
  );
  expect(readProductionWebRuntimeConfig({ ...series, ...flag })).toMatchObject({
    qualityGoalSeriesAggregatesEnabled: true,
    qualityGoalSeriesEnabled: true,
  });
  expect(
    readProductionWebRuntimeConfig({
      ...series,
      ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES: "yes",
    }),
  ).toBeNull();
});

test("aggregate schedule option requires manual aggregates and independently enabled named scheduler", () => {
  const pin = {
    ...env,
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/arrpilot-approvals/sources.json",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1",
  };
  const aggregate = { ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES: "1" };
  const named = {
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER: "1",
  };
  const flag = {
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER: "1",
  };
  expect(
    readProductionWebRuntimeConfig({ ...pin, ...aggregate, ...flag }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({ ...pin, ...named, ...flag }),
  ).toBeNull();
  expect(
    readProductionWebRuntimeConfig({ ...pin, ...aggregate, ...named }),
  ).not.toHaveProperty("qualityGoalSeriesAggregateSchedulerEnabled");
  expect(
    readProductionWebRuntimeConfig({ ...pin, ...aggregate, ...named, ...flag }),
  ).toMatchObject({ qualityGoalSeriesAggregateSchedulerEnabled: true });
});
