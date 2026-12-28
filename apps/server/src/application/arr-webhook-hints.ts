import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";

export const arrWebhookSource = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const activation = z.uuidv4();
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const id = z.int().positive().max(2147483647);
const native = z.object({
  eventType: z.enum([
    "Test",
    "Grab",
    "Download",
    "Rename",
    "SeriesAdd",
    "SeriesDelete",
    "EpisodeFileDelete",
    "MovieDelete",
    "MovieFileDelete",
    "MovieAdded",
    "Health",
    "ApplicationUpdate",
    "HealthRestored",
    "ManualInteractionRequired",
  ]),
  series: z.object({ id }).optional(),
  movie: z.object({ id }).optional(),
});
export type WebhookBinding = Readonly<{
  sourceId: string;
  activationId: string;
  kind: "sonarr" | "radarr";
  version: string;
}>;
const supported = { sonarr: "4.0.20.3014", radarr: "7.0.3.10918" } as const;
export function supportsArrWebhookBinding(binding: WebhookBinding) {
  return (
    Object.hasOwn(supported, binding.kind) &&
    binding.version === supported[binding.kind]
  );
}
export type WebhookHint = Readonly<{
  sourceId: string;
  activationId: string;
  kind: WebhookBinding["kind"];
  version: string;
  category: "transfer" | "catalogue" | "health";
  nativeId?: number;
}>;
export type WebhookRouteAdmission =
  | "accepted"
  | "duplicate"
  | "test"
  | "denied"
  | "invalid"
  | "limited"
  | "unavailable";
const coverage = z.enum([
  "complete-first-page",
  "partial-first-page",
  "unverified",
  "not-checked",
]);
export const webhookObservation = z
  .strictObject({
    sourceId: arrWebhookSource,
    activationId: activation,
    category: z.enum(["transfer", "catalogue", "health"]),
    observedAt: z.iso.datetime(),
    api: z.enum(["reachable", "unverified"]),
    queue: coverage,
    history: coverage,
    targetFile: z.enum(["reported", "none", "unverified", "not-checked"]),
    causal: z.literal("not-established"),
  })
  .refine(
    (value) =>
      value.category !== "health" ||
      (value.queue === "not-checked" &&
        value.history === "not-checked" &&
        value.targetFile === "not-checked"),
  );
export type WebhookObservation = Readonly<z.infer<typeof webhookObservation>>;
export type PublicWebhookSummary = Omit<
  WebhookObservation,
  "sourceId" | "activationId"
>;
export function normalizeArrWebhook(
  kind: WebhookBinding["kind"],
  raw: unknown,
):
  | { category: "test" }
  | { category: WebhookHint["category"]; nativeId?: number }
  | null {
  const value = native.safeParse(raw);
  if (!value.success) return null;
  const { eventType, series, movie } = value.data;
  if (
    kind === "sonarr"
      ? movie !== undefined ||
        ["MovieDelete", "MovieFileDelete", "MovieAdded"].includes(eventType)
      : series !== undefined ||
        ["SeriesAdd", "SeriesDelete", "EpisodeFileDelete"].includes(eventType)
  )
    return null;
  if (eventType === "Test") return { category: "test" };
  if (["Health", "HealthRestored", "ApplicationUpdate"].includes(eventType))
    return series || movie ? null : { category: "health" };
  const nativeId = kind === "sonarr" ? series?.id : movie?.id;
  if (nativeId === undefined) return null;
  return {
    category: ["Grab", "Download", "ManualInteractionRequired"].includes(
      eventType,
    )
      ? "transfer"
      : "catalogue",
    nativeId,
  };
}

type Options = {
  find: (
    source: string,
  ) => Readonly<{ activationId: string; secretSha256: string }> | null;
  readBinding: (source: string) => Promise<WebhookBinding | null>;
  reconcile: (
    hint: WebhookHint,
    signal: AbortSignal,
  ) => Promise<WebhookObservation | null>;
  publish: (observation: WebhookObservation) => void;
  clock?: () => number;
};
/** An installation-local, bounded bus of refresh hints. No payload, raw secret
 * or download path survives admission. No caller-supplied URL or write method.
 * No webhook is a receipt, proof of import or authorization. Polling is separate. */
