import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import { expect, test, vi } from "vitest";
import { acquireStartupDatabase } from "@arrpilot/database";
import { admitProductionInstallation } from "../cli/production-installation-preflight.js";
import { startPersistentWebRehearsal } from "./start-persistent-web-rehearsal.js";

vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  acquireStartupDatabase: vi.fn(),
}));
vi.mock("../cli/production-installation-preflight.js", async (original) => ({
  ...(await original<
    typeof import("../cli/production-installation-preflight.js")
  >()),
  admitProductionInstallation: vi.fn(),
}));
const env = {
  ARRPILOT_PUBLIC_URL: "https://arrpilot.example.test:8443",
  ARRPILOT_TRUST_PROXY: "127.0.0.1",
};
const key = createSecretKey(Buffer.alloc(32, 8));
function configuredAdmission() {
  return {
    origin: env.ARRPILOT_PUBLIC_URL,
    proxyAddresses: ["127.0.0.1"],
    databaseFile: "/synthetic/arrpilot.sqlite",
    createVault: () => ({ open: () => null }),
    browserCookieKey: () => key,
    consentCsrfKey: () => key,
  };
}
function store(ready: boolean) {
  return {
    status: "verified",
    release: vi.fn(async () => {}),
    readInstallationAdmission: vi.fn(async () => ({
      database: "verified",
      administrator: ready ? "configured" : "missing",
      secondFactor: ready ? "confirmed" : "unchecked",
    })),
    readLocalReadiness: vi.fn(async () => ready),
    issueWebLoginPasswordProof: vi.fn(async () => null),
    cancelWebLoginPasswordProof: vi.fn(async () => {}),
    completeWebLoginTotp: vi.fn(async () => null),
    readWebSession: vi.fn(async () => null),
    readArrReadScope: vi.fn(async () => []),
  };
}

test("persistent rehearsal blocks before starting and releases a checked lease on incomplete administration", async () => {
  vi.mocked(admitProductionInstallation).mockReset();
  vi.mocked(acquireStartupDatabase).mockReset();
  await expect(
    startPersistentWebRehearsal({
      ...env,
      ARRPILOT_PUBLIC_URL: "https://actual.example.com:8443",
    }),
  ).rejects.toThrow("Invalid persistent Web rehearsal configuration");
  expect(admitProductionInstallation).not.toHaveBeenCalled();
  await expect(
    startPersistentWebRehearsal(env, AbortSignal.abort()),
  ).rejects.toThrow("Invalid persistent Web rehearsal configuration");
  vi.mocked(admitProductionInstallation).mockResolvedValueOnce(null);
  await expect(startPersistentWebRehearsal(env)).rejects.toThrow(
    "Persistent Web rehearsal preparation blocked",
  );
  vi.mocked(admitProductionInstallation).mockResolvedValue(
    configuredAdmission() as unknown as NonNullable<
      Awaited<ReturnType<typeof admitProductionInstallation>>
    >,
  );
  vi.mocked(acquireStartupDatabase).mockResolvedValueOnce({
    status: "blocked",
    code: "DATABASE_SCHEMA_UNVERIFIED",
  });
  await expect(startPersistentWebRehearsal(env)).rejects.toThrow(
    "Persistent Web rehearsal database unavailable",
  );
  const incomplete = store(false);
  vi.mocked(acquireStartupDatabase).mockResolvedValueOnce(
    incomplete as unknown as Awaited<ReturnType<typeof acquireStartupDatabase>>,
  );
  await expect(startPersistentWebRehearsal(env)).rejects.toThrow(
    "requires offline bootstrap and confirmed MFA",
  );
  expect(incomplete.release).toHaveBeenCalledOnce();
});

test("persistent rehearsal owns a loopback-only service and releases its lease exactly once", async () => {
  const ready = store(true);
  vi.mocked(admitProductionInstallation).mockResolvedValue(
    configuredAdmission() as unknown as NonNullable<
      Awaited<ReturnType<typeof admitProductionInstallation>>
    >,
  );
  vi.mocked(acquireStartupDatabase).mockResolvedValueOnce(
    ready as unknown as Awaited<ReturnType<typeof acquireStartupDatabase>>,
  );
  const controller = new AbortController();
  const runtime = await startPersistentWebRehearsal(env, controller.signal);
  try {
    expect(new URL(runtime.endpoint).hostname).toBe("127.0.0.1");
    expect(runtime.releaseReady).toBe(false);
    expect((await fetch(runtime.endpoint + "/health/live")).status).toBe(403);
    controller.abort();
    await runtime.close();
    await runtime.close();
    expect(ready.release).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
});
