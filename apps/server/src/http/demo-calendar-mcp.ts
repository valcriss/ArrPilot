import {
  demoCalendarKinds,
  demoComparisonHistoryLimit,
  readDemoComparisonHistory,
  type DemoComparison,
  demoInboxKinds,
  maxDemoDigestExamples,
  summarizeDemoObservationDigest,
  demoInboxCoverageStates,
  projectDemoObservationInbox,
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
  demoCalendarCoverageStates,
  summarizeDemoCalendar,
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
  comparisonSources: z.array(source).min(1).max(maxDemoSources).optional(),
  newFiles: z
    .array(
      z.strictObject({
        source,
        kind: z.enum(["episode", "film"]),
        nativeEpisodeId: z.int().positive().nullable(),
        mediaId: z.int().positive(),
        title: z.string().min(1).max(160),
        season: z.int().min(0).max(9999).nullable(),
        episode: z.int().min(1).max(9999).nullable(),
      }),
    )
    .min(1)
    .max(maxDemoCalendarEvents)
    .optional(),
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
              nativeEpisodeId: z.int().positive().optional(),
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

const query = z
  .strictObject({
    source: source.optional(),
    seriesId: z.int().positive().max(2_147_483_647).optional(),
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
  .refine(
    ({ source, seriesId, kind }) =>
      seriesId === undefined ||
      (source !== undefined && (kind === undefined || kind === "broadcast")),
    {
      message:
        "A native seriesId requires its Sonarr source and a compatible event kind.",
    },
  )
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
  );

const count = z.int().nonnegative();
const historyItem = z.strictObject({
  generation: z.int().positive(),
  checkedAt: z.string().refine(isDemoBroadcastInstant),
  sources: z
    .array(
      z.strictObject({
        id: source,
        counts: z.strictObject({ changes: count, files: count }).nullable(),
      }),
    )
    .min(1)
    .max(maxDemoSources),
});
const historyOutput = z.strictObject({
  history: z.array(historyItem).max(demoComparisonHistoryLimit),
});
const statsOutput = z.strictObject({
  asOf: day,
  coverage: z.enum(demoCalendarCoverageStates),
  totals: z
    .strictObject({
      events: count,
      copies: count,
      upcomingEvents: count,
      unknownDateEvents: count,
      changedEvents: count,
      changedCopies: count,
    })
    .nullable(),
  sources: z
    .array(
      z.strictObject({
        id: source,
        kind: z.enum(["sonarr", "radarr"]),
        status: z.enum(demoCalendarSourceStates),
        counts: z
          .strictObject({
            copies: count,
            upcomingCopies: count,
            unknownDateCopies: count,
            changedCopies: count,
          })
          .nullable(),
      }),
    )
    .max(maxDemoSources),
});

const inboxMedia = {
  source,
  mediaId: z.int().positive(),
  nativeEpisodeId: z.int().positive().nullable(),
  title: z.string().min(1).max(160),
  season: z.int().min(0).max(9999).nullable(),
  episode: z.int().min(1).max(9999).nullable(),
};
const schedule = z.strictObject({
  date: day,
  broadcastAt: z.string().refine(isDemoBroadcastInstant).nullable(),
});
const inboxSources = z
  .array(
    z.strictObject({
      id: source,
      kind: z.enum(["sonarr", "radarr"]),
      status: z.enum(demoCalendarSourceStates),
      compared: z.boolean(),
    }),
  )
  .max(maxDemoSources);
const observation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("file-appeared"), ...inboxMedia }),
  z.strictObject({
    kind: z.literal("schedule-changed"),
    ...inboxMedia,
    eventKind: kind,
    before: schedule,
    after: schedule,
  }),
]);
const inboxFilters = {
  source: source.optional(),
  kind: z.enum(demoInboxKinds).optional(),
  includeUnmonitored: z.boolean().optional(),
};
const inboxOutput = z.strictObject({
  coverage: z.enum(demoInboxCoverageStates),
  sources: inboxSources,
  items: z.array(observation),
});
const digestOutput = z.strictObject({
  basis: z.literal("latest-comparable-pair"),
  coverage: z.enum(demoInboxCoverageStates),
  sources: inboxSources,
  total: count.nullable(),
  omittedExamples: count,
  groups: z
    .array(
      z.strictObject({
        source,
        kind: z.enum(demoInboxKinds),
        count,
        examples: z.array(observation).max(maxDemoDigestExamples),
      }),
    )
    .max(maxDemoSources * demoInboxKinds.length),
});

function toolError(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}
function asResult<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
  };
}

type ReadCalendar = () => DemoCalendar | null | Promise<DemoCalendar | null>;
const readOnlyAgendaAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

