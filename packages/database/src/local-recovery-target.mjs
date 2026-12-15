import { lstat, opendir, realpath } from "node:fs/promises";
import { isAbsolute, join, normalize } from "node:path";

function sameDirectory(before, after) {
  return (
    after.isDirectory() &&
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.mtimeNs === after.mtimeNs &&
    before.ctimeNs === after.ctimeNs
  );
}

const stat = (path) => lstat(path, { bigint: true });
const refused = (reason) => ({
  status: "blocked",
  reason,
  exclusive: false,
  effect: "none",
});

/** Read only directory entries on the selected offline volume. Do not follow
 * links, read files, create a lock, or conclude the target will remain empty. */
export async function inspectLocalRecoveryTarget(volume) {
  if (
    typeof volume !== "string" ||
    !isAbsolute(volume) ||
    normalize(volume) !== volume ||
    volume === "/" ||
    volume.endsWith("/")
  )
    return refused("unsafe-volume");
  try {
    const before = await stat(volume);
    if (!before.isDirectory() || (await realpath(volume)) !== volume)
      return refused("unsafe-volume");

    let hasData = false;
    const root = await opendir(volume);
    try {
      const first = await root.read();
      if (first) {
        if (first.name !== "data") return refused("volume-not-empty");
        if ((await root.read()) !== null) return refused("volume-not-empty");
        hasData = true;
      }
    } finally {
      await root.close();
    }

    if (hasData) {
      const data = join(volume, "data");
      const dataBefore = await stat(data);
      if (!dataBefore.isDirectory() || (await realpath(data)) !== data)
        return refused("unsafe-volume");
      const handle = await opendir(data);
      try {
        if ((await handle.read()) !== null) return refused("volume-not-empty");
      } finally {
        await handle.close();
      }
      if (!sameDirectory(dataBefore, await stat(data)))
        return refused("volume-changed");
    }
    if (!sameDirectory(before, await stat(volume)))
      return refused("volume-changed");

    return {
      status: "observed-empty",
      layout: hasData ? "empty-data-directory" : "empty-volume",
      exclusive: false,
      effect: "none",
    };
  } catch {
    return refused("volume-unavailable");
  }
}
