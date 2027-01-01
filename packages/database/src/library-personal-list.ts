import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  LibraryListAction,
  LibraryListReference,
  LibraryListResult,
  LibraryListSummary,
  LibraryListItem,
  LibraryListKind,
} from "./library-personal-list-types.js";
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u,
  revisionPattern = /^[0-9a-f]{64}$/u,
  uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const exact = (
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  v === v.trim() &&
  v.length >= 1 &&
  v.length <= max &&
  !/[\p{Cc}\p{Cf}]/u.test(v);
const kind = (v: unknown): v is LibraryListKind =>
  v === "favorites" || v === "watch-later" || v === "custom";
const reference = (v: unknown): v is LibraryListReference =>
  exact(v, ["kind", "canonicalId"]) &&
  (v.kind === "film" || v.kind === "series") &&
  integer(v.canonicalId, 1, 2147483647);
const invalid = { state: "invalid" } as const,
  denied = { state: "not-visible" } as const,
  unavailable = { state: "unavailable" } as const;
const day = 86400000;
const fields: Record<LibraryListAction, string[]> = {
  list: ["page"],
  read: ["listId", "page"],
  create: ["name", "kind"],
  rename: ["listId", "expectedVersion", "name"],
  delete: ["listId", "expectedVersion"],
  "add-item": ["listId", "expectedVersion", "reference", "title"],
  "remove-item": ["listId", "expectedVersion", "reference"],
  "move-item": ["listId", "expectedVersion", "reference", "position"],
  share: ["listId", "expectedVersion", "recipientId"],
  unshare: ["listId", "expectedVersion", "recipientId"],
};
function currentSession(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const s = db
    .prepare(
      "SELECT id AS session_id,created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1",
    )
    .get(actor, digest);
  return (
    !!s &&
    typeof s.session_id === "string" &&
    readLiveSessionAssurance(db, s.session_id, actor, now) !== null &&
    integer(s.created, 1, now) &&
    integer(s.last, s.created, now) &&
    integer(s.expiry, now + 1, s.created + 30 * day) &&
    now - s.last < day
  );
}
function summary(
  db: DatabaseSync,
  actor: string,
  id: string,
  canWrite: boolean,
  now: number,
): LibraryListSummary | null {
  const r = db
    .prepare(
      `SELECT l.id,l.owner_id,l.name,l.kind,l.version,l.created_at_ms,l.updated_at_ms,
 (SELECT count(*) FROM library_personal_list_items i WHERE i.list_id=l.id) AS itemCount,
 (SELECT count(*) FROM library_personal_list_shares s WHERE s.list_id=l.id) AS shareCount
 FROM library_personal_lists l JOIN user_accounts owner ON owner.id=l.owner_id AND owner.is_active=1
 WHERE l.id=? AND (l.owner_id=? OR EXISTS(SELECT 1 FROM library_personal_list_shares s WHERE s.list_id=l.id AND s.recipient_id=?))`,
    )
    .get(id, actor, actor);
  if (
    !r ||
    typeof r.id !== "string" ||
    !uuid.test(r.id) ||
    !text(r.name, 100) ||
    !kind(r.kind) ||
    !integer(r.version, 1, 2147483647) ||
    !integer(r.created_at_ms, 1, now) ||
    !integer(r.updated_at_ms, r.created_at_ms, now) ||
    !integer(r.itemCount, 0, 1000) ||
    !integer(r.shareCount, 0, 20)
  )
    return null;
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    version: r.version,
    createdAtMs: r.created_at_ms,
    updatedAtMs: r.updated_at_ms,
    owned: r.owner_id === actor,
    canEdit: r.owner_id === actor && canWrite,
    itemCount: r.itemCount,
    shared: r.shareCount > 0,
  };
}
function orderedItems(
  db: DatabaseSync,
  id: string,
  now: number,
): LibraryListItem[] | null {
  const rows = db
    .prepare(
      "SELECT kind,canonical_id,title,position,added_at_ms FROM library_personal_list_items WHERE list_id=? ORDER BY position,kind,canonical_id LIMIT 1001",
    )
    .all(id);
  if (rows.length > 1000) return null;
  const items: LibraryListItem[] = [];
  for (const [i, r] of rows.entries()) {
    const ref = { kind: r.kind, canonicalId: r.canonical_id };
    if (
      !reference(ref) ||
      (r.title !== null && !text(r.title, 160)) ||
      r.position !== i + 1 ||
      !integer(r.added_at_ms, 1, now)
    )
      return null;
    items.push({
      ...ref,
      title: r.title,
      position: i + 1,
      addedAtMs: r.added_at_ms,
    });
  }
  return items;
}
/** Account-private or explicitly shared external references only. The source
 * is an authorization anchor, not part of any list or item. Shared rows never
 * grant an Arr source. All mutations require owner, CAS and current session. */
