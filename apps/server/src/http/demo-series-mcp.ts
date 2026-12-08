import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import type { DemoMoviesResult } from "@arrpilot/core";
import { readDemoSeries } from "../application/demo-series.js";

const mediaRow = z.strictObject({
  id: z.int().positive(),
  title: z.string().min(1).max(160),
  year: z.int().min(1900).max(2200),
  monitored: z.boolean(),
});
const seriesResultSchema = z.strictObject({
  series: z.array(mediaRow).max(20),
});
const moviesResultSchema = z.strictObject({
  movies: z.array(mediaRow.extend({ hasFile: z.boolean() })).max(20),
});

/** Unmounted. Hosts must apply their own transport and authorization policy. */
export function createDemoSeriesMcpHandler(
  readSeries = readDemoSeries,
  readMovies?: () => DemoMoviesResult,
) {
  return createMcpHandler(() => {
    const server = new McpServer({
      name: "arrpilot-sonarr-fixture",
      version: "0.0.0",
    });
    server.registerTool(
      "list_library_series",
      {
        description:
          "List series in the fixed Sonarr demo fixture. Returns synthetic titles, years and monitoring status. Does not connect to a real Sonarr instance or change anything.",
        inputSchema: z.strictObject({}),
        outputSchema: seriesResultSchema,
        annotations: {
          title: "List Sonarr demo series",
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        },
      },
      () => {
        const snapshot = readSeries();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(snapshot),
            },
          ],
          structuredContent: snapshot,
        };
      },
    );
    if (readMovies !== undefined) {
      server.registerTool(
        "list_library_movies",
        {
          description:
            "List films from the fixed Radarr demo fixture. No real instance or writes.",
          inputSchema: z.strictObject({}),
          outputSchema: moviesResultSchema,
          annotations: {
            title: "List Radarr demo movies",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        () => {
          const snapshot = readMovies();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    return server;
  });
}
