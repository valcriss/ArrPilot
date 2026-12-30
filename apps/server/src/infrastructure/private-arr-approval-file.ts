import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import process from "node:process";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { canonicalIp } from "../network/canonical-ip.js";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";

const maxBytes = 16_384;
const entry = z.strictObject({
  draftId: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  baseUrl: z
    .string()
    .regex(/^https?:\/\//u)
    .max(2048),
  allowPlainHttp: z.literal(true).optional(),
  address: z.string().min(1).max(64),
  keySha256: z.string().regex(/^[0-9a-f]{64}$/u),
  webhook: z
    .strictObject({
      activationId: z.uuidv4(),
      secretSha256: z.string().regex(/^[0-9a-f]{64}$/u),
    })
    .optional(),
});
const document = z.strictObject({
  version: z.literal(1),
  sources: z.array(entry).min(1).max(16),
});

type ApprovalFileReason = "invalid-path" | "missing" | "unreadable" | "invalid";

export class PrivateArrApprovalFileError extends Error {
  constructor(readonly reason: ApprovalFileReason) {
    super("Private source approval could not be read");
  }
}

function invalid() {
  return new PrivateArrApprovalFileError("invalid");
}

/** The local operator supplies this file separately from browser draft data.
 * Invalid, public or ambiguous targets fail before any listener starts. */
export function parsePrivateArrApproval(
  input: unknown,
  allowProductionPlainHttp = false,
) {
  const result = document.safeParse(input);
  if (!result.success) throw invalid();
  for (const row of result.data.sources) {
    const plain = row.baseUrl.startsWith("http://");
    if (
      plain !== (row.allowPlainHttp === true) ||
      (plain &&
        (!allowProductionPlainHttp ||
          row.webhook !== undefined ||
          canonicalIp(row.address) !== row.address))
    )
      throw invalid();
  }
  const sources = new Map(
    result.data.sources.map((row) => [row.draftId, Object.freeze(row)]),
  );
  if (sources.size !== result.data.sources.length) throw invalid();
  const apiDigests = new Set(result.data.sources.map((row) => row.keySha256));
  const webhookDigests = new Set<string>();
  for (const { webhook } of result.data.sources) {
    if (!webhook) continue;
    if (
      apiDigests.has(webhook.secretSha256) ||
      webhookDigests.has(webhook.secretSha256)
    )
      throw invalid();
    webhookDigests.add(webhook.secretSha256);
    Object.freeze(webhook);
  }
  const admit = createArrPrivateTargetPolicy(
    result.data.sources.map(
      ({ draftId, baseUrl, address, allowPlainHttp }) => ({
        instanceId: draftId,
        baseUrl,
        addresses: [address],
        ...(allowPlainHttp === true ? { allowPlainHttp } : {}),
      }),
    ),
  );
  return Object.freeze({
    admit,
    find: (draftId: string) => sources.get(draftId) ?? null,
  });
}

export async function readPrivateArrApprovalFile(
  path: string,
  strictOwner = false,
  allowProductionPlainHttp = false,
) {
  if (allowProductionPlainHttp && !strictOwner) throw invalid();
  if (
    !isAbsolute(path) ||
    path !== path.trim() ||
    path.includes("\0") ||
    path.startsWith("//") ||
    path.startsWith("\\\\")
  )
    throw new PrivateArrApprovalFileError("invalid-path");
  try {
    if (
      strictOwner &&
      (process.platform !== "linux" || (await realpath(path)) !== path)
    )
      throw new PrivateArrApprovalFileError("invalid-path");
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    ).catch((error: unknown) => {
      const missing =
        error instanceof Error && "code" in error && error.code === "ENOENT";
      throw new PrivateArrApprovalFileError(missing ? "missing" : "unreadable");
    });
    try {
      const info = await file.stat();
      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        (info.mode & 0o077) !== 0 ||
        (strictOwner &&
          (info.uid !== process.geteuid?.() || (info.mode & 0o777) !== 0o600))
      )
        throw new PrivateArrApprovalFileError("unreadable");
      if (info.size < 1 || info.size > maxBytes) throw invalid();
      const bytes = Buffer.alloc(info.size + 1);
      try {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const { bytesRead } = await file.read(
            bytes,
            offset,
            bytes.byteLength - offset,
            offset,
          );
          if (bytesRead === 0) break;
          offset += bytesRead;
        }
        if (offset !== info.size) throw invalid();
        try {
          const json = new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, offset),
          );
          return parsePrivateArrApproval(
            JSON.parse(json),
            allowProductionPlainHttp,
          );
        } catch {
          throw invalid();
        }
      } finally {
        bytes.fill(0);
      }
    } finally {
      await file.close();
    }
  } catch (error) {
    // Don't expose the operator's path, pins or key fingerprints.
    if (error instanceof PrivateArrApprovalFileError) throw error;
    throw new PrivateArrApprovalFileError("unreadable");
  }
}
