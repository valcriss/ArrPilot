export function createWebSessionToken(): Readonly<{
  token: string;
  digest: Uint8Array;
}>;

export function readWebSessionDigest(token: unknown): Uint8Array | null;
