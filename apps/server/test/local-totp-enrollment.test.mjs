import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { URL } from "node:url";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { createAdminEnrollmentProofs } from "../../../packages/database/dist/web-password-factor.js";
import { createLocalTotpEnrollment } from "../dist/application/local-totp-enrollment.js";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import {
  localEnrollmentAdmissionPath,
  startLocalEnrollmentAdmissionTransport,
} from "../dist/http/local-enrollment-admission-transport.js";
import {
  localEnrollmentBeginPath,
  localEnrollmentConfirmPath,
} from "../dist/http/local-enrollment-routes.js";
import { fixture } from "./bootstrap-fixture.mjs";

async function setup(t) {
  const { file, input, withDb } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const vault = createSecretEnvelope(
    "fixture-key",
    new Map([["fixture-key", Buffer.alloc(32, 83)]]),
  );
  return {
    file,
    input,
    withDb,
    admin,
    lease,
    vault,
    getFactor: () =>
      withDb((db) => db.prepare("SELECT * FROM totp_factors").get()),
    sessionCount: () =>
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      ),
  };
}

function fixtureRegistry(file, monotonic = () => 1) {
  // The actual startup lock is held by setup. A synthetic epoch-zero step
  // removes wall clock races and adjacent-step collisions from the fixture.
  const registry = createAdminEnrollmentProofs(
    file,
    (op) => op(),
    monotonic,
    () => 1,
  );
  return {
    issueAdminEnrollmentPasswordProof: registry.issue,
    recheckAdminEnrollmentPasswordProof: registry.recheck,
    discardAdminEnrollmentPasswordProof: registry.discard,
    stageAdminTotpFactor: registry.stageTotp,
    confirmPendingAdminTotpFactor: registry.confirmTotp,
  };
}

function firstCodeFromUri(uri) {
  const encoded = new URL(uri).searchParams.get("secret");
  assert.match(encoded, /^[A-Z2-7]{32}$/);
  const bits = Array.from(encoded, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const seed = Buffer.from(
    bits.match(/.{8}/gu).map((g) => Number.parseInt(g, 2)),
  );
  try {
    const mac = createHmac("sha1", seed).update(Buffer.alloc(8)).digest();
    return String(
      (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fff_ffff) % 1_000_000,
    ).padStart(6, "0");
  } finally {
    seed.fill(0);
  }
}

test("the private composition presents setup material only after writing it encrypted", async (t) => {
  const { file, input, admin, lease, vault, getFactor, sessionCount } =
    await setup(t);
  try {
    const ceremony = createLocalTotpEnrollment(fixtureRegistry(file), vault);
    assert.deepEqual(Object.keys(ceremony).sort(), [
      "begin",
      "close",
      "confirm",
    ]);
    assert.equal(await ceremony.confirm("000000"), false);
    const uri = await ceremony.begin(input.email, input.password);
    assert.match(uri, /^otpauth:\/\/totp\/ArrPilot:/);
    const saved = getFactor();
    assert.equal(saved.user_id, admin.id);
    assert.equal(saved.confirmed_at_ms, null);
    assert.ok(!uri.includes(saved.secret_envelope));
    assert.equal(await ceremony.begin(input.email, input.password), null);

    const code = firstCodeFromUri(uri);
    const wrong = code === "000000" ? "999999" : "000000";
    assert.equal(await ceremony.confirm(wrong), false);
    assert.deepEqual(
      (
        await Promise.all([ceremony.confirm(code), ceremony.confirm(code)])
      ).sort(),
      [false, true],
    );
    assert.equal(getFactor().last_accepted_step, 0);
    assert.equal(getFactor().confirmed_at_ms, 1);
    assert.equal(await ceremony.confirm(code), false);
    assert.equal(
      await lease.consumeWebTotpFactor(admin.id, code, vault.open, () => 1),
      false,
    );
    assert.equal(sessionCount(), 0);
  } finally {
    await lease.release();
  }
});

test("unknown identities and wrong passwords disclose nothing and change no state", async (t) => {
  const { input, lease, vault, getFactor, sessionCount } = await setup(t);
  try {
    for (const [email, password] of [
      ["unknown@example.invalid", input.password],
      [input.email, "An incorrect fictitious passphrase"],
      ["not an email", input.password],
    ]) {
      const ceremony = createLocalTotpEnrollment(lease, vault);
      assert.equal(await ceremony.begin(email, password), null);
      assert.equal(await ceremony.begin(input.email, input.password), null);
      assert.equal(await ceremony.confirm("000000"), false);
      assert.equal(getFactor(), undefined);
    }
    assert.equal(sessionCount(), 0);
  } finally {
    await lease.release();
  }
});

test("the caller can close while verification is pending and no proof or URI escapes", async (t) => {
  const { input, lease, vault, getFactor } = await setup(t);
  const entered = Promise.withResolvers();
  const complete = Promise.withResolvers();
  let obtained;
  let identity;
  try {
    const ceremony = createLocalTotpEnrollment(
      {
        ...lease,
        async issueAdminEnrollmentPasswordProof(id, email, password) {
          identity = id;
          obtained = await lease.issueAdminEnrollmentPasswordProof(
            id,
            email,
            password,
          );
          entered.resolve();
          await complete.promise;
          return obtained;
        },
      },
      vault,
    );
    const pending = ceremony.begin(input.email, input.password);
    await entered.promise;
    assert.ok(obtained);
    await ceremony.close();
    complete.resolve();
    assert.equal(await pending, null);
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(identity, obtained),
      null,
    );
    assert.equal(getFactor(), undefined);
    assert.equal(await ceremony.begin(input.email, input.password), null);
  } finally {
    complete.resolve();
    await lease.release();
  }
});

