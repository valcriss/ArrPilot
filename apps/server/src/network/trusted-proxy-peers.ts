import { canonicalIp } from "./canonical-ip.js";

type Width = 32 | 128;
type Range = { first: bigint; last: bigint };

function addressNumber(canonical: string): { width: Width; value: bigint } {
  if (!canonical.includes(":")) {
    const value = canonical
      .split(".")
      .reduce((acc, part) => (acc << 8n) | BigInt(part), 0n);
    return { width: 32, value };
  }
  const [left, right] = canonical.split("::");
  const groups = left ? left.split(":") : [];
  if (right !== undefined) {
    const end = right ? right.split(":") : [];
    groups.push(
      ...Array<string>(8 - groups.length - end.length).fill("0"),
      ...end,
    );
  }
  return {
    width: 128,
    value: groups.reduce((acc, part) => (acc << 16n) | BigInt("0x" + part), 0n),
  };
}

function coversFamily(ranges: Range[], width: Width): boolean {
  ranges.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  // The unspecified address is never admitted, so it need not be covered.
  let next = 1n;
  for (const { first, last } of ranges) {
    if (first > next) return false;
    if (last >= next) next = last + 1n;
  }
  return next === 1n << BigInt(width);
}

/** Match the actual socket peer, never a forwarded value. */
export function createTrustedProxyPeers(
  entries: readonly string[],
): (remoteAddress: string | undefined) => boolean {
  const invalid = (): never => {
    throw new Error("Invalid web authentication proxy addresses");
  };
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 32) {
    return invalid();
  }
  const ranges = { 32: [] as Range[], 128: [] as Range[] };
  for (const entry of entries) {
    if (typeof entry !== "string" || entry.length > 49) return invalid();
    const [address, prefix, extra] = entry.split("/");
    const canonical = canonicalIp(address);
    if (canonical === null || extra !== undefined) return invalid();
    const { width, value } = addressNumber(canonical);
    let last = value;
    if (prefix === undefined) {
      if (value === 0n) return invalid();
    } else {
      const length = Number(prefix);
      if (
        !/^[1-9][0-9]{0,2}$/.test(prefix) ||
        length > width ||
        (width === 32 && address!.includes(":"))
      ) {
        return invalid();
      }
      const hostMask = (1n << BigInt(width - length)) - 1n;
      if ((value & hostMask) !== 0n) return invalid();
      last |= hostMask;
    }
    const family = ranges[width];
    if (family.some((range) => range.first === value && range.last === last)) {
      return invalid();
    }
    family.push({ first: value, last });
  }
  if (coversFamily(ranges[32], 32) || coversFamily(ranges[128], 128)) {
    return invalid();
  }

  return (remoteAddress) => {
    const canonical = canonicalIp(remoteAddress);
    if (canonical === null) return false;
    const { width, value } = addressNumber(canonical);
    return (
      value !== 0n &&
      ranges[width].some(({ first, last }) => first <= value && value <= last)
    );
  };
}
