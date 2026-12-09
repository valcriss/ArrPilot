import { canonicalIp } from "./canonical-ip.js";

type Rule = Readonly<{
  instanceId: string;
  baseUrl: string;
  addresses: readonly string[];
  allowPlainHttp?: boolean;
}>;

type Peer = Readonly<{
  address: string | undefined;
  port: number | undefined;
  tls?: Readonly<{
    /** Reported by the trusted transport after certificate and name validation. */
    authorized: boolean;
    identity: string;
    protocol: string | null;
  }>;
}>;

const maxAddresses = 16;
const instanceIdPattern = /^[a-z][a-z0-9-]{0,63}$/u;
const dnsNamePattern =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;

function privateAddress(value: string): string | null {
  const ip = canonicalIp(value);
  if (ip === null) return null;
  if (ip.includes(":")) {
    // AWS reserves this ULA range for infrastructure (including metadata).
    return /^fd[0-9a-f]{2}:/u.test(ip) && !ip.startsWith("fd00:ec2:")
      ? ip
      : null;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168)
    ? ip
    : null;
}

function readBase(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    /[^\S ]|[?#\\]/u.test(value)
  )
    return null;
  const url = URL.parse(value);
  if (
    url === null ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.href !== value ||
    url.pathname.length > 256 ||
    !/^(?:\/[A-Za-z0-9_-]+)*\/?$/u.test(url.pathname)
  )
    return null;
  const hostname = url.hostname.startsWith("[")
    ? url.hostname.slice(1, -1)
    : url.hostname;
  const literal = canonicalIp(hostname);
  if (
    literal === null &&
    (hostname.length > 253 || !dnsNamePattern.test(hostname))
  )
    return null;
  const secure = url.protocol === "https:";
  return Object.freeze({
    href: url.href,
    authority: url.host,
    hostname,
    literal,
    secure,
    port: url.port === "" ? (secure ? 443 : 80) : Number(url.port),
    basePath: url.pathname.replace(/\/$/u, ""),
  });
}

function collectAddresses(values: readonly string[]) {
  if (
    !Array.isArray(values) ||
    values.length < 1 ||
    values.length > maxAddresses
  )
    return null;
  const addresses = new Set<string>();
  for (const value of values) {
    const address = privateAddress(value);
    if (address === null) return null;
    addresses.add(address);
  }
  return addresses;
}

/** Pure admission for an explicitly pinned private endpoint. The rules must
 * come from trusted server configuration, never from a browser or MCP client.
 * No DNS, sockets, redirects, authorization writes or secrets in this module.
 */
export function createArrPrivateTargetPolicy(rules: readonly Rule[]) {
  const invalid = () =>
    new Error("Invalid private Arr admission configuration");
  if (!Array.isArray(rules) || rules.length > 1024) throw invalid();
  const allowed = new Map<
    string,
    {
      target: NonNullable<ReturnType<typeof readBase>>;
      pins: Set<string>;
    }
  >();
  for (const input of rules as readonly Rule[]) {
    if (typeof input !== "object" || input === null) throw invalid();
    const { instanceId, baseUrl, addresses, allowPlainHttp = false } = input;
    const target = readBase(baseUrl);
    const pins = collectAddresses(addresses);
    if (
      typeof instanceId !== "string" ||
      !instanceIdPattern.test(instanceId) ||
      allowed.has(instanceId) ||
      target === null ||
      target.port === 0 ||
      typeof allowPlainHttp !== "boolean" ||
      (!target.secure && !allowPlainHttp) ||
      pins === null ||
      pins.size !== addresses.length ||
      (target.literal !== null &&
        (pins.size !== 1 || !pins.has(target.literal)))
    )
      throw invalid();
    allowed.set(instanceId, { target, pins });
  }

  return (
    instanceId: string,
    storedBaseUrl: string,
    resolved: readonly string[],
  ) => {
    const rule = allowed.get(instanceId);
    if (rule === undefined || rule.target.href !== storedBaseUrl) return null;
    const { target, pins } = rule;
    const addresses = collectAddresses(resolved);
    if (addresses === null || [...addresses].some((ip) => !pins.has(ip)))
      return null;

    // A future transport must use an admitted address directly (no second DNS
    // resolution), preserve the original authority, and confirm the actual
    // peer using socket facts before sending HTTP bytes or API credentials.
    return Object.freeze({
      hostname: target.hostname,
      authority: target.authority,
      port: target.port,
      secure: target.secure,
      basePath: target.basePath,
      addresses: Object.freeze([...addresses]),
      allowsPeer: ({ address, port, tls }: Peer): boolean => {
        const canonical = canonicalIp(address);
        if (
          canonical === null ||
          port !== target.port ||
          !addresses.has(canonical)
        )
          return false;
        if (!target.secure) return tls === undefined;
        return (
          tls !== undefined &&
          tls.authorized === true &&
          tls.identity === target.hostname &&
          (tls.protocol === "TLSv1.2" || tls.protocol === "TLSv1.3")
        );
      },
    });
  };
}
