import { Buffer } from "node:buffer";
import { constants } from "node:fs";
import { mkdtemp, open, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const marker = Buffer.from("arrpilot fictional file proof\n", "utf8");

/** A test-controlled byte marker, never an Arr path or a user-supplied path.
 * This only verifies a file created by the disposable fixture itself. */
export async function createIsolatedReceiptFileFixture() {
  const root = await mkdtemp(join(tmpdir(), "arrpilot-receipt-marker-"));
  const file = join(root, "fixture.marker");
  async function observe() {
    try {
      const handle = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const before = await handle.stat();
        if (
          !before.isFile() ||
          before.nlink !== 1 ||
          before.size !== marker.length
        )
          return "unverified";
        const observed = Buffer.alloc(marker.length);
        const { bytesRead } = await handle.read(
          observed,
          0,
          observed.length,
          0,
        );
        const after = await handle.stat();
        return bytesRead === marker.length &&
          before.size === after.size &&
          before.mtimeMs === after.mtimeMs &&
          after.nlink === 1 &&
          observed.equals(marker)
          ? "fixture-file-verified"
          : "unverified";
      } finally {
        await handle.close();
      }
    } catch (error) {
      return error?.code === "ENOENT" ? "fixture-file-missing" : "unverified";
    }
  }
  return {
    observe,
    async seed() {
      await writeFile(file, marker, { mode: 0o600, flag: "wx" });
    },
    async remove() {
      await unlink(file);
    },
    async [Symbol.asyncDispose]() {
      await rm(root, { force: true, recursive: true });
    },
  };
}
