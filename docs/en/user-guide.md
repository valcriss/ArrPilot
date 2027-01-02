# Use ArrPilot in a test installation

## Catalogue, monitoring and library

Read the selected source's library and available metadata, then choose the exact film, series or episode. Consult profiles, folders and availability before a write. Preparation or review is not an executed command. Source permissions, version and selected target must still match at request time.

- Browse or search without downloading.
- Review a film or series addition and its configuration before explicitly confirming the operation.
- Keep episode and season monitoring separate; a rule is not automatically a search.
- Inspect missing media, quality, calendar and library data with their source and observations.
- Treat a reported command or transfer separately from an imported file.

### Search for media and prepare an addition without writing to Arr

As an authorized administrator, user or custom role (`library:read` and `media:search`), open **Movies** or **Series**, then **Search for new media**. Choose an approved active instance. Explicitly search by title/year, TMDB (movie), TVDB (series) or IMDb. The instance may contact its metadata provider; pagination reuses the same temporary observation for 30 minutes without querying the provider again. Conflicts and exclusions are reported; an empty result is not proof of absence.

Check one exact candidate's presence or prepare its addition. A registered item is left unchanged. Choose the quality profile, folder (display label only), tags and monitoring mode; select minimum availability for Radarr or seasons, specials and future seasons for Sonarr. **Review plan** reads the configuration again and displays a consultative plan. No button in this flow authorizes an addition, changes monitoring, or starts a download. Results disappear when the instance, search or authorization changes.

## Downloads and diagnosis

The integrated `diagnose_instance`, `diagnose_download` and `get_diagnostic_report` operate on a permitted source/queue context. A partial page, inaccessible history or stale observation is not a successful transfer, and an empty native result does not prove universal absence. See the [diagnostic recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/download-observation-recipe.md).

Upcoming work on periodic capture of diagnostic reports and exact masked incident episodes is integrated only after the corresponding PRs pass and merge; check the current branch and [acceptance status](/acceptance) rather than assuming release availability.

## Personal quality goals (exact selection)

In the active source's **Declared viewing** panel, open **Personal quality goals** and read your goals. An account with permission to edit its preferences can select exact Radarr film or Sonarr episode identities in that source, choose a criterion and optional due date, and confirm. A goal does not change an Arr profile or start a search or download. Targets are source copies, not unique works.

- **Declared file**: exact file declaration reported by Arr, not a physical disk check.
- **Configured quality cutoff**: allowed quality, configured cutoff and known minimum format score; the effective floor with upgrades disabled is not the personal target.
- **Configured quality and format score**: additionally requires the configured custom-format target score.

Use **Evaluate this goal** to record a fresh explicitly confirmed observation. Met, not met, unknown and changed-profile counts are separate, over the whole selected denominator. A changed profile requires review rather than silently replacing the target. Pause, resume or delete only the local goal. If a response is uncertain, read the list before recreating a goal.

**Manage my local records** shows only your own goal headers, even after source access is revoked. You can pause or delete the record without accessing old media details.

This first tranche covers 1–25 explicit identities and a per-source Web view; MCP supports a selection of currently approved sources. Bounded native groups and personal movie lists are described below; the bounded internal notification centre is described below; real client acceptance and external delivery remain to be qualified. Current source permissions and activation remain required. No historical or physical-file proof is invented.

## Safe controls

A release search is consultative. Explicit selection requires the right source and candidate under a current approved grant; test that the command is not replayed after an ambiguous response. No direct client pause, purge or media deletion is part of this V1 scope.

