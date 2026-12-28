import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { chmod, link, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { expect, it } from "vitest";
import {
  loadExternalSecretEnvelope,
  loadPrivateRecoveryKeyFile,
} from "./external-encryption-key.js";

const key = "a7".repeat(32); // fictitious material
const context = {
  purpose: "totp",
  ownerId: "test-user",
  recordId: "test-factor",
};
const fixture = Buffer.from("synthetic secret");

async function withSecretDir(work: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "arrpilot-key-test-"));
  try {
    await work(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it("creates seal/open capabilities from a single explicit key without serializing it", async () => {
  const vault = await loadExternalSecretEnvelope(
    { ARRPILOT_ENCRYPTION_KEY: key, ARRPILOT_ENCRYPTION_KEY_FILE: "" },
    "fixture-key",
  );
  expect(Object.keys(vault).sort()).toEqual(["open", "seal"]);
  expect(JSON.stringify(vault)).toBe("{}");
  expect(vault.open(vault.seal(fixture, context), context)).toEqual(fixture);
  const scope = {
    actor: "owner",
    source: "arr-11111111-2222-4333-8444-555555555555",
    activationId: "22222222-3333-4444-8555-666666666666",
    operationId: "33333333-4444-4555-8666-777777777777",
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  const selected = {
    protocol: "usenet",
    guid: "private-fiction",
    indexer: "Fixture",
  };
  const proof = vault.releaseEvidenceFingerprints.fingerprint(scope, selected)!;
  const same = await loadExternalSecretEnvelope(
    { ARRPILOT_ENCRYPTION_KEY: key },
    "fixture-key",
  );
  expect(
    same.releaseEvidenceFingerprints.compare(proof, scope, selected),
  ).toEqual({ state: "match", basis: "reported-reference" });
  const rotated = await loadExternalSecretEnvelope(
    { ARRPILOT_ENCRYPTION_KEY: "b6".repeat(32) },
    "fixture-key",
  );
  expect(
    rotated.releaseEvidenceFingerprints.compare(proof, scope, selected),
  ).toEqual({ state: "unavailable" });
});

it.each(["", "\n", "\r\n"])(
  "reads a bounded regular file with optional terminal line ending %j",
  async (eol) => {
    await withSecretDir(async (directory) => {
      const path = join(directory, "fixture");
      await writeFile(path, key + eol, { mode: 0o600 });
      const direct = await loadExternalSecretEnvelope(
        { ARRPILOT_ENCRYPTION_KEY: key },
        "fixture-key",
      );
      const fromFile = await loadExternalSecretEnvelope(
        { ARRPILOT_ENCRYPTION_KEY: "", ARRPILOT_ENCRYPTION_KEY_FILE: path },
        "fixture-key",
      );
      expect(fromFile.open(direct.seal(fixture, context), context)).toEqual(
        fixture,
      );
    });
  },
);

it("refuses two sources before trying to open the configured path, and never generates missing material", async () => {
  await expect(
    loadExternalSecretEnvelope(
      {
        ARRPILOT_ENCRYPTION_KEY: key,
        ARRPILOT_ENCRYPTION_KEY_FILE: "intentionally-not-an-absolute-path",
      },
      "fixture-key",
    ),
  ).rejects.toThrow(/^Configure only one encryption key source$/);
  await expect(
    loadExternalSecretEnvelope(
      {
        ARRPILOT_ENCRYPTION_KEY: "",
        ARRPILOT_ENCRYPTION_KEY_FILE: "",
      },
      "fixture-key",
    ),
  ).rejects.toThrow(/^An external encryption key is required$/);
});

it.each([
  "not-a-key",
  key + "\n",
  key.toUpperCase(),
  "g" + key.slice(1),
  "ａ" + key.slice(1),
])(
  "rejects a malformed inline fixture without reporting its value",
  async (invalid) => {
    await expect(
      loadExternalSecretEnvelope(
        { ARRPILOT_ENCRYPTION_KEY: invalid },
        "fixture-key",
      ),
    ).rejects.toThrow(
      /^Encryption key must contain 64 lowercase hexadecimal digits$/,
    );
  },
);

it("rejects relative, missing, nonregular, overlong and malformed file sources", async () => {
  const load = (path: string) =>
    loadExternalSecretEnvelope(
      { ARRPILOT_ENCRYPTION_KEY_FILE: path },
      "fixture-key",
    );
  await expect(load("relative-fixture")).rejects.toThrow(
    /^ARRPILOT_ENCRYPTION_KEY_FILE must be an absolute local path$/,
  );
  await withSecretDir(async (directory) => {
    const path = join(directory, "private-fixture");
    const safeFileError =
      /^ARRPILOT_ENCRYPTION_KEY_FILE must refer to a readable regular file of bounded size$/;
    await expect(load(directory)).rejects.toThrow(safeFileError);
    await expect(load(path)).rejects.toThrow(safeFileError);
    await writeFile(path, Buffer.alloc(1024, 97));
    await expect(load(path)).rejects.toThrow(safeFileError);
    await writeFile(path, key + "\n\n");
    await expect(load(path)).rejects.toThrow(
      /^Encryption key must contain 64 lowercase hexadecimal digits$/,
    );
    await writeFile(
      path,
      Buffer.concat([Buffer.of(0xe1), Buffer.from(key.slice(1))]),
    );
    await expect(load(path)).rejects.toThrow(
      /^Encryption key must contain 64 lowercase hexadecimal digits$/,
    );
  });
});

it.skipIf(process.platform !== "linux")(
  "allows a mounted-secret symlink to a regular file, but does not wait on a pipe",
  async () => {
    await withSecretDir(async (directory) => {
      const path = join(directory, "fixture");
      const mount = join(directory, "mounted-fixture");
      const pipe = join(directory, "fixture-pipe");
      await writeFile(path, key, { mode: 0o600 });
      await symlink(path, mount);
      const vault = await loadExternalSecretEnvelope(
        { ARRPILOT_ENCRYPTION_KEY_FILE: mount },
        "fixture-key",
      );
      expect(vault.open(vault.seal(fixture, context), context)).toEqual(
        fixture,
      );
      execFileSync("mkfifo", [pipe]);
      await expect(
        loadExternalSecretEnvelope(
          { ARRPILOT_ENCRYPTION_KEY_FILE: pipe },
          "fixture-key",
        ),
      ).rejects.toThrow(
        /^ARRPILOT_ENCRYPTION_KEY_FILE must refer to a readable regular file of bounded size$/,
      );
    });
  },
);

it("accepts only a single private file in recovery mode", async () => {
  const options = { privateFile: true };
  await expect(
    loadExternalSecretEnvelope(
      { ARRPILOT_ENCRYPTION_KEY: key },
      "fixture-key",
      options,
    ),
  ).rejects.toThrow("external encryption key");
  if (process.platform === "win32") return;
  await withSecretDir(async (directory) => {
    const original = join(directory, "fixture");
    const file = (path: string) =>
      loadExternalSecretEnvelope(
        { ARRPILOT_ENCRYPTION_KEY_FILE: path },
        "fixture-key",
        options,
      );
    await writeFile(original, key + "\n", { mode: 0o600 });
    const vault = await file(original);
    expect(vault.open(vault.seal(fixture, context), context)).toEqual(fixture);

    const symlinked = join(directory, "alias");
    await symlink(original, symlinked);
    await expect(file(symlinked)).rejects.toThrow("regular file");
    const hardlink = join(directory, "second-link");
    await link(original, hardlink);
    await expect(file(original)).rejects.toThrow("regular file");
    await rm(hardlink);
    await chmod(original, 0o644);
    await expect(file(original)).rejects.toThrow("regular file");
  });
});

it("loads an offline archive key as an opaque 256-bit key object from a private file", async () => {
  if (process.platform === "win32") return;
  await withSecretDir(async (directory) => {
    const file = join(directory, "fixture");
    await writeFile(file, key, { mode: 0o600 });
    const archiveKey = await loadPrivateRecoveryKeyFile(file);
    expect(archiveKey.type).toBe("secret");
    expect(archiveKey.symmetricKeySize).toBe(32);
    expect(JSON.stringify(archiveKey)).toBe("{}");
    await chmod(file, 0o644);
    await expect(loadPrivateRecoveryKeyFile(file)).rejects.toThrow(
      "regular file",
    );
  });
});
