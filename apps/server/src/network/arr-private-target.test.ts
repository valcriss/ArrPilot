import { expect, test } from "vitest";
import { createArrPrivateTargetPolicy } from "./arr-private-target.js";

const address = "10.8.4.2";
const ipv6 = "fd12:3456::2";
const rule = {
  instanceId: "arr-one",
  baseUrl: "https://sonarr.lan:9443/arr/",
  addresses: [address, ipv6],
};

test("binds the admitted addresses to one instance, authority, port and path", () => {
  const pins = [...rule.addresses];
  const admit = createArrPrivateTargetPolicy([{ ...rule, addresses: pins }]);
  pins.push("10.8.4.9");
  expect(admit(rule.instanceId, rule.baseUrl, ["10.8.4.9"])).toBeNull();
  expect(admit("arr-two", rule.baseUrl, [address])).toBeNull();
  expect(
    admit(rule.instanceId, "https://radarr.lan:9443/arr/", [address]),
  ).toBeNull();
  expect(
    admit(rule.instanceId, "https://sonarr.lan:9443/other/", [address]),
  ).toBeNull();
  expect(
    admit(rule.instanceId, "https://sonarr.lan:443/arr/", [address]),
  ).toBeNull();
  expect(admit(rule.instanceId, rule.baseUrl, [])).toBeNull();
  expect(
    admit(rule.instanceId, rule.baseUrl, [address, "10.8.4.9"]),
  ).toBeNull();
  expect(
    admit(rule.instanceId, rule.baseUrl, [address, "not-an-address"]),
  ).toBeNull();
  expect(
    admit(rule.instanceId, rule.baseUrl, Array<string>(17).fill(address)),
  ).toBeNull();
  const admitted = admit(rule.instanceId, rule.baseUrl, [address, ipv6])!;
  expect(admitted).toMatchObject({
    hostname: "sonarr.lan",
    authority: "sonarr.lan:9443",
    port: 9443,
    secure: true,
    basePath: "/arr",
    addresses: [address, ipv6],
  });
  expect(Object.isFrozen(admitted)).toBe(true);
  expect(Object.isFrozen(admitted.addresses)).toBe(true);
});

test("validates the observed peer, negotiated TLS and server identity", () => {
  const admit = createArrPrivateTargetPolicy([rule]);
  const observed = [address];
  const admitted = admit(rule.instanceId, rule.baseUrl, observed)!;
  observed.push(ipv6);
  const peer = {
    address,
    port: 9443,
    tls: { authorized: true, identity: "sonarr.lan", protocol: "TLSv1.3" },
  };
  expect(admitted.allowsPeer(peer)).toBe(true);
  expect(admitted.allowsPeer({ ...peer, address: "::ffff:10.8.4.2" })).toBe(
    true,
  );
  expect(admitted.allowsPeer({ ...peer, address: undefined })).toBe(false);
  expect(admitted.allowsPeer({ ...peer, address: ipv6 })).toBe(false);
  expect(admitted.allowsPeer({ ...peer, port: 443 })).toBe(false);
  expect(admitted.allowsPeer({ address, port: 9443 })).toBe(false);
  expect(
    admitted.allowsPeer({ ...peer, tls: { ...peer.tls, protocol: "TLSv1.2" } }),
  ).toBe(true);
  expect(
    admitted.allowsPeer({ ...peer, tls: { ...peer.tls, protocol: "TLSv1.1" } }),
  ).toBe(false);
  expect(
    admitted.allowsPeer({ ...peer, tls: { ...peer.tls, authorized: false } }),
  ).toBe(false);
  expect(
    admitted.allowsPeer({
      ...peer,
      tls: { ...peer.tls, identity: "other.lan" },
    }),
  ).toBe(false);
});

test("requires explicit plain HTTP permission for this private address only", () => {
  const baseUrl = "http://192.168.10.2/";
  const input = { ...rule, baseUrl, addresses: ["192.168.10.2"] };
  expect(() => createArrPrivateTargetPolicy([input])).toThrow(
    "Invalid private Arr admission configuration",
  );
  const admit = createArrPrivateTargetPolicy([
    { ...input, allowPlainHttp: true },
  ]);
  expect(admit(input.instanceId, baseUrl, ["192.168.10.8"])).toBeNull();
  const admitted = admit(input.instanceId, baseUrl, ["192.168.10.2"])!;
  expect(admitted).toMatchObject({ secure: false, port: 80, basePath: "" });
  expect(admitted.allowsPeer({ address: "192.168.10.2", port: 80 })).toBe(true);
  expect(
    admitted.allowsPeer({
      address: "192.168.10.2",
      port: 80,
      tls: { authorized: true, identity: "192.168.10.2", protocol: "TLSv1.3" },
    }),
  ).toBe(false);
});

test("rejects malformed or ambiguous configuration without reflecting values", () => {
  const bases = [
    "https://sonarr.lan:0/",
    "https://user:fixture@example.invalid/",
    "https://sonarr.lan/arr/?mode=test",
    "ftp://sonarr.lan/",
    "https://sonarr.lan./",
    "https://sonarr.lan/path with spaces/",
    "not-an-address",
  ];
  for (const baseUrl of bases)
    expect(() => createArrPrivateTargetPolicy([{ ...rule, baseUrl }])).toThrow(
      /^Invalid private Arr admission configuration$/u,
    );
  expect(
    createArrPrivateTargetPolicy([])(rule.instanceId, rule.baseUrl, [address]),
  ).toBeNull();
  expect(() => createArrPrivateTargetPolicy([rule, rule])).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, instanceId: "" }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: [] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: [address, address] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, baseUrl: "https://10.8.4.3/" }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["172.32.0.2"] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["192.0.2.2"] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["::1"] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["fe80::2"] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["127.0.0.1"] }]),
  ).toThrow();
  expect(() =>
    createArrPrivateTargetPolicy([{ ...rule, addresses: ["fd00:ec2::2"] }]),
  ).toThrow();
  const v6 = { ...rule, baseUrl: "https://[fd12:3456::2]/", addresses: [ipv6] };
  expect(
    createArrPrivateTargetPolicy([v6])(v6.instanceId, v6.baseUrl, [ipv6])?.port,
  ).toBe(443);
});
