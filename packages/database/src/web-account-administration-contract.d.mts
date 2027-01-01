import type { OfflineAccountRole } from "./offline-account-admin-contract.mjs";
export type AdminAccountCommand =
  | { action: "invite"; email: string; role: OfflineAccountRole }
  | { action: "cancel-invitation"; email: string; invitationId: string }
  | { action: "disable"; email: string; role: OfflineAccountRole };
export type AdminAccountResult =
  | { kind: "issued"; token: string; expiresAtMs: number }
  | { kind: "cancelled" }
  | { kind: "disabled" };
export type PendingAccountInvitation = {
  invitationId: string;
  email: string;
  role: OfflineAccountRole;
  expiresAtMs: number;
};
