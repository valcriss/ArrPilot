import {
  readArrProfiles,
  readArrRootFolders,
} from "./arr-default-references.js";
import type { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import { canonicalIp } from "../network/canonical-ip.js";
import {
  acceptsArrStatusContentType,
  arrStatusWithoutBody,
  maxArrStatusBytes,
  projectArrStatus,
  type ArrKind,
  type ArrStatus,
} from "./arr-status-response.js";

type Admit = ReturnType<typeof createArrPrivateTargetPolicy>;
type Plan = NonNullable<ReturnType<Admit>>;
type Peer = Parameters<Plan["allowsPeer"]>[0];

type DialTarget = Readonly<{
  address: string;
  port: number;
  identity: string;
  secure: boolean;
}>;

type StatusRequest = Readonly<{
  method: "GET";
  authority: string;
  path: string;
  headers: Readonly<{ Accept: "application/json"; "X-Api-Key": string }>;
}>;

type Channel = Readonly<{
  /** Observations from this channel, not caller-provided configuration. */
  peer: () => Peer;
  /** Sends once on this channel only; no redirect, reconnect or pooling.
   * The transport must apply maxBytes while reading, before buffering.
   */
  exchange: (
    request: StatusRequest,
    maxBytes: number,
    signal: AbortSignal,
  ) => Promise<
    Readonly<{ status: number; contentType: string; body: Uint8Array }>
  >;
  close: () => void;
}>;

type Options = Readonly<{
  admit: Admit;
  /** Trusted adapter. Complete handshake and validate the certificate before
   * returning. Never resolve a name again, proxy a request or write HTTP here.
   */
  connect: (target: DialTarget, signal: AbortSignal) => Promise<Channel>;
  /** Returns a uniquely owned mutable buffer, released after this operation. */
  readKey: (instanceId: string, signal: AbortSignal) => Promise<Buffer | null>;
  timeoutMs?: number;
}>;

type Input = Readonly<{
  kind: ArrKind;
  instanceId: string;
  storedBaseUrl: string;
  /** Addresses from the trusted resolver/isolated test fixture, never a request. */
  addresses: readonly string[];
}>;

type Result =
  | ArrStatus
  | Readonly<{ state: "target-denied" | "peer-denied" | "key-unavailable" }>;

function validKey(bytes: Buffer): boolean {
  return (
    bytes.length >= 1 &&
    bytes.length <= 256 &&
    bytes.every((byte) => byte >= 0x21 && byte <= 0x7e)
  );
}

type ArrReadPath =
  "/api/v3/system/status" | "/api/v3/qualityprofile" | "/api/v3/rootfolder";

function createVerifiedRead<T>(
  { admit, connect, readKey, timeoutMs = 2500 }: Options,
  endpoint: ArrReadPath,
  project: (kind: ArrKind, bytes: Uint8Array) => T,
) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new Error("Invalid Arr status deadline");
  return async ({
    kind,
    instanceId,
    storedBaseUrl,
    addresses,
  }: Input): Promise<Result | T> => {
    const signal = AbortSignal.timeout(timeoutMs);
    let channel: Channel | undefined;
    let key: Buffer | null = null;
    try {
      const plan = admit(instanceId, storedBaseUrl, addresses);
      const address = plan?.addresses[0];
      if (plan == null || address === undefined)
        return { state: "target-denied" };
      const connected = await connect(
        Object.freeze({
          address,
          port: plan.port,
          identity: plan.hostname,
          secure: plan.secure,
        }),
        signal,
      );
      channel = connected;
      const verified = () => {
        signal.throwIfAborted();
        const observed = connected.peer();
        return (
          canonicalIp(observed.address) === address && plan.allowsPeer(observed)
        );
      };
      if (!verified()) return { state: "peer-denied" };
      key = await readKey(instanceId, signal);
      if (!verified()) return { state: "peer-denied" };
      if (key === null || !validKey(key)) return { state: "key-unavailable" };
      const response = await connected.exchange(
        Object.freeze({
          method: "GET",
          authority: plan.authority,
          path: plan.basePath + endpoint,
          headers: Object.freeze({
            Accept: "application/json",
            "X-Api-Key": key.toString("ascii"),
          }),
        }),
        maxArrStatusBytes,
        signal,
      );
      signal.throwIfAborted();
      if (response.status !== 200) return arrStatusWithoutBody(response.status);
      if (!acceptsArrStatusContentType(response.contentType))
        return { state: "unexpected-service" };
      return project(kind, response.body);
    } catch {
      return { state: signal.aborted ? "timeout" : "unavailable" };
    } finally {
      key?.fill(0);
      try {
        channel?.close();
      } catch {
        // Never reflect peer, key, or transport details to the caller.
      }
    }
  };
}

/** Internal read-operations. Fixed paths selected by the trusted caller. */
export function createVerifiedArrStatus(options: Options) {
  return createVerifiedRead(options, "/api/v3/system/status", projectArrStatus);
}

export function createVerifiedArrReferences(options: Options) {
  const profiles = createVerifiedRead(
    options,
    "/api/v3/qualityprofile",
    (_kind, bytes) => ({
      state: "references" as const,
      rows: readArrProfiles(bytes),
    }),
  );
  const folders = createVerifiedRead(
    options,
    "/api/v3/rootfolder",
    (_kind, bytes) => ({
      state: "references" as const,
      rows: readArrRootFolders(bytes),
    }),
  );
  return async (input: Input) => {
    const [profileResult, folderResult] = await Promise.all([
      profiles(input),
      folders(input),
    ]);
    return profileResult.state === "references" &&
      profileResult.rows !== null &&
      folderResult.state === "references" &&
      folderResult.rows !== null
      ? { profiles: profileResult.rows, folders: folderResult.rows }
      : null;
  };
}
