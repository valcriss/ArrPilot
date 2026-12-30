import { EventEmitter } from "node:events";
import { beforeEach, expect, test, vi } from "vitest";
import {
  chatgptMetadataDocument,
  chatgptRedirect,
} from "../application/production-oauth-client-policy.js";
import { createProductionClientMetadataReader } from "./production-client-metadata-transport.js";
const mock = vi.hoisted(() => ({
  resolve: vi.fn(),
  request: vi.fn(),
  identity: vi.fn(),
  Socket: class {
    authorized = true;
    remoteAddress = "1.1.1.1";
    remotePort = 443;
    getProtocol() {
      return "TLSv1.3";
    }
  },
}));
vi.mock("node:dns/promises", () => ({ resolve4: mock.resolve }));
vi.mock("node:https", () => ({ request: mock.request }));
vi.mock("node:tls", () => ({
  TLSSocket: mock.Socket,
  checkServerIdentity: mock.identity,
}));
const metadata = {
  client_id: chatgptMetadataDocument,
  redirect_uris: [chatgptRedirect],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};
function scenario({
  status = 200,
  headers = { "content-type": "application/json" },
  socket = new mock.Socket(),
  body = JSON.stringify(metadata),
  error = false,
}: {
  status?: number;
  headers?: Record<string, string>;
  socket?: unknown;
  body?: string | Buffer;
  error?: boolean;
} = {}) {
  const req = Object.assign(new EventEmitter(), {
    destroy: vi.fn(),
    end: vi.fn(),
  });
  const res = Object.assign(new EventEmitter(), {
    statusCode: status,
    headers,
    socket,
    destroy: vi.fn(),
  });
  mock.request.mockImplementationOnce(
    (_options: unknown, reply: (res: unknown) => void) => {
      req.end.mockImplementation(() =>
        queueMicrotask(() => {
          if (error) {
            req.emit("error", Error("network"));
            return;
          }
          reply(res);
          if (!res.destroy.mock.calls.length) {
            res.emit("data", Buffer.from(body));
            res.emit("end");
          }
        }),
      );
      return req;
    },
  );
  return { req, res };
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.resolve.mockResolvedValue(["1.1.1.1"]);
});
test("direct production HTTPS transport pins validated address, TLS hostname and exact document", async () => {
  const s = scenario();
  const reader = createProductionClientMetadataReader();
  const result = await reader.fetch(chatgptMetadataDocument, { method: "GET" });
  expect(JSON.parse(await result.text()).client_id).toBe(
    chatgptMetadataDocument,
  );
  expect(mock.resolve).toHaveBeenCalledWith("chatgpt.com");
  expect(mock.request).toHaveBeenCalledWith(
    expect.objectContaining({
      host: "1.1.1.1",
      port: 443,
      servername: "chatgpt.com",
      path: "/oauth/client.json",
      agent: false,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    }),
    expect.any(Function),
  );
  expect(s.req.destroy).not.toHaveBeenCalled();
});
test("redirect, wrong peer, TLS failure, unexpected type/encoding/length or malformed body all fail closed", async () => {
  const wrong = new mock.Socket();
  wrong.remoteAddress = "8.8.8.8";
  const untrusted = new mock.Socket();
  untrusted.authorized = false;
  const wrongPort = new mock.Socket();
  wrongPort.remotePort = 80;
  for (const options of [
    { status: 302, headers: { location: "https://other.invalid" } },
    { socket: {} },
    { socket: wrong },
    { socket: untrusted },
    { socket: wrongPort },
    { headers: { "content-type": "text/plain" } },
    {
      headers: {
        "content-type": "application/json",
        "content-encoding": "gzip",
      },
    },
    {
      headers: { "content-type": "application/json", "content-length": "9000" },
    },
    { headers: { "content-type": "application/json", "content-length": "1" } },
    { body: "a".repeat(4097) },
    { body: "" },
    { body: "{" },
    { body: Buffer.from([0xff]) },
    { error: true },
  ]) {
    const s = scenario(options);
    await expect(
      createProductionClientMetadataReader().fetch(chatgptMetadataDocument, {
        method: "GET",
      }),
    ).rejects.toThrow("refused");
    expect(s.req.destroy).toHaveBeenCalled();
  }
  expect(mock.request).toHaveBeenCalledTimes(14);
});
