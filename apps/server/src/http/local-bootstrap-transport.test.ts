import { request } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { readLocalBootstrapJson } from "./local-bootstrap-json.js";
import { startLocalBootstrapTransport } from "./local-bootstrap-transport.js";

const host = "127.0.0.1" as const;

function send(
  port: number,
  headers: Readonly<Record<string, string>>,
  method = "POST",
  body?: string,
) {
  return new Promise<{
    status: number | undefined;
    cache: string | undefined;
    retryAfter?: string;
  }>((resolve, reject) => {
    const probe = request(
      { host, port, method, path: "/fixture", headers, agent: false },
      (response) => {
        response.resume();
        response.once("end", () =>
          resolve({
            status: response.statusCode,
            cache: response.headers["cache-control"],
            ...(response.headers["retry-after"] === undefined
              ? {}
              : { retryAfter: response.headers["retry-after"] }),
          }),
        );
        response.once("error", reject);
      },
    );
    probe.setTimeout(2_000, () =>
      probe.destroy(new Error("Fixture timed out")),
    );
    probe.once("error", reject);
    probe.end(body);
  });
}

describe("isolated local setup transport", () => {
  it("allocates nothing without explicit options and refuses a non-loopback address", async () => {
    const handler = vi.fn();
    expect(await startLocalBootstrapTransport(undefined, handler)).toBeNull();
    await expect(
      startLocalBootstrapTransport(
        {
          host: "0.0.0.0" as typeof host,
          port: 0,
        },
        handler,
      ),
    ).rejects.toThrow(/concrete loopback address/);
    expect(handler).not.toHaveBeenCalled();
  });

  it("gates the actual socket and wire headers without mounting anything on the main server", async () => {
    const app = buildApp();
    const handler = vi.fn<Parameters<typeof startLocalBootstrapTransport>[1]>(
      (_request, response) => response.writeHead(204).end(),
    );
    const local = await startLocalBootstrapTransport(
      { host, port: 0 },
      handler,
    );
    if (!local) throw new Error("Expected an explicit fixture listener");

    try {
      await app.listen({ host, port: 0 });
      const main = app.server.address();
      if (typeof main !== "object" || main === null) {
        throw new Error("Expected a TCP fixture listener");
      }
      expect(main.port).not.toBe(local.port);
      const origin = `http://${host}:${local.port}`;
      expect(await send(main.port, { Origin: origin })).toMatchObject({
        status: 404,
      });
      expect(await send(local.port, { Origin: "http://localhost" })).toEqual({
        status: 403,
        cache: "no-store",
      });
      expect(
        await send(local.port, { Origin: origin, Forwarded: "proto=http" }),
      ).toEqual({
        status: 403,
        cache: "no-store",
      });
      expect(await send(local.port, { Origin: origin }, "GET")).toEqual({
        status: 403,
        cache: "no-store",
      });
      expect(
        await send(local.port, { Origin: origin, Expect: "100-continue" }),
      ).toEqual({
        status: 417,
        cache: "no-store",
      });
      expect(handler).not.toHaveBeenCalled();
      expect(await send(local.port, { Origin: origin })).toEqual({
        status: 204,
        cache: "no-store",
      });
      expect(handler).toHaveBeenCalledOnce();
      await expect(
        startLocalBootstrapTransport({ host, port: local.port }, handler),
      ).rejects.toMatchObject({ code: "EADDRINUSE" });
    } finally {
      const closed = local.close();
      expect(local.close()).toBe(closed);
      await Promise.all([closed, app.close()]);
    }
  });
});

it("hands only a bounded JSON fixture to a setup handler over the local transport", async () => {
  const execute = vi.fn();
  const local = await startLocalBootstrapTransport(
    { host, port: 0 },
    async (request, response) => {
      const result = await readLocalBootstrapJson(request.rawHeaders, request);
      if (result.kind === "ok") execute(result.value);
      response.writeHead(result.kind === "ok" ? 204 : 400).end();
    },
  );
  if (!local) throw new Error("Expected an explicit fixture listener");
  const input = {
    email: "fixture@example.invalid",
    password: "A fictitious passphrase",
    token: "fixture-local-token",
  };
  const body = JSON.stringify(input);
  const headers = {
    Origin: `http://${host}:${local.port}`,
    "Content-Length": String(Buffer.byteLength(body)),
  };
  try {
    expect(
      await send(
        local.port,
        { ...headers, "Content-Type": "text/plain" },
        "POST",
        body,
      ),
    ).toEqual({
      status: 400,
      cache: "no-store",
    });
    expect(execute).not.toHaveBeenCalled();
    expect(
      await send(
        local.port,
        { ...headers, "Content-Type": "application/json" },
        "POST",
        body,
      ),
    ).toEqual({
      status: 204,
      cache: "no-store",
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith(input);
  } finally {
    await local.close();
  }
});

it("limits admitted attempts before handing the stream to the setup handler", async () => {
  const handler = vi.fn<Parameters<typeof startLocalBootstrapTransport>[1]>(
    (_request, response) => response.writeHead(204).end(),
  );
  const local = await startLocalBootstrapTransport({ host, port: 0 }, handler);
  if (!local) throw new Error("Expected an explicit fixture listener");
  const origin = `http://${host}:${local.port}`;
  try {
    for (let i = 0; i < 6; i++) {
      expect(
        (await send(local.port, { Origin: "http://localhost" })).status,
      ).toBe(403);
    }
    for (let i = 0; i < 5; i++) {
      expect((await send(local.port, { Origin: origin })).status).toBe(204);
    }
    const sixth = await send(local.port, { Origin: origin });
    expect(sixth).toMatchObject({ status: 429, cache: "no-store" });
    expect(Number(sixth.retryAfter)).toBeGreaterThan(0);
    expect(Number(sixth.retryAfter)).toBeLessThanOrEqual(30);
    expect(handler).toHaveBeenCalledTimes(5);
  } finally {
    await local.close();
  }
});
