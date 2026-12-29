import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/** Static, versioned assistant guidance. Never interpolate account, source,
 * session or upstream data into instructions, a resource or a prompt. */
export const privateMcpInstructions = [
  "ArrPilot assistant guidance v1.",
  "Use only currently advertised tools and the user's authorized sources; a reference is not permission.",
  "For ambiguous titles, present candidate identities and ask the user to select. Never substitute another source or title.",
  "Separate a consultative search or preparation from a write, and obtain explicit confirmation of the exact effect before a write. A release search alone never requests a grab.",
  "A command receipt is not a download, import or file proof. Distinguish observed, unknown, unavailable and partial evidence; report the observation time and scope.",
  "Respect native quality profiles, rejection reasons and monitoring. Never ask for API keys, disclose credentials, delete media or change quality profiles.",
  "If an outcome is uncertain, consult the existing receipt or journal instead of retrying automatically. Answer in the user's language.",
].join("\n");

const helpUri = "arrpilot://help";
const helpText = [
  "# ArrPilot — private MCP help / Aide MCP privée (v1)",
  "",
  privateMcpInstructions,
  "",
  "Use the tool list for actual capabilities. This document contains no account or source data and never grants additional access. The protected backend validates authorization for every data operation.",
  "",
  "Utilise uniquement les outils disponibles et les sources autorisées. Une référence ne vaut pas autorisation. Présente les choix ambigus, demande une confirmation explicite pour toute écriture et ne lance jamais un téléchargement à partir d'une simple recherche. Distingue données observées, inconnues, indisponibles et partielles ; un reçu de commande ne prouve ni téléchargement ni fichier. Respecte les profils natifs, n'expose aucun secret et ne rejoue pas une opération incertaine.",
].join("\n");

const readOnlyEnd =
  "Use only currently advertised read-only tools on explicitly authorized sources. Ask for the missing scope, source or interval rather than guessing. Mark unavailable and unknown observations separately, include observation date and coverage, and do not write, search automatically, grab or change monitoring.";

const prompts = [
  {
    name: "weekly_media_summary",
    title: "Weekly media summary",
    description:
      "Summarize declared library and calendar activity for a selected week; read-only.",
    text: "Prepare a weekly media summary for the user's chosen interval: additions, upcoming declared dates, incomplete coverage and notable observations. Do not equate reported files with physical file inspection.",
  },
  {
    name: "upcoming_releases",
    title: "Upcoming releases",
    description:
      "Review declared film and episode dates without searching indexers or downloading.",
    text: "Review upcoming declared film and episode dates over the selected interval. Distinguish cinema, digital and physical release dates, time zone and unknown dates. A declared date is not commercial availability.",
  },
  {
    name: "review_download_queue",
    title: "Review download queue",
    description:
      "Review observed queue and history; no client or transfer control.",
    text: "Review the declared download queue and related bounded history. Separate observed states, progress, possible blockage and unknown evidence; do not treat disappearance as completion or failure.",
  },
  {
    name: "find_something_to_watch",
    title: "Find something to watch",
    description:
      "Suggest observed titles from approved sources and personal watch status, when available.",
    text: "Ask what kind of film or series the user wants. Review available declared copies and personal watch status when separately authorized; explain missing coverage. Do not equate catalogue presence with physical file availability.",
  },
  {
    name: "diagnose_missing_episode",
    title: "Diagnose missing episode",
    description:
      "Review the reported availability, monitoring, queue and diagnostics of an exact selected episode.",
    text: "Identify the exact source, series and episode first. Compare reported file state, monitoring, known dates, queue and bounded history. Distinguish observed causes from hypotheses, and avoid automatic searches, grabs or retries.",
  },
  {
    name: "check_system_health",
    title: "Check system health",
    description:
      "Review authorized runtime and source health; global supervision requires separate consent.",
    text: "Review system health only when explicit supervision read access exists. Where only library read is granted, restrict the report to the selected source's permitted diagnostics. Separate unavailable data, stale observations and verified incidents.",
  },
  {
    name: "complete_my_collections",
    title: "Review incomplete collections",
    description:
      "Review declared collection membership and gaps; never add a missing film automatically.",
    text: "Review an exact selected collection in an approved source. Identify reported registered, missing and unknown members. Present choices rather than adding or searching for any member automatically.",
  },
  {
    name: "storage_review",
    title: "Review storage declarations",
    description:
      "Review source-declared byte counts and coverage; no physical disk or deduplication claim.",
    text: "Review known and unknown source-declared storage usage. Explain that shared volumes, duplicate copies and physical allocation are not established. Do not suggest or execute deletions.",
  },
  {
    name: "discover_new_series",
    title: "Discover new series",
    description:
      "Review selected series discovery information without adding, monitoring or downloading.",
    text: "Ask for the user's genre, title or exact discovery interest. Use currently available consultative metadata tools only on the explicit request. Present exact candidates and ambiguity, and never add or monitor a series automatically.",
  },
  {
    name: "library_quality_review",
    title: "Library quality review",
    description:
      "Review quality declarations against native profiles; never modify a profile.",
    text: "Review selected library copies against the native profile and declared file information. Separate quality, resolution, score, cutoff, monitoring and unknown fields. Do not invent compatibility or a universal quality score.",
  },
] as const;

/** Register only static help and optional read-only prompt templates. The
 * caller owns bearer authentication. No callback accepts a source reference
 * or invokes a tool, source, permission store or data reader. */
export function registerPrivateMcpGuidance(server: McpServer) {
  server.registerResource(
    "arrpilot_help",
    helpUri,
    {
      title: "ArrPilot help / Aide ArrPilot",
      description:
        "Static usage and safety guidance; no account or source data.",
      mimeType: "text/plain",
    },
    () => ({
      contents: [{ uri: helpUri, mimeType: "text/plain", text: helpText }],
    }),
  );
  for (const prompt of prompts) {
    server.registerPrompt(
      prompt.name,
      {
        title: prompt.title,
        description: prompt.description,
        argsSchema: z.strictObject({}),
      },
      () => ({
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                prompt.text +
                "\n" +
                readOnlyEnd +
                "\nRespond in the user's language.",
            },
          },
        ],
      }),
    );
  }
}