test("expired or canceled staged rows cannot be confirmed by this or another ceremony", async (t) => {
  const { file, input, lease, vault, withDb, getFactor, sessionCount } =
    await setup(t);
  try {
    let time = 1;
    const store = fixtureRegistry(file, () => time);
    for (const expired of [false, true]) {
      const ceremony = createLocalTotpEnrollment(store, vault);
      const uri = await ceremony.begin(input.email, input.password);
      assert.ok(uri);
      const code = firstCodeFromUri(uri);
      const fresh = createLocalTotpEnrollment(store, vault);
      assert.equal(await fresh.confirm(code), false);
      if (expired) time += 120_000;
      else await ceremony.close();
      assert.equal(await ceremony.confirm(code), false);
      assert.equal(getFactor().confirmed_at_ms, null);
      assert.equal(getFactor().last_accepted_step, null);
      await ceremony.close();
      await fresh.close();
      // Independent fixtures share a database only to keep the suite quick.
      if (!expired) withDb((db) => db.exec("DELETE FROM totp_factors"));
    }
    assert.equal(sessionCount(), 0);
  } finally {
    await lease.release();
  }
});

test("storage and vault failures are neutral and never hand material to the caller", async (t) => {
  const { input, lease, vault, getFactor } = await setup(t);
  try {
    for (const overrides of [
      { recheckAdminEnrollmentPasswordProof: async () => null },
      { stageAdminTotpFactor: async () => false },
      {
        issueAdminEnrollmentPasswordProof: async () => {
          throw new Error("private fixture");
        },
      },
    ]) {
      const ceremony = createLocalTotpEnrollment(
        { ...lease, ...overrides },
        vault,
      );
      assert.equal(await ceremony.begin(input.email, input.password), null);
      assert.equal(await ceremony.confirm("000000"), false);
      assert.equal(getFactor(), undefined);
    }
    const refused = createLocalTotpEnrollment(lease, {
      ...vault,
      seal: () => null,
    });
    assert.equal(await refused.begin(input.email, input.password), null);
    assert.equal(getFactor(), undefined);
  } finally {
    await lease.release();
  }
});

test("closing while a stage is queued prevents any write or disclosure", async (t) => {
  const { input, lease, vault, getFactor } = await setup(t);
  const entered = Promise.withResolvers();
  const complete = Promise.withResolvers();
  try {
    let identity;
    let proof;
    const ceremony = createLocalTotpEnrollment(
      {
        ...lease,
        async stageAdminTotpFactor(...args) {
          [identity, proof] = args;
          // A different local attempt cannot revoke the real proof.
          await lease.discardAdminEnrollmentPasswordProof({}, proof);
          assert.ok(
            await lease.recheckAdminEnrollmentPasswordProof(identity, proof),
          );
          entered.resolve();
          await complete.promise;
          return lease.stageAdminTotpFactor(...args);
        },
      },
      vault,
    );
    const pending = ceremony.begin(input.email, input.password);
    await entered.promise;
    await ceremony.close();
    complete.resolve();
    assert.equal(await pending, null);
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(identity, proof),
      null,
    );
    assert.equal(getFactor(), undefined);
  } finally {
    complete.resolve();
    await lease.release();
  }
});

