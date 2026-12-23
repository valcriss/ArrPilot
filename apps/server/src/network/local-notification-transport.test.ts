import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import type { DeliveryPayload } from "@arrpilot/database";
import { expect, test, vi } from "vitest";
import {
  parsePrivateNotificationDelivery,
  type PrivateNotificationRoute,
} from "../infrastructure/private-notification-delivery-file.js";
import {
  createLocalNotificationTransport,
  sendNotificationSmtp,
  sendNotificationWebhook,
} from "./local-notification-transport.js";
import { verifyArrTlsSocket } from "./verify-arr-tls-socket.js";

const identity = "notify.fixture.invalid",
  address = "127.0.0.1";
const deadline = () => AbortSignal.timeout(3000);
const allow = async () => true;
const base = {
  id: "bbb00000-1000-4000-8000-000000000001",
  actorId: "fixture-account",
  source: null,
  mode: "daily",
  timeZone: "Europe/Paris",
  hour: 9,
  host: identity,
  address: "10.10.10.10",
};
const payload = (channel: "smtp" | "webhook"): DeliveryPayload => ({
  deliveryId: "bbb00000-1000-4000-8000-000000000002",
  channel,
  mode: "daily",
  windowKey: "daily:2026-12-22",
  items: [
    {
      category: "health",
      code: "native-health-error",
      transition: "opened",
      severity: "critical",
      observedAtMs: 1797970000000,
      candidateVersion: null,
    },
  ],
  truncated: false,
});
const fixtureRoute = (
  port: number,
  inputs: Record<string, unknown>,
): PrivateNotificationRoute => {
  const route = parsePrivateNotificationDelivery({
    version: 1,
    routes: [{ ...base, port, ...inputs }],
  }).routes()[0]!;
  // Only test harness overrides the pin after parsing, with a private CA.
  return { ...route, target: { ...route.target, address } };
};
async function certificate() {
  const dir = await mkdtemp(join(tmpdir(), "notification-tls-"));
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
  return {
    dir,
    key: await readFile(join(dir, "test.key"), "utf8"),
    cert: await readFile(join(dir, "test.pem"), "utf8"),
  };
}
async function verified(port: number, cert: string, signal: AbortSignal) {
  const raw = connect({ host: address, port });
  await once(raw, "connect", { signal });
  const c = await verifyArrTlsSocket(
    raw,
    { address, port, identity, ca: cert },
    signal,
  );
  c.socket.on("error", () => undefined);
  return c;
}
test("a verified webhook posts one minimal HMAC signed payload, never follows redirects; guard stops dispatch", async () => {
  const { dir, key, cert } = await certificate();
  const seen: {
    path: string | undefined;
    method: string | undefined;
    body: string;
    signature: unknown;
    id: unknown;
  }[] = [];
  const server = createServer({ key, cert }, (req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (chunk) => parts.push(Buffer.from(chunk)));
    req.on("end", () => {
      seen.push({
        path: req.url,
        method: req.method,
        body: Buffer.concat(parts).toString(),
        signature: req.headers["x-arrpilot-signature"],
        id: req.headers["idempotency-key"],
      });
      if (req.url === "/redirect")
        res.writeHead(302, { location: "/evil" }).end();
      else res.writeHead(202).end();
    });
  });
  const secret = Buffer.alloc(32, 7),
    p = payload("webhook");
  try {
    server.listen(0, address);
    await once(server, "listening");
    const local = server.address();
    if (!local || typeof local === "string") throw Error("fixture");
    const args = {
      channel: "webhook",
      credentialEnvelope: "fictional-envelope",
      path: "/events",
    };
    let signal = deadline();
    expect(
      await sendNotificationWebhook(
        await verified(local.port, cert, signal),
        fixtureRoute(local.port, args),
        p,
        secret,
        allow,
        signal,
      ),
    ).toEqual({ outcome: "accepted" });
    expect(seen).toEqual([
      {
        path: "/events",
        method: "POST",
        body: JSON.stringify(p),
        signature:
          "sha256=" +
          createHmac("sha256", secret).update(JSON.stringify(p)).digest("hex"),
        id: p.deliveryId,
      },
    ]);
    signal = deadline();
    expect(
      await sendNotificationWebhook(
        await verified(local.port, cert, signal),
        fixtureRoute(local.port, { ...args, path: "/redirect" }),
        p,
        secret,
        allow,
        signal,
      ),
    ).toEqual({ outcome: "unknown" });
    signal = deadline();
    expect(
      await sendNotificationWebhook(
        await verified(local.port, cert, signal),
        fixtureRoute(local.port, args),
        p,
        secret,
        async () => false,
        signal,
      ),
    ).toEqual({ outcome: "cancelled" });
    expect(seen.map((x) => x.path)).toEqual(["/events", "/redirect"]);
  } finally {
    secret.fill(0);
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
test("implicit TLS SMTP uses exact envelope and accepted receipt; ambiguous DATA and revoked guard cannot replay", async () => {
  const { dir, key, cert } = await certificate();
  const sessions: { commands: string[]; message: string[] }[] = [];
  let mode: "accept" | "disconnect" = "accept";
  const server = createTlsServer({ key, cert }, (socket) => {
    const current = { commands: [] as string[], message: [] as string[] };
    sessions.push(current);
    let remaining = "",
      data = false;
    socket.on("error", () => undefined);
    socket.write("220 fixture ready\r\n");
    socket.on("data", (chunk) => {
      remaining += chunk.toString();
      let split: number;
      while ((split = remaining.indexOf("\r\n")) >= 0) {
        const line = remaining.slice(0, split);
        remaining = remaining.slice(split + 2);
        if (data) {
          if (line === ".") {
            data = false;
            if (mode === "disconnect") socket.destroy();
            else socket.write("250 accepted\r\n");
          } else current.message.push(line);
          continue;
        }
        current.commands.push(line);
        if (line.startsWith("EHLO "))
          socket.write("250-fixture\r\n250 AUTH PLAIN\r\n");
        else if (line.startsWith("AUTH PLAIN "))
          socket.write("235 authenticated\r\n");
        else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:"))
          socket.write("250 ok\r\n");
        else if (line === "DATA") {
          data = true;
          socket.write("354 go\r\n");
        } else socket.write("500 invalid\r\n");
      }
    });
  });
  const auth = Buffer.from(
    JSON.stringify({
      username: "fixture-user",
      password: "fictional-password",
    }),
  );
  const p = payload("smtp");
  try {
    server.listen(0, address);
    await once(server, "listening");
    const local = server.address();
    if (!local || typeof local === "string") throw Error("fixture");
    const route = fixtureRoute(local.port, {
      channel: "smtp",
      from: "sender@fixture.invalid",
      to: "recipient@fixture.invalid",
      credentialEnvelope: "fictional-envelope",
    });
    let signal = deadline();
    expect(
      await sendNotificationSmtp(
        await verified(local.port, cert, signal),
        route,
        p,
        auth,
        allow,
        signal,
      ),
    ).toEqual({ outcome: "accepted" });
    expect(sessions[0]?.commands).toEqual([
      "EHLO arrpilot.local",
      "AUTH PLAIN " +
        Buffer.from("\0fixture-user\0fictional-password").toString("base64"),
      "MAIL FROM:<sender@fixture.invalid>",
      "RCPT TO:<recipient@fixture.invalid>",
      "DATA",
    ]);
    expect(sessions[0]?.message.join("\r\n")).toContain(
      "Message-ID: <" + p.deliveryId + "@arrpilot.local>",
    );
    expect(sessions[0]?.message.join("\r\n")).toContain(
      "native-health-error opened critical",
    );
    mode = "disconnect";
    signal = deadline();
    expect(
      await sendNotificationSmtp(
        await verified(local.port, cert, signal),
        route,
        p,
        null,
        allow,
        signal,
      ),
    ).toEqual({ outcome: "unknown" });
    signal = deadline();
    let checks = 0;
    expect(
      await sendNotificationSmtp(
        await verified(local.port, cert, signal),
        route,
        p,
        null,
        async () => ++checks < 4,
        signal,
      ),
    ).toEqual({ outcome: "cancelled" });
    expect(sessions[2]?.commands).toContain("DATA");
    expect(sessions[2]?.message).toEqual([]);
  } finally {
    auth.fill(0);
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("synthetic delivery test cannot be disguised as an event or include actual incident data", async () => {
  const route = fixtureRoute(443, {
    channel: "webhook",
    path: "/events",
    credentialEnvelope: "fictional-envelope",
  });
  const connectTls = vi.fn(async () => {
    throw Error("fixture no network");
  });
  const transport = createLocalNotificationTransport(
    () => Buffer.alloc(32, 7),
    connectTls,
  );
  const event = payload("webhook");
  const synthetic = {
    ...event,
    windowKey: "test",
    items: [
      {
        ...event.items[0]!,
        category: "system" as const,
        code: "delivery-test" as const,
        transition: "available" as const,
        severity: "info" as const,
      },
    ],
  };
  const signal = deadline();
  expect(
    await transport(route, { ...event, windowKey: "test" }, allow, signal),
  ).toEqual({ outcome: "unavailable", retryable: false });
  expect(
    await transport(route, { ...synthetic, windowKey: "event" }, allow, signal),
  ).toEqual({ outcome: "unavailable", retryable: false });
  expect(
    await transport(route, { ...synthetic, truncated: true }, allow, signal),
  ).toEqual({ outcome: "unavailable", retryable: false });
  expect(connectTls).not.toHaveBeenCalled();
  expect(await transport(route, synthetic, async () => false, signal)).toEqual({
    outcome: "cancelled",
  });
  expect(connectTls).not.toHaveBeenCalled();
});
