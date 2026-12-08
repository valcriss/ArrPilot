import { Buffer } from "node:buffer";
import { createSecretEnvelope } from "@arrpilot/security";
import { describe, expect, it, vi } from "vitest";
import { prepareTotpEnrollmentMaterial } from "./totp-enrollment-material.js";

const owner = "fixture-admin";
const address = "reader+setup?mail&test@example.test";
const fixtureVault = () =>
  createSecretEnvelope(
    "fixture-key",
    new Map([["fixture-key", Buffer.alloc(32, 83)]]),
  );

function decodeFixture(encoded: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = Array.from(encoded, (c) =>
    alphabet.indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  return Buffer.from(
    bits.match(/.{8}/gu)?.map((g) => Number.parseInt(g, 2)) ?? [],
  );
}

describe("private TOTP enrollment material", () => {
  it("encodes the same twenty bytes as the envelope for this owner and factor", () => {
    const vault = fixtureVault();
    let captured: Buffer | undefined;
    const material = prepareTotpEnrollmentMaterial(
      owner,
      address,
      (seed, context) => {
        captured = seed;
        return vault.seal(seed, context);
      },
    );
    if (material === null) throw new Error("Missing fixture material");
    const uri = material.takeSetupUri();
    if (uri === null) throw new Error("Missing fixture URI");
    const url = new URL(uri);
    const encoded = url.searchParams.get("secret") ?? "";
    expect(url.protocol).toBe("otpauth:");
    expect(url.hostname).toBe("totp");
    expect(decodeURIComponent(url.pathname)).toBe("/ArrPilot:" + address);
    expect(url.searchParams.get("issuer")).toBe("ArrPilot");
    expect(url.searchParams.get("algorithm")).toBe("SHA1");
    expect(url.searchParams.get("digits")).toBe("6");
    expect(url.searchParams.get("period")).toBe("30");
    expect(url.searchParams.has("test")).toBe(false);
    expect(url.searchParams.size).toBe(5);
    expect(encoded).toMatch(/^[A-Z2-7]{32}$/);
    const context = {
      purpose: "totp",
      ownerId: owner,
      recordId: material.factorId,
    };
    expect(vault.open(material.secretEnvelope, context)).toEqual(
      decodeFixture(encoded),
    );
    expect(
      vault.open(material.secretEnvelope, {
        ...context,
        ownerId: "another-admin",
      }),
    ).toBeNull();
    expect(
      vault.open(material.secretEnvelope, {
        ...context,
        recordId: "another-factor",
      }),
    ).toBeNull();
    expect(JSON.stringify(material)).not.toContain(encoded);
    expect(material.takeSetupUri()).toBeNull();
    expect(captured?.every((byte) => byte === 0)).toBe(true);
  });

  it("generates separate factor IDs and random keys for each attempt", () => {
    const vault = fixtureVault();
    const first = prepareTotpEnrollmentMaterial(owner, address, vault.seal);
    const second = prepareTotpEnrollmentMaterial(owner, address, vault.seal);
    if (first === null || second === null)
      throw new Error("Missing fixture material");
    expect(first.factorId).not.toBe(second.factorId);
    const take = (m: typeof first) =>
      new URL(m.takeSetupUri() ?? "").searchParams.get("secret");
    expect(take(first)).not.toBe(take(second));
  });

  it("discards undelivered material and clears the seed on vault refusal or failure", () => {
    const vault = fixtureVault();
    let captured: Buffer | undefined;
    const material = prepareTotpEnrollmentMaterial(
      owner,
      address,
      (seed, context) => {
        captured = seed;
        return vault.seal(seed, context);
      },
    );
    material?.discard();
    material?.discard();
    expect(material?.takeSetupUri()).toBeNull();
    expect(captured?.every((byte) => byte === 0)).toBe(true);

    for (const fail of [false, true]) {
      const result = prepareTotpEnrollmentMaterial(owner, address, (seed) => {
        captured = seed;
        if (fail) throw new Error("Vault fixture failure");
        return null;
      });
      expect(result).toBeNull();
      expect(captured?.every((byte) => byte === 0)).toBe(true);
    }
  });

  it("rejects malformed or noncanonical owner data before touching the vault", () => {
    const seal = vi.fn(() => null);
    expect(prepareTotpEnrollmentMaterial("", address, seal)).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial("x".repeat(129), address, seal),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial("fixture/admin", address, seal),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial(owner, "Reader@example.test", seal),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial(owner, "reader:other@example.test", seal),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial(owner, "reader@example.test\n", seal),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial(
        owner,
        undefined as unknown as string,
        seal,
      ),
    ).toBeNull();
    expect(
      prepareTotpEnrollmentMaterial(42 as unknown as string, address, seal),
    ).toBeNull();
    expect(seal).not.toHaveBeenCalled();
  });
});
