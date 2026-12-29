# ArrPilot MCP Apps — Library, calendar and source diagnostics views

This package builds three read-only MCP Apps, attached to the existing `get_library_summary`, `get_grouped_calendar` and `diagnose_instances` tools. See [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview) and the [official ext-apps SDK](https://github.com/modelcontextprotocol/ext-apps). It uses the official `@modelcontextprotocol/ext-apps` 2.2.0 App API and shared React UI primitives.

## Build and rehearse locally

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @arrpilot/mcp-apps typecheck
pnpm exec vitest run apps/mcp-apps/src/library-model.test.ts apps/mcp-apps/src/calendar-model.test.ts apps/mcp-apps/src/diagnostics-model.test.ts apps/server/src/http/local-mcp-library-app.test.ts
pnpm exec playwright test tests/e2e/mcp-library-app.spec.mjs tests/e2e/mcp-calendar-app.spec.mjs tests/e2e/mcp-diagnostics-app.spec.mjs
```

The build produces three independently self-contained files, `dist/library-overview.html`, `dist/grouped-calendar.html` and `dist/source-diagnostics.html`, each with a hash-based content security policy, no external scripts, fonts, media or network origins. The server verifies the asset hashes and resource size before advertising each corresponding resource (`ui://arrpilot/library-overview.html`, `ui://arrpilot/grouped-calendar.html`, `ui://arrpilot/source-diagnostics.html`). The runtime Docker image packages all three assets; old/partial installations without a valid asset retain the corresponding structured and textual tool without a broken UI reference. Nothing opens another port or listener.

The library App receives the host's exact initial tool input and structured result. It shows only the selected source set, declared catalogue coverage, identified works and individual copies; it does not infer a physical file or disk total. The user can choose the work-type filter, refresh or change the page using **only** the existing host-proxied read tool with the same source IDs. The server revalidates the ordinary OAuth scope and current source grants on each read. A refusal, mismatched source, cancellation or uncertain response clears the previous view. No API key, account secret, host styling HTML, external image, native write or direct Arr URL enters the App.

The library Chromium desktop/mobile rehearsal embeds the bundled App in a sandboxed iframe and simulates standard MCP Apps host messages, including a real HTTP/SDK resource and tool round trip through a synthetic, revocable source grant. It covers exact pagination, partial coverage, missing host tool capability, invalid data and user cancellation, theme and language, no direct network and no horizontal overflow. The simulated host can proxy only the declared read-only tool; after revocation, a new page read returns no data and the view is cleared. It does **not** establish rendering in a real Claude or ChatGPT client, other App domains, public network access, production installation or native media actions.

The same rehearsal runs axe WCAG 2/2.1 A/AA checks **inside the sandbox**, both French dark mode and English light mode on desktop/mobile, confirms that the labelled filter was examined, and exercises keyboard pagination, focus during delayed reads, focus after successful and denied results, and Tab/Enter retry. An incoming host selection does not seize focus. Automated checks and these particular keyboard interactions are not full manual screen-reader or real-client acceptance. See the [offline C1–C8 receipt](../../docs/real-client-acceptance-receipt.md).

## Grouped calendar

The calendar App attaches only to `get_grouped_calendar` and is bound to the exact one or two selected source IDs, kinds and ordered UTC window of at most 31 days. It shows every observed copy within each group, including conflicting declared dates, source-only identities, partial/unavailable coverage, and monitoring/file declarations. Radarr date-only releases remain dates rather than fabricated timestamps. The view can filter episode/movie types, page and refresh through the same read-only tool; it does not change sources, the UTC window, monitoring/file constraints or perform actions on Arr. The existing detailed release-kind input is preserved until the user explicitly selects a different event type. Other filters remain available conversationally.

The calendar model independently validates the selected sources, paging, row window/filter, counts and group consistency. The resource uses the same restricted CSP loader and independent static metadata. Its desktop/mobile sandbox rehearsal uses an actual HTTP/SDK tool and resource with synthetic data, checks conflicting cross-year release dates, partial coverage, filtering, keyboard focus, grants revoked after a read, escaping, absence of external requests and axe inside the sandbox in English/light and French/dark. This does not qualify real hosts or other MCP Apps.

## Source diagnostics

The `diagnose_instances` App is bound to the exact two selected source IDs, in order, and displays a stored snapshot rather than a live Arr query. It keeps each source's findings, severity, certainty, observation timestamps, reported entry counts and suggested checks separate. Partial and unavailable evidence are never portrayed as healthy or complete, and possible findings remain possible. Refresh only through the host's read-only tool. No source selector, direct network, credential input, command or acknowledgement. The model rejects foreign or reversed sources, inconsistent coverage/severity, impossible observation times and unexpected fields. The sandbox rehearsal exercises the actual HTTP SDK and grouped diagnostic projection on synthetic stored evidence with changing grants, keyboard refresh, accessibility and no external network. It does not qualify a real client or prove a transfer outcome.
