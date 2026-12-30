import { expect, test, vi } from "vitest";
import {
  chatgptMetadataDocument,
  chatgptRedirect,
} from "../application/production-oauth-client-policy.js";
import {
  createProductionClientMetadataReader,
  isGlobalMetadataIpv4,
} from "./production-client-metadata-transport.js";
const metadata = {
  client_id: chatgptMetadataDocument,
  redirect_uris: [chatgptRedirect],
  response_types: ["code"],
  grant_types: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
  token_endpoint_auth_method: "private_key_jwt",
  jwks_uri: "https://untrusted.invalid/jwks",
  logo_uri: "https://untrusted.invalid/logo",
};
test("metadata DNS policy refuses reserved, local, mapped, private and ambiguous addresses", () => {
  for (const ip of [
    null,
    1,
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.19.1.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "::ffff:8.8.8.8",
    "2001:4860:4860::8888",
    "010.0.0.1",
  ])
    expect(isGlobalMetadataIpv4(ip)).toBe(false);
  for (const ip of [
    "8.8.8.8",
    "1.1.1.1",
    "100.128.0.1",
    "172.15.0.1",
    "172.32.0.1",
  ])
    expect(isGlobalMetadataIpv4(ip)).toBe(true);
});
test("only exact document can share one bounded fetch, returned projection never contains secondary URL", async () => {
  const resolve = vi.fn(async () => ["1.1.1.1", "8.8.8.8"]),
    retrieve = vi.fn(async () => metadata);
  const reader = createProductionClientMetadataReader({ resolve, retrieve });
  for (const input of [
    null,
    {},
    "https://other.invalid/client.json",
    chatgptMetadataDocument + "?q=1",
    chatgptMetadataDocument + "#fragment",
  ])
    await expect(reader.fetch(input, { method: "GET" })).rejects.toThrow(
      "refused",
    );
  await expect(reader.fetch(chatgptMetadataDocument)).rejects.toThrow(
    "refused",
  );
  await expect(
    reader.fetch(chatgptMetadataDocument, { method: "POST" }),
  ).rejects.toThrow("refused");
  expect(resolve).not.toHaveBeenCalled();
  const responses = await Promise.all([
    reader.fetch(chatgptMetadataDocument, { method: "GET" }),
    reader.fetch(new URL(chatgptMetadataDocument), { method: "GET" }),
  ]);
  expect(resolve).toHaveBeenCalledOnce();
  expect(retrieve).toHaveBeenCalledExactlyOnceWith(
    "1.1.1.1",
    expect.any(AbortSignal),
  );
  for (const response of responses) {
    const text = await response.text();
    expect(text).not.toContain("untrusted.invalid");
    expect(JSON.parse(text).token_endpoint_auth_method).toBe("none");
  }
  await reader.fetch(chatgptMetadataDocument, { method: "GET" });
  expect(resolve).toHaveBeenCalledTimes(2);
});
test("any rejected DNS answer, malformed metadata, or transport failure fails closed without fallback", async () => {
  const retrieve = vi.fn(async () => metadata);
  for (const answers of [
    [],
    ["1.1.1.1", "10.0.0.1"],
    ["1.1.1.1", "1.1.1.1"],
    Array(17).fill("1.1.1.1"),
  ]) {
    const reader = createProductionClientMetadataReader({
      resolve: async () => answers,
      retrieve,
    });
    await expect(
      reader.fetch(chatgptMetadataDocument, { method: "GET" }),
    ).rejects.toThrow("refused");
  }
  expect(retrieve).not.toHaveBeenCalled();
  const reader = createProductionClientMetadataReader({
    resolve: async () => ["1.1.1.1"],
    retrieve: vi
      .fn()
      .mockRejectedValueOnce(Error("raw private marker"))
      .mockResolvedValueOnce({
        ...metadata,
        client_id: "https://other.invalid",
      })
      .mockResolvedValueOnce(metadata),
  });
  await expect(
    reader.fetch(chatgptMetadataDocument, { method: "GET" }),
  ).rejects.toThrow(/^Production client metadata request refused$/u);
  await expect(
    reader.fetch(chatgptMetadataDocument, { method: "GET" }),
  ).rejects.toThrow("refused");
  expect(
    (await reader.fetch(chatgptMetadataDocument, { method: "GET" })).status,
  ).toBe(200);
});
test("one caller's cancellation cannot cancel another admitted reader", async () => {
  let finish!: (value: unknown) => void;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const retrieve = vi.fn(() => pending),
    reader = createProductionClientMetadataReader({
      resolve: async () => ["1.1.1.1"],
      retrieve,
    });
  const abort = new AbortController();
  const first = reader.fetch(chatgptMetadataDocument, {
    method: "GET",
    signal: abort.signal,
  });
  const second = reader.fetch(chatgptMetadataDocument, { method: "GET" });
  abort.abort();
  await expect(first).rejects.toThrow("refused");
  finish(metadata);
  expect((await second).status).toBe(200);
  expect(retrieve).toHaveBeenCalledOnce();
  await expect(
    reader.fetch(chatgptMetadataDocument, {
      method: "GET",
      signal: abort.signal,
    }),
  ).rejects.toThrow("refused");
});
