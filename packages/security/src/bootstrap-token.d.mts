export function createBootstrapToken(): Readonly<{
  token: string;
  digest: string;
}>;

export function matchesBootstrapToken(
  token: unknown,
  persistedDigest: unknown,
): boolean;
