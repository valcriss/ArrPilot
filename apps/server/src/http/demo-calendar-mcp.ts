import {
  demoCalendarKinds,
  demoCalendarSourceStates,
  demoSourceIdPattern,
  filterDemoCalendar,
  isDay,
  isDemoCalendarRange,
  maxDemoCalendarEvents,
  maxDemoSources,
  type DemoCalendar,
} from "@arrpilot/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";

const day = z.string().describe("Date in YYYY-MM-DD format").refine(isDay);
const source = z.string().regex(demoSourceIdPattern);
const kind = z.enum(demoCalendarKinds);
const output = z.strictObject({
  asOf: day,
  sources: z
    .array(
      z.strictObject({
        id: source,
        kind: z.enum(["sonarr", "radarr"]),
        status: z.enum(demoCalendarSourceStates),
      }),
    )
    .max(maxDemoSources),
  events: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(140),
        kind,
        date: day.nullable(),
        season: z.int().min(0).max(9999).nullable(),
        episode: z.int().min(1).max(9999).nullable(),
        copies: z
          .array(
            z.strictObject({
              source,
              mediaId: z.int().positive(),
              title: z.string().min(1).max(160),
              monitored: z.boolean(),
              hasFile: z.boolean(),
            }),
          )
          .min(1)
          .max(maxDemoSources),
      }),
    )
    .max(maxDemoCalendarEvents),
});

export function registerDemoCalendar(
  server: McpServer,
  read: () => DemoCalendar | null | Promise<DemoCalendar | null>,
) {
  server.registerTool(
    "get_demo_calendar",
    {
      description:
        "Read dated synthetic Sonarr broadcasts and Radarr releases visible to the account, with per-instance file and monitoring states. Undated observations have a null date and do not match a date range. Only monitored copies appear by default. No real services or writes.",
      inputSchema: z
        .strictObject({
          source: source.optional(),
          kind: kind.optional(),
          from: day.optional(),
          to: day.optional(),
          includeUnmonitored: z.boolean().optional(),
        })
        .refine(({ from, to }) => isDemoCalendarRange(from, to), {
          message: "Start must not be after end.",
        }),
      outputSchema: output,
      annotations: {
        title: "Read synthetic release and broadcast agenda",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (filter) => {
      const observed = await read();
      if (observed === null)
        return {
          isError: true,
          content: [{ type: "text", text: "Demo calendar unavailable." }],
        };
      const snapshot = filterDemoCalendar(observed, filter);
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );
}
