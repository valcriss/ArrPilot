import process from "node:process";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isIP } from "node:net";
import { createLocalNotificationTransport } from "./dist/network/local-notification-transport.js";
import { parsePrivateNotificationDelivery } from "./dist/infrastructure/private-notification-delivery-file.js";

// Executed by the isolated Docker fixture only, inside an internal network.
// No externally supplied mailbox or host name, no real recipient, no relay.
const address = process.env.ARRPILOT_FIXTURE_MAILPIT_ADDRESS;
assert.equal(isIP(address), 4);
assert.match(address, /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/u);
assert.doesNotMatch(
  await readFile("/proc/net/route", "utf8"),
  /^\S+\s+00000000\s/mu,
);
assert.ok(process.getuid() > 0);
const routeConfig = {
  id: "bbb00000-1000-4000-8000-000000000001",
  actorId: "fixture-account",
  source: null,
  channel: "smtp",
  mode: "daily",
  timeZone: "UTC",
  hour: 9,
  address,
  host: "mailpit.fixture.invalid",
  port: 1025,
  from: "sender@fixture.invalid",
  to: "recipient@fixture.invalid",
  credentialEnvelope: "fixture-only-encrypted-envelope",
};
const payload = {
  deliveryId: "bbb00000-1000-4000-8000-000000000002",
  channel: "smtp",
  mode: "daily",
  windowKey: "test",
  items: [
    {
      category: "system",
      code: "delivery-test",
      transition: "available",
      severity: "info",
      observedAtMs: Date.now(),
      candidateVersion: null,
    },
  ],
  truncated: false,
};
function route(patch = {}) {
  return parsePrivateNotificationDelivery({
    version: 1,
    routes: [{ ...routeConfig, ...patch }],
  }).routes()[0];
}
const transport = createLocalNotificationTransport(() =>
  Buffer.from(
    JSON.stringify({
      username: "fixture-notification",
      password: "fixture-mailpit-password",
    }),
  ),
);
const signal = () => globalThis.AbortSignal.timeout(15000);
const permit = async () => true;
async function mailbox() {
  const response = await globalThis.fetch(
    "http://" + address + ":8025/api/v1/messages?limit=5",
    { redirect: "error", signal: globalThis.AbortSignal.timeout(1500) },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(
    Number.isInteger(body.total) &&
      Array.isArray(body.messages) &&
      body.messages.length <= 5,
  );
  return body;
}
let initial;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    initial = await mailbox();
    break;
  } catch {
    await delay(400);
  }
}
assert.ok(initial, "Mailpit fixture did not become ready");
assert.equal(initial.total, 0);
assert.deepEqual(
  await transport(route(), payload, async () => false, signal()),
  { outcome: "cancelled" },
);
assert.equal((await mailbox()).total, 0);
// A verified IP alone is insufficient; the configured TLS identity must match.
assert.equal(
  (
    await transport(
      route({ host: "wrong.fixture.invalid" }),
      payload,
      permit,
      signal(),
    )
  ).outcome,
  "unavailable",
);
assert.equal((await mailbox()).total, 0);
const rejected = await transport(
  route({ to: "blocked@fixture.invalid" }),
  payload,
  permit,
  signal(),
);
assert.deepEqual(rejected, { outcome: "rejected", retryable: false });
assert.equal((await mailbox()).total, 0);
assert.deepEqual(await transport(route(), payload, permit, signal()), {
  outcome: "accepted",
});
let accepted;
for (let attempt = 0; attempt < 20; attempt++) {
  const result = await mailbox();
  if (result.total === 1) {
    accepted = result;
    break;
  }
  assert.equal(result.total, 0);
  await delay(250);
}
assert.ok(accepted, "Expected a single captured test message");
assert.equal(accepted.messages.length, 1);
const msg = accepted.messages[0];
assert.equal(msg.Subject, "ArrPilot delivery test");
assert.equal(msg.From.Address, "sender@fixture.invalid");
assert.deepEqual(
  msg.To.map((x) => x.Address),
  ["recipient@fixture.invalid"],
);
assert.equal(msg.Cc?.length ?? 0, 0);
assert.equal(msg.Bcc?.length ?? 0, 0);
assert.equal(msg.Username, "fixture-notification");
const response = await globalThis.fetch(
  "http://" + address + ":8025/view/latest.txt",
  {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(1500),
  },
);
assert.equal(response.status, 200);
const body = await response.text();
assert.match(body, /delivery-test available info/);
assert.doesNotMatch(
  body,
  /fixture-mailpit-password|fixture-account|apiKey|credentialEnvelope/u,
);
assert.equal((await mailbox()).total, 1);
process.stdout.write(
  "Verified isolated Mailpit implicit TLS and AUTH, exact recipient rejection, cancellation, and one captured synthetic test.\n",
);
