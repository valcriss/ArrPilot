import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  createLocalVerifiedTargetedSearchChannel,
  maxTargetedSearchResponseBytes,
  type TargetedSearchNativeCommand,
} from "./local-verified-arr-command-channel.js";
const identity = "command.fixture.invalid",
  address = "127.0.0.1";
const deadline = () => AbortSignal.timeout(3000);
test("dedicated TLS channel sends exactly one singleton native search body, never arbitrary POST, redirect or oversize reply", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-command-channel-"));
  const seen: {
    method: string | undefined;
    path: string | undefined;
    body: unknown;
    key: string | undefined;
    host: string | undefined;
  }[] = [];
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
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => {
        seen.push({
          method: req.method,
          path: req.url,
          body: JSON.parse(Buffer.concat(chunks).toString()),
          key: req.headers["x-api-key"] as string | undefined,
          host: req.headers.host,
        });
        if (req.url === "/redirect/api/v3/command")
          res.writeHead(302, { location: "/evil" }).end();
        else if (req.url === "/oversized/api/v3/command")
          res
            .writeHead(201, {
              "content-type": "application/json",
              "content-length": maxTargetedSearchResponseBytes + 1,
            })
            .end("x".repeat(maxTargetedSearchResponseBytes + 1));
        else
          res.writeHead(201, { "content-type": "application/json" }).end("{}");
      });
    });
    server.listen(0, address);
    await once(server, "listening");
    const local = server.address();
    if (!local || typeof local === "string") throw Error("fixture");
    const target = { address, identity, port: local.port, secure: true };
    const open = createLocalVerifiedTargetedSearchChannel(cert);
    const input = {
      authority: identity + ":" + local.port,
      path: "/fixture/api/v3/command",
      apiKey: "fictional-token",
      command: {
        name: "MoviesSearch",
        movieIds: [8],
      } as TargetedSearchNativeCommand,
    };
    await expect(
      open({ ...target, secure: false }, deadline()),
    ).rejects.toThrow();
    await expect(
      open({ ...target, identity: "wrong.fixture.invalid" }, deadline()),
    ).rejects.toThrow();
    await expect(
      createLocalVerifiedTargetedSearchChannel()(target, deadline()),
    ).rejects.toThrow();
    expect(seen).toEqual([]);
    const c = await open(target, deadline());
    try {
      for (const invalid of [
        { ...input, path: "/api/v3/movie" },
        { ...input, path: "//outside.invalid/api/v3/command" },
        { ...input, path: "/api/v3/command?x=1" },
        { ...input, path: "/../api/v3/command" },
        { ...input, authority: "other.invalid" },
        { ...input, apiKey: "a\r\nb" },
        { ...input, command: { name: "RefreshMovie", movieIds: [8] } },
        { ...input, command: { name: "MoviesSearch", movieIds: [8, 9] } },
        {
          ...input,
          command: { name: "MoviesSearch", movieIds: [8], episodeIds: [9] },
        },
        { ...input, command: { name: "EpisodeSearch", episodeIds: [0] } },
      ])
        await expect(
          c.dispatch(invalid as typeof input, deadline()),
        ).rejects.toThrow("unavailable");
      expect(seen).toEqual([]);
      expect(await c.dispatch(input, deadline())).toEqual({
        status: 201,
        contentType: "application/json",
        body: Buffer.from("{}"),
      });
      await expect(c.dispatch(input, deadline())).rejects.toThrow(
        "unavailable",
      );
    } finally {
      c.close();
    }
    const episode = await open(target, deadline());
    try {
      expect(
        await episode.dispatch(
          { ...input, command: { name: "EpisodeSearch", episodeIds: [91] } },
          deadline(),
        ),
      ).toMatchObject({ status: 201 });
    } finally {
      episode.close();
    }
    const redirect = await open(target, deadline());
    try {
      expect(
        await redirect.dispatch(
          { ...input, path: "/redirect/api/v3/command" },
          deadline(),
        ),
      ).toEqual({ status: 302, contentType: "", body: Buffer.alloc(0) });
    } finally {
      redirect.close();
    }
    const big = await open(target, deadline());
    try {
      await expect(
        big.dispatch(
          { ...input, path: "/oversized/api/v3/command" },
          deadline(),
        ),
      ).rejects.toThrow("unavailable");
    } finally {
      big.close();
    }
    expect(seen.map((r) => [r.method, r.path, r.body])).toEqual([
      [
        "POST",
        "/fixture/api/v3/command",
        { name: "MoviesSearch", movieIds: [8] },
      ],
      [
        "POST",
        "/fixture/api/v3/command",
        { name: "EpisodeSearch", episodeIds: [91] },
      ],
      [
        "POST",
        "/redirect/api/v3/command",
        { name: "MoviesSearch", movieIds: [8] },
      ],
      [
        "POST",
        "/oversized/api/v3/command",
        { name: "MoviesSearch", movieIds: [8] },
      ],
    ]);
    expect(
      seen.every((r) => r.key === input.apiKey && r.host === input.authority),
    ).toBe(true);
  } finally {
    if (server) {
      server.closeAllConnections();
      if (server.listening)
        await new Promise<void>((resolve, reject) =>
          server!.close((error) => (error ? reject(error) : resolve())),
        );
    }
    await rm(dir, { recursive: true, force: true });
  }
});
