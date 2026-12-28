import { describe, expect, it } from "vitest";
import { projectBoundedMovieStream } from "./bounded-movie-projection.js";

const signal = () => new AbortController().signal;
const project = (row: unknown) =>
  row && typeof row === "object" && "id" in row && typeof row.id === "number"
    ? { id: row.id }
    : null;

const fragments = async function* (body: Uint8Array, size = 8_192) {
  for (let i = 0; i < body.length; i += size) yield body.subarray(i, i + size);
};

describe("bounded movie projection", () => {
  it("projects a fragmented multibyte response and retains no raw fields", async () => {
    const body = Buffer.from(
      JSON.stringify([{ id: 1, title: 'é ["}', nested: [[{}]] }]),
    );
    await expect(
      projectBoundedMovieStream(fragments(body, 1), project, signal()),
    ).resolves.toEqual([{ id: 1 }]);
  });

  it("reads only each supplied typed-array view, including nonzero byte offsets", async () => {
    const payload = Buffer.from(
      JSON.stringify([
        { id: 1, title: "é" },
        { id: 2, title: "[]{}" },
      ]),
    );
    const pieces = (async function* () {
      for (let pos = 0; pos < payload.length; pos += 3) {
        const bytes = payload.subarray(pos, pos + 3);
        const backing = Buffer.concat([
          Buffer.from("bad"),
          bytes,
          Buffer.from("bad"),
        ]);
        yield new Uint8Array(
          backing.buffer,
          backing.byteOffset + 3,
          bytes.length,
        );
      }
    })();
    await expect(
      projectBoundedMovieStream(pieces, project, signal()),
    ).resolves.toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("handles all 10,000 rows over the previous buffered byte limit", async () => {
    const body = Buffer.from(
      JSON.stringify(
        Array.from({ length: 10_000 }, (_, i) => ({
          id: i + 1,
          title: "x".repeat(150),
        })),
      ),
    );
    expect(body.byteLength).toBeGreaterThan(1_048_576);
    const result = await projectBoundedMovieStream(
      fragments(body),
      project,
      signal(),
    );
    expect(result).toHaveLength(10_000);
    expect(result.at(-1)).toEqual({ id: 10_000 });
  });

  it.each([
    '[{"id":1}',
    '[{"id":1},]',
    '[{"id":1}] null',
    '[{"id":1}{"id":2}]',
    '[{"id":1},{"id":1}]',
    '[{"id":0}]',
    '[{"id":1,"x":[}]',
    '[{"id":1,"x":NaN}]',
    '[{"id":1,"x":"' + "x".repeat(65_536) + '"}]',
    '[{"id":1,"x":' + "[".repeat(32) + "0" + "]".repeat(32) + "}]",
    "null",
    "[1]",
  ])(
    "does not return a partial result from an invalid stream",
    async (input) => {
      await expect(
        projectBoundedMovieStream(
          fragments(Buffer.from(input)),
          project,
          signal(),
        ),
      ).rejects.toThrow();
    },
  );

  it("rejects invalid UTF-8 rather than inserting replacement characters", async () => {
    const bytes = Buffer.concat([
      Buffer.from('[{"id":1,"title":"'),
      Buffer.from([255]),
      Buffer.from('"}]'),
    ]);
    await expect(
      projectBoundedMovieStream(fragments(bytes, 1), project, signal()),
    ).rejects.toThrow();
  });

  it.each([false, true])(
    "discards observations when cancelled, even after the closing bracket",
    async (closed) => {
      const controller = new AbortController();
      const disconnect = new Error("revoked");
      const stream = (async function* () {
        yield Buffer.from(closed ? '[{"id":1}]' : '[{"id":1},');
        controller.abort(disconnect);
        if (!closed) yield Buffer.from('{"id":2}]');
      })();
      await expect(
        projectBoundedMovieStream(stream, project, controller.signal),
      ).rejects.toBe(disconnect);
    },
  );
});

it("stops and closes the iterator at the total-byte cap", async () => {
  const pad = Buffer.alloc(64 * 1024, 0x20);
  let emitted = 0;
  let closed = false;
  const stream = (async function* () {
    try {
      while (emitted < 800) {
        emitted++;
        yield pad;
      }
    } finally {
      closed = true;
    }
  })();
  await expect(
    projectBoundedMovieStream(stream, project, signal()),
  ).rejects.toThrow("limit");
  expect(emitted).toBe(513);
  expect(closed).toBe(true);
});

it("rejects a 10,001st object instead of truncating the result", async () => {
  const data = Buffer.from(
    JSON.stringify(Array.from({ length: 10_001 }, (_, i) => ({ id: i + 1 }))),
  );
  await expect(
    projectBoundedMovieStream(fragments(data), project, signal()),
  ).rejects.toThrow("limit");
});
