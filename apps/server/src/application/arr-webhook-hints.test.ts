import { createHash } from "node:crypto";
import { expect, test, vi } from "vitest";
import {
  createArrWebhookHints,
  normalizeArrWebhook,
  type WebhookBinding,
  type WebhookObservation,
  type WebhookHint,
} from "./arr-webhook-hints.js";
import { createArrWebhookBus } from "./arr-webhook-bus.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
const secret = "ab".repeat(32),
  secretSha256 = createHash("sha256").update(secret).digest("hex");
const now = "2026-12-24T05:30:00.000Z";
const body = {
  eventType: "Download",
  movie: {
    id: 1,
    title: "PRIVATE FIXTURE",
    folderPath: "/private/native/path",
  },
  downloadId: "PRIVATE",
  applicationUrl: "https://not-approved.invalid",
};
const base: WebhookBinding = {
  sourceId: source,
  activationId,
  kind: "radarr",
  version: "7.0.3.10918",
};
const observed = (hint: WebhookHint): WebhookObservation => ({
  sourceId: hint.sourceId,
  activationId: hint.activationId,
  category: hint.category,
  observedAt: now,
  api: "reachable",
  queue: "complete-first-page",
  history: "partial-first-page",
  targetFile: "reported",
  causal: "not-established",
});
function fixture() {
  let binding: WebhookBinding | null = base,
    time = 100;
  const reconcile = vi.fn(async (h: WebhookHint, signal: AbortSignal) => {
      if (signal.aborted) throw Error("aborted");
      return observed(h);
    }),
    publish = vi.fn(),
    find = vi.fn((id: string) =>
      id === source ? { activationId, secretSha256 } : null,
    ),
    readBinding = vi.fn(async () => binding);
  const hints = createArrWebhookHints({
    find,
    readBinding,
    reconcile,
    publish,
    clock: () => time,
  });
  return {
    hints,
    reconcile,
    publish,
    readBinding,
    set: (v: WebhookBinding | null) => (binding = v),
    advance: (ms: number) => (time += ms),
    send: (raw: unknown = body, token: unknown = secret) =>
      hints.accept(source, token, async () => raw),
  };
}
const flushed = () => new Promise<void>((resolve) => setImmediate(resolve));
test("normalizes exact vendor event names and media kinds; paths, reported data and URLs never become a capability", () => {
  expect(normalizeArrWebhook("radarr", body)).toEqual({
    category: "transfer",
    nativeId: 1,
  });
  expect(
    normalizeArrWebhook("sonarr", {
      eventType: "Grab",
      series: { id: 8 },
      episodes: [{ id: 7 }],
    }),
  ).toEqual({ category: "transfer", nativeId: 8 });
  expect(
    normalizeArrWebhook("sonarr", {
      eventType: "SeriesDelete",
      series: { id: 8 },
    }),
  ).toEqual({ category: "catalogue", nativeId: 8 });
  expect(
    normalizeArrWebhook("radarr", {
      eventType: "Health",
      healthIssue: "untrusted",
    }),
  ).toEqual({ category: "health" });
  expect(
    normalizeArrWebhook("radarr", { eventType: "Test", movie: { id: 1 } }),
  ).toEqual({ category: "test" });
  for (const p of [
    { ...body, eventType: "download" },
    { ...body, eventType: "SeriesAdd" },
    { ...body, series: { id: 1 } },
    { ...body, movie: { id: 0 } },
    { eventType: "Rename" },
    { eventType: "Health", movie: { id: 1 } },
    null,
  ])
    expect(normalizeArrWebhook("radarr", p)).toBeNull();
  expect(normalizeArrWebhook("sonarr", body)).toBeNull();
});
test("auth before body, source identity/version/activation before and after bounded read, test no work", async () => {
  const f = fixture(),
    read = vi.fn(async () => body);
  expect(await f.hints.accept(source, "00".repeat(32), read)).toBe("denied");
  expect(
    await f.hints.accept(
      "arr-22222222-2222-4333-8444-555555555555",
      secret,
      read,
    ),
  ).toBe("denied");
  expect(await f.hints.accept(source, undefined, read)).toBe("denied");
  expect(read).not.toHaveBeenCalled();
  expect(f.readBinding).not.toHaveBeenCalled();
  f.set({ ...base, version: "7.0.9.9" });
  expect(await f.hints.accept(source, secret, read)).toBe("denied");
  f.set(base);
  expect(await f.send({ eventType: "Test", movie: { id: 1 } })).toBe("test");
  expect(f.reconcile).not.toHaveBeenCalled();
  expect(
    await f.hints.accept(source, secret, async () => {
      f.set(null);
      return body;
    }),
  ).toBe("denied");
  f.set({ ...base, activationId: "22222222-2222-4222-8222-222222222222" });
  expect(await f.hints.accept(source, secret, read)).toBe("denied");
  await f.hints.close();
});
test("deduplicates authenticated retransmissions, limits active work, reports only safe fresh independent observations", async () => {
  const f = fixture();
  let done: ((v: WebhookObservation) => void) | undefined;
  f.reconcile.mockImplementationOnce(
    (h) =>
      new Promise((r) => {
        done = () => r(observed(h));
      }),
  );
  expect(await f.send()).toBe("accepted");
  await flushed();
  expect(await f.send()).toBe("duplicate");
  expect(await f.send({ ...body, eventType: "Grab" })).toBe("limited");
  expect(f.reconcile).toHaveBeenCalledWith(
    { ...base, category: "transfer", nativeId: 1 },
    expect.any(AbortSignal),
  );
  expect(JSON.stringify(f.reconcile.mock.calls)).not.toContain("PRIVATE");
  done!(observed({ ...base, category: "transfer" }));
  await flushed();
  expect(f.publish).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(f.publish.mock.calls)).not.toContain("PRIVATE");
  f.advance(300001);
  expect(await f.send()).toBe("accepted");
  await flushed();
  expect(f.reconcile).toHaveBeenCalledTimes(2);
  for (let i = 0; i < 11; i++)
    expect(await f.send({ eventType: "Test", movie: { id: 1 } })).toBe("test");
  expect(await f.send()).toBe("limited");
  await f.hints.close();
  expect(await f.send()).toBe("unavailable");
});
test("revoked binding, changed activation, invalid observation, and shutdown suppress publication", async () => {
  const f = fixture();
  f.reconcile.mockImplementationOnce(async (h) => {
    f.set(null);
    return observed(h);
  });
  expect(await f.send()).toBe("accepted");
  await flushed();
  expect(f.publish).not.toHaveBeenCalled();
  f.set(base);
  f.advance(300001);
  f.reconcile.mockImplementationOnce(
    async (h) =>
      ({
        ...observed(h),
        causal: "established",
      }) as unknown as WebhookObservation,
  );
  expect(await f.send()).toBe("accepted");
  await flushed();
  expect(f.publish).not.toHaveBeenCalled();
  f.advance(300001);
  let aborted = false;
  f.reconcile.mockImplementationOnce(
    (h, signal) =>
      new Promise((resolve) =>
        signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            resolve(observed(h));
          },
          { once: true },
        ),
      ),
  );
  expect(await f.send()).toBe("accepted");
  await flushed();
  await f.hints.close();
  expect(aborted).toBe(true);
  expect(f.publish).not.toHaveBeenCalled();
});
test("bounded bus rejects forged fields, reads only matching activation and erases on shutdown", () => {
  const bus = createArrWebhookBus(),
    value = observed({ ...base, category: "transfer" });
  bus.publish(value);
  expect(bus.read(source, activationId)).toEqual(value);
  expect(bus.read(source, "other")).toBeNull();
  bus.publish({ ...value, raw: "PRIVATE" } as WebhookObservation);
  expect(JSON.stringify(bus.read(source, activationId))).not.toContain(
    "PRIVATE",
  );
  bus.clear();
  expect(bus.read(source, activationId)).toBeNull();
});

