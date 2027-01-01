import { createSecretKey } from "node:crypto";
import { expect, test } from "vitest";
import { createWebAuthCookies } from "./web-auth-cookies.js";

const payload = "A".repeat(43);
const session = "ws1_" + payload;
const challenge = "wc1_" + payload;
const prod = createWebAuthCookies();
const dev = createWebAuthCookies("loopback-development");
const cases = { session, challenge } as const;

test("production cookies are host-only, HttpOnly, SameSite Lax and Secure", () => {
  for (const kind of ["session", "challenge"] as const) {
    expect(prod.set(kind, cases[kind], 30)).toBe(
      "__Host-arrpilot-" +
        kind +
        "=" +
        cases[kind] +
        "; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=30",
    );
    expect(prod.expire(kind)).toBe(
      "__Host-arrpilot-" +
        kind +
        "=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0",
    );
  }
});

test("loopback-only development uses distinct names and cannot consume production cookies", () => {
  const serialized = dev.set("session", session, 30);
  expect(serialized).toBe(
    "arrpilot-dev-session=" +
      session +
      "; Path=/; HttpOnly; SameSite=Lax; Max-Age=30",
  );
  expect(
    dev.read("session", ["Cookie", "arrpilot-dev-session=" + session]),
  ).toBe(session);
  expect(
    prod.read("session", ["Cookie", "arrpilot-dev-session=" + session]),
  ).toBeNull();
  expect(
    dev.read("session", ["Cookie", "__Host-arrpilot-session=" + session]),
  ).toBeNull();
  expect(() => createWebAuthCookies("custom" as "production")).toThrow(
    /^Invalid web authentication cookie mode$/,
  );
});

test("lifetime is bounded and token kinds are not interchangeable", () => {
  expect(prod.set("challenge", challenge, 120)).toContain("Max-Age=120");
  expect(prod.set("session", session, 86_400)).toContain("Max-Age=86400");
  for (const [kind, token, lifetime] of [
    ["challenge", session, 1],
    ["session", challenge, 1],
    ["session", session + "\r\nOther: fail", 60],
    ["challenge", challenge.slice(0, -1) + "B", 60],
    ["session", session.slice(0, -1) + "B", 60],
    ["challenge", challenge, 121],
    ["session", session, 86_401],
    ["session", session, 0],
    ["session", session, 0.1],
    ["session", session, Infinity],
  ] as const) {
    expect(() => prod.set(kind, token, lifetime)).toThrow(
      /^Invalid web authentication cookie$/,
    );
  }
});

test("reads only one canonical value from one raw Cookie header", () => {
  const pair = "__Host-arrpilot-session=" + session;
  const early = "__Host-arrpilot-challenge=" + challenge;
  const raw = ["Accept", "*/*", "cOoKiE", "theme=dark; " + early + "; " + pair];
  expect(prod.read("session", raw)).toBe(session);
  expect(prod.read("challenge", raw)).toBe(challenge);
  expect(prod.read("session", ["Cookie", early])).toBeNull();
  for (const headers of [
    ["Cookie", pair + "; " + pair],
    ["Cookie", pair, "cookie", "x=1"],
    ["Cookie", pair + ", x=1"],
    ["Cookie", pair + " "],
    ["Cookie", pair + "\n"],
    ["Cookie", pair.replace("=", " =")],
    ["Cookie", "__Host-arrpilot-session"],
    ["Cookie", pair.replace("=", "=%")],
    ["Cookie", pair.replace(session, challenge)],
    ["Cookie", "x=" + "a".repeat(8192) + "; " + pair],
    ["Cookie"],
    [],
  ])
    expect(prod.read("session", headers)).toBeNull();
});

test("promotion clears the challenge and emits only the fresh session", () => {
  expect(prod.promote(session, 310)).toEqual([
    prod.expire("challenge"),
    prod.set("session", session, 310),
  ]);
  expect(() => prod.promote(challenge, 310)).toThrow(
    /^Invalid web authentication cookie$/,
  );
});

test("admitted service binds challenge and session cookies to a dedicated key", () => {
  const key = createSecretKey(Buffer.alloc(32, 42));
  const bound = createWebAuthCookies("production", key);
  const same = createWebAuthCookies(
    "production",
    createSecretKey(Buffer.alloc(32, 42)),
  );
  const different = createWebAuthCookies(
    "production",
    createSecretKey(Buffer.alloc(32, 43)),
  );
  for (const kind of ["session", "challenge"] as const) {
    const cookie = bound.set(kind, cases[kind], 30).split(";")[0]!;
    expect(cookie).toMatch(/\.[A-Za-z0-9_-]{43}$/u);
    expect(bound.read(kind, ["Cookie", cookie])).toBe(cases[kind]);
    expect(same.read(kind, ["Cookie", cookie])).toBe(cases[kind]);
    expect(different.read(kind, ["Cookie", cookie])).toBeNull();
    expect(prod.read(kind, ["Cookie", cookie])).toBeNull();
    expect(
      bound.read(kind, ["Cookie", cookie.slice(0, cookie.lastIndexOf("."))]),
    ).toBeNull();
    expect(
      bound.read(kind, [
        "Cookie",
        cookie.slice(0, -1) + (cookie.endsWith("A") ? "E" : "A"),
      ]),
    ).toBeNull();
  }
  expect(() => createWebAuthCookies("loopback-development", key)).toThrow(
    "Invalid web authentication cookie binding",
  );
  expect(() =>
    createWebAuthCookies("production", createSecretKey(Buffer.alloc(16, 42))),
  ).toThrow("Invalid web authentication cookie binding");
});

test("invitation cookie uses Strict and cannot be promoted or decoded as a login credential", () => {
  const values = createWebAuthCookies(
    "production",
    createSecretKey(Buffer.alloc(32, 7)),
  );
  const invitation = "wi1_" + payload;
  const serialized = values.set("invitation", invitation, 120);
  expect(serialized).toContain(
    "; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=120",
  );
  const pair = serialized.split(";")[0]!;
  expect(values.read("invitation", ["Cookie", pair])).toBe(invitation);
  expect(values.read("challenge", ["Cookie", pair])).toBeNull();
  expect(values.read("session", ["Cookie", pair])).toBeNull();
  expect(
    values.read("invitation", [
      "Cookie",
      pair.replace("invitation", "challenge"),
    ]),
  ).toBeNull();
  expect(() => values.set("invitation", challenge, 120)).toThrow(
    "Invalid web authentication cookie",
  );
  expect(() => values.set("invitation", invitation, 121)).toThrow(
    "Invalid web authentication cookie",
  );
  expect(() => values.promote(invitation, 60)).toThrow(
    "Invalid web authentication cookie",
  );
});

test("only explicitly admitted bound production sessions may use the thirty-day cookie ceiling", () => {
  const key = createSecretKey(Buffer.alloc(32, 42));
  expect(() => createWebAuthCookies("production", undefined, true)).toThrow();
  expect(() =>
    createWebAuthCookies("loopback-development", undefined, true),
  ).toThrow();
  const bound = createWebAuthCookies("production", key, true);
  expect(bound.set("session", session, 30 * 86400)).toContain(
    "Max-Age=2592000",
  );
  expect(() => bound.set("session", session, 30 * 86400 + 1)).toThrow();
  expect(() => bound.set("challenge", challenge, 121)).toThrow();
  expect(() =>
    createWebAuthCookies("production", key).set("session", session, 86401),
  ).toThrow();
});
