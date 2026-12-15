import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { appendFile, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  makeComposeRecoveryReceipt,
  verifyComposeRecoveryTransit,
} from "./compose-recovery-transit.mjs";

const exact = "2026-12-15T07-45-00Z.arrpilot.enc";
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "compose-transit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const archive = join(directory, "archive.enc");
  await writeFile(
    archive,
    Buffer.concat([
      Buffer.from("ARRPILOT-SQLITE-SEALED\n"),
      Buffer.from([255, 75, 4, 195, 141]),
    ]),
  );
  return { directory, archive };
}
test("transports exactly the verified ciphertext and its receipt", async (t) => {
  const { directory, archive } = await fixture(t);
  await makeComposeRecoveryReceipt(directory, exact);
  assert.equal(await verifyComposeRecoveryTransit(directory), exact);
  await appendFile(archive, Buffer.from([7]));
  await assert.rejects(
    verifyComposeRecoveryTransit(directory),
    /receipt mismatch/,
  );
});
test("rejects aliases, paths, symlinks, extra files and cleartext", async (t) => {
  const { directory, archive } = await fixture(t);
  for (const id of ["latest", "../" + exact, exact + "\n"])
    await assert.rejects(
      makeComposeRecoveryReceipt(directory, id),
      /Invalid archive ID/,
    );
  await makeComposeRecoveryReceipt(directory, exact);
  const extra = join(directory, "extra");
  await writeFile(extra, "extra");
  await assert.rejects(verifyComposeRecoveryTransit(directory));
  await rm(extra);
  await rm(archive);
  await symlink(join(directory, "receipt.json"), archive);
  await assert.rejects(verifyComposeRecoveryTransit(directory));
  await rm(archive);
  await writeFile(archive, "SQLite format 3");
  await assert.rejects(verifyComposeRecoveryTransit(directory));
});
