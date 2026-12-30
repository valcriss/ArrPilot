# ArrPilot MCP Apps — Read-only catalogue, supervision and metadata views

This package builds thirteen read-only MCP Apps, attached to the existing `get_library_summary`, `get_grouped_calendar`, `diagnose_instances`, `read_local_arr_download_queue`, `get_instance_health`, `read_local_arr_wanted_page`, `read_local_arr_quality_profiles`, `read_personal_lists`, `search_local_radarr_titles`, `search_local_sonarr_titles` `search_local_arr_release_page`, `prepare_movie_addition` and `prepare_series_addition` tools. See [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview) and the [official ext-apps SDK](https://github.com/modelcontextprotocol/ext-apps). It uses the official `@modelcontextprotocol/ext-apps` 2.2.0 App API and shared React UI primitives.

## Build and rehearse locally

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @arrpilot/mcp-apps typecheck
pnpm exec vitest run apps/mcp-apps/src/library-model.test.ts apps/mcp-apps/src/calendar-model.test.ts apps/mcp-apps/src/diagnostics-model.test.ts apps/mcp-apps/src/queue-model.test.ts apps/mcp-apps/src/health-model.test.ts apps/mcp-apps/src/wanted-model.test.ts apps/mcp-apps/src/quality-model.test.ts apps/mcp-apps/src/lists-model.test.ts apps/mcp-apps/src/lookup-model.test.ts apps/mcp-apps/src/release-model.test.ts apps/mcp-apps/src/preparation-model.test.ts apps/server/src/http/local-mcp-library-app.test.ts
pnpm exec playwright test tests/e2e/mcp-library-app.spec.mjs tests/e2e/mcp-calendar-app.spec.mjs tests/e2e/mcp-diagnostics-app.spec.mjs tests/e2e/mcp-queue-app.spec.mjs tests/e2e/mcp-health-app.spec.mjs tests/e2e/mcp-wanted-app.spec.mjs tests/e2e/mcp-quality-app.spec.mjs tests/e2e/mcp-lists-app.spec.mjs tests/e2e/mcp-lookup-app.spec.mjs tests/e2e/mcp-release-app.spec.mjs tests/e2e/mcp-preparation-app.spec.mjs
```

The build produces thirteen independently self-contained files, `dist/library-overview.html`, `dist/grouped-calendar.html`, `dist/source-diagnostics.html`, `dist/download-queue.html`, `dist/instance-health.html`, `dist/wanted-media.html`, `dist/quality-profiles.html`, `dist/personal-lists.html`, `dist/movie-lookup.html`, `dist/series-lookup.html` `dist/release-observation.html`, `dist/movie-preparation.html` and `dist/series-preparation.html`, each with a hash-based content security policy, no external scripts, fonts, media or network origins. The server verifies the asset hashes and resource size before advertising each corresponding resource (`ui://arrpilot/library-overview.html`, `ui://arrpilot/grouped-calendar.html`, `ui://arrpilot/source-diagnostics.html`, `ui://arrpilot/download-queue.html`, `ui://arrpilot/instance-health.html`, `ui://arrpilot/wanted-media.html`, `ui://arrpilot/quality-profiles.html`, `ui://arrpilot/personal-lists.html`, `ui://arrpilot/movie-lookup.html`, `ui://arrpilot/series-lookup.html`, `ui://arrpilot/release-observation.html`, `ui://arrpilot/movie-preparation.html`, `ui://arrpilot/series-preparation.html`). The runtime Docker image packages all thirteen assets; old/partial installations without a valid asset retain the corresponding structured and textual tool without a broken UI reference. Nothing opens another port or listener.

The library App receives the host's exact initial tool input and structured result. It shows only the selected source set, declared catalogue coverage, identified works and individual copies; it does not infer a physical file or disk total. The user can choose the work-type filter, refresh or change the page using **only** the existing host-proxied read tool with the same source IDs. The server revalidates the ordinary OAuth scope and current source grants on each read. A refusal, mismatched source, cancellation or uncertain response clears the previous view. No API key, account secret, host styling HTML, external image, native write or direct Arr URL enters the App.

The library Chromium desktop/mobile rehearsal embeds the bundled App in a sandboxed iframe and simulates standard MCP Apps host messages, including a real HTTP/SDK resource and tool round trip through a synthetic, revocable source grant. It covers exact pagination, partial coverage, missing host tool capability, invalid data and user cancellation, theme and language, no direct network and no horizontal overflow. The simulated host can proxy only the declared read-only tool; after revocation, a new page read returns no data and the view is cleared. It does **not** establish rendering in a real Claude or ChatGPT client, other App domains, public network access, production installation or native media actions.

The same rehearsal runs axe WCAG 2/2.1 A/AA checks **inside the sandbox**, both French dark mode and English light mode on desktop/mobile, confirms that the labelled filter was examined, and exercises keyboard pagination, focus during delayed reads, focus after successful and denied results, and Tab/Enter retry. An incoming host selection does not seize focus. Automated checks and these particular keyboard interactions are not full manual screen-reader or real-client acceptance. See the [offline C1–C8 receipt](../../docs/real-client-acceptance-receipt.md).

## Grouped calendar

The calendar App attaches only to `get_grouped_calendar` and is bound to the exact one or two selected source IDs, kinds and ordered UTC window of at most 31 days. It shows every observed copy within each group, including conflicting declared dates, source-only identities, partial/unavailable coverage, and monitoring/file declarations. Radarr date-only releases remain dates rather than fabricated timestamps. The view can filter episode/movie types, page and refresh through the same read-only tool; it does not change sources, the UTC window, monitoring/file constraints or perform actions on Arr. The existing detailed release-kind input is preserved until the user explicitly selects a different event type. Other filters remain available conversationally.

The calendar model independently validates the selected sources, paging, row window/filter, counts and group consistency. The resource uses the same restricted CSP loader and independent static metadata. Its desktop/mobile sandbox rehearsal uses an actual HTTP/SDK tool and resource with synthetic data, checks conflicting cross-year release dates, partial coverage, filtering, keyboard focus, grants revoked after a read, escaping, absence of external requests and axe inside the sandbox in English/light and French/dark. This does not qualify real hosts or other MCP Apps.

## Source diagnostics

The `diagnose_instances` App is bound to the exact two to eight distinct selected source IDs, in order, and displays a stored snapshot rather than a live Arr query. It keeps each source's findings, severity, certainty, observation timestamps, reported entry counts and suggested checks separate. Partial and unavailable evidence are never portrayed as healthy or complete, and possible findings remain possible. Refresh only through the host's read-only tool. No source selector, direct network, credential input, command or acknowledgement. The model rejects foreign or reversed sources, inconsistent coverage/severity, impossible observation times and unexpected fields. The sandbox rehearsal exercises the actual HTTP SDK and grouped diagnostic projection on synthetic stored evidence with changing grants, keyboard refresh, accessibility and no external network. It does not qualify a real client or prove a transfer outcome.

## Download queue

The `read_local_arr_download_queue` App presents one selected source, its
native filter and exact page. It shows reported queue entries, status,
progress and available volume/quality/estimate metadata without treating them
as independent transfer proof. Previous, next and refresh keep the source and
native filter unchanged. Comparison references remain conversational only:
the App requests no comparison baseline, search, acknowledgement or write.
Existing structured and text responses are unchanged. The server attaches
normalized selection metadata to the successful non-comparison App result; the
view verifies that it matches the exact selection, filters and page. A host
that strips the metadata, a malformed response or revoked grant shows no old
data. The sandboxed HTTP/SDK fixture for desktop/mobile checks pagination,
hostile text rendering, keyboard focus, revocation, OAuth scope and axe;
real Claude/ChatGPT remain to be separately qualified.

## Instance health

The `get_instance_health` App consumes a whitelisted projection of the
existing stored health result, pinned to the exact selected source and
period. It separates coverage from availability over observed eligible time,
shows unknown and maintenance separately, labels stale observations and
approximate long-window latency, and distinguishes incident recovery from
continuous outage. Explicit period buttons and refresh use only the same
host-proxied health read, not another source or live query. Unsupported trend
input and other health sub-tools remain conversational. The existing text and
structured results are unchanged. Invalid durations, ratios, source, period,
timestamps or revoked rights clear previous data. The local SDK/sandbox test
checks period selection, staleness, revocation, OAuth scope, axe and no external
network; real commercial hosts remain unqualified.

The wanted media App preserves exactly one source, missing/cutoff mode, monitored filter, optional advisory triage and native totals. Paging and explicit refresh use only the authorized read tool. It renders separately observed counts, distinguishes missing declared files from quality-cutoff unmet, and reports unknown or unavailable queue coverage without inferring an absent transfer. An absent, mismatched, revoked, planned/selection-preview, or malformed result cannot be displayed; no write, command or search preparation is available in the App.

The native quality profiles App preserves the exact selected source, provides explicit read-only detail navigation among visible profiles, and displays native quality and group order, allowed flags, declared cutoff and signed custom format score targets. Refresh and back retain the source. It never assesses a target, reuses cached observations, searches releases or edits profiles; the tool's conversation fallback remains available for modes outside the App.

The personal lists view opens only visible owned/shared lists and their exact pages with the same authorization source. No recipient identifiers are displayed and no list mutation, native presence or download calls are available.

Movie/series metadata views show the exact explicitly requested provider results, with local detail selection, canonical IDs and reported seasons/status for series. They do not call provider tools again, load external posters, execute searches or edits, or infer registration. Missing or foreign query binding clears the view.

The release observation view requires the explicit release-search grant. It retains the exact source, session, target, page size and native ranks; filters, pagination and two selected visible rank comparisons use only the cached read. No new indexer request, preparation, confirmation, grab, file comparison or mutation is initiated by the App.

Movie/series preparation Apps consult visible profile/folder/tag references and, for series, explicit known season numbers, specials and future policy. The only available host action is an explicit consultative preview on the same source and canonical identity. No add/confirmation/write/download/search is executed.
