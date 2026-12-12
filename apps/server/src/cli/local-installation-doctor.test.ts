import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import process from "node:process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectLocalInstallation } from "@arrpilot/database";
import {
  installationDoctor,
  localServerVersion,
} from "./local-installation-doctor.js";

vi.mock("@arrpilot/database", () => ({
  inspectLocalInstallation: vi.fn(),
}));

async function local(
  listener: RequestListener,
  test: (port: string) => Promise<void>,
) {
  const server = createServer(listener);
  const started = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await started;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test listener");
    await test(String(address.port));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

afterEach(() => vi.restoreAllMocks());

describe("local installation diagnostics", () => {
  it("reports version as package metadata, not build readiness", async () => {
    expect(await localServerVersion()).toEqual({
      component: "@arrpilot/server",
      version: expect.stringMatching(/^\d+\.\d+\.\d+/),
    });
  });

  it("reports independent invalid configuration without probing or echoing values", async () => {
    expect(
      await installationDoctor({
        ARRPILOT_PORT: "fixture-private-port-value",
        ARRPILOT_DATABASE_FILE: "fixture-private-file",
        ARRPILOT_ENCRYPTION_KEY: "fixture-private-key",
      }),
    ).toEqual({
      database: "invalid-configuration",
      administrator: "unchecked",
      secondFactor: "unchecked",
      process: "invalid-configuration",
      encryptionKey: "invalid-or-unreadable",
      readiness: "not-assessed",
    });
    expect(inspectLocalInstallation).not.toHaveBeenCalled();
  });

  it("separates configured key format and liveness from database lease and readiness", async () => {
    vi.mocked(inspectLocalInstallation).mockResolvedValueOnce({
      database: "busy",
      administrator: "unchecked",
      secondFactor: "unchecked",
    });
    await local(
      (req, res) => {
        expect(req.method).toBe("GET");
        expect(req.url).toBe("/health/live");
        res.writeHead(200).end('{"status":"ok"}');
      },
      async (port) => {
        expect(
          await installationDoctor({
            ARRPILOT_PORT: port,
            ARRPILOT_DATABASE_FILE:
              process.platform === "win32" ? "C:\\fixture.db" : "/fixture.db",
            ARRPILOT_ENCRYPTION_KEY: "a".repeat(64),
          }),
        ).toEqual({
          database: "busy",
          administrator: "unchecked",
          secondFactor: "unchecked",
          process: "responding",
          encryptionKey: "readable-format",
          readiness: "not-assessed",
        });
      },
    );
  });

  it("does not follow redirects or mistake an oversized or unrelated response for liveness", async () => {
    for (const [status, payload] of [
      [307, ""],
      [200, "{}"],
      [200, "x".repeat(65)],
    ] as const) {
      await local(
        (req, res) => {
          expect(req.url).toBe("/health/live");
          res.writeHead(status, { Location: "/not-followed" }).end(payload);
        },
        async (port) => {
          expect(await installationDoctor({ PORT: port })).toMatchObject({
            database: "not-configured",
            process: "unavailable",
            encryptionKey: "not-configured",
          });
        },
      );
    }
  });

  it("bounds a stalled health response even before it sends its headers", async () => {
    await local(
      () => {},
      async (port) => {
        expect((await installationDoctor({ PORT: port })).process).toBe(
          "unavailable",
        );
      },
    );
  });
});
