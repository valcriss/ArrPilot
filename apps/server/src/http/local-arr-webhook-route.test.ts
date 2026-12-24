import { createServer, request } from "node:http";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createArrWebhookHints } from "../application/arr-webhook-hints.js";
import {
  arrWebhookPrefix,
  createLocalArrWebhookRoute,
} from "./local-arr-webhook-route.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  secret = "ab".repeat(32);
test("real HTTP loopback: secret header, routing, bounds, duplicate deliveries and isolated source only", async () => {
  const binding = {
    sourceId: source,
    activationId,
    kind: "sonarr" as const,
    version: "4.0.20.3014",
  };
  const publish = vi.fn(),
    reconcile = vi.fn(async () => null);
  const hints = createArrWebhookHints({
    find: (id) =>
      id === source
        ? {
            activationId,
            secretSha256: createHash("sha256").update(secret).digest("hex"),
          }
        : null,
    readBinding: async () => binding,
    reconcile,
    publish,
  });
  const server = createServer((q, s) => void route(q, s));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("fixture");
  const route = createLocalArrWebhookRoute(address.port, hints);
  const url = "http://127.0.0.1:" + address.port + arrWebhookPrefix + source;
  const send = async (
    body: string,
    headers: Record<string, string> = {},
    suffix = "",
  ) => {
    const r = await fetch(url + suffix, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-ArrPilot-Webhook-Secret": secret,
        ...headers,
      },
      body,
    });
    expect(await r.text()).toBe("");
    return r.status;
  };
  try {
    expect(await send('{"eventType":"Test","series":{"id":1}}')).toBe(204);
    expect(
      await send('{"eventType":"Test"}', {
        "X-ArrPilot-Webhook-Secret": "00".repeat(32),
      }),
    ).toBe(401);
    expect(
      await send('{"eventType":"Test"}', { "X-Forwarded-For": "127.0.0.1" }),
    ).toBe(403);
    expect(
      await send(
        "{}",
        "" as unknown as Record<string, string>,
        "?secret=ignored",
      ),
    ).toBe(404);
    expect(await send("{bad")).toBe(400);
    expect(await send("x".repeat(65537))).toBe(413);
    expect(await send("{}", { "Content-Type": "text/plain" })).toBe(415);
    const event =
      '{"eventType":"Download","series":{"id":1,"path":"/PRIVATE"},"applicationUrl":"https://external.invalid"}';
    expect(await send(event)).toBe(202);
    expect(await send(event)).toBe(204);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledWith(
      { ...binding, category: "transfer", nativeId: 1 },
      expect.any(AbortSignal),
    );
    const duplicate = await new Promise<number>((resolve, reject) => {
      const req = request(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": "2",
            "X-ArrPilot-Webhook-Secret": [secret, secret],
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode!);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(duplicate).toBe(401);
  } finally {
    server.close();
    server.closeAllConnections();
    await hints.close();
  }
});
