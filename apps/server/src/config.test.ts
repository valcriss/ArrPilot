import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readServerConfig } from "./config.js";

describe("server startup settings", () => {
  it("binds to loopback by default and prioritizes the ArrPilot-specific port", () => {
    expect(readServerConfig({ HOST: "0.0.0.0" })).toEqual({
      host: "127.0.0.1",
      port: 3000,
    });
    expect(readServerConfig({ PORT: "1" }).port).toBe(1);
    expect(
      readServerConfig({ ARRPILOT_PORT: "65535", PORT: "3001" }).port,
    ).toBe(65535);
  });

  it.each([
    "",
    " 3000",
    "3000 ",
    "3000\n",
    "٣٠٠٠",
    "000042",
    "0",
    "65536",
    "1.5",
    "+42",
    "1e2",
    "fixture-sensitive-string",
  ])(
    "rejects malformed or out-of-range values without echoing them",
    (value) => {
      expect(() =>
        readServerConfig({ ARRPILOT_PORT: value, PORT: "3000" }),
      ).toThrow(/^ARRPILOT_PORT must be an integer from 1 to 65535$/);
    },
  );

  it("accepts an explicitly configured absolute database file", () => {
    const file = resolve("fixture directory", "installation.sqlite");
    expect(
      readServerConfig({ ARRPILOT_DATABASE_FILE: file }).databaseFile,
    ).toBe(file);
  });

  it.each([
    "",
    "fixture.sqlite",
    "file:///fixture.sqlite",
    " relative",
    "//fixture.invalid/data.sqlite",
    resolve("test") + "\0",
  ])("rejects an invalid database path without exposing its value", (value) => {
    expect(() => readServerConfig({ ARRPILOT_DATABASE_FILE: value })).toThrow(
      /^ARRPILOT_DATABASE_FILE must be an absolute local path$/,
    );
  });

  it("rejects malformed legacy PORT if the ArrPilot setting is unset", () => {
    expect(() => readServerConfig({ PORT: "fixture-invalid" })).toThrow(
      /^PORT must be an integer from 1 to 65535$/,
    );
  });
});
