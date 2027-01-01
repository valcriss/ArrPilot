import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { OfflineAccountRole } from "./offline-account-admin-contract.mjs";
type Action =
  | "issued"
  | "superseded"
  | "cancelled"
  | "redeemed"
  | "issuer-disabled"
  | "superseded-by-account";
const retainMs = 366 * 86400000;
/** Audit transition inside the same writer. Never store an email, bearer,
 * token digest or authenticator material in the event history. */
export function recordOfflineInvitationEvent(
  db: DatabaseSync,
  invitationId: string,
  actor: string,
  action: Action,
  role: OfflineAccountRole,
  now: number,
) {
  db.prepare(
    "DELETE FROM offline_invitation_events WHERE observed_at_ms<?",
  ).run(now - retainMs);
  db.exec(
    "DELETE FROM offline_invitation_events WHERE id IN (SELECT id FROM offline_invitation_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
  );
  db.prepare("INSERT INTO offline_invitation_events VALUES(?,?,?,?,?,?)").run(
    randomUUID(),
    invitationId,
    actor,
    action,
    role,
    now,
  );
}
