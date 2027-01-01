import { expect, test, vi } from "vitest";
import { createPrivateWebLogin } from "./private-web-login.js";

type Store = Parameters<typeof createPrivateWebLogin>[0];
const proof = Object.freeze({}) as NonNullable<
  Awaited<ReturnType<Store["issueWebLoginPasswordProof"]>>
>;
const input = {
  peerIp: "192.0.2.10",
  email: "  ADMIN@Example.test  ",
  password: "A fictitious passphrase",
};
const valid = { token: "fixture-not-a-credential" };
function fixture() {
  const store = {
    issueWebLoginPasswordProof: vi.fn<Store["issueWebLoginPasswordProof"]>(
      async () => proof,
    ),
    completeWebLoginTotp: vi.fn<Store["completeWebLoginTotp"]>(
      async () => valid,
    ),
    cancelWebLoginPasswordProof: vi.fn<Store["cancelWebLoginPasswordProof"]>(
      async () => {},
    ),
  };
  return store;
}

test("only a password proof can advance and the session is returned once", async () => {
  const store = fixture();
  const open = () => null;
  const service = createPrivateWebLogin(store, open, { now: () => 1 });
  expect(
    await service.begin({ ...input, peerIp: "not-an-address" }),
  ).toBeNull();
  expect(await service.begin({ ...input, password: "short" })).toBeNull();
  expect(store.issueWebLoginPasswordProof).not.toHaveBeenCalled();
  const attempt = (await service.begin(input))!;
  expect(Object.keys(attempt)).toEqual([]);
  expect(store.issueWebLoginPasswordProof).toHaveBeenCalledWith(
    attempt,
    "admin@example.test",
    input.password,
  );
  expect(
    await service.complete(input.peerIp, { ...attempt }, "123456"),
  ).toBeNull();
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
  const completed = await Promise.all([
    service.complete(input.peerIp, attempt, "123456"),
    service.complete(input.peerIp, attempt, "123456"),
  ]);
  expect(completed.filter(Boolean)).toEqual([valid]);
  expect(store.completeWebLoginTotp).toHaveBeenCalledExactlyOnceWith(
    attempt,
    proof,
    "123456",
    open,
  );
  expect(store.cancelWebLoginPasswordProof).toHaveBeenCalledWith(attempt);
  expect(await service.complete(input.peerIp, attempt, "123456")).toBeNull();
  await service.close();
  expect(await service.begin(input)).toBeNull();
});

test("shared budgets throttle credentials and TOTP separately before storage", async () => {
  const store = fixture();
  const service = createPrivateWebLogin(store, () => null, {
    maxFailures: 1,
    now: () => 1,
  });
  store.issueWebLoginPasswordProof.mockResolvedValueOnce(null);
  expect(await service.begin(input)).toBeNull();
  expect(await service.begin({ ...input, peerIp: "192.0.2.11" })).toBeNull();
  expect(
    await service.begin({ ...input, email: "other@example.test" }),
  ).toBeNull();
  expect(store.issueWebLoginPasswordProof).toHaveBeenCalledTimes(1);
  const fromOther = {
    ...input,
    peerIp: "192.0.2.15",
    email: "other@example.test",
  };
  const a = (await service.begin(fromOther))!;
  const b = (await service.begin(fromOther))!;
  store.completeWebLoginTotp.mockResolvedValueOnce(null);
  expect(await service.complete(fromOther.peerIp, a, "123456")).toBeNull();
  expect(await service.complete("192.0.2.16", b, "567890")).toBeNull();
  expect(store.completeWebLoginTotp).toHaveBeenCalledTimes(1);
  await service.close();
});

test("expired and explicitly cancelled challenges stop before storage", async () => {
  let now = 0;
  const store = fixture();
  const service = createPrivateWebLogin(store, () => null, { now: () => now });
  const a = (await service.begin(input))!;
  now = 1;
  const b = (await service.begin(input))!;
  await service.cancel(b);
  expect(await service.complete(input.peerIp, b, "123456")).toBeNull();
  now = 120_000;
  expect(await service.complete(input.peerIp, a, "123456")).toBeNull();
  expect(store.cancelWebLoginPasswordProof.mock.calls).toEqual([[b], [a]]);
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
  now = Number.NaN;
  expect(await service.begin(input)).toBeNull();
  expect(await service.complete(input.peerIp, a, "123456")).toBeNull();
});

