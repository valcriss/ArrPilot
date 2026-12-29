# MCP: Claude and ChatGPT

::: warning Qualification pending
Automated MCP SDK and native-capability tests do not establish that real Claude and ChatGPT clients have connected. There is no approved public endpoint for this development guide. Do not open a tunnel or change a production proxy to try a fixture.
:::

Start with the [private HTTPS OAuth walkthrough and isolated SDK tests](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). Sign in through the configured authorization flow; approve only the intended client, source and scope. No API key, installation key, OAuth token or raw secret should enter chat.

For actual client qualification, use an independently approved HTTPS test endpoint and two disjoint test source grants. Verify metadata/discovery, authorization, read-only catalogue, denial for an ungranted source, revocation and no write without explicit confirmation. Record the client name/version, exact build, expected result and actual result, without tokens. See [issue #28](https://github.com/valcriss/ArrPilot/issues/28).

## Conversation examples for the test catalogue

These are prompts to try on a controlled fixture, not claims of successful tests in real clients.

- “Show me the films that match this title. Check what is already present without adding anything.”
- “Which episodes are missing? List sources that were unavailable separately.”
- “Show next week's calendar, and identify any partial coverage.”
- “Explain the latest observed queue problem for this exact transfer. Do not retry or remove it.”
- “Prepare an unmonitored addition for this exact film and show the configuration. Wait for my confirmation.”

If an interactive release query is available, make the search consultative; a selection is a separate explicitly authorized operation. Never use the client to bypass a required source permission.

[Acceptance and limits](/acceptance).

## Personal quality goals

`get_quality_goals` and `get_quality_goal` require `library:read` and `preferences:read`. Supply the selected sources and local goal ID for detail; every goal source must still be approved. `create_quality_goal`, `evaluate_quality_goal` and `manage_quality_goal` also require `preferences:write`, explicit confirmation, and the current version for existing-goal changes. Evaluation is read-only towards Arr and records bounded local counts. No profile writes or download effects. Internal source and profile revisions are never returned. If a response is ambiguous, read before repeating the request.

Before creating a goal for a bounded native group (including your own film-only list with reference `{kind: 'radarr-personal-list', source, listId}`), call `preview_quality_goal_group` (preferences:read) with its exact source and reference, then supply the returned targets and reference as `group` on confirmed `create_quality_goal` (preferences:write). Only 1–25 complete known identities, no silent truncation or expansion. A verified membership change requires a new goal; old progress is historical and its schedule is suspended. Internal notifications can include `group-changed`.

`get_quality_goal_schedule` reads private scheduling metadata with `preferences:read` and every exact approved source. `configure_quality_goal_schedule` requires `preferences:write`, explicit durable consent, both expected versions (schedule version 0 when absent) and `daily`, `weekly` or `off`. Enabling requires the optional server runner; read again after an unconfirmed response. No Arr mutation or external notification delivery.

Personal goal notification preferences (`get_quality_goal_notification_preference`, `set_quality_goal_notification_preference`) are distinct from scheduling, off by default and owner-bound. `get_quality_goal_notifications` reads observed milestones (goal met or profile changed) only for currently authorized sources; `mark_quality_goal_notification_read` marks one notice read. Internal only, no historical backfill, SMTP or webhook delivery.

For a small Sonarr instance (`sonarr-instance`) or owned homogeneous series list (`sonarr-personal-list`), the preview returns an enriched reference with a `series` manifest (native seriesId/TVDB pairs). Explicitly confirm that exact reference, including series with no known episodes, together with the complete episode selection. Bounds: 25 series and 25 known episodes, never a partial goal.

An owned mixed list uses `{kind:'mixed-personal-list',listId,filmSource,seriesSource}` (distinct explicitly selected Radarr and Sonarr sources). Observed output includes the `series` manifest and every target with its source. Confirm that exact selection, then supply both sources to read, evaluate, schedule or change goal preferences. Missing permissions or incomplete membership block creation. Bounds: 25 list members and 25 targets, with at least one target from each source.

The new `get_notification_overview` tool (`library:read` and `preferences:read`) reads a bounded snapshot of internal notifications using `{sources:[...],days:7}`: 1–16 distinct approved sources, rolling 1/7/30/365-day lookback, per-source unread counts, and eligible private goal notices over their separate 366-day retention. The latest 20 entries carry a `source` or `goal` type; truncation is explicit. No partial result on revoked source access, system/security alerts, external delivery or mutations. Use the existing category-specific mark-read tool with the required permission.

`get_calendar` and `get_calendar_statistics` read an explicitly selected Sonarr/Radarr pair (1–31 UTC days). Statistics count the complete filtered window before pagination, with independent coverage and JSON `null` for an unavailable source. `get_unmonitored_upcoming_media` selects explicitly unmonitored declared events within an upcoming UTC day window (today may be included). Dates are declarations, not proof of broadcast or commercial availability. The historical `read_local_arr_agenda` name remains compatible.

For a single approved source, `get_upcoming_movies` takes `{source,window:{from,to,kind?},monitoring?,fileState?,page?}` (up to 366 upcoming UTC days and default monitored) and includes date coverage, separate from availability. `get_movie_release_dates` takes `{source,tmdbId}` and reports the dates for the exact registered local movie; absent fields remain unknown. `get_upcoming_episodes` accepts a single Sonarr source with `{source,window:{from,to,includeUnmonitored?},page?}` (1–31 upcoming UTC days; fresh read only). `get_recent_releases` uses an explicit Sonarr/Radarr pair with a recent historical window within the last 31 UTC days; past declared events are not proof that the media actually aired or became available.

For one exact Sonarr series use a fresh `episodeRef` returned by `read_local_arr_catalogue_page` with `includeEpisodeRefs:true`, from the same authorized source and token. `get_season_schedule({source,episodeRef,season,page?})` returns known episode positions including explicit season 0, UTC timestamps, date-only declarations and unknown dates. `get_upcoming_seasons({source,episodeRef,window,page?})` selects episode-one premieres of regular seasons over 1–31 UTC days; set `window.includeUnmonitored:true` to include unmonitored and unknown episode flags. The flag is the episode's declaration, not effective parent monitoring. `get_season_finales({source,episodeRef,season?,includeSpecials?,window?,page?})` uses only Sonarr's explicit `finaleType` metadata (season, series or midseason), not the last listed episode. `get_completed_seasons({source,episodeRef,page?})` reports only contiguous positive-numbered seasons whose episodes all declare a file and whose last episode explicitly declares a season/series finale, without contradictory earlier finales. All results are one-source declarations, not confirmation of broadcasts, commercial availability or files on disk; missing/ambiguous evidence is counted separately. No writes or external metadata lookup. See the [Sonarr episode resource](https://github.com/Sonarr/Sonarr/blob/develop/src/Sonarr.Api.V3/Episodes/EpisodeResource.cs) and [TVDB episode metadata contract](https://github.com/thetvdb/v4-api/blob/main/docs/swagger.yml).
