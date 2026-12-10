import {
  demoCalendarKinds,
  demoCalendarMilestones,
  demoFinaleTypes,
  demoSeasonFileStates,
  demoCalendarPeriods,
  maxDemoCalendarPeriodOffset,
  resolveDemoCalendarPeriod,
  demoCalendarSourceStates,
  demoScheduleDateOrigins,
  demoSourceIdPattern,
  filterDemoCalendar,
  isDay,
  isDemoBroadcastInstant,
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
              announcedOn: day.nullable(),
              broadcastAt: z
                .string()
                .describe(
                  "Explicitly observed UTC instant, normalized to milliseconds",
                )
                .refine(isDemoBroadcastInstant)
                .nullable(),
              seasonPremiere: z.literal(true).optional(),
              finaleType: z.enum(demoFinaleTypes).optional(),
              seasonFiles: z.enum(demoSeasonFileStates).optional(),
              previousSchedule: z
                .strictObject({
                  date: day,
                  dateOrigin: z.enum(demoScheduleDateOrigins),
                  broadcastAt: z
                    .string()
                    .refine(isDemoBroadcastInstant)
                    .nullable(),
                })
                .optional(),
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
        "Read dated synthetic Sonarr broadcasts and Radarr releases visible to the account, with per-instance file and monitoring states. The date filter uses the announced day or an observed UTC day as fallback, not a local clock conversion. Broadcast UTC hour and announced day are separate per-instance evidence. Undated observations have a null date and do not match a date range. Period presets are relative to asOf (weeks start Monday); offset moves by that period unit. Do not mix a preset with from/to. Only monitored copies appear by default. A copy may include previousSchedule when its date or explicit UTC time changed between the last two consecutive complete observations. No last-known value is used across a gap. Filter milestone by premiere or explicit Sonarr finale type. seasonFiles is a separate single-instance inventory result; a past scheduled finale is not proof of actual transmission or of any file. No real services or writes.",
      inputSchema: z
        .strictObject({
          source: source.optional(),
          kind: kind.optional(),
          milestone: z.enum(demoCalendarMilestones).optional(),
          from: day.optional(),
          to: day.optional(),
          period: z.enum(demoCalendarPeriods).optional(),
          offset: z
            .int()
            .min(-maxDemoCalendarPeriodOffset)
            .max(maxDemoCalendarPeriodOffset)
            .optional(),
          includeUnmonitored: z.boolean().optional(),
        })
        .refine(({ from, to }) => isDemoCalendarRange(from, to), {
          message: "Start must not be after end.",
        })
        .refine(
          ({ from, to, period, offset }) =>
            period === undefined
              ? offset === undefined
              : from === undefined && to === undefined,
          {
            message:
              "A period cannot combine with explicit dates, and offset requires a period.",
          },
        ),
      outputSchema: output,
      annotations: {
        title: "Read synthetic release and broadcast agenda",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ period, offset, ...filter }) => {
      const observed = await read();
      if (observed === null)
        return {
          isError: true,
          content: [{ type: "text", text: "Demo calendar unavailable." }],
        };
      const range =
        period === undefined
          ? {}
          : resolveDemoCalendarPeriod(observed.asOf, period, offset);
      if (range === null)
        return {
          isError: true,
          content: [
            { type: "text", text: "Demo calendar period unavailable." },
          ],
        };
      const snapshot = filterDemoCalendar(observed, { ...filter, ...range });
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );
}