Read more: [private read and command recipes](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md), [native compatibility](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

**Bounded native groups.** Choose a whole Sonarr series, a locally known Radarr collection, a small Radarr instance, or your own personal movie list in an approved Radarr source and preview the complete known membership (1–25 exact identities). Empty, unresolved, unregistered or oversized groups cannot become partial goals. A collection represents what this Radarr knows, not a complete external provider catalogue. Confirm explicitly. Membership is checked before and after each manual or scheduled evaluation; a verified change suspends evaluation without silently expanding targets. Earlier progress is historical, and a new confirmed goal is required to adopt the changed membership. For a personal movie list, choose **Prepare a goal for this list** in your personal lists or enter its list ID; shared lists belonging to another user, mixed media in single-source mode, and lists containing unresolved movies are refused. Renaming or reordering a list does not change its target membership. The changed/deleted list never deletes its historical goal. A small Sonarr instance or owned homogeneous series list can also be selected (at most 25 series and 25 known episodes). Confirm the returned native/TVDB series identity manifest, including series with no known episodes. For an owned mixed list, explicitly choose a paired Sonarr source in the Radarr panel and select **My mixed list (movies and series)**. Both sources must remain accessible and each must contain at least one known target. Membership is checked on both sources (at most 25 list members and 25 exact targets); no partial goal and no substitute source. Confirm both sources and the Sonarr identity manifest. Removing a member, even an empty series, requires a new goal. Manage the goal in the list for both selected sources.

**Consultative guidance.** The recommendation is derived from the last recorded progress (evaluate, inspect unknown or unmet targets, review profile or membership, goal met at the observation). It neither proves that a native operation would be admissible nor starts a search or write.

**Optional periodic evaluation.** Start the private server with `ARRPILOT_QUALITY_GOAL_SCHEDULER=1` and active pinned sources. Read **Goal evaluation schedule** for status and next due time. Each exact goal separately requires explicit persistent daily or weekly consent; disable at any time. No Arr search, write or download. One bounded claim globally, no catch-up burst, and pause, profile/source changes, grant revocation and restoration require a fresh opt-in. The result remains in personal goals; eligible internal notices are also visible in the bounded notification centre. To adopt a changed profile, explicitly create a new goal; re-enabling an old schedule does not replace the pinned criterion.

**Production Web overview.** The “My command receipts” panel lists your account's receipts for the current activation of an authorized instance only. Filter by operation and paginate; the summary covers the last 30 days. Adapter acceptance or a terminal Arr command observation does not prove a transfer or a file. No retry or reconciliation is offered.

The “Internal notifications” panel displays health, download or calendar events for one authorized instance, depending on exact permissions. Select a period and category; retained events matching your internal preferences are paginated (30 per page, up to 10 pages). Unread counts cover only the requested category and period. An empty inbox is not proof of no incidents. This is read-only: no marking, preference changes, system/security notifications or external delivery.

**Internal goal notifications.** Explicitly opt in via a goal’s notification preferences. The scheduler records a notice for an observed newly met goal, changed profile or changed group membership, without historical backfill. The “My goal notifications” region in the notification panel shows only your own notices under current grants and allows marking them read. No external delivery to any channel or other account.

**Notification centre.** Select 1–16 active sources and a rolling lookback. The latest 20 visible internal notices combine source observations and your own accessible goal notices. Source unread counts follow the selected lookback, while goal counts cover their independent 366-day retention. Truncation directs you to the detailed views. Mark only an explicitly selected notice read; no external delivery, system/security alerts or Arr mutation. Withdrawn access makes the view unavailable.

**Active source agenda.** Open this panel in instance configuration and select one active Sonarr and one active Radarr source. Choose a 1–31-day UTC period, event and file filters, and optionally an exact monitoring state (monitored, unmonitored or unknown). Counts describe filtered events over the complete window before pagination, not distinct works or confirmed broadcasts. An inaccessible source is explicitly unavailable, never zero. A one-time .ics export (2 MiB maximum) requires both current sources and keeps the selected filters. No subscription or Arr mutation is triggered.

### Confirm a native addition (explicitly enabled qualification)

When the operator has enabled the Web feature, and your MFA session, role and HTTPS instance have the necessary approvals, the consultative plan allows you to **Check addition authorization**, then **Prepare addition confirmation**. A recently signed-in administrator may enable or revoke that distinct local approval; custom roles require a separate native approval from an administrator. Review the exact profile, folder, tags, mode and possible effects, then explicitly choose **Confirm addition in Arr**. The proof expires after two minutes and current evidence is re-read before dispatch. An accepted receipt proves neither a download nor a physical file. If the outcome is uncertain, read the receipt and observe registration instead of repeating the command. This Sonarr slice permits only unmonitored addition, with no future seasons or search; other selections remain consultative. No batch addition or MCP write is enabled.

### Compare releases for registered media

In the **Films** or **Series** catalogue, open **Compare available releases** on media already registered with an authorized HTTPS instance. For a series, specify the exact season and episode; ArrPilot checks the native identity in that source before searching. An authorized administrator or user, or a custom role with catalogue read and `releases:search` permissions, can run this review. An observer or withdrawn source cannot perform an interactive search.

**Search releases** performs a consultative interactive Arr search without changing monitoring or requesting a download. Compatible results are shown in native order by default. Review rejected candidates and broader packs separately; a pack never becomes a single episode. Metadata, scores and rejection reasons are reported by Arr, not proof of actual file quality. Unknown values and partial observations remain visible. Select two results on the page to compare values and differences, or explicitly compare a candidate with the reported file (an upgrade could replace it in Arr). Pages and filters reuse the bounded consultative session, valid for 15 minutes; after expiry, explicitly start a new search. No grab preparation, download confirmation, automatic search or native write is available in this workflow.

### Request one specific release (explicit opt-in)

When the operator enables the specific-release Web feature, the **Download one specific release** panel appears within release review. Native per-source authorization is independent from other commands; a recently authenticated administrator can check it, prepare a grant or revocation and confirm separately. Custom roles also require personal native approval and matching permissions.

Choose an individual release under **Compatible**; packs, rejected or unverified identities are never eligible. **Revalidate the selected release** checks current identity; **Record selection (no download)** reviews duplicates. Only media without a reported file and with complete empty targeted pages are admitted. The native action remains distinct: **Request download from Arr**. Source and authority, file, compatibility and duplicates are checked again before dispatch. Expired or revoked references must be abandoned. An accepted receipt does not prove a transfer or file; consult your personal command journal after uncertain results instead of repeating. The initial qualification does not permit replacement, packs, batch execution, or MCP writes.

### Change monitoring for one movie or episode (explicit opt-in)

When the operator enables native Web monitoring and your MFA session has the required per-instance authority, open **Exact monitoring** from a registered movie or series in the catalogue. Monitoring authorization is independent from addition or download; a recently authenticated administrator must grant it explicitly. Custom roles need the matching monitoring permission and the separate native grant. **Check current monitoring** reads the authorized instance's flag. In Sonarr select one exact episode, identifying specials separately. A globally disabled series makes an episode effectively unmonitored even if its flag is enabled; season-dependent effective state is not assumed to be known.

Prepare the change, review before/after, then confirm explicitly. This workflow changes only the movie or episode flag, without activating the series, changing other settings, cancelling a transfer or triggering an immediate search. Arr may perform future searches according to its own configuration. A reported receipt or positive observation is not proof of transfer. If the result is uncertain, read the receipt or request explicit observation without resending; a changed authorization or activation blocks verification. No batch edit, season/series mode, inverse undo, automated rule or MCP write is enabled in this slice.

When group monitoring is separately enabled, **Group movie monitoring** lets you select 2–10 visible movies from one instance. Prepare activation or removal, review before/after and exclusions, and confirm. Results appear per movie; uncertain outcomes stop the remaining items. Read receipts instead of repeating the group. In a series, **Select multiple episodes** lets you choose 2–10 exact positions (specials identified) and review every flag before confirmation. Other episodes, the global series flag, seasons and future policy remain unchanged. No immediate search or file modification.

**Sonarr Web monitoring policies (initial qualification).** `ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY=1` is independent and off by default; requires `ARRPILOT_PRODUCTION_NATIVE_MONITORING=1`, an approved pinned HTTPS Sonarr source, a built-in administrator with current source rights and separate local series/season permissions. In Series, inspect an exact series, its global flag, future seasons policy (`all`/`none`) or the flag for an exact season (0 = specials), compare before/after, then confirm. No other flag, immediate search or file move is requested. Owner receipt, observation without resubmission and conditional undo with current proof inside the defined window. Observe an uncertain outcome rather than resend. No custom role admission for these two new contracts, MCP, multi-instance groups, automation or additional modes. No public deployment or real acceptance is declared.
