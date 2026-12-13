import { expect, test } from "vitest";
import { reviewDeploymentConfiguration } from "./deployment-configuration-review.js";

const environment = {
  ARRPILOT_PUBLIC_URL: "https://arrpilot.example.invalid:8443",
  ARRPILOT_BIND_IP: "::1",
  ARRPILOT_PORT: "8443",
  ARRPILOT_TRUST_PROXY: "10.0.0.9/32, ::1",
  ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32),
  ARRPILOT_SESSION_SECRET: "cd".repeat(32),
};

test("a syntax check never asserts readiness or returns settings", () => {
  const result = reviewDeploymentConfiguration(environment);
  expect(result).toEqual({
    status: "syntax-checked",
    checks: {
      publicOrigin: "https-origin",
      bindAddress: "loopback",
      publishedPort: "valid",
      trustedProxy: "explicit-addresses",
      encryptionKey: "value-formatted",
      sessionSecret: "value-formatted",
      secrets: "distinct-values",
    },
    readiness: "not-assessed",
    verified: {
      files: false,
      https: false,
      proxyTraffic: false,
      database: false,
    },
  });
  const output = JSON.stringify(result);
  for (const value of Object.values(environment))
    expect(output).not.toContain(value);
});

test.each([
  "http://arrpilot.example.invalid",
  "https://fixture-name:private-value@arrpilot.example.invalid",
  "https://arrpilot.example.invalid/arrpilot",
  "https://arrpilot.example.invalid/#",
  "https://arrpilot.example.invalid/?",
  "https://arrpilot.example.invalid/a/../",
  "https://arrpilot.example.invalid\\other",
  "https://localhost",
  "https://127.0.0.1",
  "https://[::1]",
  "https://0.0.0.0",
  "https://*",
  "https://[this-is-not-an-address]",
])("rejects an invalid or local public origin", (value) => {
  const result = reviewDeploymentConfiguration({
    ...environment,
    ARRPILOT_PUBLIC_URL: value,
  });
  expect(result.checks.publicOrigin).toBe("invalid");
  expect(result.status).toBe("needs-review");
  expect(JSON.stringify(result)).not.toContain(value);
});

test.each([
  "true",
  "*",
  "0.0.0.0/0",
  "::/0",
  "10.1.0.1/33",
  "10.1.0.1,",
  "10.1.0.1/20/21",
  "bad-proxy-name",
  "fe80::a%eth0",
])(
  "requires explicit IP addresses or bounded subnets for proxy trust",
  (value) => {
    const result = reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_TRUST_PROXY: value,
    });
    expect(result.checks.trustedProxy).toBe("invalid");
    expect(result.status).toBe("needs-review");
  },
);

test("highlights file declarations, duplicate sources and conflicting inputs without opening files", () => {
  const file = "/run/secrets/unread-fixture";
  const indirect = reviewDeploymentConfiguration({
    ...environment,
    ARRPILOT_ENCRYPTION_KEY: "",
    ARRPILOT_ENCRYPTION_KEY_FILE: file,
    ARRPILOT_SESSION_SECRET: "",
    ARRPILOT_SESSION_SECRET_FILE: "/run/secrets/other",
  });
  expect(indirect.checks.encryptionKey).toBe("file-declared");
  expect(indirect.checks.secrets).toBe("not-verified");
  expect(indirect.verified.files).toBe(false);
  expect(JSON.stringify(indirect)).not.toContain(file);
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_ENCRYPTION_KEY_FILE: file,
    }).checks.encryptionKey,
  ).toBe("conflict");
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_ENCRYPTION_KEY: "",
      ARRPILOT_ENCRYPTION_KEY_FILE: "relative-file",
    }).checks.encryptionKey,
  ).toBe("invalid");
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_ENCRYPTION_KEY: "",
      ARRPILOT_ENCRYPTION_KEY_FILE: file,
      ARRPILOT_SESSION_SECRET: "",
      ARRPILOT_SESSION_SECRET_FILE: "/run//secrets/./unread-fixture",
    }).checks.secrets,
  ).toBe("same-file");
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_ENCRYPTION_KEY: "wrong-length",
      ARRPILOT_ENCRYPTION_KEY_FILE: "",
    }).checks.encryptionKey,
  ).toBe("invalid");
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_SESSION_SECRET: environment.ARRPILOT_ENCRYPTION_KEY,
    }).checks.secrets,
  ).toBe("same-material");
});

test("records defaults, unconfigured values and possible exposure separately", () => {
  const fresh = reviewDeploymentConfiguration({});
  expect(fresh.checks).toMatchObject({
    publicOrigin: "missing",
    bindAddress: "loopback",
    publishedPort: "valid",
    trustedProxy: "disabled",
    encryptionKey: "missing",
    sessionSecret: "missing",
  });
  expect(fresh.status).toBe("needs-review");
  const broad = reviewDeploymentConfiguration({
    ...environment,
    ARRPILOT_BIND_IP: "0.0.0.0",
    ARRPILOT_PORT: "65536",
  });
  expect(broad.checks.bindAddress).toBe("non-loopback");
  expect(broad.checks.publishedPort).toBe("invalid");
  expect(broad.status).toBe("needs-review");
  expect(
    reviewDeploymentConfiguration({
      ...environment,
      ARRPILOT_BIND_IP: "hostname-not-an-address",
    }).checks.bindAddress,
  ).toBe("invalid");
});

test("matches the existing key loader's canonical lowercase hexadecimal format", () => {
  const result = reviewDeploymentConfiguration({
    ...environment,
    ARRPILOT_ENCRYPTION_KEY: environment.ARRPILOT_ENCRYPTION_KEY.toUpperCase(),
  });
  expect(result.checks.encryptionKey).toBe("invalid");
});
