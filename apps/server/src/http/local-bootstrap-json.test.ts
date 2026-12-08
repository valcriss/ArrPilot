import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { readLocalBootstrapJson } from "./local-bootstrap-json.js";

const input = {
  email: "fixture@example.invalid",
  password: "A fictitious ✨ passphrase",
  token: "fixture-local-token",
};
const payload = Buffer.from(JSON.stringify(input));
const metadata = (size: number, media = "application/json") => [
  "Content-Length",
  String(size),
  "Content-Type",
  media,
];

describe("bounded bootstrap JSON", () => {
  it("accepts a split UTF-8 body with the exact three fields", async () => {
    const firstByte = payload.indexOf(Buffer.from("✨")) + 1;
    const body = Readable.from([
      payload.subarray(0, firstByte),
      payload.subarray(firstByte),
    ]);
    expect(
      await readLocalBootstrapJson(
        metadata(payload.length, "application/json; charset=utf-8"),
        body,
      ),
    ).toEqual({ kind: "ok", value: input });
  });

  it.each([
    { raw: ["Content-Type", "application/json"], kind: "invalid" },
    { raw: metadata(0), kind: "invalid" },
    { raw: metadata(-1), kind: "invalid" },
    { raw: metadata(8193), kind: "too_large" },
    { raw: metadata(10, "text/plain"), kind: "unsupported_media" },
    {
      raw: metadata(10, "application/json; charset=latin-1"),
      kind: "unsupported_media",
    },
    { raw: ["Content-Length", "10"], kind: "unsupported_media" },
    {
      raw: [...metadata(10), "content-type", "application/json"],
      kind: "invalid",
    },
    { raw: [...metadata(10), "CONTENT-LENGTH", "10"], kind: "invalid" },
    { raw: [...metadata(10), "Transfer-Encoding", "chunked"], kind: "invalid" },
    {
      raw: [...metadata(10), "Content-Encoding", "gzip"],
      kind: "unsupported_media",
    },
    { raw: [...metadata(10), "Host"], kind: "invalid" },
  ])(
    "rejects bad metadata before touching the stream",
    async ({ raw, kind }) => {
      const iterate = vi.fn(async function* () {
        yield payload;
      });
      expect(
        await readLocalBootstrapJson(raw, { [Symbol.asyncIterator]: iterate }),
      ).toEqual({ kind });
      expect(iterate).not.toHaveBeenCalled();
    },
  );

  it.each([
    { chunks: [payload], size: payload.length + 1, kind: "invalid" },
    { chunks: [payload], size: payload.length - 1, kind: "invalid" },
    { chunks: [Buffer.alloc(8193)], size: 8192, kind: "too_large" },
    { chunks: ["Unexpected decoded string"], size: 25, kind: "invalid" },
    { chunks: [Buffer.from([0xff])], size: 1, kind: "invalid" },
  ])(
    "bounds actual reads independently of their declared size",
    async ({ chunks, size, kind }) => {
      expect(
        await readLocalBootstrapJson(metadata(size), Readable.from(chunks)),
      ).toEqual({ kind });
    },
  );

  it.each([
    "[",
    "null",
    "[]",
    "{}",
    JSON.stringify({ ...input, token: 1 }),
    JSON.stringify({ ...input, extra: true }),
  ])("does not return invalid JSON or unexpected fields", async (json) => {
    expect(
      await readLocalBootstrapJson(
        metadata(Buffer.byteLength(json)),
        Readable.from([Buffer.from(json)]),
      ),
    ).toEqual({ kind: "invalid" });
  });

  it("does not expose errors after a partial read", async () => {
    async function* interrupted() {
      yield payload.subarray(0, 3);
      throw new Error("Fictitious sensitive diagnostic");
    }
    expect(
      await readLocalBootstrapJson(metadata(payload.length), interrupted()),
    ).toEqual({ kind: "invalid" });
  });
});
