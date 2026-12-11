import { demoMovieMatches, type DemoMovieMatch } from "@arrpilot/core";
import type { Copy, Message } from "./i18n";

export type SearchState = "ambiguous" | "partial" | "expired";
const displaySource = {
  "demo-ambre-2025": { instance: "radarrUHD", source: "mcpSourceUhd" },
  "demo-ambre-1989": { instance: "radarrHD", source: "mcpSourceHd" },
} satisfies Record<
  Exclude<DemoMovieMatch["id"], "demo-ciel-papier-2025">,
  { instance: Message; source: Message }
>;
const matches = demoMovieMatches
  .filter((match) => match.id !== "demo-ciel-papier-2025")
  .map((match) => ({ ...match, ...displaySource[match.id] }));
type Match = (typeof matches)[number];

export function previewSearch(state: SearchState) {
  return {
    status: state === "expired" ? "error" : "ok",
    data: {
      matches:
        state === "expired"
          ? []
          : state === "partial"
            ? matches.slice(1)
            : matches,
    },
    code: {
      ambiguous: "AMBIGUOUS_SELECTION",
      partial: "PARTIAL_RESULT",
      expired: "SEARCH_EXPIRED",
    }[state],
    partial: state === "partial",
    sideEffects: [],
    metadata: { source: "fixture" },
  } as const;
}

export function previewSelection(state: SearchState, id?: string) {
  return previewSearch(state).data.matches.find((match) => match.id === id);
}

export function matchLabel(match: Match, t: Copy) {
  return `${match.title} (${match.year}) · ${t(match.instance)} · ${t(match.source)}`;
}

export const searchNotice: Record<SearchState, Message> = {
  ambiguous: "mcpAmbiguous",
  partial: "mcpPartial",
  expired: "mcpExpired",
};

export function textFallback(state: SearchState, t: Copy, id?: string) {
  const match = previewSelection(state, id);
  const rows = previewSearch(state).data.matches.map(
    (entry) => `- ${matchLabel(entry, t)} [${entry.id}]`,
  );
  return [
    t(searchNotice[state]),
    ...rows,
    match ? t("mcpPicked", { title: matchLabel(match, t) }) : t("notSelected"),
  ].join("\n");
}
