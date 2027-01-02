import { parseProductionOAuthGlobalSupervisionScopes } from "@arrpilot/security";
import {
  ResourceTemplate,
  type AuthInfo,
  type McpServer,
} from "@modelcontextprotocol/server";
import {
  privateLibraryOverviewInput,
  privateLibraryOverviewOutput,
  matchesLibraryOverview,
} from "../application/private-library-overview.js";
import { projectLibraryMetrics } from "../application/private-library-metrics.js";
import {
  privateQueueInput,
  privateQueueOutput,
  matchesPrivateQueuePage,
} from "../application/private-arr-queue.js";
import {
  privateMixedAgendaRequest,
  privateMixedAgendaOutput,
  matchesPrivateMixedAgendaOutput,
} from "../application/private-mixed-agenda.js";
import {
  privateLibraryTasteInput,
  privateLibraryTasteOutput,
  matchesLibraryTaste,
} from "../application/private-library-taste.js";
import { privateSystemHealthOutput } from "../application/private-system-health.js";

type SourceReader = (
  auth: AuthInfo,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
type SystemReader = (auth: AuthInfo, signal: AbortSignal) => Promise<unknown>;
const maxBytes = 128 * 1024;
const deadlineMs = 6000;
const mimeType = "application/json";
const cacheHint = { ttlMs: 0, cacheScope: "private" as const };
const unavailable = () =>
  new Error(
    "ArrPilot resource not visible or unavailable; use the corresponding scoped tool for a fresh read.",
  );

/** A template never lists the account's sources, grants, or guessed values.
 * URI variables and the canonical whole URI must agree before reading. */
function exactSource(uri: URL, variable: unknown, prefix: string) {
  const source = privateQueueInput.shape.source.safeParse(variable);
  return source.success && uri.href === prefix + source.data
    ? source.data
    : null;
}
function content(uri: URL, value: unknown, signal: AbortSignal) {
  if (value === null || signal.aborted) throw unavailable();
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text, "utf8") > maxBytes || signal.aborted)
    throw unavailable();
  return { contents: [{ uri: uri.href, mimeType, text }] };
}
async function safelyRead(work: () => Promise<unknown>, signal: AbortSignal) {
  if (signal.aborted) return null;
  try {
    const result = await work();
    return signal.aborted ? null : result;
  } catch {
    return null;
  }
}

/** Resources are projections of the exact readers used by the tools, not
 * another data or authorization path. The endpoint supplies its per-request
 * verified bearer; the same reader revalidates source consent at read time.
 * No write, cache seed, comparison reference, source enumeration or secret. */
