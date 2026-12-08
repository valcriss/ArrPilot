import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { request } from "node:http";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { buildApp } from "../dist/app.js";
import {
  localEnrollmentAdmissionPath,
  startLocalEnrollmentAdmissionTransport,
} from "../dist/http/local-enrollment-admission-transport.js";

import {
  localEnrollmentBeginPath,
  localEnrollmentConfirmPath,
} from "../dist/http/local-enrollment-routes.js";

const signal = () => globalThis.AbortSignal.timeout(3_000);
const loopback = (listener) => "http://127.0.0.1:" + listener.port;

async function post(
  origin,
  body,
  {
    url = localEnrollmentAdmissionPath,
    headers = {},
    type = "application/json",
    requestSignal = signal(),
  } = {},
) {
  const response = await globalThis.fetch(origin + url, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": type, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: requestSignal,
  });
  return {
    status: response.status,
    cache: response.headers.get("cache-control"),
    cookie: response.headers.get("set-cookie"),
    body: await response.text(),
  };
}

test("only the correct one-time code reserves the dedicated loopback listener", async () => {
  const reserved = [];
  const listener = await startLocalEnrollmentAdmissionTransport((claim) => {
    reserved.push(claim);
  });
  try {
    const origin = loopback(listener);
    const code = listener.takeTerminalCode();
    assert.ok(code);
    assert.equal(listener.takeTerminalCode(), null);
    assert.equal((await post(origin, { code: "wrong" })).status, 403);
    assert.equal(reserved.length, 0);
    const result = await post(origin, { code });
    assert.equal(result.status, 200);
    assert.equal(result.cache, "no-store");
    assert.equal(result.cookie, null);
    const response = JSON.parse(result.body);
    assert.deepEqual(Object.keys(response), ["continuation"]);
    assert.match(response.continuation, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(response.continuation, code);
    assert.equal(listener.resume(code), null);
    assert.equal(listener.resume(response.continuation), reserved[0]);
    assert.equal(reserved.length, 1);
    assert.equal(listener.authorizes(reserved[0]), true);
    assert.equal(listener.authorizes({}), false);
    assert.equal((await post(origin, { code })).status, 403);
    assert.equal(reserved.length, 1);
  } finally {
    await listener.close();
  }
  assert.equal(listener.authorizes(reserved[0]), false);
  await assert.rejects(post(loopback(listener), { code: "expired" }));
});

function wireStatus(origin, body, headers) {
  const serialized = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      origin + localEnrollmentAdmissionPath,
      {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(serialized),
          ...headers,
        },
        signal: signal(),
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    req.once("error", reject);
    req.end(serialized);
  });
}

test("origin, host, method and proxy controls run before admission", async () => {
  const listener = await startLocalEnrollmentAdmissionTransport(() =>
    assert.fail("not admitted"),
  );
  try {
    const origin = loopback(listener);
    const code = listener.takeTerminalCode();
    for (const headers of [
      { Origin: "http://example.invalid" },
      { Host: "example.invalid" },
      { "X-Forwarded-Host": "example.invalid" },
    ]) {
      assert.equal(await wireStatus(origin, { code }, headers), 403);
    }
    const get = await globalThis.fetch(origin + localEnrollmentAdmissionPath, {
      signal: signal(),
    });
    assert.equal(get.status, 403);
  } finally {
    await listener.close();
  }
});

test("only the exact JSON request path and bounded original body are accepted", async () => {
  const listener = await startLocalEnrollmentAdmissionTransport(() =>
    assert.fail("not admitted"),
  );
  try {
    const origin = loopback(listener);
    const code = listener.takeTerminalCode();
    assert.equal(
      (
        await post(
          origin,
          { code },
          { url: localEnrollmentAdmissionPath + "?x=1" },
        )
      ).status,
      404,
    );
    assert.equal(
      (await post(origin, { code }, { type: "text/plain" })).status,
      415,
    );
    assert.equal((await post(origin, { code: "x".repeat(513) })).status, 413);
    assert.equal((await post(origin, "{")).status, 400);
    assert.equal((await post(origin, { code, unexpected: true })).status, 400);
    const throttled = await post(origin, { code });
    assert.equal(throttled.status, 429);
  } finally {
    await listener.close();
  }
});

test("the public application does not register enrollment admission", async () => {
  const app = buildApp();
  try {
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    for (const url of [
      localEnrollmentAdmissionPath,
      localEnrollmentBeginPath,
      localEnrollmentConfirmPath,
    ]) {
      assert.equal(
        (await post(address, { code: "fixture" }, { url })).status,
        404,
      );
    }
  } finally {
    await app.close();
  }
});

test("errors are neutral and a bounded listener closes automatically", async () => {
  await assert.rejects(
    startLocalEnrollmentAdmissionTransport(() => {}, 0),
    RangeError,
  );
  let failedReservation;
  const listener = await startLocalEnrollmentAdmissionTransport(
    (reservation) => {
      failedReservation = reservation;
      throw new Error("private diagnostic");
    },
  );
  try {
    const result = await post(loopback(listener), {
      code: listener.takeTerminalCode(),
    });
    assert.equal(result.status, 503);
    assert.equal(result.body, "");
    assert.ok(failedReservation);
    assert.equal(listener.authorizes(failedReservation), false);
  } finally {
    await listener.close();
  }
  const short = await startLocalEnrollmentAdmissionTransport(() => {}, 25);
  try {
    assert.ok(short.takeTerminalCode());
    await setTimeout(100);
    assert.equal(short.authorizes({}), false);
    await assert.rejects(post(loopback(short), { code: "fixture" }));
  } finally {
    await short.close();
  }
});