test("confirmation errors close the ceremony without revealing diagnostics", async (t) => {
  const { input, lease, vault, getFactor } = await setup(t);
  try {
    let called = 0;
    const ceremony = createLocalTotpEnrollment(
      {
        ...lease,
        async confirmPendingAdminTotpFactor() {
          called += 1;
          throw new Error("private fixture");
        },
        async discardAdminEnrollmentPasswordProof(...args) {
          await lease.discardAdminEnrollmentPasswordProof(...args);
          throw new Error("private fixture");
        },
      },
      vault,
    );
    assert.ok(await ceremony.begin(input.email, input.password));
    assert.equal(await ceremony.confirm("000000"), false);
    assert.equal(await ceremony.confirm("000000"), false);
    assert.equal(called, 1);
    assert.equal(getFactor().confirmed_at_ms, null);
  } finally {
    await lease.release();
  }
});

test("the dedicated socket stages and confirms only an admitted administrator", async (t) => {
  const { file, input, lease, vault, getFactor, sessionCount } = await setup(t);
  const listener = await startLocalEnrollmentAdmissionTransport(
    () => undefined,
    undefined,
    undefined,
    createLocalTotpEnrollment(fixtureRegistry(file), vault),
  );
  try {
    const origin = "http://127.0.0.1:" + listener.port;
    const page = await globalThis.fetch(origin, {
      headers: { "Accept-Language": "fr-FR" },
      signal: globalThis.AbortSignal.timeout(3_000),
    });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("referrer-policy"), "no-referrer");
    assert.match(
      page.headers.get("content-security-policy"),
      /form-action 'none'/u,
    );
    // IDN domain names are canonicalized by the server, not rejected by a
    // browser's inconsistent HTML type=email validity implementation.
    assert.match(
      await page.text(),
      /id="email" type="text" inputmode="email" maxlength="1024"[^>]+required/u,
    );
    const post = (url, body, suppliedOrigin = origin) =>
      globalThis.fetch(origin + url, {
        method: "POST",
        headers: { Origin: suppliedOrigin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: globalThis.AbortSignal.timeout(3_000),
      });
    const terminal = listener.takeTerminalCode();
    const credentials = { email: input.email, password: input.password };
    const denied = await post(localEnrollmentBeginPath, {
      continuation: terminal,
      ...credentials,
    });
    assert.equal(denied.status, 403);
    assert.equal(await denied.text(), "");
    assert.equal(getFactor(), undefined);
    const admitted = await post(localEnrollmentAdmissionPath, {
      code: terminal,
    });
    assert.equal(admitted.status, 200);
    const { continuation } = await admitted.json();
    const foreign = await post(
      localEnrollmentBeginPath,
      { continuation, ...credentials },
      "http://foreign.invalid",
    );
    assert.equal(foreign.status, 403);
    assert.equal(getFactor(), undefined);
    const begun = await post(localEnrollmentBeginPath, {
      continuation,
      ...credentials,
    });
    assert.equal(begun.status, 200);
    assert.equal(begun.headers.get("cache-control"), "no-store");
    assert.equal(begun.headers.get("referrer-policy"), "no-referrer");
    assert.equal(begun.headers.get("x-content-type-options"), "nosniff");
    assert.equal(begun.headers.get("set-cookie"), null);
    const pending = getFactor();
    assert.equal(pending.confirmed_at_ms, null);
    const data = await begun.json();
    assert.deepEqual(Object.keys(data), ["setupUri"]);
    assert.ok(!data.setupUri.includes(pending.secret_envelope));
    const code = firstCodeFromUri(data.setupUri);
    const wrongProof = await post(localEnrollmentConfirmPath, {
      continuation: terminal,
      code,
    });
    assert.equal(wrongProof.status, 403);
    assert.equal(getFactor().confirmed_at_ms, null);
    const confirmed = await post(localEnrollmentConfirmPath, {
      continuation,
      code,
    });
    assert.equal(confirmed.status, 204);
    assert.equal(confirmed.headers.get("set-cookie"), null);
    assert.equal(getFactor().confirmed_at_ms, 1);
    assert.equal(sessionCount(), 0);
    assert.equal(listener.resume(continuation), null);
    await listener.close();
    await assert.rejects(
      post(localEnrollmentConfirmPath, { continuation, code }),
    );
  } finally {
    await listener.close();
    await lease.release();
  }
});
