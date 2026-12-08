import { expect, test } from "vitest";
import { createTrustedProxyPeers } from "./trusted-proxy-peers.js";

test("IPv4 ranges include exact boundaries and canonicalize mapped socket addresses", () => {
  const matches = createTrustedProxyPeers([
    "192.0.2.64/26",
    "198.51.100.35/32",
  ]);
  for (const ip of [
    "192.0.2.64",
    "192.0.2.127",
    "::ffff:c000:240",
    "198.51.100.35",
  ]) {
    expect(matches(ip)).toBe(true);
  }
  for (const ip of [
    "192.0.2.63",
    "192.0.2.128",
    "198.51.100.34",
    "2001:db8::1",
    "0.0.0.0",
    undefined,
  ]) {
    expect(matches(ip)).toBe(false);
  }
});

test("IPv6 ranges apply across hextets and remain isolated from IPv4", () => {
  const matches = createTrustedProxyPeers([
    "2001:DB8:0200::/39",
    "2001:db8:0400::1/128",
  ]);
  for (const ip of [
    "2001:db8:200::",
    "2001:db8:3ff:ffff:ffff:ffff:ffff:ffff",
    "2001:db8:400::1",
  ]) {
    expect(matches(ip)).toBe(true);
  }
  for (const ip of [
    "2001:db8:1ff:ffff:ffff:ffff:ffff:ffff",
    "2001:db8:400::",
    "::ffff:192.0.2.70",
    "192.0.2.70",
    "2001:db8:200::1%eth0",
  ]) {
    expect(matches(ip)).toBe(false);
  }
});

test("reject malformed prefixes, host bits, mapped CIDRs, and equivalent duplicates", () => {
  for (const entries of [
    ["192.0.2.2/"],
    ["192.0.2.0/024"],
    ["192.0.2.0/+24"],
    ["192.0.2.0/24/24"],
    ["192.0.2.0/33"],
    ["192.0.2.1/24"],
    ["2001:db8::1/64"],
    ["2001:db8::/129"],
    ["::ffff:192.0.2.0/120"],
    ["::ffff:192.0.2.0/24"],
    ["192.0.2.0/32", "::ffff:c000:200"],
    ["2001:0DB8::/32", "2001:db8::/32"],
  ]) {
    expect(() => createTrustedProxyPeers(entries)).toThrow(
      /^Invalid web authentication proxy addresses$/,
    );
  }
});

test("reject universal networks including unions, but accept overlapping specific ranges", () => {
  for (const entries of [
    ["0.0.0.0/0"],
    ["::/0"],
    ["128.0.0.0/1", "0.0.0.0/1"],
    Array.from({ length: 32 }, (_, i) => {
      const first = 2 ** (31 - i);
      return (
        [24, 16, 8, 0].map((shift) => (first >>> shift) & 255).join(".") +
        "/" +
        (i + 1)
      );
    }),
    ["::/2", "4000::/2", "8000::/1", "2001:db8::/32"],
  ]) {
    expect(() => createTrustedProxyPeers(entries)).toThrow(
      /^Invalid web authentication proxy addresses$/,
    );
  }
  const matches = createTrustedProxyPeers([
    "192.0.2.64/26",
    "192.0.2.0/24",
    "::/120",
  ]);
  expect(matches("192.0.2.7")).toBe(true);
  expect(matches("::1")).toBe(true);
  expect(matches("::")).toBe(false);
});
