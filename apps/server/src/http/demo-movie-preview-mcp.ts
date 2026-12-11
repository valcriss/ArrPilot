import {
  demoFilmMinimums,
  demoMovieIntents,
  demoMoviePreparationFields,
  demoMovieIdPattern,
  demoSourceIdPattern,
  maxDemoSources,
  maxDemoMovieTags,
} from "@arrpilot/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import type { DemoMoviePreviewReader } from "../application/demo-movie-preview.js";

const minimumAvailabilityMode = z.enum(demoFilmMinimums);
const intentMode = z.enum(demoMovieIntents);
const sourceId = z.string().regex(demoSourceIdPattern);
const movieId = z.string().max(64).regex(demoMovieIdPattern);
const movie = z.strictObject({
  id: movieId,
  title: z.string().min(1).max(160),
  year: z.int().min(1000).max(9999),
});
const registration = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("registered"), hasFile: z.boolean() }),
    z.strictObject({ state: z.literal("not-registered") }),
    z.strictObject({ state: z.literal("unverified") }),
  ])
  .optional();
const summary = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("already-registered") }),
    z.strictObject({ state: z.literal("registration-unverified") }),
    z.strictObject({ state: z.literal("settings-unavailable") }),
    z.strictObject({ state: z.literal("tag-choice-unresolved") }),
    z.strictObject({
      state: z.literal("missing-choices"),
      missing: z.array(z.enum(demoMoviePreparationFields)).min(1).max(4),
    }),
    z.strictObject({ state: z.literal("consultative-only") }),
  ])
  .optional();
const setting = z.strictObject({
  id: z.int().min(1).max(2_147_483_647),
  label: z.string().min(1).max(256),
});

const tagId = z.int().min(1).max(2_147_483_647);
const tag = z.strictObject({ id: tagId, label: z.string().min(1).max(120) });
const tagOptions = z.array(tag).max(maxDemoMovieTags);
const tagPreview = z
  .discriminatedUnion("state", [
    z.strictObject({
      state: z.enum([
        "not-requested",
        "wrong-destination",
        "catalogue-unavailable",
        "unknown-tag",
      ]),
      options: tagOptions.nullable(),
    }),
    z.strictObject({
      state: z.literal("selected"),
      options: tagOptions,
      selected: tagOptions.min(1),
    }),
  ])
  .optional();
const tagChoice = z
  .strictObject({
    source: sourceId,
    ids: z
      .array(tagId)
      .min(1)
      .max(maxDemoMovieTags)
      .refine((ids) => new Set(ids).size === ids.length, "Duplicate tag IDs"),
  })
  .optional();

export function registerDemoMoviePreview(
  server: McpServer,
  read: DemoMoviePreviewReader,
) {
  server.registerTool(
    "preview_demo_movie_preparation",
    {
      description:
        "Preview fictional settings for the exact movie ID from the demo title catalogue. Only visible Radarr fixtures are eligible. An unavailable explicit source is never substituted. Consultative only; nothing is approved, added, searched for, or downloaded. Intent is optional and never assumed. For a monitored movie, no initial search does not prevent future automatic Radarr searches.",
      inputSchema: z.strictObject({
        movieId,
        source: sourceId.optional(),
        intent: intentMode.optional(),
        tagChoice,
        minimumAvailability: minimumAvailabilityMode
          .optional()
          .describe(
            "Fictional requested release threshold; not evidence of a date, file, or candidate. Omit if not specified.",
          ),
      }),
      outputSchema: z.strictObject({
        demo: z.literal(true),
        preview: z.discriminatedUnion("state", [
          z.strictObject({ state: z.literal("unknown-film") }),
          z.strictObject({
            state: z.literal("choose-destination"),
            movie,
            choices: z.array(sourceId).min(2).max(maxDemoSources),
          }),
          z.strictObject({
            state: z.literal("destination-unavailable"),
            movie,
          }),
          z.strictObject({
            state: z.literal("settings-unavailable"),
            movie,
            destination: sourceId,
            registration,
            summary,
            tagPreview,
          }),
          z.strictObject({
            state: z.literal("settings-incomplete"),
            movie,
            destination: sourceId,
            registration,
            summary,
            tagPreview,
            profile: setting.nullable(),
            folder: setting.nullable(),
          }),
          z.strictObject({
            state: z.literal("preview"),
            movie,
            destination: sourceId,
            registration,
            summary,
            tagPreview,
            profile: setting,
            folder: setting,
            minimumAvailability: minimumAvailabilityMode.nullable(),
            intent: z
              .strictObject({
                mode: intentMode,
                monitored: z.boolean(),
                initialSearch: z.boolean(),
              })
              .nullable(),
          }),
        ]),
      }),
      annotations: {
        title: "Preview fictional movie settings",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ movieId, source, intent, minimumAvailability, tagChoice }) => {
      const preview = await read({
        movieId,
        ...(source === undefined ? {} : { source }),
        ...(intent === undefined ? {} : { intent }),
        ...(minimumAvailability === undefined ? {} : { minimumAvailability }),
        ...(tagChoice === undefined ? {} : { tagChoice }),
      }).catch(() => null);
      if (preview === null)
        return {
          isError: true,
          content: [{ type: "text", text: "Demo preview unavailable." }],
        };
      const result = { demo: true as const, preview };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
}
