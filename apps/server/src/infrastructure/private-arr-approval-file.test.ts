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