export function createArrWebhookHints(options: Options) {
  const clock = options.clock ?? (() => performance.now());
  const controller = new AbortController();
  const hmacKey = randomBytes(32);
  const dummy = Buffer.alloc(32, 0);
  const sources = new Map<
    string,
    {
      activationId: string;
      minute: number;
      requests: number;
      seen: Map<string, number>;
      pending?: Promise<void>;
    }
  >();
  const validBinding = (
    source: string,
    expected: string,
    binding: WebhookBinding | null,
  ): binding is WebhookBinding =>
    binding !== null &&
    binding.sourceId === source &&
    binding.activationId === expected &&
    supportsArrWebhookBinding(binding);
  function authenticate(source: string, secret: unknown) {
    if (
      controller.signal.aborted ||
      !arrWebhookSource.safeParse(source).success ||
      typeof secret !== "string" ||
      !sha.safeParse(secret).success
    )
      return false;
    const pin = options.find(source);
    const expected =
      pin && sha.safeParse(pin.secretSha256).success
        ? Buffer.from(pin.secretSha256, "hex")
        : dummy;
    const digest = createHash("sha256").update(secret, "utf8").digest();
    try {
      return timingSafeEqual(expected, digest) && pin !== null;
    } finally {
      digest.fill(0);
      if (expected !== dummy) expected.fill(0);
    }
  }
  async function admit(
    source: string,
    secret: unknown,
    read: () => Promise<unknown>,
  ): Promise<WebhookRouteAdmission> {
    if (!authenticate(source, secret)) return "denied";
    const pin = options.find(source);
    if (!pin || !activation.safeParse(pin.activationId).success)
      return "denied";
    const tick = clock();
    if (!Number.isFinite(tick) || tick < 0) return "unavailable";
    let slot = sources.get(source);
    if (!slot) {
      if (sources.size >= 16) return "limited";
      slot = {
        activationId: pin.activationId,
        minute: tick,
        requests: 0,
        seen: new Map(),
      };
      sources.set(source, slot);
    }
    if (slot.activationId !== pin.activationId || tick < slot.minute)
      return "denied";
    if (tick - slot.minute >= 60000) {
      slot.minute = tick;
      slot.requests = 0;
    }
    if (++slot.requests > 12) return "limited";
    const first = await options.readBinding(source).catch(() => null);
    if (
      controller.signal.aborted ||
      !validBinding(source, pin.activationId, first)
    )
      return "denied";
    let normalized: ReturnType<typeof normalizeArrWebhook>;
    let digest: string;
    try {
      // Raw data is scoped to this synchronous normalization and fingerprint.
      const raw = await read();
      if (controller.signal.aborted) return "unavailable";
      normalized = normalizeArrWebhook(first.kind, raw);
      if (!normalized) return "invalid";
      digest = createHmac("sha256", hmacKey)
        .update(JSON.stringify([source, pin.activationId, raw]))
        .digest("hex");
    } catch {
      return "invalid";
    }
    const current = await options.readBinding(source).catch(() => null);
    if (
      controller.signal.aborted ||
      !validBinding(source, pin.activationId, current) ||
      current.kind !== first.kind ||
      current.version !== first.version
    )
      return "denied";
    if (normalized.category === "test") return "test";
    // Authenticated native duplicate fingerprints are temporary, keyed, bounded.
    for (const [key, expiry] of slot.seen)
      if (expiry <= tick) slot.seen.delete(key);
    if (slot.seen.has(digest)) return "duplicate";
    // Coalesce only identical requests; retry a distinct hint while this source is busy.
    if (
      slot.pending ||
      slot.seen.size >= 128 ||
      [...sources.values()].filter((s) => s.pending).length >= 4
    )
      return "limited";
    slot.seen.set(digest, tick + 300000);
    const hint: WebhookHint = {
      sourceId: source,
      activationId: pin.activationId,
      kind: first.kind,
      version: first.version,
      ...normalized,
    };
    const pending = Promise.resolve()
      .then(async () => {
        if (controller.signal.aborted) return;
        const workSignal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]);
        const observation = await options.reconcile(hint, workSignal);
        const final = await options.readBinding(source).catch(() => null);
        if (
          !workSignal.aborted &&
          observation &&
          validBinding(source, pin.activationId, final) &&
          final.kind === hint.kind &&
          final.version === hint.version &&
          observation.sourceId === source &&
          observation.activationId === pin.activationId &&
          observation.category === hint.category &&
          observation.causal === "not-established"
        ) {
          const verified = webhookObservation.safeParse(observation);
          if (verified.success) options.publish(verified.data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        delete slot.pending;
      });
    slot.pending = pending;
    return "accepted";
  }
  const admissions = new Set<Promise<WebhookRouteAdmission>>();
  function accept(
    source: string,
    secret: unknown,
    read: () => Promise<unknown>,
  ): Promise<WebhookRouteAdmission> {
    if (controller.signal.aborted) return Promise.resolve("unavailable");
    if (admissions.size >= 16) return Promise.resolve("limited");
    const result = admit(source, secret, read)
      .catch(() => "unavailable" as const)
      .finally(() => admissions.delete(result));
    admissions.add(result);
    return result;
  }
  return {
    authenticate,
    accept,
    async close() {
      controller.abort();
      await Promise.all(admissions);
      await Promise.all([...sources.values()].map((s) => s.pending));
      sources.clear();
      hmacKey.fill(0);
    },
  };
}
