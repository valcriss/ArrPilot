import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  maxNativeCalendarObservationBytes,
  privateNativeCalendarObservationPath,
} from "../application/private-native-calendar-observation.js";
import { projectBoundedMovieStream } from "../application/bounded-movie-projection.js";
import {
  ArrReadBodyLimit,
  createLocalVerifiedArrChannel,
  maxVerifiedArrReadBytes,
} from "./local-verified-arr-channel.js";

const address = "127.0.0.1";
const identity = "transport.fixture.invalid";
const deadline = () => AbortSignal.timeout(3000);

test("only an independently trusted TLS peer receives one bounded read", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-channel-"));
  const seen: string[] = [];
  let server: ReturnType<typeof createServer> | undefined;
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=" + identity,
        "-addext",
        "subjectAltName=DNS:" + identity,
        "-keyout",
        "test.key",
        "-out",
        "test.pem",
      ],
      { cwd: dir, timeout: 5000, stdio: "ignore" },
    );
    const [key, cert] = await Promise.all([
      readFile(join(dir, "test.key"), "utf8"),
      readFile(join(dir, "test.pem"), "utf8"),
    ]);
    server = createServer({ key, cert }, (req, res) => {
      seen.push(req.url ?? "");
      expect(req.headers["x-api-key"]).toBe("fixture-only-key");
      switch (req.url) {
        case "/fixture/api/v3/movie":
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify(
              Array.from({ length: 10_000 }, (_, i) => ({
                id: i + 1,
                title: "x".repeat(150),
              })),
            ),
          );
          break;
        case "/cancel/api/v3/movie":
          res
            .writeHead(200, { "content-type": "application/json" })
            .write('[{"id":1},');
          break;
        case "/redirect/api/v3/movie":
        case "/redirect":
          res.writeHead(302, { location: "/must-not-read" }).end();
          break;
        case "/oversized":
          res
            .writeHead(200, {
              "content-length": 55,
              "content-type": "application/json",
            })
            .end("x".repeat(55));
          break;
        case "/stream":
          res.writeHead(200, { "content-type": "application/json" });
          res.write("x".repeat(20));
          res.end("x".repeat(20));
          break;
        default:
          res.writeHead(200, { "content-type": "application/json" }).end("{}");
      }
    });
    const ready = once(server, "listening");
    server.listen(0, address);
    await ready;
    const local = server.address();
    if (local === null || typeof local === "string")
      throw new Error("Unusable fixture");
    const target = { address, port: local.port, identity, secure: true };
    const open = createLocalVerifiedArrChannel(cert);
    const input = {
      method: "GET" as const,
      authority: identity + ":" + local.port,
      path: "/good",
      headers: {
        Accept: "application/json" as const,
        "X-Api-Key": "fixture-only-key",
      },
    };
    await expect(
      open({ ...target, secure: false }, deadline()),
    ).rejects.toThrow("unavailable");
    await expect(
      open({ ...target, address: identity }, deadline()),
    ).rejects.toThrow("unavailable");
    await expect(open({ ...target, port: 0 }, deadline())).rejects.toThrow(
      "unavailable",
    );
    await expect(
      open({ ...target, identity: "another.fixture.invalid" }, deadline()),
    ).rejects.toThrow("unavailable");
    await expect(open(target, AbortSignal.abort())).rejects.toThrow();
    await expect(
      createLocalVerifiedArrChannel()(target, deadline()),
    ).rejects.toThrow("unavailable");
    expect(seen).toEqual([]);

    const first = await open(target, deadline());
    try {
      await expect(
        first.exchange({ ...input, path: "//outside.invalid" }, 32, deadline()),
      ).rejects.toThrow("unavailable");
      await expect(first.exchange(input, 0, deadline())).rejects.toThrow(
        "unavailable",
      );
      expect(maxVerifiedArrReadBytes).toBe(1024 * 1024);
      await expect(
        first.exchange(input, maxVerifiedArrReadBytes + 1, deadline()),
      ).rejects.toThrow("unavailable");
      expect(seen).toEqual([]);
      expect(await first.exchange(input, 32, deadline())).toEqual({
        status: 200,
        contentType: "application/json",
        body: Buffer.from("{}"),
      });
      await expect(first.exchange(input, 32, deadline())).rejects.toThrow(
        "unavailable",
      );
    } finally {
      first.close();
    }
    // Native calendar regression: application budget must fit the actual TLS
    // channel. Previously a 2 MiB request was refused before any GET.
    const calendarPath = privateNativeCalendarObservationPath("Sonarr", {
      kind: "near",
      slot: 1,
      from: "2026-12-01",
      to: "2026-12-30",
    });
    expect(calendarPath).not.toBeNull();
    const calendar = await open(target, deadline());
    try {
      expect(
        await calendar.exchange(
          { ...input, path: calendarPath! },
          maxNativeCalendarObservationBytes,
          deadline(),
        ),
      ).toEqual({
        status: 200,
        contentType: "application/json",
        body: Buffer.from("{}"),
      });
    } finally {
      calendar.close();
    }
    const redirected = await open(target, deadline());
    try {
      expect(
        await redirected.exchange(
          { ...input, path: "/redirect" },
          32,
          deadline(),
        ),
      ).toEqual({
        status: 302,
        contentType: "",
        body: Buffer.alloc(0),
      });
    } finally {
      redirected.close();
    }
    for (const path of ["/oversized", "/stream"]) {
      const bounded = await open(target, deadline());
      try {
        await expect(
          bounded.exchange({ ...input, path }, 32, deadline()),
        ).rejects.toBeInstanceOf(ArrReadBodyLimit);
      } finally {
        bounded.close();
      }
    }
    const movies = await open(target, deadline());
    const movieInput = { ...input, path: "/fixture/api/v3/movie" };
    const project = (row: unknown) =>
      row &&
      typeof row === "object" &&
      "id" in row &&
      typeof row.id === "number"
        ? { id: row.id }
        : null;
    const controller = new AbortController();
    const receive = (chunks: AsyncIterable<Uint8Array>, type: string) => {
      expect(type).toBe("application/json");
      return projectBoundedMovieStream(chunks, project, controller.signal);
    };
    try {
      for (const path of ["/other", "/../api/v3/movie", "/api/v3/movie?id=3"]) {
        await expect(
          movies.exchangeMovieStream({ ...input, path }, deadline(), receive),
        ).rejects.toThrow();
      }
      const result = await movies.exchangeMovieStream(
        movieInput,
        deadline(),
        receive,
      );
      expect(result).toHaveLength(10_000);
      expect(result.at(-1)).toEqual({ id: 10_000 });
      await expect(
        movies.exchange(movieInput, 32, deadline()),
      ).rejects.toThrow();
    } finally {
      movies.close();
    }
    const limited = await open(target, deadline());
    try {
      await expect(
        limited.exchange(movieInput, 1024 * 1024, deadline()),
      ).rejects.toBeInstanceOf(ArrReadBodyLimit);
    } finally {
      limited.close();
    }
    const noRedirect = await open(target, deadline());
    try {
      await expect(
        noRedirect.exchangeMovieStream(
          { ...input, path: "/redirect/api/v3/movie" },
          deadline(),
          receive,
        ),
      ).rejects.toThrow();
    } finally {
      noRedirect.close();
    }
    const cancelled = await open(target, deadline());
    try {
      await expect(
        cancelled.exchangeMovieStream(
          { ...input, path: "/cancel/api/v3/movie" },
          controller.signal,
          async (chunks) => {
            for await (const chunk of chunks) {
              expect(chunk.byteLength).toBeGreaterThan(0);
              controller.abort();
            }
          },
        ),
      ).rejects.toThrow();
    } finally {
      cancelled.close();
    }
    expect(seen).toEqual([
      "/good",
      calendarPath,
      "/redirect",
      "/oversized",
      "/stream",
      "/fixture/api/v3/movie",
      "/fixture/api/v3/movie",
      "/redirect/api/v3/movie",
      "/cancel/api/v3/movie",
    ]);
  } finally {
    if (server) {
      const openServer = server;
      await new Promise<void>((done) => {
        openServer.close(() => done());
        openServer.closeAllConnections();
      });
    }
    await rm(dir, { recursive: true, force: true });
  }
});
