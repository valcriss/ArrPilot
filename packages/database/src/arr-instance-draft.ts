import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import type {
  createSecretEnvelope,
  SecretEnvelopeContext,
} from "@arrpilot/security";
import { runTransactionUnderVerifiedLease } from "./offline-transaction.js";
import type {
  ArrDemoDefaults,
  ArrDraft,
  ArrDraftList,
  PrivateArrDraftBinding,
} from "./startup-check.mjs";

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

/** Exact production browser authorization and draft creation are one native
 * SQLite IMMEDIATE transaction under the verified startup lease. No external
 * network, activation or credentials output. Not the unbound legacy helper. */
export function createAuthenticatedArrDraftUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
  envelope: Envelope,
  digest: Uint8Array,
): ArrDraft | null {
  if (
    typeof actorId !== "string" ||
    !actorId ||
    actorId.length > 128 ||
    !candidate ||
    typeof candidate !== "object" ||
    Array.isArray(candidate) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  const {
    kind,
    name: raw,
    baseUrl: inputUrl,
    apiKey,
  } = candidate as Record<string, unknown>;
  if ((kind !== "sonarr" && kind !== "radarr") || typeof raw !== "string")
    return null;
  const name = raw.trim();
  const baseUrl = normalizeBaseUrl(inputUrl);
  const hasApiKey = apiKey !== undefined && apiKey !== null && apiKey !== "";
  if (
    !name ||
    name.length > 120 ||
    [...name].some((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127;
    }) ||
    baseUrl === undefined ||
    (hasApiKey &&
      (typeof apiKey !== "string" || !/^[!-~]{1,256}$/u.test(apiKey)))
  )
    return null;
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href, {
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      return null;
    db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    const now = Date.now(),
      day = 86_400_000;
    const row = db
      .prepare(
        `SELECT s.id AS session_id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry
       FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key
       JOIN account_password_credentials p ON p.user_id=u.id
       JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
       WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1
       AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
      )
      .get(digest, actorId);
    if (
      !row ||
      typeof row.session_id !== "string" ||
      readLiveSessionAssurance(db, row.session_id, actorId, now) !== "mfa" ||
      typeof row.created !== "number" ||
      typeof row.last !== "number" ||
      typeof row.expiry !== "number" ||
      !Number.isSafeInteger(row.created) ||
      !Number.isSafeInteger(row.last) ||
      !Number.isSafeInteger(row.expiry) ||
      row.created <= 0 ||
      row.last < row.created ||
      row.last > now ||
      now - row.last >= day ||
      row.expiry <= now ||
      row.expiry - row.created > 30 * day
    )
      return null;
    const id = "arr-" + randomUUID();
    let apiKeyEnvelope: string | null = null;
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
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES (?,?,?,0)",
    ).run(id, kind, name);
    db.prepare(
      "INSERT INTO arr_instance_drafts(instance_id,base_url,api_key_envelope) VALUES (?,?,?)",
    ).run(id, baseUrl, apiKeyEnvelope);
    db.exec("COMMIT");
    return Object.freeze({ id, kind, name, state: "draft", hasApiKey });
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** Changes the display name only; no credentials, address or grants are read. */
export async function renameArrDraftUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
): Promise<"changed" | "stale" | "forbidden" | "invalid"> {
  if (
    typeof actorId !== "string" ||
    actorId.length < 1 ||
    actorId.length > 128 ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return "invalid";
  const {
    draftId,
    expectedName,
    name: raw,
  } = candidate as Record<string, unknown>;
  if (
    typeof draftId !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(draftId) ||
    typeof expectedName !== "string" ||
    expectedName.length < 1 ||
    expectedName.length > 120 ||
    typeof raw !== "string"
  )
    return "invalid";
  const name = raw.trim();
  if (
    !name ||
    name.length > 120 ||
    [...name].some((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    return "invalid";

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
      if (!admin) return "forbidden";
      const outcome = await tx.arrInstance.updateMany({
        where: {
          id: draftId,
          isEnabled: false,
          name: expectedName,
          draft: { isNot: null },
        },
        data: { name },
      });
      return outcome.count === 1 ? "changed" : "stale";
    },
  );
}

/** Changes a stored draft address only. A changed destination loses its key
 * in the same transaction, without contacting either address. */
export async function changeArrDraftAddressUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
): Promise<"changed" | "stale" | "forbidden" | "invalid"> {
  if (
    typeof actorId !== "string" ||
    actorId.length < 1 ||
    actorId.length > 128 ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return "invalid";
  const {
    draftId,
    expectedBaseUrl,
    baseUrl: raw,
  } = candidate as Record<string, unknown>;
  if (
    typeof draftId !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(draftId) ||
    (expectedBaseUrl !== null &&
      (typeof expectedBaseUrl !== "string" || expectedBaseUrl.length > 2048)) ||
    typeof raw !== "string"
  )
    return "invalid";
  const baseUrl = normalizeBaseUrl(raw.trim());
  if (baseUrl === undefined) return "invalid";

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
      if (!admin) return "forbidden";
      const outcome = await tx.arrInstanceDraft.updateMany({
        where: {
          instanceId: draftId,
          baseUrl: expectedBaseUrl,
          instance: { isEnabled: false },
        },
        data:
          baseUrl === expectedBaseUrl
            ? { baseUrl }
            : { baseUrl, apiKeyEnvelope: null },
      });
      return outcome.count === 1 ? "changed" : "stale";
    },
  );
}

/** Attach a key to an unkeyed, inactive draft with the exact displayed address.
 * The envelope is never returned, and the draft is never a network target. */
export async function addArrDraftKeyUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
  envelope: Envelope,
): Promise<"changed" | "stale" | "forbidden" | "invalid" | null> {
  if (
    typeof actorId !== "string" ||
    actorId.length < 1 ||
    actorId.length > 128 ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return "invalid";
  const { draftId, expectedBaseUrl, apiKey } = candidate as Record<
    string,
    unknown
  >;
  if (
    typeof draftId !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(draftId) ||
    typeof expectedBaseUrl !== "string" ||
    !expectedBaseUrl ||
    normalizeBaseUrl(expectedBaseUrl) !== expectedBaseUrl ||
    typeof apiKey !== "string" ||
    !/^[!-~]{1,256}$/u.test(apiKey)
  )
    return "invalid";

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
      if (!admin) return "forbidden";
      const where = {
        instanceId: draftId,
        baseUrl: expectedBaseUrl,
        apiKeyEnvelope: null,
        instance: { isEnabled: false },
      };
      if (
        !(await tx.arrInstanceDraft.findFirst({
          where,
          select: { instanceId: true },
        }))
      )
        return "stale";
      const bytes = Buffer.from(apiKey, "ascii");
      try {
        const apiKeyEnvelope = envelope.seal(bytes, {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: draftId,
        });
        if (apiKeyEnvelope === null) return null;
        const outcome = await tx.arrInstanceDraft.updateMany({
          where,
          data: { apiKeyEnvelope },
        });
        return outcome.count === 1 ? "changed" : "stale";
      } finally {
        bytes.fill(0);
      }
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
        profileId: number | bigint | null;
        profileName: string | null;
        folderId: number | bigint | null;
        folderPath: string | null;
      }[]
    >`
      SELECT instance.id, instance.kind, instance.name,
             instance.base_url AS baseUrl, instance.has_api_key AS hasApiKey,
             instance.profile_id AS profileId, instance.profile_name AS profileName,
             instance.folder_id AS folderId, instance.folder_path AS folderPath
      FROM user_accounts AS account
      JOIN roles AS role ON role.key = account.role_key
      LEFT JOIN (
        SELECT source.id, source.kind, source.name, draft.base_url,
               draft.api_key_envelope IS NOT NULL AS has_api_key,
               settings.profile_id, settings.profile_name, settings.folder_id, settings.folder_path
        FROM arr_instance_drafts AS draft
        JOIN arr_instances AS source ON source.id = draft.instance_id
        LEFT JOIN arr_demo_draft_defaults AS settings
          ON settings.instance_id = draft.instance_id AND settings.provenance = 'local-fixture'
          AND source.is_enabled = 0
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
        ...(row.profileId === null ||
        row.profileName === null ||
        row.folderId === null ||
        row.folderPath === null
          ? {}
          : {
              demoDefaults: {
                provenance: "local-fixture" as const,
                profile: { id: Number(row.profileId), name: row.profileName },
                folder: { id: Number(row.folderId), path: row.folderPath },
              },
            }),
      });
    }
    return { items, truncated: rows.length > maximum };
  } finally {
    await client.$disconnect();
  }
}

