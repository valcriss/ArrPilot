import { describe, expect, it } from "vitest";
import { normalizeAccountEmail } from "./account-email.js";

describe("account e-mail identity", () => {
  it("uses a case-insensitive key but preserves the case of the delivery local part", () => {
    const normalized = normalizeAccountEmail(
      "  Reader.Example+Watch@ExAmPlE.FR  ",
    );
    expect(normalized).toEqual({
      key: "reader.example+watch@example.fr",
      deliveryAddress: "Reader.Example+Watch@example.fr",
    });
    expect(normalizeAccountEmail(normalized?.key)?.key).toBe(normalized?.key);
    expect(Object.isFrozen(normalized)).toBe(true);
  });

  it("converges Unicode and ASCII forms of a domain without folding other identities", () => {
    expect(normalizeAccountEmail("Reader@bücher.example")).toEqual({
      key: "reader@xn--bcher-kva.example",
      deliveryAddress: "Reader@xn--bcher-kva.example",
    });
    expect(normalizeAccountEmail("reader@bu\u0308cher。example")?.key).toBe(
      normalizeAccountEmail("reader@XN--BCHER-KVA.example")?.key,
    );
    const keys = ["reader.name", "readername", "reader.name+watch"].map(
      (local) => normalizeAccountEmail(local + "@example.fr")?.key,
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain(undefined);
  });

  it("accepts SMTP dot-atom characters and the exact supported limits", () => {
    const local = "a".repeat(64);
    const domain = ["b".repeat(63), "c".repeat(63), "d".repeat(58), "fr"].join(
      ".",
    );
    const boundary = local + "@" + domain;
    expect(boundary).toHaveLength(254);
    expect(normalizeAccountEmail(boundary)?.key).toBe(boundary);
    expect(normalizeAccountEmail(boundary + "r")).toBeNull();
    expect(
      normalizeAccountEmail("Reader!$%&'*+-/=?^_{}|~@example.fr")?.key,
    ).toBe("reader!$%&'*+-/=?^_{}|~@example.fr");
  });

  it.each([
    null,
    42,
    {},
    "",
    "a".repeat(1025),
    "a".repeat(65) + "@example.fr",
    "reader@" + "a".repeat(64) + ".fr",
    "reader",
    "@example.fr",
    "reader@",
    "reader@@example.fr",
    ".reader@example.fr",
    "reader.@example.fr",
    "reader..name@example.fr",
    "reader name@example.fr",
    '"reader"@example.fr',
    "rémi@example.fr",
    "reader@example",
    "reader@example.fr.",
    "reader@-example.fr",
    "reader@example-.fr",
    "reader@ex_ample.fr",
    "reader@exa..mple.fr",
    "reader@[192.0.2.1]",
    "reader@192.0.2.1",
    "reader@xn--.example",
    "reader@example.fr/path",
    "reader@exa%6dple.fr",
    "reader@example.fr\r\n",
    "read\u200ber@example.fr",
  ])(
    "returns no identity for an unsupported or malformed input (%j)",
    (input) => {
      expect(normalizeAccountEmail(input)).toBeNull();
    },
  );
});
