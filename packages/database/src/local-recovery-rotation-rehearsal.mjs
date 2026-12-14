import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { sameRecoveryEntry } from "./local-recovery-archive.mjs";
import {
  parseRecoveryInstant,
  resolveRecoveryCollection,
} from "./local-recovery-collection.mjs";
import {
  exportSealedRecoveryArchive,
  localSealedRecoveryArchiveMaxBytes,
  parseSealedRecoveryArchiveName,
  preflightSealedRecoveryArchive,
} from "./local-recovery-sealed.mjs";
import { previewLocalRecoveryRetention } from "./local-recovery-retention.mjs";

const validityMs = 10 * 60_000;
const absent = async (path) =>
  lstat(path, { bigint: true }).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });

function safeEntry(info) {
  return (
    info?.isFile() &&
    info.nlink === 1n &&
    (info.mode & 0o077n) === 0n &&
    info.size <= localSealedRecoveryArchiveMaxBytes
  );
}

async function fingerprint(path) {
  const identity = await absent(path);
  if (!safeEntry(identity)) return null;
  const input = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!sameRecoveryEntry(identity, await input.stat({ bigint: true })))
      return null;
    const hash = createHash("sha256");
    let bytes = 0n;
    for await (const chunk of input.createReadStream({ autoClose: false })) {
      bytes += BigInt(chunk.length);
      if (bytes > identity.size) return null;
      hash.update(chunk);
    }
    const current = await absent(path);
    if (
      bytes !== identity.size ||
      !current ||
      !sameRecoveryEntry(identity, current) ||
      !sameRecoveryEntry(identity, await input.stat({ bigint: true }))
    )
      return null;
    return {
      identity,
      key: [
        identity.dev,
        identity.ino,
        identity.size,
        identity.mode,
        identity.mtimeNs,
        identity.ctimeNs,
      ].join(":"),
      sha256: hash.digest("hex"),
    };
  } finally {
    await input.close();
  }
}

async function eligible(opts) {
  const report = await previewLocalRecoveryRetention(opts.source, {
    asOf: opts.asOf,
    timeZone: opts.timeZone,
    sealed: { scratch: opts.scratch, loadKey: opts.loadKey },
  });
  return report.entries.some(
    (entry) =>
      entry.name === opts.archive &&
      entry.status === "outside-policy" &&
      entry.restorePreview !== undefined,
  );
}

// Only an owned, disposable fixture root may be supplied. The working and
// quarantine directories are direct siblings; never accept arbitrary paths
// or advertise this as an operational rotation CLI.
async function fixtureRoots(opts) {
  const names = [opts.source, opts.quarantine, opts.scratch];
  const root = await resolveRecoveryCollection(opts.fixtureRoot);
  if (
    (root.stats.mode & 0o077n) !== 0n ||
    names.some(
      (name) =>
        typeof name !== "string" || !/^[a-z][a-z0-9-]{0,31}$/u.test(name),
    ) ||
    new Set(names).size !== names.length
  )
    return null;
  const folders = await Promise.all(
    names.map((name) => resolveRecoveryCollection(join(root.root, name))),
  );
  if (
    folders.some(
      (folder) =>
        (folder.stats.mode & 0o077n) !== 0n ||
        folder.stats.uid !== root.stats.uid,
    )
  )
    return null;
  const [source, quarantine, scratch] = folders;
  return {
    ...opts,
    source: source.root,
    quarantine: quarantine.root,
    scratch: scratch.root,
  };
}

/** Read-only selection of one exact encrypted archive under policy 7/4/6. */
export async function prepareRecoveryRotation(opts) {
  const validAt = parseRecoveryInstant(opts.asOf);
  if (validAt === null || parseSealedRecoveryArchiveName(opts.archive) === null)
    return { status: "refused" };
  const ctx = await fixtureRoots(opts);
  if (!ctx || (await absent(join(ctx.quarantine, ctx.archive))))
    return { status: "refused" };
  const archive = join(ctx.source, ctx.archive);
  const seen = await fingerprint(archive);
  if (!seen || !(await eligible(ctx))) return { status: "refused" };
  const current = await absent(archive);
  if (!current || !sameRecoveryEntry(seen.identity, current))
    return { status: "refused" };
  return {
    status: "prepared",
    archive: ctx.archive,
    timeZone: ctx.timeZone,
    validAt,
    key: seen.key,
    sha256: seen.sha256,
  };
}

const checkArchive = (ctx, directory) =>
  preflightSealedRecoveryArchive(
    directory,
    ctx.archive,
    ctx.scratch,
    ctx.loadKey,
    ctx.loadVault,
  );

// Flush the collection directory at the transition. Transfer already
// validates and commits the destination; never remove a source before that.
async function syncDirectory(path) {
  const directory = await open(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY,
  );
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function isolatePreparedRecoveryArchive(
  opts,
  plan,
  exactConfirmation,
) {
  const now = parseRecoveryInstant(opts.asOf);
  if (
    plan?.status !== "prepared" ||
    opts.archive !== plan.archive ||
    exactConfirmation !== plan.archive ||
    parseSealedRecoveryArchiveName(plan.archive) === null ||
    opts.timeZone !== plan.timeZone ||
    !Number.isSafeInteger(plan.validAt) ||
    now === null ||
    now < plan.validAt ||
    now - plan.validAt > validityMs
  )
    return { status: "refused" };
  const ctx = await fixtureRoots(opts);
  if (!ctx) return { status: "refused" };
  const original = join(ctx.source, ctx.archive);
  const isolated = join(ctx.quarantine, ctx.archive);
  try {
    return await withDatabaseMaintenance(
      join(ctx.quarantine, "fixture-rotation"),
      () =>
        withDatabaseMaintenance(original, async () => {
          const existing = await fingerprint(isolated);
          if ((await absent(isolated)) && existing?.sha256 !== plan.sha256)
            return { status: "destination-conflict" };
          if (!(await absent(original))) {
            if (!existing || existing.sha256 !== plan.sha256)
              return { status: "refused" };
            await checkArchive(ctx, ctx.quarantine);
            return { status: "already-isolated" };
          }
          const current = await fingerprint(original);
          if (
            !current ||
            current.key !== plan.key ||
            current.sha256 !== plan.sha256 ||
            !(await eligible(ctx))
          )
            return { status: "refused" };
          await checkArchive(ctx, ctx.source);
          if (!existing) {
            await exportSealedRecoveryArchive(
              ctx.source,
              ctx.quarantine,
              ctx.archive,
              ctx.scratch,
              ctx.loadKey,
            );
            await ctx.afterCopy?.();
          }
          await checkArchive(ctx, ctx.quarantine);
          if (!(await eligible(ctx))) return { status: "refused" };
          const target = await fingerprint(isolated);
          const beforeUnlink = await fingerprint(original);
          if (
            !target ||
            target.sha256 !== plan.sha256 ||
            !beforeUnlink ||
            beforeUnlink.key !== plan.key ||
            beforeUnlink.sha256 !== plan.sha256
          )
            return { status: "refused" };
          await syncDirectory(ctx.quarantine);
          await unlink(original);
          await syncDirectory(ctx.source);
          return { status: "isolated" };
        }),
    );
  } catch (error) {
    if (error?.code === "DATABASE_MAINTENANCE_LOCKED")
      return { status: "busy" };
    return { status: "failed" };
  }
}