async function readApprovedDraftMaterial(
  canonical: string,
  actorId: string,
  draftId: string,
  approvedBaseUrl: string,
  approvedKeyDigest: Buffer,
  openEnvelope: (
    encoded: string,
    context: SecretEnvelopeContext,
  ) => Buffer | null,
  requireFixtureGrant: boolean,
): Promise<{ binding: PrivateArrDraftBinding; key: Buffer } | null> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 500,
    }),
  });
  let handedOff: Buffer | null = null;
  try {
    const [row] = await client.$queryRaw<
      { id: string; kind: string; baseUrl: string; envelope: string }[]
    >`
      SELECT source.id, source.kind, draft.base_url AS baseUrl,
             draft.api_key_envelope AS envelope
      FROM arr_instance_drafts AS draft
      JOIN arr_instances AS source ON source.id = draft.instance_id
      JOIN user_accounts AS account ON account.id = ${actorId}
      JOIN roles AS role ON role.key = account.role_key
      WHERE source.id = ${draftId} AND source.is_enabled = 0
        AND draft.base_url = ${approvedBaseUrl}
        AND draft.api_key_envelope IS NOT NULL
        AND account.is_active = 1 AND role.is_builtin = 1
        AND (
          (${requireFixtureGrant} = 0 AND role.key = 'administrator')
          OR (
            ${requireFixtureGrant} = 1
            AND role.key IN ('administrator', 'user', 'observer')
            AND EXISTS (
              SELECT 1 FROM arr_instance_grants AS permission
              WHERE permission.user_id = account.id
                AND permission.instance_id = source.id
                AND permission.level = 'read'
            )
          )
        )
      LIMIT 1
    `;
    if (!row || (row.kind !== "sonarr" && row.kind !== "radarr")) return null;
    const { id, kind, baseUrl, envelope } = row;
    const clear = openEnvelope(envelope, {
      purpose: "arr-api-key",
      ownerId: "arrpilot-instance",
      recordId: id,
    });
    if (clear === null) return null;
    try {
      if (
        clear.byteLength < 1 ||
        clear.byteLength > 256 ||
        !timingSafeEqual(
          createHash("sha256").update(clear).digest(),
          approvedKeyDigest,
        )
      )
        return null;
      const revision = createHash("sha256")
        .update(JSON.stringify([id, kind, baseUrl, envelope]))
        .digest("hex");
      handedOff = clear;
      return {
        binding: Object.freeze({ id, kind, baseUrl, revision }),
        key: clear,
      };
    } finally {
      if (handedOff === null) clear.fill(0);
    }
  } finally {
    await client.$disconnect().catch((error: unknown) => {
      handedOff?.fill(0);
      throw error;
    });
  }
}

