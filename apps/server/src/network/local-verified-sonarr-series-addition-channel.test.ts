import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  createLocalVerifiedSeriesAdditionChannel,
  maxSeriesAdditionResponseBytes,
} from "./local-verified-sonarr-series-addition-channel.js";
const identity = "series-addition.fixture.invalid",
  address = "127.0.0.1";
const deadline = () => AbortSignal.timeout(3000);
test("dedicated TLS series addition channel permits only one exact POST, no redirect, arbitrary path or unsafe payload", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-series-channel-"));
  let server: ReturnType<typeof createServer> | undefined;
  const seen: Array<{
    method: string | undefined;
    path: string | undefined;
    body: unknown;
    key: string | string[] | undefined;
    host: string | undefined;
  }> = [];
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
        const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
        seen.push({
          method: req.method,
          path: req.url,
          body,
          key: req.headers["x-api-key"],
          host: req.headers.host,
        });
        if (req.url === "/redirect/api/v3/series")
          res.writeHead(302, { location: "/evil" }).end();
        else if (req.url === "/oversized/api/v3/series")
          res
            .writeHead(201, {
              "content-type": "application/json",
              "content-length": maxSeriesAdditionResponseBytes + 1,
            })
            .end("x".repeat(maxSeriesAdditionResponseBytes + 1));
        else
          res
            .writeHead(201, { "content-type": "application/json" })
            .end(JSON.stringify({ ...(body as object), id: 12 }));
      });
    });
    server.listen(0, address);
    await once(server, "listening");
    const local = server.address();
    if (!local || typeof local === "string") throw Error("fixture");
    const target = { address, identity, port: local.port, secure: true },
      open = createLocalVerifiedSeriesAdditionChannel(cert),
      input = {
        authority: identity + ":" + local.port,
        path: "/fixture/api/v3/series",
        apiKey: "fictional-key",
        command: {
          tvdbId: 420,
          title: "Synthetic series",
          qualityProfileId: 2,
          rootFolderPath: "/fixture/series",
          monitored: false as const,
          seriesType: "anime" as const,
          seasonFolder: true,
          monitorNewItems: "none" as const,
          seasons: [
            { seasonNumber: 0, monitored: false as const },
            { seasonNumber: 1, monitored: false as const },
          ],
          tags: [4],
          addOptions: {
            monitor: "none" as const,
            searchForMissingEpisodes: false as const,
            searchForCutoffUnmetEpisodes: false as const,
          },
        },
      };
    await expect(
      open({ ...target, secure: false }, deadline()),
    ).rejects.toThrow();
    await expect(
      open({ ...target, identity: "other.invalid" }, deadline()),
    ).rejects.toThrow();
    expect(seen).toEqual([]);
    const c = await open(target, deadline());
    try {
      for (const bad of [
        { ...input, path: "/api/v3/command" },
        { ...input, path: "/api/v3/series?x=1" },
        { ...input, path: "/../api/v3/series" },
        { ...input, authority: "other.invalid" },
        { ...input, apiKey: "a\r\nb" },
        { ...input, command: { ...input.command, tvdbId: 0 } },
        {
          ...input,
          command: {
            ...input.command,
            addOptions: {
              ...input.command.addOptions,
              searchForMissingEpisodes: true as never,
            },
          },
        },
        { ...input, command: { ...input.command, path: "/override" } },
      ])
        await expect(c.dispatch(bad, deadline())).rejects.toThrow();
      expect(seen).toEqual([]);
      const result = await c.dispatch(input, deadline());
      expect(result.status).toBe(201);
      expect(JSON.parse(Buffer.from(result.body).toString())).toMatchObject({
        id: 12,
        tvdbId: 420,
      });
      await expect(c.dispatch(input, deadline())).rejects.toThrow();
    } finally {
      c.close();
    }
    expect(seen).toEqual([
      {
        method: "POST",
        path: input.path,
        body: input.command,
        key: input.apiKey,
        host: input.authority,
      },
    ]);
    const redirect = await open(target, deadline());
    try {
      expect(
        (
          await redirect.dispatch(
            { ...input, path: "/redirect/api/v3/series" },
            deadline(),
          )
        ).status,
      ).toBe(302);
    } finally {
      redirect.close();
    }
    const oversize = await open(target, deadline());
    try {
      await expect(
        oversize.dispatch(
          { ...input, path: "/oversized/api/v3/series" },
          deadline(),
        ),
      ).rejects.toThrow();
    } finally {
      oversize.close();
    }
    expect(seen.map((r) => r.path)).toEqual([
      input.path,
      "/redirect/api/v3/series",
      "/oversized/api/v3/series",
    ]);
  } finally {
    if (server)
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
