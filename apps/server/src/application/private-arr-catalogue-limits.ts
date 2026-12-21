// Private Web inspection only. The MCP and rehearsal readers retain their
// existing, smaller bounds. Both limits must be satisfied by each source.
export const maxPrivateCatalogueRows = 512;
export const maxPrivateCatalogueBytes = 1024 * 1024;

// Separate budget for the explicitly selected, paged Radarr stream.
export const maxStreamedRadarrCatalogueRows = 10_000;