test("across configured sources no more than four native re-reads in parallel", async () => {
  const bindings = Array.from({ length: 5 }, (_, i) => ({
    ...base,
    sourceId: "arr-00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
  }));
  const secrets = bindings.map((_, i) => String(i).repeat(64));
  const pending = vi.fn((hint: WebhookHint, signal: AbortSignal) => {
    expect(hint.category).toBe("transfer");
    return new Promise<null>((r) =>
      signal.addEventListener("abort", () => r(null), { once: true }),
    );
  });
  const hints = createArrWebhookHints({
    find: (id) => {
      const index = bindings.findIndex((b) => b.sourceId === id);
      return index < 0
        ? null
        : {
            activationId,
            secretSha256: createHash("sha256")
              .update(secrets[index]!)
              .digest("hex"),
          };
    },
    readBinding: async (id) => bindings.find((b) => b.sourceId === id) ?? null,
    reconcile: pending,
    publish: vi.fn(),
  });
  for (let i = 0; i < 4; i++)
    expect(
      await hints.accept(bindings[i]!.sourceId, secrets[i], async () => body),
    ).toBe("accepted");
  expect(
    await hints.accept(bindings[4]!.sourceId, secrets[4], async () => body),
  ).toBe("limited");
  await flushed();
  expect(pending).toHaveBeenCalledTimes(4);
  await hints.close();
});
