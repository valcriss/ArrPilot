import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { readPrivateWebServiceConfig } from "./private-web-service-config.js";

const key = resolve("fixture.key");
const databaseFile = resolve("fixture.sqlite");
const approval = resolve("fixture-approval.json");
const setup = {
  ARRPILOT_DATABASE_FILE: databaseFile,
  ARRPILOT_ENCRYPTION_KEY_FILE: key,
  ARRPILOT_PORT: "18080",
  ARRPILOT_PRIVATE_SERVICE_MODE: "setup",
};

describe("explicit private candidate Web service configuration", () => {
  test("setup admits only the private file and never activates a source", () => {
    expect(
      readPrivateWebServiceConfig({ ...setup, NODE_ENV: "production" }),
    ).toEqual({
      databaseFile,
      port: 18080,
      previewEnv: {
        ARRPILOT_ENCRYPTION_KEY_FILE: key,
      },
    });
  });
  test("active requires a separate private approval file and uses existing admission", () => {
    const env = {
      ...setup,
      ARRPILOT_PRIVATE_SERVICE_MODE: "active",
      ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approval,
    };
    expect(readPrivateWebServiceConfig(env)).toEqual({
      databaseFile,
      port: 18080,
      previewEnv: {
        ARRPILOT_ENCRYPTION_KEY_FILE: key,
        ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
        ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approval,
      },
    });
    for (const invalid of [undefined, "", "relative/file", key, databaseFile]) {
      expect(
        readPrivateWebServiceConfig({
          ...env,
          ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: invalid,
        }),
      ).toBeNull();
    }
    expect(
      readPrivateWebServiceConfig({
        ...setup,
        ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approval,
      }),
    ).toBeNull();
  });
  test("explicit fixed non-privileged port and paths only", () => {
    for (const port of [
      undefined,
      "",
      "0",
      "01024",
      "1023",
      "65536",
      " 18080",
      "8080.0",
      "0.0.0.0:8080",
    ]) {
      expect(
        readPrivateWebServiceConfig({ ...setup, ARRPILOT_PORT: port }),
      ).toBeNull();
    }
    for (const port of ["1024", "65535"])
      expect(
        readPrivateWebServiceConfig({ ...setup, ARRPILOT_PORT: port })?.port,
      ).toBe(Number(port));
    for (const path of [
      undefined,
      "",
      "relative",
      key + " ",
      key + "\0",
      databaseFile,
    ]) {
      expect(
        readPrivateWebServiceConfig({
          ...setup,
          ARRPILOT_ENCRYPTION_KEY_FILE: path,
        }),
      ).toBeNull();
    }
    for (const path of [undefined, "relative", key]) {
      expect(
        readPrivateWebServiceConfig({ ...setup, ARRPILOT_DATABASE_FILE: path }),
      ).toBeNull();
    }
    expect(
      readPrivateWebServiceConfig({
        ...setup,
        ARRPILOT_PRIVATE_SERVICE_MODE: "preview",
      }),
    ).toBeNull();
  });
  test("fails closed on inherited public, raw secret, monitor and OAuth flags", () => {
    for (const key of [
      "ARRPILOT_BIND_ADDRESS",
      "ARRPILOT_PUBLIC_URL",
      "ARRPILOT_TRUST_PROXY",
      "ARRPILOT_ENCRYPTION_KEY",
      "ARRPILOT_HEALTH_MONITOR",
      "ARRPILOT_SCHEDULED_SEARCH",
      "ARRPILOT_MONITORING_AUTOMATION",
      "ARRPILOT_NOTIFICATION_DELIVERY",
      "ARRPILOT_ACTIVE_LOCAL_SOURCES",
      "ARRPILOT_PRIVATE_MCP_ACCOUNT",
      "ARRPILOT_ARR_WEBHOOKS",
      "ARRPILOT_LIVE_BACKUP",
    ]) {
      expect(readPrivateWebServiceConfig({ ...setup, [key]: "1" })).toBeNull();
      expect(readPrivateWebServiceConfig({ ...setup, [key]: "" })).toBeNull();
    }
  });
});
