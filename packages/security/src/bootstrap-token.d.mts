export function createBootstrapToken(): Readonly<{
  token: string;
  digest: string;
}>;

export function isCanonicalBootstrapToken(token: unknown): token is string;

export function matchesBootstrapToken(
  token: unknown,
  persistedDigest: unknown,
): boolean;