export function runLibraryPersonalListUnderLease(
  canonical: string,
  actor: unknown,
  action: unknown,
  raw: unknown,
  sessionDigest?: Uint8Array,
  authorizeOAuthWrite?: (
    actor: string,
    source: string,
    revision: string,
  ) => Uint8Array | null,
): LibraryListResult {
  if (
    typeof action !== "string" ||
    !Object.hasOwn(fields, action) ||
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128
  )
    return invalid;
  const operation = action as LibraryListAction,
    saving = operation !== "list" && operation !== "read";
  if (
    !exact(raw, ["source", "revision", ...fields[operation]]) ||
    typeof raw.source !== "string" ||
    !sourcePattern.test(raw.source) ||
    typeof raw.revision !== "string" ||
    !revisionPattern.test(raw.revision)
  )
    return invalid;
  const source = raw.source,
    revision = raw.revision;
  if (
    (operation === "list" || operation === "read") &&
    !integer(raw.page, 1, 1000)
  )
    return invalid;
  if (
    operation !== "list" &&
    operation !== "create" &&
    (typeof raw.listId !== "string" || !uuid.test(raw.listId))
  )
    return invalid;
  if (
    saving &&
    operation !== "create" &&
    !integer(raw.expectedVersion, 1, 2147483646)
  )
    return invalid;
  if (
    (operation === "create" || operation === "rename") &&
    !text(raw.name, 100)
  )
    return invalid;
  if (operation === "create" && !kind(raw.kind)) return invalid;
  if (
    (operation === "add-item" ||
      operation === "remove-item" ||
      operation === "move-item") &&
    !reference(raw.reference)
  )
    return invalid;
  if (operation === "add-item" && raw.title !== null && !text(raw.title, 160))
    return invalid;
  if (operation === "move-item" && !integer(raw.position, 1, 1000))
    return invalid;
  if (
    (operation === "share" || operation === "unshare") &&
    (!text(raw.recipientId, 128) || raw.recipientId === actor)
  )
    return invalid;
  if (
    !saving &&
    (sessionDigest !== undefined || authorizeOAuthWrite !== undefined)
  )
    return invalid;
  if (
    saving &&
    (authorizeOAuthWrite
      ? sessionDigest !== undefined || typeof authorizeOAuthWrite !== "function"
      : !(sessionDigest instanceof Uint8Array) || sessionDigest.length !== 32)
  )
    return invalid;
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(saving ? uri.href : canonical, {
    readOnly: !saving,
    allowExtension: false,
    timeout: 500,
  });
  let first: Uint8Array | null = null;
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (saving) {
      if (
        !isSupportedWalEngine(
          db.prepare("SELECT sqlite_version() AS version").get()?.version,
        ) ||
        db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
      )
        return unavailable;
      db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    } else db.exec("PRAGMA query_only=ON; BEGIN");
    const now = Date.now();
    const binding = db
      .prepare(
        `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role
  FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
  WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
      )
      .get(source, actor);
    if (!binding) return denied;
    const stamp = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          binding.kind,
          binding.baseUrl,
          binding.envelope,
          binding.address,
          String(binding.activated),
          binding.version,
          binding.activationId,
        ]),
      )
      .digest("hex");
    if (stamp !== revision) return denied;
    const canWrite = binding.role !== "observer";
    if (saving) {
      if (!canWrite) return denied;
      first = authorizeOAuthWrite?.(actor, source, revision) ?? null;
      const digest = authorizeOAuthWrite ? first : sessionDigest;
      if (
        !(digest instanceof Uint8Array) ||
        digest.length !== 32 ||
        !currentSession(db, actor, digest, now)
      )
        return denied;
    }
    const commit = () => {
      if (authorizeOAuthWrite) {
        const digest = authorizeOAuthWrite(actor, source, revision);
        try {
          if (
            !(digest instanceof Uint8Array) ||
            digest.length !== 32 ||
            !first ||
            !timingSafeEqual(first, digest) ||
            !currentSession(db, actor, digest, Date.now())
          )
            return false;
        } finally {
          if (digest instanceof Uint8Array) digest.fill(0);
        }
      }
      db.exec("COMMIT");
      return true;
    };
    if (operation === "list") {
      const rows = db
        .prepare(
          "SELECT l.id FROM library_personal_lists l JOIN user_accounts owner ON owner.id=l.owner_id AND owner.is_active=1 WHERE l.owner_id=? OR EXISTS(SELECT 1 FROM library_personal_list_shares s WHERE s.list_id=l.id AND s.recipient_id=?) ORDER BY l.updated_at_ms DESC,l.id LIMIT 20001",
        )
        .all(actor, actor);
      if (rows.length > 20000) return unavailable;
      const page = raw.page as number,
        total = rows.length,
        lists: LibraryListSummary[] = [];
      for (const r of rows.slice((page - 1) * 20, page * 20)) {
        if (typeof r.id !== "string") return unavailable;
        const v = summary(db, actor, r.id, canWrite, now);
        if (!v) return unavailable;
        lists.push(v);
      }
      return {
        state: "listed",
        page,
        total,
        nextPage: page * 20 < total ? page + 1 : null,
        lists,
        canCreate: canWrite,
      };
    }
    if (operation === "create") {
      if (
        !integer(
          db
            .prepare(
              "SELECT count(*) AS n FROM library_personal_lists WHERE owner_id=?",
            )
            .get(actor)?.n,
          0,
          99,
        )
      )
        return unavailable;
      if (
        raw.kind !== "custom" &&
        db
          .prepare(
            "SELECT 1 FROM library_personal_lists WHERE owner_id=? AND kind=?",
          )
          .get(actor, raw.kind as string)
      )
        return { state: "conflict" };
      const id = randomUUID();
      db.prepare(
        "INSERT INTO library_personal_lists(id,owner_id,name,kind,version,created_at_ms,updated_at_ms) VALUES(?,?,?,?,1,?,?)",
      ).run(id, actor, raw.name as string, raw.kind as string, now, now);
      const list = summary(db, actor, id, canWrite, now);
      if (!list || !commit()) return denied;
      return { state: "saved", list };
    }
    const id = raw.listId as string,
      current = summary(db, actor, id, canWrite, now);
    if (!current) return denied;
    if (operation === "read") {
      const items = orderedItems(db, id, now);
      if (!items || items.length !== current.itemCount) return unavailable;
      const recipients: string[] = [];
      if (current.owned) {
        for (const r of db
          .prepare(
            "SELECT recipient_id FROM library_personal_list_shares WHERE list_id=? ORDER BY recipient_id LIMIT 21",
          )
          .all(id)) {
          if (typeof r.recipient_id !== "string" || recipients.length >= 20)
            return unavailable;
          recipients.push(r.recipient_id);
        }
      }
      const page = raw.page as number,
        total = items.length;
      return {
        state: "visible",
        list: current,
        page,
        total,
        nextPage: page * 20 < total ? page + 1 : null,
        items: items.slice((page - 1) * 20, page * 20),
        recipients,
      };
    }
    if (!current.canEdit) return denied;
    if (current.version !== raw.expectedVersion) return { state: "conflict" };
    if (operation === "delete") {
      db.prepare(
        "DELETE FROM library_personal_lists WHERE id=? AND owner_id=?",
      ).run(id, actor);
      return commit() ? { state: "deleted", listId: id } : denied;
    }
    if (operation === "rename")
      db.prepare(
        "UPDATE library_personal_lists SET name=? WHERE id=? AND owner_id=?",
      ).run(raw.name as string, id, actor);
    if (operation === "share") {
      const recipient = raw.recipientId as string;
      if (
        !db
          .prepare("SELECT 1 FROM user_accounts WHERE id=? AND is_active=1")
          .get(recipient)
      )
        return denied;
      if (
        !integer(
          db
            .prepare(
              "SELECT count(*) AS n FROM library_personal_list_shares WHERE list_id=?",
            )
            .get(id)?.n,
          0,
          19,
        )
      )
        return unavailable;
      if (
        db
          .prepare(
            "SELECT 1 FROM library_personal_list_shares WHERE list_id=? AND recipient_id=?",
          )
          .get(id, recipient)
      )
        return { state: "conflict" };
      db.prepare("INSERT INTO library_personal_list_shares VALUES(?,?,?)").run(
        id,
        recipient,
        now,
      );
    }
    if (operation === "unshare") {
      if (
        db
          .prepare(
            "DELETE FROM library_personal_list_shares WHERE list_id=? AND recipient_id=?",
          )
          .run(id, raw.recipientId as string).changes !== 1
      )
        return { state: "conflict" };
    }
    if (
      operation === "add-item" ||
      operation === "remove-item" ||
      operation === "move-item"
    ) {
      const items = orderedItems(db, id, now);
      if (!items || items.length !== current.itemCount) return unavailable;
      const ref = raw.reference as LibraryListReference,
        index = items.findIndex(
          (i) => i.kind === ref.kind && i.canonicalId === ref.canonicalId,
        );
      if (operation === "add-item") {
        if (index >= 0) return { state: "conflict" };
        if (items.length >= 1000) return unavailable;
        db.prepare(
          "INSERT INTO library_personal_list_items VALUES(?,?,?,?,?,?)",
        ).run(
          id,
          ref.kind,
          ref.canonicalId,
          raw.title as string | null,
          items.length + 1,
          now,
        );
      } else {
        if (index < 0) return { state: "conflict" };
        const item = items.splice(index, 1)[0]!;
        if (operation === "remove-item")
          db.prepare(
            "DELETE FROM library_personal_list_items WHERE list_id=? AND kind=? AND canonical_id=?",
          ).run(id, ref.kind, ref.canonicalId);
        else {
          const position = raw.position as number;
          if (position > items.length + 1) return invalid;
          items.splice(position - 1, 0, item);
        }
        const update = db.prepare(
          "UPDATE library_personal_list_items SET position=? WHERE list_id=? AND kind=? AND canonical_id=?",
        );
        for (const [i, v] of items.entries())
          update.run(i + 1, id, v.kind, v.canonicalId);
      }
    }
    db.prepare(
      "UPDATE library_personal_lists SET version=version+1,updated_at_ms=? WHERE id=? AND owner_id=? AND version=?",
    ).run(now, id, actor, current.version);
    const updated = summary(db, actor, id, canWrite, now);
    if (!updated || updated.version !== current.version + 1 || !commit())
      return denied;
    return { state: "saved", list: updated };
  } catch {
    return unavailable;
  } finally {
    first?.fill(0);
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
