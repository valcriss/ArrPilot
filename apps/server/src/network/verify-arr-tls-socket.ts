import { once } from "node:events";
import { isIP, type Socket } from "node:net";
import { checkServerIdentity, connect, type TLSSocket } from "node:tls";
import { canonicalIp } from "./canonical-ip.js";

type Expected = Readonly<{
  address: string;
  port: number;
  identity: string;
  /** A server-owned test or private CA, not a way to skip validation. */
  ca?: string;
}>;

function matchesPeer(socket: Socket, address: string, port: number): boolean {
  return (
    !socket.destroyed &&
    !socket.connecting &&
    canonicalIp(socket.remoteAddress) === address &&
    socket.remotePort === port
  );
}

/** Upgrade an already connected, admitted socket; never dial or resolve a host.
 * No application bytes are written here. The caller owns the verified socket
 * on success, and must verify it against the policy again before use.
 */
export async function verifyArrTlsSocket(
  raw: Socket,
  expected: Expected,
  signal: AbortSignal,
) {
  const { address: expectedAddress, port, identity, ca } = expected;
  const address = canonicalIp(expectedAddress);
  let socket: TLSSocket | undefined;
  let identityVerified = false;
  try {
    signal.throwIfAborted();
    if (
      address === null ||
      !matchesPeer(raw, address, port) ||
      !/^[a-zA-Z0-9.:-]{1,253}$/u.test(identity)
    )
      throw new Error();

    socket = connect({
      socket: raw,
      ...(isIP(identity) === 0 ? { servername: identity } : {}),
      ...(ca === undefined ? {} : { ca }),
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      ALPNProtocols: ["http/1.1"],
      checkServerIdentity: (_hostname, certificate) => {
        const problem = checkServerIdentity(identity, certificate);
        identityVerified = problem === undefined;
        return problem;
      },
    });
    const verifiedSocket = socket;
    await once(verifiedSocket, "secureConnect", { signal });
    signal.throwIfAborted();

    function observe() {
      const currentAddress = canonicalIp(verifiedSocket.remoteAddress);
      const currentPort = verifiedSocket.remotePort;
      const protocol = verifiedSocket.getProtocol();
      return Object.freeze({
        address: currentAddress ?? undefined,
        port: currentPort,
        tls: Object.freeze({
          identity,
          protocol,
          authorized:
            identityVerified &&
            verifiedSocket.authorized &&
            address !== null &&
            matchesPeer(verifiedSocket, address, port) &&
            (protocol === "TLSv1.2" || protocol === "TLSv1.3") &&
            (!verifiedSocket.alpnProtocol ||
              verifiedSocket.alpnProtocol === "http/1.1"),
        }),
      });
    }

    if (!observe().tls.authorized) throw new Error();
    return Object.freeze({ socket: verifiedSocket, observe });
  } catch {
    socket?.destroy();
    raw.destroy();
    // Errors may include certificate subjects, paths or socket information.
    throw new Error("Arr TLS connection not verified");
  }
}