test("pending verification is bounded and revoked on shutdown", async () => {
  const store = fixture();
  let resolve!: (p: typeof proof) => void;
  store.issueWebLoginPasswordProof.mockImplementationOnce(
    () =>
      new Promise((ok) => {
        resolve = ok;
      }),
  );
  const service = createPrivateWebLogin(store, () => null, {
    maxParallel: 1,
    now: () => 1,
  });
  const a = service.begin(input);
  const b = service.begin({ ...input, peerIp: "192.0.2.11" });
  expect(await b).toBeNull();
  expect(store.issueWebLoginPasswordProof).toHaveBeenCalledTimes(1);
  await service.close();
  resolve(proof);
  expect(await a).toBeNull();
  expect(store.cancelWebLoginPasswordProof).toHaveBeenCalledTimes(1);
});

test("at most 256 incomplete challenges can occupy the service", async () => {
  let now = 0;
  const store = fixture();
  const service = createPrivateWebLogin(store, () => null, { now: () => now });
  for (let i = 0; i < 256; i += 1)
    expect(await service.begin(input)).not.toBeNull();
  expect(await service.begin(input)).toBeNull();
  expect(store.issueWebLoginPasswordProof).toHaveBeenCalledTimes(256);
  now = 120_000;
  expect(
    await service.begin({ ...input, peerIp: "192.0.2.12" }),
  ).not.toBeNull();
  expect(store.cancelWebLoginPasswordProof).toHaveBeenCalledTimes(256);
  await service.close();
});

test("binds browser tokens to distinct opaque proofs and returns a session once", async () => {
  const store = fixture();
  const open = () => null;
  const service = createPrivateWebLogin(store, open, { now: () => 1 });
  const a = (await service.beginBrowser(input))!;
  const b = (await service.beginBrowser(input))!;
  expect(a.remainingSeconds).toBe(120);
  expect(a.token).toMatch(/^wc1_/);
  expect(b.token).not.toBe(a.token);
  const aProof = store.issueWebLoginPasswordProof.mock.calls[0]![0];
  const bProof = store.issueWebLoginPasswordProof.mock.calls[1]![0];
  expect(aProof).not.toBe(bProof);
  expect(
    await service.completeBrowser(
      input.peerIp,
      "ws1_" + a.token.slice(4),
      "123456",
    ),
  ).toBeNull();
  expect(
    await service.completeBrowser(input.peerIp, b.token, "123456"),
  ).toEqual(valid);
  expect(store.completeWebLoginTotp).toHaveBeenLastCalledWith(
    bProof,
    proof,
    "123456",
    open,
  );
  expect(
    await service.completeBrowser(input.peerIp, b.token, "123456"),
  ).toBeNull();
  expect(
    await service.completeBrowser(input.peerIp, a.token, "123456"),
  ).toEqual(valid);
  expect(store.completeWebLoginTotp).toHaveBeenLastCalledWith(
    aProof,
    proof,
    "123456",
    open,
  );
  await service.close();
});

test("cancelled, expired and closed browser challenges cannot reach the second factor", async () => {
  let now = 1;
  const store = fixture();
  const service = createPrivateWebLogin(store, () => null, { now: () => now });
  const a = (await service.beginBrowser(input))!;
  const b = (await service.beginBrowser(input))!;
  await service.cancelBrowser(a.token);
  expect(
    await service.completeBrowser(input.peerIp, a.token, "123456"),
  ).toBeNull();
  now = 120_001;
  expect(
    await service.completeBrowser(input.peerIp, b.token, "123456"),
  ).toBeNull();
  const c = (await service.beginBrowser(input))!;
  await service.close();
  expect(
    await service.completeBrowser(input.peerIp, c.token, "123456"),
  ).toBeNull();
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
});

