export type McpToolObservation = Readonly<{
  tool: string;
  actor: string;
  client: string;
  outcome: "success" | "error";
  latencyMs: number;
}>;
export type McpStatisticsDays = 1 | 7 | 30 | 365;
export type McpStatSummary = Readonly<{
  calls: number;
  errors: number;
  latencyTotalMs: number;
  latencyMinMs: number | null;
  latencyMaxMs: number | null;
  latencyMeanMs: number | null;
}>;
export type McpStatGroup = McpStatSummary & Readonly<{ key: string }>;
export type LocalMcpStatistics = Readonly<{
  basis: "executed-tool-callbacks-only";
  fromMs: number;
  toMs: number;
  days: McpStatisticsDays;
  summary: McpStatSummary;
  tools: readonly McpStatGroup[];
  actors: readonly McpStatGroup[];
  clients: readonly McpStatGroup[];
  truncated: Readonly<{ tools: boolean; actors: boolean; clients: boolean }>;
}>;
