import { isIP } from "node:net";

export function canonicalIp(ip: string | undefined): string | null {
  if (typeof ip !== "string" || ip.length > 45 || ip.includes("%")) return null;
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return null;
  const address = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
  // A dual-stack socket can report an IPv4 peer as a mapped IPv6 address.
  if (!address.startsWith("::ffff:")) return address;
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(address);
  if (!mapped) return address;
  const high = Number.parseInt(mapped[1]!, 16);
  const low = Number.parseInt(mapped[2]!, 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}