test("security threshold records the factor alone, not identity or secret; password and TOTP remain separate", async () => {
  const store = {
    ...fixture(),
    recordSecurityNotification: vi.fn(async () => true),
  };
  const service = createPrivateWebLogin(store, () => null, {
    maxFailures: 1,
    now: () => 1,
  });
  store.issueWebLoginPasswordProof.mockResolvedValueOnce(null);
  expect(await service.begin(input)).toBeNull();
  expect(store.recordSecurityNotification).toHaveBeenCalledExactlyOnceWith(
    "web-password-throttled",
  );
  const other = {
    ...input,
    peerIp: "192.0.2.15",
    email: "another@example.test",
  };
  const a = await service.begin(other);
  if (!a) throw Error("fixture");
  store.completeWebLoginTotp.mockResolvedValueOnce(null);
  expect(await service.complete(other.peerIp, a, "123456")).toBeNull();
  expect(store.recordSecurityNotification.mock.calls).toEqual([
    ["web-password-throttled"],
    ["web-totp-throttled"],
  ]);
  await service.close();
});

test("recovery code uses the same opaque password challenge and consumes it on success", async () => {
  const store = {
    ...fixture(),
    completeWebLoginRecoveryCode: vi.fn<
      NonNullable<Store["completeWebLoginRecoveryCode"]>
    >(async () => valid),
  };
  const service = createPrivateWebLogin(store, () => null, { now: () => 1 });
  const code = "arc1_" + "A".repeat(22);
  expect(
    await service.completeRecoveryBrowser(input.peerIp, "invalid", code),
  ).toBeNull();
  expect(store.completeWebLoginRecoveryCode).not.toHaveBeenCalled();
  const admitted = await service.beginBrowser(input);
  if (!admitted) throw Error("fixture");
  const attempt = store.issueWebLoginPasswordProof.mock.calls[0]![0];
  expect(
    await service.completeRecoveryBrowser(input.peerIp, admitted.token, code),
  ).toEqual(valid);
  expect(store.completeWebLoginRecoveryCode).toHaveBeenCalledExactlyOnceWith(
    attempt,
    proof,
    code,
  );
  expect(
    await service.completeBrowser(input.peerIp, admitted.token, "123456"),
  ).toBeNull();
  expect(
    await service.completeRecoveryBrowser(input.peerIp, admitted.token, code),
  ).toBeNull();
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
  await service.close();
});
test("failed recovery code also throttles TOTP for the same identity", async () => {
  const store = {
    ...fixture(),
    completeWebLoginRecoveryCode: vi.fn<
      NonNullable<Store["completeWebLoginRecoveryCode"]>
    >(async () => null),
  };
  const service = createPrivateWebLogin(store, () => null, {
    maxFailures: 1,
    now: () => 1,
  });
  const a = await service.beginBrowser(input),
    b = await service.beginBrowser(input);
  if (!a || !b) throw Error("fixture");
  expect(
    await service.completeRecoveryBrowser(
      input.peerIp,
      a.token,
      "arc1_" + "A".repeat(22),
    ),
  ).toBeNull();
  expect(
    await service.completeBrowser("192.0.2.11", b.token, "123456"),
  ).toBeNull();
  expect(store.completeWebLoginRecoveryCode).toHaveBeenCalledOnce();
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
  await service.close();
});

