import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const archiveName = "archive.enc";
const receiptName = "receipt.json";
const magic = Buffer.from("ARRPILOT-SQLITE-SEALED\n", "ascii");
const maxCiphertextBytes = 4 * 1024 ** 2;
const archiveIdPattern =
  /^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.arrpilot\.enc$/u;

function checkId(id) {
  assert.equal(typeof id, "string", "Expected an exact encrypted archive ID");
  assert.equal(archiveIdPattern.exec(id)?.[0], id, "Invalid archive ID");
}

async function regularBytes(root, name, maximum) {
  const path = join(root, name);
  const info = await lstat(path);
  assert.ok(info.isFile() && info.size > 0 && info.size <= maximum);
  const contents = await readFile(path);
  assert.equal(contents.length, info.size);
  return contents;
}

async function ciphertext(root) {
  const bytes = await regularBytes(root, archiveName, maxCiphertextBytes);
  assert.equal(bytes.includes("SQLite format 3"), false);
  assert.ok(
    bytes.subarray(0, magic.length).equals(magic),
    "Expected sealed fixture format",
  );
  return bytes;
}

function report(id, bytes) {
  return {
    version: 1,
    archiveId: id,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export async function makeComposeRecoveryReceipt(root, id) {
  checkId(id);
  assert.deepEqual(await readdir(root), [archiveName]);
  await writeFile(
    join(root, receiptName),
    JSON.stringify(report(id, await ciphertext(root))) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}

export async function verifyComposeRecoveryTransit(root) {
  assert.deepEqual((await readdir(root)).sort(), [archiveName, receiptName]);
  const receipt = JSON.parse(
    (await regularBytes(root, receiptName, 512)).toString("utf8"),
  );
  checkId(receipt?.archiveId);
  assert.deepEqual(
    receipt,
    report(receipt.archiveId, await ciphertext(root)),
    "Fixture archive receipt mismatch",
  );
  return receipt.archiveId;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, root, id] = process.argv.slice(2);
  if (process.argv.length === 5 && command === "receipt" && root && id)
    await makeComposeRecoveryReceipt(root, id);
  else if (process.argv.length === 4 && command === "verify" && root)
    console.log(await verifyComposeRecoveryTransit(root));
  else throw new Error("Provide an exact fixture directory and operation");
}