test("closing during a callback revokes the reservation and does not send success", async () => {
  const done = Promise.withResolvers();
  let listener;
  let admitted;
  listener = await startLocalEnrollmentAdmissionTransport(
    async (reservation) => {
      admitted = reservation;
      await listener.close();
      done.resolve();
    },
  );
  const code = listener.takeTerminalCode();
  try {
    await assert.rejects(post(loopback(listener), { code }));
    await done.promise;
    assert.ok(admitted);
    assert.equal(listener.authorizes(admitted), false);
  } finally {
    await listener.close();
  }
});

test("successful completion invalidates the continuation and the reservation", async () => {
  let reservation;
  const listener = await startLocalEnrollmentAdmissionTransport((value) => {
    reservation = value;
  });
  const origin = loopback(listener);
  try {
    const code = listener.takeTerminalCode();
    const { continuation } = JSON.parse((await post(origin, { code })).body);
    assert.equal(listener.resume(continuation), reservation);
    assert.equal(listener.finish({}), false);
    assert.equal(listener.finish(reservation), true);
    assert.equal(listener.resume(continuation), null);
    assert.equal(listener.authorizes(reservation), false);
    assert.equal((await post(origin, { code })).status, 403);
  } finally {
    await listener.close();
  }
});

test("admission that expires before the callback returns does not disclose a continuation", async () => {
  let now = 0;
  let reservation;
  const listener = await startLocalEnrollmentAdmissionTransport(
    (admitted) => {
      reservation = admitted;
      now = 300_000;
    },
    undefined,
    () => now,
  );
  try {
    const code = listener.takeTerminalCode();
    const response = await post(loopback(listener), { code });
    assert.equal(response.status, 403);
    assert.equal(response.body, "");
    assert.ok(reservation);
    assert.equal(listener.authorizes(reservation), false);
  } finally {
    await listener.close();
  }
});

test("an abandoned admission response revokes the reservation before a continuation can be issued", async () => {
  const started = Promise.withResolvers();
  const finishCallback = Promise.withResolvers();
  const controller = new globalThis.AbortController();
  const listener = await startLocalEnrollmentAdmissionTransport(
    async (reservation) => {
      started.resolve(reservation);
      await finishCallback.promise;
    },
  );
  const code = listener.takeTerminalCode();
  try {
    const fetch = post(
      loopback(listener),
      { code },
      { requestSignal: controller.signal },
    );
    const admission = await started.promise;
    assert.equal(listener.authorizes(admission), true);
    controller.abort();
    await assert.rejects(fetch);
    for (let i = 0; i < 50 && listener.authorizes(admission); i += 1) {
      await setTimeout(10);
    }
    assert.equal(listener.authorizes(admission), false);
  } finally {
    finishCallback.resolve();
    await listener.close();
  }
});

test("begin validates input and cancels work when the admitted socket disconnects", async () => {
  const started = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const controller = new globalThis.AbortController();
  const listener = await startLocalEnrollmentAdmissionTransport(
    () => undefined,
    undefined,
    undefined,
    {
      async begin() {
        started.resolve();
        await stopped.promise;
        return "synthetic-uri";
      },
      async confirm() {
        assert.fail("no confirmation permitted");
      },
      async close() {
        stopped.resolve();
      },
    },
  );
  try {
    const origin = loopback(listener);
    const { continuation } = JSON.parse(
      (
        await post(origin, {
          code: listener.takeTerminalCode(),
        })
      ).body,
    );
    const body = {
      continuation,
      email: "fixture@example.invalid",
      password: "fixture",
    };
    const url = localEnrollmentBeginPath;
    assert.equal(
      (await post(origin, { ...body, extra: true }, { url })).status,
      400,
    );
    assert.equal(
      (await post(origin, { ...body, password: "x".repeat(4096) }, { url }))
        .status,
      413,
    );
    assert.equal(
      (await post(origin, body, { url, type: "text/plain" })).status,
      415,
    );
    const result = post(origin, body, {
      url,
      requestSignal: controller.signal,
    });
    await started.promise;
    controller.abort();
    await assert.rejects(result);
    await stopped.promise;
    assert.equal(listener.resume(continuation), null);
  } finally {
    await listener.close();
  }
});

test("rejection and unexpected errors never expose enrollment details", async () => {
  const listener = await startLocalEnrollmentAdmissionTransport(
    () => undefined,
    undefined,
    undefined,
    {
      async begin() {
        return null;
      },
      async confirm(value) {
        if (value === "000000") return false;
        throw new Error("private diagnostic");
      },
      async close() {},
    },
  );
  try {
    const origin = loopback(listener);
    const { continuation } = JSON.parse(
      (
        await post(origin, {
          code: listener.takeTerminalCode(),
        })
      ).body,
    );
    const begin = await post(
      origin,
      { continuation, email: "fiction", password: "fiction" },
      { url: localEnrollmentBeginPath },
    );
    assert.equal(begin.status, 403);
    assert.equal(begin.body, "");
    for (const [code, status] of [
      ["000000", 403],
      ["111111", 503],
    ]) {
      const result = await post(
        origin,
        { continuation, code },
        { url: localEnrollmentConfirmPath },
      );
      assert.equal(result.status, status);
      assert.equal(result.body, "");
    }
    assert.equal(listener.resume(continuation), null);
  } finally {
    await listener.close();
  }
});
