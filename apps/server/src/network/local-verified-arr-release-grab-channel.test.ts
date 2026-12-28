import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  createLocalVerifiedReleaseGrabChannel,
  maxReleaseGrabResponseBytes,
} from "./local-verified-arr-release-grab-channel.js";
import { projectReleaseGrabAcceptance } from "../application/verified-release-grab-transport.js";

test("isolated TLS release POST sends only fresh opaque native cache key, never follows URL or retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-grab-channel-"));
  const identity = "grab.fixture.invalid",
    address = "127.0.0.1";
  const seen: {
    method: string | undefined;
    path: string | undefined;
    body: unknown;
    key: string | undefined;
  }[] = [];
  const deadline = () => AbortSignal.timeout(6000);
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
      req.on("data", (c) => chunks.push(Buffer.from(c)));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString()) as unknown;
        seen.push({
          method: req.method,
          path: req.url,
          body,
          key: req.headers["x-api-key"] as string | undefined,
        });
        if (req.url === "/redirect/api/v3/release")
          res.writeHead(302, { location: "/evil" }).end();
        else if (req.url === "/oversized/api/v3/release")
          res
            .writeHead(200, {
              "content-type": "application/json",
              "content-length": maxReleaseGrabResponseBytes + 1,
            })
            .end("x".repeat(maxReleaseGrabResponseBytes + 1));
        else
          res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(body));
      });
    });
    const ready = once(server, "listening");
    server.listen(0, address);
    await ready;
    const local = server.address();
    if (!local || typeof local === "string") throw Error("fixture");
    const dial = { address, identity, port: local.port, secure: true };
    const open = createLocalVerifiedReleaseGrabChannel(cert);
    const payload = {
      guid: "https://opaque.fixture.invalid/never-fetch?secret=fictitious",
      indexerId: 7,
    };
    const req = {
      authority: identity + ":" + local.port,
      path: "/fixture/api/v3/release",
      apiKey: "fictional-token",
      release: payload,
    };
    await expect(
      open({ ...dial, identity: "wrong.fixture.invalid" }, deadline()),
    ).rejects.toThrow();
    await expect(
      createLocalVerifiedReleaseGrabChannel()(dial, deadline()),
    ).rejects.toThrow();
    const c = await open(dial, deadline());
    try {
      for (const invalid of [
        { ...req, path: "/api/v3/command" },
        { ...req, path: "//outside.invalid/api/v3/release" },
        { ...req, path: "/api/v3/release?x=1" },
        { ...req, authority: "outside.invalid" },
        { ...req, release: { ...payload, shouldOverride: true } },
        { ...req, release: { ...payload, guid: "x\ny" } },
        { ...req, release: { ...payload, indexerId: 0 } },
      ])
        await expect(
          c.dispatch(invalid as typeof req, deadline()),
        ).rejects.toThrow("unavailable");
      expect(seen).toEqual([]);
    } finally {
      c.close();
    }
    const redirect = await open(dial, deadline());
    try {
      expect(
        await redirect.dispatch(
          { ...req, path: "/redirect/api/v3/release" },
          deadline(),
        ),
      ).toMatchObject({ status: 302, body: Buffer.alloc(0) });
    } finally {
      redirect.close();
    }
    const big = await open(dial, deadline());
    try {
      await expect(
        big.dispatch({ ...req, path: "/oversized/api/v3/release" }, deadline()),
      ).rejects.toThrow("unavailable");
    } finally {
      big.close();
    }
    // The production admission policy deliberately rejects loopback; here
    // test the TLS channel directly against its isolated loopback fixture.
    const final = await open(dial, deadline());
    try {
      const echo = await final.dispatch(req, deadline());
      expect(echo.status).toBe(200);
      expect(
        projectReleaseGrabAcceptance(
          payload,
          JSON.parse(Buffer.from(echo.body).toString("utf8")),
        ),
      ).toEqual({ status: "accepted" });
      await expect(final.dispatch(req, deadline())).rejects.toThrow(
        "unavailable",
      );
    } finally {
      final.close();
    }
    expect(seen.map((r) => [r.method, r.path, r.body])).toEqual([
      ["POST", "/redirect/api/v3/release", payload],
      ["POST", "/oversized/api/v3/release", payload],
      ["POST", "/fixture/api/v3/release", payload],
    ]);
  } finally {
    server?.closeAllConnections();
    if (server?.listening)
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