test("duration is selected at the password proof and cannot be changed by factor completion", async () => {
  const store = fixture(),
    open = () => null;
  const service = createPrivateWebLogin(store, open, { now: () => 1 });
  expect(
    await service.begin({ ...input, prolonged: "true" as never }),
  ).toBeNull();
  const attempt = await service.begin({ ...input, prolonged: true });
  if (!attempt) throw Error("fixture");
  expect(store.issueWebLoginPasswordProof).toHaveBeenCalledExactlyOnceWith(
    attempt,
    "admin@example.test",
    input.password,
    true,
  );
  expect(await service.complete(input.peerIp, attempt, "123456")).toEqual(
    valid,
  );
  expect(store.completeWebLoginTotp).toHaveBeenCalledExactlyOnceWith(
    attempt,
    proof,
    "123456",
    open,
  );
  await service.close();
});
import { Buffer } from "node:buffer";
import { createSecretEnvelope } from "@arrpilot/security";
const enrollmentVault = createSecretEnvelope(
  "fixture",
  new Map([["fixture", Buffer.alloc(32, 21)]]),
);
function enrollmentStore() {
  const ceremony = {
    ownerId: "fixture-owner",
    email: "admin@example.test",
    stage: vi.fn(async () => true),
    confirm: vi.fn(async () => true),
    close: vi.fn(),
  };
  const store = {
    ...fixture(),
    webLoginFirstFactorDisposition: vi.fn<
      NonNullable<Store["webLoginFirstFactorDisposition"]>
    >(async () => "enrollment-required"),
    beginWebLoginFirstFactor: vi.fn<
      NonNullable<Store["beginWebLoginFirstFactor"]>
    >(async () => ceremony),
    webLoginPasswordOnlyAllowed: vi.fn(async () => false),
  };
  return { store, ceremony };
}
test("enrollment-only browser proof accepts exact challenge and peer, seals material, never issues session, consumes confirmation", async () => {
  const { store, ceremony } = enrollmentStore(),
    service = createPrivateWebLogin(
      store,
      enrollmentVault.open,
      { now: () => 1 },
      enrollmentVault,
    );
  const challenge = await service.beginBrowser(input);
  if (!challenge) throw Error("fixture challenge");
  expect(challenge.enrollmentDisposition).toBe("enrollment-required");
  expect(challenge.passwordOnlyAllowed).toBeUndefined();
  expect(
    await service.beginFirstFactorBrowser("192.0.2.11", challenge.token),
  ).toBeNull();
  expect(await service.beginFirstFactorBrowser(input.peerIp, "bad")).toBeNull();
  expect(store.beginWebLoginFirstFactor).not.toHaveBeenCalled();
  const setup = await service.beginFirstFactorBrowser(
    input.peerIp,
    challenge.token,
  );
  expect(setup?.setupUri).toMatch(/^otpauth:\/\/totp\//u);
  expect(ceremony.stage).toHaveBeenCalledOnce();
  expect(
    await service.beginFirstFactorBrowser(input.peerIp, challenge.token),
  ).toBeNull();
  expect(
    await service.completeBrowser(input.peerIp, challenge.token, "123456"),
  ).toBeNull();
  expect(store.completeWebLoginTotp).not.toHaveBeenCalled();
  expect(
    await service.confirmFirstFactorBrowser(
      "192.0.2.11",
      challenge.token,
      "123456",
    ),
  ).toBe(false);
  expect(
    await service.confirmFirstFactorBrowser(
      input.peerIp,
      challenge.token,
      "123456",
    ),
  ).toBe(true);
  expect(ceremony.confirm).toHaveBeenCalledExactlyOnceWith(
    "123456",
    enrollmentVault.open,
  );
  expect(ceremony.close).toHaveBeenCalledOnce();
  expect(
    await service.confirmFirstFactorBrowser(
      input.peerIp,
      challenge.token,
      "123456",
    ),
  ).toBe(false);
  await service.close();
});
test("enrollment proof cannot be started after expired challenge or without a vault and stage failure is one-shot", async () => {
  const { store, ceremony } = enrollmentStore();
  let now = 1;
  const service = createPrivateWebLogin(
    store,
    enrollmentVault.open,
    { now: () => now },
    enrollmentVault,
  );
  const a = await service.beginBrowser(input);
  if (!a) throw Error("fixture challenge");
  now = 120001;
  expect(
    await service.beginFirstFactorBrowser(input.peerIp, a.token),
  ).toBeNull();
  const b = await service.beginBrowser(input);
  if (!b) throw Error("fixture challenge");
  ceremony.stage.mockResolvedValueOnce(false);
  expect(
    await service.beginFirstFactorBrowser(input.peerIp, b.token),
  ).toBeNull();
  expect(ceremony.close).toHaveBeenCalledOnce();
  expect(
    await service.confirmFirstFactorBrowser(input.peerIp, b.token, "123456"),
  ).toBe(false);
  await service.close();
  const disabled = createPrivateWebLogin(store, () => null, { now: () => 1 });
  const c = await disabled.beginBrowser(input);
  if (!c) throw Error("fixture challenge");
  expect(c.enrollmentDisposition).toBeUndefined();
  expect(
    await disabled.beginFirstFactorBrowser(input.peerIp, c.token),
  ).toBeNull();
  await disabled.close();
});
