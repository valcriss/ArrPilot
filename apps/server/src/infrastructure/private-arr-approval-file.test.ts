import {
  chmod,
  link,
  mkdtemp,
  open,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { expect, test, vi } from "vitest";
import {
  parsePrivateArrApproval,
  readPrivateArrApprovalFile,
} from "./private-arr-approval-file.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open) };
});

const draftId = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const entry = {
  draftId,
  baseUrl: "https://sonarr.fixture.invalid/library/",
  address: "192.168.10.11",
  keySha256: "ab".repeat(32),
};
const doc = { version: 1, sources: [entry] };
test("accepts only exact pinned private HTTPS approvals with a digest", () => {
  const approvals = parsePrivateArrApproval(doc);
  expect(approvals.find(draftId)).toEqual(entry);
  expect(approvals.find("not-approved")).toBeNull();
  expect(
    approvals.admit(draftId, entry.baseUrl, [entry.address]),
  ).toMatchObject({
    secure: true,
    basePath: "/library",
    addresses: [entry.address],
  });
  expect(approvals.admit(draftId, entry.baseUrl, ["192.168.10.12"])).toBeNull();
  for (const bad of [
    { ...doc, version: 2 },
    { ...doc, sources: [] },
    { ...doc, sources: [entry, entry] },
    { ...doc, sources: [{ ...entry, address: "127.0.0.1" }] },
    { ...doc, sources: [{ ...entry, address: "8.8.8.8" }] },
    { ...doc, sources: [{ ...entry, keySha256: "key-not-a-digest" }] },
    {
      ...doc,
      sources: [{ ...entry, baseUrl: "http://sonarr.fixture.invalid/" }],
    },
    { ...doc, sources: [{ ...entry, unrelatedKey: "never-accepted" }] },
  ])
    expect(() => parsePrivateArrApproval(bad)).toThrow();
});

test("production-only plain HTTP approval is explicit, exact and confined to a private pin", () => {
  const plain = {
    ...entry,
    baseUrl: "http://sonarr:8989/library/",
    allowPlainHttp: true,
  };
  const approved = { version: 1, sources: [plain] };
  expect(() => parsePrivateArrApproval(approved)).toThrow();
  const result = parsePrivateArrApproval(approved, true);
  expect(result.find(draftId)).toEqual(plain);
  expect(result.admit(draftId, plain.baseUrl, [plain.address])).toMatchObject({
    secure: false,
    basePath: "/library",
    addresses: [plain.address],
  });
  expect(
    result.admit(draftId, plain.baseUrl, [plain.address, "8.8.8.8"]),
  ).toBeNull();
  expect(result.admit(draftId, entry.baseUrl, [plain.address])).toBeNull();
  for (const row of [
    { ...plain, allowPlainHttp: undefined },
    { ...plain, allowPlainHttp: false },
    { ...entry, allowPlainHttp: true },
    { ...plain, address: "127.0.0.1" },
    { ...plain, address: "169.254.169.254" },
    {
      ...plain,
      webhook: {
        activationId: "fd20845b-6e8d-4c79-8b5b-729594f42c54",
        secretSha256: "cd".repeat(32),
      },
    },
  ])
    expect(() =>
      parsePrivateArrApproval({ version: 1, sources: [row] }, true),
    ).toThrow();
});

test("plain read opt-in requires strict operator ownership, not a local fixture file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-private-http-approval-"));
  const file = join(dir, "approval.json");
  const plain = {
    ...entry,
    baseUrl: "http://sonarr:8989/",
    allowPlainHttp: true,
  };
  try {
    await writeFile(file, JSON.stringify({ version: 1, sources: [plain] }), {
      mode: 0o600,
    });
    await expect(readPrivateArrApprovalFile(file)).rejects.toThrow();
    await expect(
      readPrivateArrApprovalFile(file, false, true),
    ).rejects.toThrow();
    if (process.platform === "linux") {
      await expect(readPrivateArrApprovalFile(file, true)).rejects.toThrow();
      expect(
        (await readPrivateArrApprovalFile(file, true, true)).find(draftId),
      ).toEqual(plain);
      await chmod(file, 0o640);
      await expect(
        readPrivateArrApprovalFile(file, true, true),
      ).rejects.toThrow();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the browser approval starter cannot authorise an incomplete source", () => {
  const starter = {
    draftId: "arr-16109fc1-0dd8-4451-b5af-6a83633d520e",
    baseUrl: "https://radarr.fixture.invalid/",
    address: "",
    keySha256: "",
  };
  expect(() =>
    parsePrivateArrApproval({ version: 1, sources: [starter] }),
  ).toThrow();
  for (const partial of [
    { ...starter, address: "192.168.10.12" },
    { ...starter, keySha256: "cd".repeat(32) },
  ])
    expect(() =>
      parsePrivateArrApproval({ version: 1, sources: [entry, partial] }),
    ).toThrow();
});

