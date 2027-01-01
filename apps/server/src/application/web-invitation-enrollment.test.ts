import { Buffer } from "node:buffer";
import { createSecretEnvelope } from "@arrpilot/security";
import { expect, test, vi } from "vitest";
import { createWebInvitationEnrollment } from "./web-invitation-enrollment.js";
import {
  createWebInvitationChallengeToken,
  isWebInvitationChallengeToken,
  webInvitationChallengeKey,
} from "./web-invitation-challenge-token.js";

const token = "ari1_" + Buffer.alloc(32, 7).toString("base64url");
const otherToken = "ari1_" + Buffer.alloc(32, 8).toString("base64url");
const peer = "192.0.2.1";
const otherPeer = "192.0.2.2";
const password = "fictitious invitation password";
const recipient = {
  userId: "fixture-user",
  email: "fixture@example.invalid",
  role: "observer" as const,
};
const vault = createSecretEnvelope(
  "fixture",
  new Map([["fixture", Buffer.alloc(32, 4)]]),
);
function fixture(options: { maxFailures?: number } = {}) {
  let now = 100;
  const ceremony = {
    begin: vi.fn<(token: unknown) => Promise<typeof recipient | null>>(
      async () => recipient,
    ),
    preparePassword: vi.fn(async () => true),
    stageAccount: vi.fn(async () => true),
    confirmAccount: vi.fn(async () => true),
    close: vi.fn(async () => {}),
  };
  const store = { createWebInvitationRedemption: vi.fn(async () => ceremony) };
  const service = createWebInvitationEnrollment(
    store,
    vault,
    async (op) => op(),
    {
      now: () => now,
      ...options,
    },
  );
  return {
    service,
    ceremony,
    store,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
test("challenge is cryptographically separate and canonical", () => {
  const a = createWebInvitationChallengeToken(),
    b = createWebInvitationChallengeToken();
  expect(a).not.toBe(b);
  expect(isWebInvitationChallengeToken(a)).toBe(true);
  expect(webInvitationChallengeKey(a)).toMatch(/^[a-f0-9]{64}$/u);
  expect(webInvitationChallengeKey(a)).not.toBe(webInvitationChallengeKey(b));
  for (const rejected of [
    null,
    token,
    a.replace("wi1_", "wc1_"),
    a.slice(0, -1) + "B",
    a + "=",
    a + "\n",
  ])
    expect(webInvitationChallengeKey(rejected)).toBeNull();
});
test("private challenge binds fixed identity, stage and confirmation, with no login token", async () => {
  const { service, ceremony } = fixture();
  try {
    const admission = await service.begin(peer, token);
    if (!admission) throw Error("fixture admission");
    expect(admission).toEqual({
      challenge: expect.stringMatching(/^wi1_/u),
      email: recipient.email,
      role: recipient.role,
    });
    expect(JSON.stringify(admission)).not.toContain(token);
    expect(await service.begin(otherPeer, token)).toBeNull();
    expect(
      await service.stage(otherPeer, admission.challenge, password),
    ).toBeNull();
    expect(await service.confirm(peer, admission.challenge, "123456")).toBe(
      false,
    );
    const staged = await service.stage(peer, admission.challenge, password);
    expect(staged?.setupUri).toMatch(/^otpauth:\/\/totp\/ArrPilot:/u);
    expect(ceremony.preparePassword).toHaveBeenCalledOnce();
    expect(ceremony.stageAccount).toHaveBeenCalledWith(
      {
        ownerId: recipient.userId,
        factorId: expect.any(String),
        secretEnvelope: expect.any(String),
      },
      vault.open,
    );
    expect(await service.stage(peer, admission.challenge, password)).toBeNull();
    expect(
      await service.confirm(otherPeer, admission.challenge, "123456"),
    ).toBe(false);
    expect(await service.confirm(peer, admission.challenge, "123456")).toBe(
      true,
    );
    expect(await service.confirm(peer, admission.challenge, "123456")).toBe(
      false,
    );
    expect(ceremony.confirmAccount).toHaveBeenCalledOnce();
    expect(ceremony.close).toHaveBeenCalledOnce();
  } finally {
    await service.close();
  }
});
test("a failed admission is neutral, bounded by IP and the same bearer across addresses", async () => {
  const { service, ceremony, store, advance } = fixture({ maxFailures: 2 });
  ceremony.begin.mockResolvedValue(null);
  try {
    expect(await service.begin(peer, token)).toBeNull();
    expect(await service.begin(otherPeer, token)).toBeNull();
    expect(await service.begin("192.0.2.3", token)).toBeNull();
    expect(store.createWebInvitationRedemption).toHaveBeenCalledTimes(2);
    expect(ceremony.close).toHaveBeenCalledTimes(2);
    expect(await service.begin(peer, "malformed")).toBeNull();
    expect(await service.begin(peer, otherToken)).toBeNull();
    expect(store.createWebInvitationRedemption).toHaveBeenCalledTimes(2);
    expect(await service.begin(peer, otherToken)).toBeNull();
    expect(store.createWebInvitationRedemption).toHaveBeenCalledTimes(2);
    advance(900001);
    ceremony.begin.mockResolvedValue(recipient);
    expect(await service.begin(peer, token)).not.toBeNull();
  } finally {
    await service.close();
  }
});
test("expired, cancelled, wrongly coded or revoked invitations cannot be committed", async () => {
  for (const failure of ["expired", "cancel", "bad-code", "revoked"] as const) {
    const { service, ceremony, advance } = fixture();
    try {
      const a = await service.begin(peer, token);
      if (!a) throw Error("fixture admission");
      expect(await service.stage(peer, a.challenge, password)).not.toBeNull();
      if (failure === "expired") advance(120000);
      if (failure === "cancel") await service.cancel(peer, a.challenge);
      if (failure === "revoked")
        ceremony.confirmAccount.mockResolvedValue(false);
      expect(
        await service.confirm(
          peer,
          a.challenge,
          failure === "bad-code" ? "invalid" : "123456",
        ),
      ).toBe(false);
      expect(ceremony.confirmAccount).toHaveBeenCalledTimes(
        failure === "revoked" ? 1 : 0,
      );
      expect(ceremony.close).toHaveBeenCalledOnce();
      expect(await service.confirm(peer, a.challenge, "123456")).toBe(false);
    } finally {
      await service.close();
    }
  }
});
test("invalid passwords and stage failures discard pending challenge before a new admission", async () => {
  for (const failure of ["short", "prepare", "stage"] as const) {
    const { service, ceremony } = fixture();
    try {
      const a = await service.begin(peer, token);
      if (!a) throw Error("fixture admission");
      if (failure === "prepare")
        ceremony.preparePassword.mockResolvedValue(false);
      if (failure === "stage") ceremony.stageAccount.mockResolvedValue(false);
      expect(
        await service.stage(
          peer,
          a.challenge,
          failure === "short" ? "short" : password,
        ),
      ).toBeNull();
      expect(await service.confirm(peer, a.challenge, "123456")).toBe(false);
      expect(ceremony.confirmAccount).not.toHaveBeenCalled();
      expect(ceremony.close).toHaveBeenCalledOnce();
      expect(await service.begin(peer, token)).not.toBeNull();
    } finally {
      await service.close();
    }
  }
});
test("close clears pending state, rejects future operations and drains private ceremony", async () => {
  const { service, ceremony } = fixture();
  const a = await service.begin(peer, token);
  if (!a) throw Error("fixture admission");
  await service.close();
  expect(ceremony.close).toHaveBeenCalledOnce();
  expect(await service.begin(peer, token)).toBeNull();
  expect(await service.stage(peer, a.challenge, password)).toBeNull();
  expect(await service.confirm(peer, a.challenge, "123456")).toBe(false);
  await service.close();
  expect(ceremony.close).toHaveBeenCalledOnce();
});