export function registerPrivateMcpDataResources(
  server: McpServer,
  auth: AuthInfo,
  options: {
    libraryOverview?: SourceReader;
    readQueue?: SourceReader;
    readMixedAgenda?: SourceReader;
    readSystemHealth?: SystemReader;
    productionGlobalSupervision?: boolean;
    libraryTaste?: { read: SourceReader };
  },
) {
  if (!auth.scopes.includes("library:read")) return;
  const overview = options.libraryOverview;
  if (overview)
    for (const [prefix, name, title, description, view] of [
      [
        "arrpilot://library/summary/",
        "arrpilot_library_summary",
        "Library summary",
        "First page of selected source-declared library observations. Explicit source ID; no physical file or storage proof.",
        "summary",
      ],
      [
        "arrpilot://quality/summary/",
        "arrpilot_quality_summary",
        "Declared quality and coverage",
        "Aggregate reported quality, codec and unknown coverage for an explicitly selected source. No profile or file change.",
        "statistics",
      ],
    ] as const)
      server.registerResource(
        name,
        new ResourceTemplate(prefix + "{source}", { list: undefined }),
        { title, description, mimeType, cacheHint },
        async (uri, variables, ctx) => {
          const source = exactSource(uri, variables.source, prefix);
          if (!source) throw unavailable();
          const signal = AbortSignal.any([
            ctx.mcpReq.signal,
            AbortSignal.timeout(deadlineMs),
          ]);
          const q = privateLibraryOverviewInput.parse({ sources: [source] });
          const raw = await safelyRead(() => overview(auth, q, signal), signal);
          const output = privateLibraryOverviewOutput.safeParse(raw);
          if (!output.success || !matchesLibraryOverview(output.data, q))
            throw unavailable();
          return content(
            uri,
            view === "summary"
              ? output.data
              : projectLibraryMetrics(output.data, "statistics"),
            signal,
          );
        },
      );
  const queue = options.readQueue;
  if (queue) {
    const prefix = "arrpilot://downloads/queue/";
    server.registerResource(
      "arrpilot_download_queue",
      new ResourceTemplate(prefix + "{source}", { list: undefined }),
      {
        title: "Download queue",
        description:
          "Fresh first native queue page for one explicit source, no comparison or transfer action.",
        mimeType,
        cacheHint,
      },
      async (uri, variables, ctx) => {
        const source = exactSource(uri, variables.source, prefix);
        if (!source) throw unavailable();
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(deadlineMs),
        ]);
        const q = privateQueueInput.parse({ source });
        const raw = await safelyRead(() => queue(auth, q, signal), signal);
        const output = privateQueueOutput.safeParse(raw);
        if (!output.success || !matchesPrivateQueuePage(output.data, 1))
          throw unavailable();
        return content(uri, output.data, signal);
      },
    );
  }
  const agenda = options.readMixedAgenda;
  if (agenda) {
    const prefix = "arrpilot://calendar/upcoming/";
    server.registerResource(
      "arrpilot_upcoming_calendar",
      new ResourceTemplate(prefix + "{sonarr}/{radarr}", { list: undefined }),
      {
        title: "Upcoming declared calendar",
        description:
          "First page and totals for the next seven UTC days on one explicit Sonarr/Radarr pair. No actual availability or download proof.",
        mimeType,
        cacheHint,
      },
      async (uri, variables, ctx) => {
        const sonarr = privateQueueInput.shape.source.safeParse(
            variables.sonarr,
          ),
          radarr = privateQueueInput.shape.source.safeParse(variables.radarr);
        if (
          !sonarr.success ||
          !radarr.success ||
          sonarr.data === radarr.data ||
          uri.href !== prefix + sonarr.data + "/" + radarr.data
        )
          throw unavailable();
        const now = new Date(),
          from = now.toISOString().slice(0, 10),
          to = new Date(Date.parse(from) + 6 * 86400000)
            .toISOString()
            .slice(0, 10);
        const q = privateMixedAgendaRequest.parse({
          sonarrSource: sonarr.data,
          radarrSource: radarr.data,
          window: { from, to, includeUnmonitored: false },
          includeStatistics: true,
        });
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(deadlineMs),
        ]);
        const raw = await safelyRead(() => agenda(auth, q, signal), signal);
        const output = privateMixedAgendaOutput.safeParse(raw);
        if (!output.success || !matchesPrivateMixedAgendaOutput(output.data, q))
          throw unavailable();
        return content(
          uri,
          {
            sonarrSource: q.sonarrSource,
            radarrSource: q.radarrSource,
            window: q.window,
            readAt: now.toISOString(),
            agenda: output.data,
          },
          signal,
        );
      },
    );
  }
  const taste = options.libraryTaste;
  if (taste && auth.scopes.includes("preferences:read")) {
    const prefix = "arrpilot://preferences/me/";
    server.registerResource(
      "arrpilot_my_preferences",
      new ResourceTemplate(prefix + "{source}", { list: undefined }),
      {
        title: "My media preferences",
        description:
          "Own account's explicit genre, rating and series preferences through one approved source anchor. Requires preferences:read. No mutation.",
        mimeType,
        cacheHint,
      },
      async (uri, variables, ctx) => {
        const source = exactSource(uri, variables.source, prefix);
        if (!source) throw unavailable();
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(deadlineMs),
        ]);
        const q = privateLibraryTasteInput.parse({ source });
        const raw = await safelyRead(() => taste.read(auth, q, signal), signal);
        const output = privateLibraryTasteOutput.safeParse(raw);
        if (
          !output.success ||
          output.data.state !== "visible" ||
          !matchesLibraryTaste(output.data, q) ||
          (output.data.canEdit && !auth.scopes.includes("preferences:write"))
        )
          throw unavailable();
        return content(uri, output.data, signal);
      },
    );
  }
  const health = options.readSystemHealth;
  if (
    health &&
    (options.productionGlobalSupervision
      ? parseProductionOAuthGlobalSupervisionScopes(auth.scopes.join(" ")) !==
        null
      : auth.scopes.length === 2 && auth.scopes.includes("supervision:read"))
  ) {
    const uriString = "arrpilot://system/health";
    server.registerResource(
      "arrpilot_system_health",
      uriString,
      {
        title: "System health",
        description:
          "Global runtime and database aggregates; explicit administrator supervision consent required. No source identity, path or secret.",
        mimeType,
        cacheHint,
      },
      async (uri, ctx) => {
        if (uri.href !== uriString) throw unavailable();
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(deadlineMs),
        ]);
        const raw = await safelyRead(() => health(auth, signal), signal);
        const output = privateSystemHealthOutput.safeParse(raw);
        if (!output.success) throw unavailable();
        return content(uri, output.data, signal);
      },
    );
  }
}