test("loads only a bounded private regular file and sanitizes all errors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-approval-"));
  const file = join(dir, "private-fixture.json");
  try {
    await writeFile(file, JSON.stringify(doc), { mode: 0o600 });
    expect((await readPrivateArrApprovalFile(file)).find(draftId)).toEqual(
      entry,
    );
    if (process.platform === "linux") {
      expect(
        (await readPrivateArrApprovalFile(file, true)).find(draftId),
      ).toEqual(entry);
      await chmod(file, 0o400);
      await expect(readPrivateArrApprovalFile(file, true)).rejects.toThrow(
        "Private source approval could not be read",
      );
      await chmod(file, 0o600);
    }
    await link(file, join(dir, "link"));
    await expect(readPrivateArrApprovalFile(file)).rejects.toThrow(
      "Private source approval could not be read",
    );
    await rm(join(dir, "link"));
    await symlink(file, join(dir, "symlink"));
    await expect(
      readPrivateArrApprovalFile(join(dir, "symlink")),
    ).rejects.toThrow("Private source approval could not be read");
    await chmod(file, 0o644);
    await expect(readPrivateArrApprovalFile(file)).rejects.toThrow(
      "Private source approval could not be read",
    );
    await chmod(file, 0o600);
    await writeFile(file, "x".repeat(16500));
    await expect(readPrivateArrApprovalFile(file)).rejects.toThrow(
      "Private source approval could not be read",
    );
    await writeFile(file, "{ malformed");
    await expect(readPrivateArrApprovalFile(file)).rejects.toThrow(
      "Private source approval could not be read",
    );
    await expect(readPrivateArrApprovalFile("relative.json")).rejects.toThrow(
      "Private source approval could not be read",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("classifies approval path, file and content failures without exposing details", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-approval-"));
  const file = join(dir, "private-fixture.json");
  const marker = "approval-secret-do-not-report";
  async function expectReason(path: string, reason: string) {
    await expect(readPrivateArrApprovalFile(path)).rejects.toMatchObject({
      reason,
      message: "Private source approval could not be read",
    });
  }
  try {
    for (const path of [file + " ", file + "\0", "/" + file]) {
      await expectReason(path, "invalid-path");
    }
    await expectReason(file, "missing");
    await expectReason(dir, "unreadable");
    await writeFile(file, "", { mode: 0o600 });
    await expectReason(file, "invalid");
    await writeFile(file, Uint8Array.of(0xff));
    await expectReason(file, "invalid");
    await writeFile(file, JSON.stringify({ secret: marker }));
    await expectReason(file, "invalid");
    await symlink(file, join(dir, "alias"));
    await expectReason(join(dir, "alias"), "unreadable");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("closes the approval file if it changes size or a read fails", async () => {
  const actual =
    await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises",
    );
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-approval-"));
  const file = join(dir, "private-fixture.json");
  try {
    await writeFile(file, JSON.stringify(doc), { mode: 0o600 });
    for (const reason of ["invalid", "unreadable"]) {
      const handle = await actual.open(file, "r");
      const close = vi.spyOn(handle, "close");
      const read = vi.spyOn(handle, "read");
      if (reason === "invalid") {
        read.mockResolvedValueOnce({ bytesRead: 0, buffer: Buffer.alloc(0) });
      } else {
        read.mockRejectedValueOnce(new Error("sensitive read failure"));
      }
      vi.mocked(open).mockResolvedValueOnce(handle);
      try {
        await expect(readPrivateArrApprovalFile(file)).rejects.toMatchObject({
          reason,
          message: "Private source approval could not be read",
        });
        expect(close).toHaveBeenCalledOnce();
      } finally {
        if (handle.fd !== -1) await handle.close();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("incoming webhook digest is per-source, activation-bound, distinct from all Arr API credentials", () => {
  const webhook = {
    activationId: "11111111-2222-4333-8444-555555555555",
    secretSha256: "cd".repeat(32),
  };
  const approved = parsePrivateArrApproval({
    version: 1,
    sources: [{ ...entry, webhook }],
  });
  expect(approved.find(draftId)?.webhook).toEqual(webhook);
  expect(Object.isFrozen(approved.find(draftId)?.webhook)).toBe(true);
  const second = {
    ...entry,
    draftId: "arr-22222222-2222-4333-8444-555555555555",
    baseUrl: "https://radarr.fixture.invalid/",
    address: "192.168.10.12",
    keySha256: "ef".repeat(32),
  };
  for (const sources of [
    [{ ...entry, webhook: { ...webhook, secretSha256: entry.keySha256 } }],
    [
      { ...entry, webhook: { ...webhook, secretSha256: second.keySha256 } },
      second,
    ],
    [
      { ...entry, webhook },
      { ...second, webhook },
    ],
    [{ ...entry, webhook: { ...webhook, activationId: "not-an-activation" } }],
    [{ ...entry, webhook: { ...webhook, secret: "raw-not-allowed" } }],
  ])
    expect(() => parsePrivateArrApproval({ version: 1, sources })).toThrow();
});
