import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { createProductionPrivateHttpArrReadChannel } from "./production-private-http-arr-read-channel.js";
import { ArrReadBodyLimit } from "./local-verified-arr-channel.js";

// Unit tests simulate the independently observed private peer while using a real
// loopback HTTP server. The isolated native CI test exercises the actual private
// socket without a mock; no private endpoint is contacted here.
const network = vi.hoisted(() => ({
  actual: undefined as typeof connect | undefined,
}));
vi.mock("node:net", async (original) => {
  const actual = await original<typeof import("node:net")>();
  network.actual = actual.connect;
  return { ...actual, connect: vi.fn(actual.connect) };
});
afterEach(() => vi.mocked(connect).mockReset());
const deadline = () => AbortSignal.timeout(2000);
const pin = "192.168.249.17";

function observedPeer(port: number, address = pin) {
  vi.mocked(connect).mockImplementation(() => {
    const socket = network.actual!({ host: "127.0.0.1", port });
    Object.defineProperty(socket, "remoteAddress", {
      configurable: true,
      get: () => address,
    });
    return socket;
  });
}

async function fixture() {
  const hits: {
    path: string;
    method: string;
    key: string | undefined;
    host: string | undefined;
  }[] = [];
  const server = createServer((req, res) => {
    hits.push({
      path: req.url ?? "",
      method: req.method ?? "",
      key: req.headers["x-api-key"] as string | undefined,
      host: req.headers.host,
    });
    res.setHeader("Content-Type", "application/json");
    switch (req.url) {
      case "/redirect":
        res.writeHead(302, { Location: "http://127.0.0.1/no" }).end();
        break;
      case "/length":
        res.writeHead(200, { "Content-Length": "500" }).end("x".repeat(500));
        break;
      case "/chunked":
        res.write("x".repeat(25));
        res.end("x".repeat(25));
        break;
      case "/private/api/v3/movie":
        res.write("[");
        res.end("]");
        break;
      case "/denied/api/v3/movie":
        res.writeHead(403).end();
        break;
      case "/stall":
        res.write("{");
        break;
      default:
        res.end("{}");
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const bound = server.address();
  if (!bound || typeof bound === "string") throw Error("No port");
  const port = bound.port;
  const target = {
    address: pin,
    port,
    identity: "sonarr.fixture.invalid",
    secure: false,
  };
  const approved = {
    method: "GET" as const,
    path: "/status",
    authority: `sonarr.fixture.invalid:${port}`,
    headers: {
      Accept: "application/json" as const,
      "X-Api-Key": "fixture-key",
    },
  };
  const shutdown = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { port, target, approved, hits, shutdown };
}

test("refuses non-private and invalid numeric targets before opening a socket", async () => {
  const open = createProductionPrivateHttpArrReadChannel();
  vi.mocked(connect).mockImplementation(() => {
    throw Error("unexpected dial");
  });
  const target = {
    address: pin,
    port: 8989,
    identity: "sonarr",
    secure: false,
  };
  for (const address of [
    "127.0.0.1",
    "169.254.169.254",
    "8.8.8.8",
    "sonarr",
    "fd00:ec2::254",
    "::1",
  ]) {
    await expect(open({ ...target, address }, deadline())).rejects.toThrow(
      "unavailable",
    );
  }
  await expect(open({ ...target, port: 0 }, deadline())).rejects.toThrow(
    "unavailable",
  );
  await expect(
    open({ ...target, identity: "invalid host" }, deadline()),
  ).rejects.toThrow("unavailable");
  const stop = new AbortController();
  stop.abort();
  await expect(open(target, stop.signal)).rejects.toThrow();
  expect(connect).not.toHaveBeenCalled();
});

test("real loopback HTTP with simulated pinned peer validates authority, one GET, redirect and bounded response", async () => {
  const f = await fixture();
  const open = createProductionPrivateHttpArrReadChannel();
  try {
    observedPeer(f.port, "192.168.249.18");
    await expect(open(f.target, deadline())).rejects.toThrow("unavailable");
    expect(f.hits).toEqual([]);
    observedPeer(f.port);
    let channel = await open(f.target, deadline());
    expect(channel.peer()).toEqual({ address: pin, port: f.port });
    expect(await channel.exchange(f.approved, 1024, deadline())).toEqual({
      status: 200,
      contentType: "application/json",
      body: Buffer.from("{}"),
    });
    await expect(
      channel.exchange(f.approved, 1024, deadline()),
    ).rejects.toThrow("unavailable");
    channel = await open(f.target, deadline());
    expect(
      await channel.exchange(
        { ...f.approved, path: "/redirect" },
        1024,
        deadline(),
      ),
    ).toMatchObject({ status: 302, body: Buffer.alloc(0) });
    for (const path of ["/length", "/chunked"]) {
      channel = await open(f.target, deadline());
      await expect(
        channel.exchange({ ...f.approved, path }, 32, deadline()),
      ).rejects.toBeInstanceOf(ArrReadBodyLimit);
    }
    for (const input of [
      { ...f.approved, authority: "evil.invalid" },
      { ...f.approved, path: "//bad" },
      { ...f.approved, path: "/a/../bad" },
      { ...f.approved, path: "/bad#x" },
    ]) {
      channel = await open(f.target, deadline());
      await expect(channel.exchange(input, 1024, deadline())).rejects.toThrow(
        "unavailable",
      );
    }
    channel = await open(f.target, deadline());
    await expect(channel.exchange(f.approved, 0, deadline())).rejects.toThrow(
      "unavailable",
    );
    channel.close();
    expect(f.hits.map((hit) => hit.path)).toEqual([
      "/status",
      "/redirect",
      "/length",
      "/chunked",
    ]);
    expect(
      f.hits.every(
        (hit) =>
          hit.key === "fixture-key" &&
          hit.host === f.approved.authority &&
          hit.method === "GET",
      ),
    ).toBe(true);
    expect(connect).toHaveBeenLastCalledWith({
      host: pin,
      port: f.port,
      family: 4,
    });
  } finally {
    await f.shutdown();
  }
});

test("movie stream has one exact path and never retries a refused or aborted source", async () => {
  const f = await fixture();
  try {
    observedPeer(f.port);
    const open = createProductionPrivateHttpArrReadChannel();
    let channel = await open(f.target, deadline());
    const receive = async (chunks: AsyncIterable<Uint8Array>) => {
      const parts: Uint8Array[] = [];
      for await (const part of chunks) parts.push(part);
      return Buffer.concat(parts).toString();
    };
    await expect(
      channel.exchangeMovieStream!(
        { ...f.approved, path: "/private/api/v3/movie" },
        deadline(),
        receive,
      ),
    ).resolves.toBe("[]");
    channel = await open(f.target, deadline());
    await expect(
      channel.exchangeMovieStream!(
        { ...f.approved, path: "/private/api/v3/movie?title=other" },
        deadline(),
        receive,
      ),
    ).rejects.toThrow("unavailable");
    channel.close();
    channel = await open(f.target, deadline());
    await expect(
      channel.exchangeMovieStream!(
        { ...f.approved, path: "/denied/api/v3/movie" },
        deadline(),
        receive,
      ),
    ).rejects.toThrow("unavailable");
    channel = await open(f.target, deadline());
    const stop = new AbortController();
    stop.abort();
    await expect(
      channel.exchange(f.approved, 1024, stop.signal),
    ).rejects.toThrow("unavailable");
    expect(f.hits.map((hit) => hit.path)).toEqual([
      "/private/api/v3/movie",
      "/denied/api/v3/movie",
    ]);
  } finally {
    await f.shutdown();
  }
});
