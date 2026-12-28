import { chmod, link, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  notificationAddress,
  parsePrivateNotificationDelivery,
  readPrivateNotificationDeliveryFile,
} from "./private-notification-delivery-file.js";

const route = {
  id: "bbb00000-1000-4000-8000-000000000001",
  actorId: "fixture-actor",
  source: null,
  channel: "webhook",
  mode: "daily",
  timeZone: "Europe/Paris",
  hour: 9,
  host: "notify.fixture.invalid",
  address: "10.10.10.10",
  port: 443,
  path: "/fixture-events",
  credentialEnvelope: "fictional-envelope",
};
const doc = (routes: unknown[]) => ({ version: 1, routes });
test("notification pins do not inherit Arr admission, resolve DNS, or accept metadata/loopback/reserved targets", () => {
  for (const address of [
    "127.0.0.1",
    "169.254.169.254",
    "100.100.100.200",
    "0.0.0.0",
    "224.1.1.1",
    "192.0.2.1",
    "198.51.100.1",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fd00:ec2::254",
    "2001:db8::1",
    "2002::1",
    "168.63.129.16",
  ])
    expect(notificationAddress(address)).toBeNull();
  for (const address of [
    "10.0.0.1",
    "192.168.10.8",
    "172.20.1.2",
    "8.8.8.8",
    "fd12::1",
  ])
    expect(notificationAddress(address)).toBe(address);
  const a = parsePrivateNotificationDelivery(doc([route]));
  expect(a.routes()[0]?.destinationLabel).toBe(
    "https://notify.fixture.invalid:443 (path hidden)",
  );
  expect(a.bindings()[0]?.digest).toMatch(/^[a-f0-9]{64}$/u);
  expect(
    parsePrivateNotificationDelivery(
      doc([{ ...route, hour: 10 }]),
    ).bindings()[0]?.digest,
  ).not.toBe(a.bindings()[0]?.digest);
  for (const patch of [
    { host: "localhost" },
    { host: "10.10.10.11" },
    { address: "127.0.0.1" },
    { host: "metadata.google.internal" },
    { host: "https://notify.fixture.invalid" },
    { path: "/../fixture" },
    { path: "//fixture" },
    { path: "/fixture?token=x" },
    { timeZone: "Invalid/Zone" },
    { hour: 24 },
    { channel: "email" },
  ])
    expect(() =>
      parsePrivateNotificationDelivery(doc([{ ...route, ...patch }])),
    ).toThrow("configuration invalid");
  expect(() =>
    parsePrivateNotificationDelivery(
      doc([route, { ...route, id: "bbb00000-1000-4000-8000-000000000002" }]),
    ),
  ).toThrow();
  const { path: _path, ...common } = route;
  void _path;
  const smtp = {
    ...common,
    channel: "smtp",
    from: "sender@fixture.invalid",
    to: "Recipient@fixture.invalid",
  };
  const b = parsePrivateNotificationDelivery(doc([smtp]));
  expect(b.bindings()[0]?.recipientDigest).toMatch(/^[a-f0-9]{64}$/u);
  expect(b.routes()[0]?.destinationLabel).toContain(
    "Recipient@fixture.invalid",
  );
  expect(() =>
    parsePrivateNotificationDelivery(
      doc([
        {
          ...smtp,
          to: "recipient@fixture.invalid\r\nBcc: other@fixture.invalid",
        },
      ]),
    ),
  ).toThrow();
});
test("private route file fails closed on public permissions, symlink, hardlink, malformed or oversized replacement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "notification-route-"));
  try {
    const file = join(dir, "routes.json"),
      alias = join(dir, "alias.json");
    await writeFile(file, JSON.stringify(doc([route])), { mode: 0o600 });
    expect(
      (await readPrivateNotificationDeliveryFile(file)).bindings(),
    ).toHaveLength(1);
    await chmod(file, 0o644);
    await expect(readPrivateNotificationDeliveryFile(file)).rejects.toThrow(
      "configuration invalid",
    );
    await chmod(file, 0o600);
    await symlink(file, alias);
    await expect(readPrivateNotificationDeliveryFile(alias)).rejects.toThrow(
      "configuration invalid",
    );
    await rm(alias);
    await link(file, alias);
    await expect(readPrivateNotificationDeliveryFile(file)).rejects.toThrow(
      "configuration invalid",
    );
    await rm(alias);
    await writeFile(file, "{");
    await expect(readPrivateNotificationDeliveryFile(file)).rejects.toThrow(
      "configuration invalid",
    );
    await writeFile(file, "x".repeat(65537));
    await expect(readPrivateNotificationDeliveryFile(file)).rejects.toThrow(
      "configuration invalid",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