/** A receipt for an exact, inactive, externally approved draft; no key returned. */
export async function readPrivateArrDraftBindingUnderLease(
  ...args: Parameters<typeof readApprovedDraftMaterial>
): Promise<PrivateArrDraftBinding | null> {
  const match = await readApprovedDraftMaterial(...args);
  if (match === null) return null;
  match.key.fill(0);
  return match.binding;
}

/** Internal transport-only handoff. The unchanged revision must still match.
 * The verified reader owns this one copy and wipes it after the exchange. */
export async function readApprovedArrDraftKeyUnderLease(
  revision: string,
  ...args: Parameters<typeof readApprovedDraftMaterial>
): Promise<Buffer | null> {
  const match = await readApprovedDraftMaterial(...args);
  if (match === null) return null;
  if (match.binding.revision === revision) return match.key;
  match.key.fill(0);
  return null;
}

function validReference(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647
  );
}

/** Fixture-only write. The caller must pass the fresh choices returned by
 * the isolated fixture; authorization and draft type are checked again here.
 */
export async function saveArrDemoDefaultsUnderStartupLease(
  canonical: string,
  actorId: unknown,
  candidate: unknown,
): Promise<ArrDemoDefaults | null> {
  if (
    typeof actorId !== "string" ||
    !actorId ||
    actorId.length > 128 ||
    typeof candidate !== "object" ||
    candidate === null
  )
    return null;
  const { draftId, kind, profileId, profileName, folderId, folderPath } =
    candidate as Record<string, unknown>;
  if (
    typeof draftId !== "string" ||
    !/^arr-[0-9a-f-]{36}$/u.test(draftId) ||
    (kind !== "sonarr" && kind !== "radarr") ||
    !validReference(profileId) ||
    !validReference(folderId) ||
    typeof profileName !== "string" ||
    !profileName ||
    profileName.length > 120 ||
    typeof folderPath !== "string" ||
    !folderPath ||
    folderPath.length > 256
  )
    return null;
  return runTransactionUnderVerifiedLease(
    canonical,
    "DATABASE_ARR_DEMO_DEFAULTS_WRITE_FAILED",
    async (tx) => {
      const admin = await tx.userAccount.findFirst({
        where: {
          id: actorId,
          isActive: true,
          role: { key: "administrator", isBuiltin: true },
        },
        select: { id: true },
      });
      if (admin === null) return null;
      const draft = await tx.arrInstanceDraft.findFirst({
        where: { instanceId: draftId, instance: { kind, isEnabled: false } },
        select: { instanceId: true },
      });
      if (draft === null) return null;
      const data = {
        provenance: "local-fixture",
        profileId,
        profileName,
        folderId,
        folderPath,
      };
      await tx.arrDemoDraftDefaults.upsert({
        where: { instanceId: draft.instanceId },
        create: { instanceId: draft.instanceId, ...data },
        update: data,
        select: { instanceId: true },
      });
      return {
        provenance: "local-fixture",
        profile: { id: profileId, name: profileName },
        folder: { id: folderId, path: folderPath },
      };
    },
  );
}
