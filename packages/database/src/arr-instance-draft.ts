import { randomUUID } from "node:crypto";
import type { createSecretEnvelope } from "@arrpilot/security";
import { runTransactionUnderVerifiedLease } from "./offline-transaction.js";
import type { ArrDraft } from "./startup-check.mjs";

type Envelope = Pick<ReturnType<typeof createSecretEnvelope>, "seal">;
function normalizeBaseUrl(input: unknown): string | null | undefined {
  if (input === undefined || input === null || input === "") return null;
  if (
    typeof input !== "string" ||
    input.length > 2048 ||
    !/^https?:\/\//iu.test(input) ||
    /[^\S ]|[?#\\]/u.test(input)
  )
    return undefined;
  const url = URL.parse(input);
  if (!url || url.username || url.password || !url.hostname) return undefined;
  const normalized = url.href;
  return normalized.length <= 2048 ? normalized : undefined;
}

/** Internal only: the caller supplies the authenticated web subject and its
 * server-owned envelope. A draft is stored, never used as a network target. */
export async function createArrDraftUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
  envelope: Envelope,
): Promise<ArrDraft | null> {
  if (
    typeof actorId !== "string" ||
    !actorId ||
    actorId.length > 128 ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return null;
  const {
    kind,
    name: rawName,
    baseUrl: inputUrl,
    apiKey,
  } = candidate as Record<string, unknown>;
  if ((kind !== "sonarr" && kind !== "radarr") || typeof rawName !== "string")
    return null;
  const name = rawName.trim();
  const baseUrl = normalizeBaseUrl(inputUrl);
  const hasApiKey = apiKey !== undefined && apiKey !== null && apiKey !== "";
  if (
    !name ||
    name.length > 120 ||
    baseUrl === undefined ||
    (hasApiKey &&
      (typeof apiKey !== "string" || !/^[!-~]{1,256}$/u.test(apiKey)))
  )
    return null;
  return runTransactionUnderVerifiedLease(
    canonical,
    "DATABASE_ARR_DRAFT_WRITE_FAILED",
    async (tx) => {
      const admin = await tx.userAccount.findFirst({
        where: {
          id: actorId,
          isActive: true,
          role: { key: "administrator", isBuiltin: true },
        },
        select: { id: true },
      });
      if (!admin) return null;
      const id = "arr-" + randomUUID();
      let apiKeyEnvelope = null;
      if (hasApiKey && typeof apiKey === "string") {
        const bytes = Buffer.from(apiKey, "ascii");
        try {
          apiKeyEnvelope = envelope.seal(bytes, {
            purpose: "arr-api-key",
            ownerId: "arrpilot-instance",
            recordId: id,
          });
        } finally {
          bytes.fill(0);
        }
        if (apiKeyEnvelope === null) return null;
      }
      await tx.arrInstance.create({
        data: {
          id,
          kind,
          name,
          isEnabled: false,
          draft: { create: { baseUrl, apiKeyEnvelope } },
        },
        select: { id: true },
      });
      return Object.freeze({ id, kind, name, state: "draft", hasApiKey });
    },
  );
}
