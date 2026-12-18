export const maxPrivateCatalogueIdentity = 2_147_483_647;
export const privateCatalogueIdentityPrefix = /^(tvdb|tmdb):/iu;
export const privateCatalogueIdentityPattern =
  /^(tvdb|tmdb):([1-9][0-9]{0,9})$/iu;

export function parsePrivateCatalogueIdentity(value: string) {
  if (!privateCatalogueIdentityPrefix.test(value))
    return { type: "title" } as const;
  const exact = privateCatalogueIdentityPattern.exec(value);
  if (!exact) return { type: "invalid" } as const;
  const id = Number(exact[2]);
  if (id > maxPrivateCatalogueIdentity) return { type: "invalid" } as const;
  return {
    type: "identity",
    kind: exact[1]?.toLowerCase() === "tvdb" ? "sonarr" : "radarr",
    id,
  } as const;
}
