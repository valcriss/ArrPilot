import { randomUUID } from "node:crypto";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import type { createSecretEnvelope } from "@arrpilot/security";
import { runTransactionUnderVerifiedLease } from "./offline-transaction.js";
import type { ArrDraft, ArrDraftList } from "./startup-check.mjs";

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

/** Single read-only statement: authorization and returned rows share one snapshot.
 * An eligible admin without drafts is distinct from an ineligible account. */
export async function listArrDraftsUnderStartupLease(
  canonical: string,
  actorId: string,
): Promise<ArrDraftList | null> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 500,
    }),
  });
  const maximum = 100;
  try {
    const rows = await client.$queryRaw<
      {
        id: string | null;
        kind: string | null;
        name: string | null;
        baseUrl: string | null;
        hasApiKey: number | bigint;
      }[]
    >`
      SELECT instance.id, instance.kind, instance.name,
             instance.base_url AS baseUrl, instance.has_api_key AS hasApiKey
      FROM user_accounts AS account
      JOIN roles AS role ON role.key = account.role_key
      LEFT JOIN (
        SELECT source.id, source.kind, source.name, draft.base_url,
               draft.api_key_envelope IS NOT NULL AS has_api_key
        FROM arr_instance_drafts AS draft
        JOIN arr_instances AS source ON source.id = draft.instance_id
      ) AS instance ON 1 = 1
      WHERE account.id = ${actorId} AND account.is_active = 1
        AND role.key = 'administrator' AND role.is_builtin = 1
      ORDER BY instance.name COLLATE NOCASE, instance.id
      LIMIT ${maximum + 1}
    `;
    if (rows.length === 0) return null;
    const items: ArrDraftList["items"][number][] = [];
    for (const row of rows.slice(0, maximum)) {
      if (
        row.id === null ||
        row.name === null ||
        (row.kind !== "sonarr" && row.kind !== "radarr")
      )
        continue;
      items.push({
        id: row.id,
        kind: row.kind,
        name: row.name,
        state: "draft",
        baseUrl: row.baseUrl,
        hasApiKey: Number(row.hasApiKey) === 1,
      });
    }
    return { items, truncated: rows.length > maximum };
  } finally {
    await client.$disconnect();
  }
}