export function registerDemoAgenda(server: McpServer, read: ReadCalendar) {
  async function selected({
    period,
    offset,
    ...filter
  }: z.infer<typeof query>) {
    const observed = await read();
    if (observed === null)
      return { error: "Demo calendar unavailable." } as const;
    const range =
      period === undefined
        ? {}
        : resolveDemoCalendarPeriod(observed.asOf, period, offset);
    if (range === null)
      return { error: "Demo calendar period unavailable." } as const;
    return {
      snapshot: filterDemoCalendar(observed, { ...filter, ...range }),
    } as const;
  }
  const annotations = readOnlyAgendaAnnotations;
  server.registerTool(
    "get_demo_calendar",
    {
      description:
        "Read dated synthetic Sonarr broadcasts and Radarr releases visible to the account, with per-instance file and monitoring states. The date filter uses the announced day or an observed UTC day as fallback, not a local clock conversion. Broadcast UTC hour and announced day are separate per-instance evidence. Undated observations have a null date and do not match a date range. Period presets are relative to asOf (weeks start Monday); offset moves by that period unit. Do not mix a preset with from/to. Only monitored copies appear by default. A native seriesId selects broadcasts only from the required Sonarr source. A copy may include previousSchedule when its date or explicit UTC time changed between the last two consecutive complete observations. No last-known value is used across a gap. Filter milestone by premiere or explicit Sonarr finale type. seasonFiles is a separate single-instance inventory result; a past scheduled finale is not proof of actual transmission or of any file. Optional newFiles lists confirmed absent-to-present edges on the last pair of complete reads for visible copies. This is not a release date or download time. No real services or writes.",
      inputSchema: query,
      outputSchema: output,
      annotations: {
        ...annotations,
        title: "Read synthetic release and broadcast agenda",
      },
    },
    async (input) => {
      const result = await selected(input);
      return result.snapshot === undefined
        ? toolError(result.error)
        : asResult(result.snapshot);
    },
  );
  server.registerTool(
    "get_demo_calendar_statistics",
    {
      description:
        "Summarize the same authorized, filtered synthetic agenda as get_demo_calendar. Events are grouped rows; copies count source rows. Upcoming means a calendar day strictly after asOf. Unknown dates only count if included in the selection. Changes are observations in the last two complete reads, not lifetime history. Partial coverage reports observed counts only; unavailable sources and a selection with no readable sources report null, not zero. No real services or writes.",
      inputSchema: query,
      outputSchema: statsOutput,
      annotations: {
        ...annotations,
        title: "Summarize the synthetic agenda selection",
      },
    },
    async (input) => {
      const result = await selected(input);
      return result.snapshot === undefined
        ? toolError(result.error)
        : asResult(summarizeDemoCalendar(result.snapshot));
    },
  );
}

export function registerDemoCalendar(
  server: McpServer,
  read: ReadCalendar,
  readHistory?: () =>
    DemoComparison[] | null | Promise<DemoComparison[] | null>,
) {
  registerDemoAgenda(server, read);
  const annotations = readOnlyAgendaAnnotations;
  server.registerTool(
    "get_demo_notifications",
    {
      description:
        "Read internal notices derived only from the last two complete, authorized synthetic observations for each source. Schedule changes and newly observed files are distinct, deduplicated and not delivered. Filters are source, notice kind, and optional unmonitored items. Sources may be awaiting a second complete observation, partial, unavailable, or outside the selected scope; an empty selection is not evidence that unavailable sources had no changes. No marks, history, schedules or sends.",
      inputSchema: z.strictObject(inboxFilters),
      outputSchema: inboxOutput,
      annotations: {
        ...annotations,
        title: "Read synthetic observation notices",
      },
    },
    async (filter) => {
      const current = await read();
      return current === null
        ? toolError("Demo notifications unavailable.")
        : asResult(projectDemoObservationInbox(current, filter));
    },
  );
  server.registerTool(
    "preview_demo_notification_digest",
    {
      description:
        "Preview a read-only digest of this account's selected synthetic observations from the latest comparable pair, not a calendar day or week. Counts are for all observed notices; only examples are capped and distributed across type/source groups. A null total means there was no usable comparison. No persistence, scheduling, recipient, or delivery.",
      inputSchema: z.strictObject({
        ...inboxFilters,
        exampleLimit: z.int().min(0).max(maxDemoDigestExamples).optional(),
      }),
      outputSchema: digestOutput,
      annotations: {
        ...annotations,
        title: "Preview a synthetic notification digest",
      },
    },
    async ({ exampleLimit, ...filter }) => {
      const current = await read();
      return current === null
        ? toolError("Demo notifications unavailable.")
        : asResult(
            summarizeDemoObservationDigest(
              projectDemoObservationInbox(current, filter),
              exampleLimit,
            ),
          );
    },
  );
  if (readHistory !== undefined)
    server.registerTool(
      "get_demo_comparison_history",
      {
        description:
          "Read up to five recent synthetic comparison summaries, newest first, from the same authorized history as the demo Notifications screen. Only aggregate counts by source are returned. Counts are null for a source without a comparable pair; zero counts mean a valid comparison found no changes. The optional source and limit select within the visible history only. An empty history makes no claim about unavailable or unauthorized sources. The UTC timestamp is when the reading was captured, not a release date. No titles, secrets, persistence, real services or writes.",
        inputSchema: z.strictObject({
          source: source.optional(),
          limit: z.int().min(1).max(demoComparisonHistoryLimit).optional(),
        }),
        outputSchema: historyOutput,
        annotations: {
          ...annotations,
          title: "Read synthetic comparison history",
        },
      },
      async ({ source: selected, limit = demoComparisonHistoryLimit }) => {
        const current = readDemoComparisonHistory(await readHistory());
        if (current === null)
          return toolError("Demo comparison history unavailable.");
        const history =
          selected === undefined
            ? current
            : current.flatMap((entry) => {
                const sources = entry.sources.filter(
                  ({ id }) => id === selected,
                );
                return sources.length === 0 ? [] : [{ ...entry, sources }];
              });
        return asResult({ history: history.slice(0, limit) });
      },
    );
}
