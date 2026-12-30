import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import {
  productionPwaAsset,
  productionPwaHead,
  productionPwaRegistration,
} from "./production-pwa.js";
import {
  localWebLoginPage,
  productionOAuthLoginPage,
  productionWebLoginPage,
} from "./local-web-login-page.js";

test("production manifest has exact locally served icons, and login hashes the optional registration", () => {
  const manifest = JSON.parse(
    productionPwaAsset("/pwa/manifest.webmanifest")!.body.toString(),
  );
  expect(manifest).toMatchObject({
    name: "ArrPilot",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
  });
  for (const entry of manifest.icons) {
    const icon = productionPwaAsset(entry.src)!;
    expect(icon.contentType).toBe("image/png");
    expect(icon.body.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const width = Number(entry.sizes.split("x")[0]);
    expect(icon.body.readUInt32BE(16)).toBe(width);
    expect(icon.body.readUInt32BE(20)).toBe(width);
  }
  expect(productionPwaAsset("/pwa/icon-192.png?x=1")).toBeUndefined();
  expect(productionPwaAsset(undefined)).toBeUndefined();
  expect(productionPwaAsset("/pwa/../login")).toBeUndefined();
  expect(productionPwaAsset("/pwa/register.js")!.body.toString()).toBe(
    productionPwaRegistration,
  );
  expect(localWebLoginPage).not.toContain(productionPwaHead);
  for (const page of [productionWebLoginPage, productionOAuthLoginPage]) {
    expect(page.html).toContain(productionPwaHead);
    expect(page.html).toContain(productionPwaRegistration);
    const script = /<script>([\s\S]*)<\/script>/u.exec(page.html)![1]!;
    expect(page.policy).toContain(
      "sha256-" + createHash("sha256").update(script).digest("base64"),
    );
    expect(page.policy).toContain("worker-src 'self'");
    expect(page.policy).not.toContain("unsafe-inline");
  }
});

test("worker intercepts safe network-only navigation, never caches, never observes OAuth/API or writes", async () => {
  const listeners = new Map<string, (event: never) => void>();
  const fetcher = vi.fn<() => Promise<Response>>(
    async () =>
      new Response("online private test", {
        headers: { "Cache-Control": "no-store" },
      }),
  );
  const claim = vi.fn(async () => {}),
    skipWaiting = vi.fn(async () => {});
  const code = productionPwaAsset("/pwa-worker.js")!.body.toString();
  expect(code).not.toMatch(
    /caches\.|indexedDB|localStorage|sync\.register|postMessage/u,
  );
  runInNewContext(code, {
    URL,
    Response,
    fetch: fetcher,
    self: {
      location: { origin: "https://arrpilot.example.com" },
      clients: { claim },
      skipWaiting,
      addEventListener: (name: string, handler: never) =>
        listeners.set(name, handler),
    },
  });
  for (const [event, callback] of [
    ["install", skipWaiting],
    ["activate", claim],
  ] as const) {
    const waitUntil = vi.fn();
    listeners.get(event)!({ waitUntil } as never);
    expect(callback).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0]![0];
  }
  async function nav(path: string, method = "GET", mode = "navigate") {
    const respondWith = vi.fn();
    listeners.get("fetch")!({
      request: {
        url: new URL(path, "https://arrpilot.example.com").href,
        method,
        mode,
      },
      respondWith,
    } as never);
    return respondWith.mock.calls[0]?.[0] as Promise<Response> | undefined;
  }
  const online = await nav("/");
  expect(await online?.text()).toBe("online private test");
  fetcher.mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));
  expect((await nav("/login"))?.status).toBe(401);
  fetcher.mockRejectedValueOnce(Error("offline"));
  const off = await nav("/");
  expect(off?.status).toBe(503);
  expect(off?.headers.get("Cache-Control")).toBe("no-store");
  expect(await off?.text()).toContain("Aucune donnée personnelle");
  const calls = fetcher.mock.calls.length;
  for (const path of [
    "/auth",
    "/private-interaction/a",
    "/api/v1/demo/login/password",
    "/mcp",
    "/health/live",
    "/login?redirect=a",
    "https://other.invalid/",
  ])
    expect(await nav(path)).toBeUndefined();
  expect(await nav("/", "POST")).toBeUndefined();
  expect(await nav("/", "GET", "cors")).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(calls);
});
