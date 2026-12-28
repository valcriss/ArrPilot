# Cache d’observations MCP privées / Private MCP observation cache

ARC-013 / ARC-023, SEC-009, #14, #57. This is a conservative first **usable**
cache for the exact extended Radarr catalogue page, not an unrestricted cache
of private libraries or a replacement for existing current-state proofs.

## Explicit observation reuse

`read_local_arr_catalogue_page` still performs a fresh source observation by
default. Only `extendedRadarr=true` admits the optional `reuseObservation=true`:

```json
{
  "source": "arr-00000000-0000-0000-0000-000000000001",
  "extendedRadarr": true,
  "reuseObservation": true,
  "page": 1
}
```

A successful explicit reuse result carries `observation.observedAt` (UTC,
completion time of the source observation), `observation.reuse` (`fresh`,
`cached`, or `coalesced`) and `warning: "not-current-state-proof"`. This is a
previous observation, not an assurance of current file/monitoring state.
The ordinary fresh result never carries that metadata. Source errors,
revocations, timeouts and invalidated requests never turn into cached partial
success. Use a fresh read before an action; all write flows keep their
independent current-state proofs, approval and durable ledger.

## Catalogue bounds and shared invalidation

- Exact projection only: at most 20 already-redacted rows and metadata, not
  an entire 10,000-film catalogue, credential, opaque OAuth token, native API
  body or episode selection handle. Only extended Radarr is eligible for the catalogue category.
- Opaque HMAC key scoped to listener namespace, exact token/grant/client/actor,
  resource/scopes, source and normalized query (including filters and page).
  No cross-user or cross-grant sharing. Live token and explicit source consent
  with approved binding revision are required before **every** cache access
  and again before return. The cache cannot confer a permission.
- Absolute **60-second TTL** (conservative library freshness rather than a
  30-minute search catalogue), LRU **128 entries**, **2 MiB** serialized payload
  budget, **32 KiB** per entry, **16** in-flight loaders including invalidated
  generations. A hit does not extend its TTL. Pending identical exact-scope
  loads can be joined; both callers are independently authorized. All source
  loads retain the existing two-active / eight-waiter admission. JSON copies
  isolate consumer mutation. Expired entries and unavailable/error results
  are not reused. Serialized byte budget is not a host RSS guarantee.
- Process-wide conservative generation invalidation on consent activation,
  revocation, expired existing grant or lost session/binding and closing the
  provider; no observed cache hit can re-authorize a prior revision. All eight
  verified native dispatch functions invalidate **before** dispatch and
  **after every outcome**, including ambiguous failures and injected test
  transports. No reuse while any native dispatch is in flight. An invalidated
  pending load cannot repopulate the new generation or be joined by a new
  request. The final async authorization/generation fence also discards a
  result invalidated before return.
- Cache is process-local and nonpersistent. External Arr changes, actions
  by another process or asynchronous native work after command acceptance
  cannot be inferred by this cache. Timestamp and warning are mandatory;
  never use the stored observation as current state or raw write evidence.
  Web, Sonarr catalogue, multi-source, queue, release and default fresh reads are not
  silently converted to this mode. Full ARC-013 cache categories, source-wide
  shared invalidation across processes, and steady-state large-load tests
  remain open. No new native operation or deployment permission.

## Reproducible benchmark

```sh
pnpm install --frozen-lockfile
pnpm build
node apps/server/test/private-catalogue-cache-benchmark.mjs
```

Actual loopback MCP SDK and HTTP endpoint, compiled reader, five independent
fictitious actors/grants, simulated Arr catalogue of 10,000 films and fixed
10 ms upstream delay. Warm each actor's exact last-page observation, then
100 repeated hits across 5 actors and 10 default fresh reads; test distinct
query, unconsented, mutation and revocation without contacting real Arr.
Only aggregate performance and counters are emitted. The Foundation quality
job runs it and preserves the JSON evidence for 90 days; correctness/negative
controls are required, timing is report-only until calibrated.

Reference measurements, 28 December 2026 (Node 24.24.0, Linux x64, 9 logical
CPUs, 9,967 MiB host memory; not load-isolated): three runs each with 100 exact
cache hits, five initial loads and ten default fresh loads. **300/300** cache
hits completed, zero status or catalogue reads on those hits. Cached HTTP
p95 **22.31–24.98 ms**, initial explicit fresh p95 617–928 ms, default fresh
p95 550–897 ms, max upstream concurrent streams 2, whole-process peak RSS
290 MiB in all three runs. The observed cached profile meets the indicative 100 ms
p95 and nominal 300 MiB memory targets in these three samples; the fresh profile
still exceeds the indicative 500 ms latency. This does not qualify an actual
OAuth issuer, external Arr latency, full cache policy, 25/50-user rates,
production memory guarantees or the V1 acceptance criteria.

## Additional opt-in categories: profiles and calendar

The same exact authorization, invalidation and warning contract extends to two
independent MCP reads, without changing their Web or default-fresh paths:

| Tool                              | Exact eligible observation                                    |   TTL | Entry / serialized budget | Max in flight |
| --------------------------------- | ------------------------------------------------------------- | ----: | ------------------------- | ------------: |
| `read_local_arr_catalogue_page`   | extended Radarr page of up to 20 projected titles             |  60 s | 128 / 2 MiB; 32 KiB each  |            16 |
| `read_local_arr_quality_profiles` | profile list or exact profile metadata only                   | 5 min | 64 / 1 MiB; 64 KiB each   |             8 |
| `read_local_sonarr_calendar`      | one approved source, exact inclusive UTC date window and page | 5 min | 128 / 1 MiB; 32 KiB each  |             8 |

Aggregate serialized capacity is 4 MiB and 320 entries with independent LRU
and expiration; at most 32 in-flight cache loads and the existing shared two
active upstream-read permits. A category discriminator is part of each opaque
HMAC key. For quality, `target` combined with `reuseObservation` is rejected:
current assigned profile/file/monitoring assessments and quality diagnostics
always read fresh. Missing profile, unavailable detail, source failures and
invalid results are not retained. For calendar, the exact explicit UTC
window and page are part of the key; there is no relative date or multi-source
reuse. Returned `observation.observedAt` equals the original result's own
source observation timestamp and may not disagree with it.

The shared mutation/consent invalidation clears **all three** categories
before and after each verified native dispatch or relevant authorization
change. A grant already observed inactive invalidates once until it becomes
live again; repeated calls from that same inactive grant remain denied
without repeatedly evicting other actors' caches. No relaxation of source,
revision, scope, token, or original request-deadline checks. The user must
explicitly request reuse in each eligible tool; output without requested
observation evidence, or observation evidence on a default fresh reply, is
refused at the MCP contract boundary. External/other-process state is not
inferred; current-state and write decisions still require fresh evidence.

The extended version of the same benchmark uses a separate simulated Sonarr
source, 64 synthetic Radarr profile summaries including a selected detail, and
60 scheduled Sonarr episodes. Each of five actors warms its exact projection,
then 100 hits per category with all five actors. Additional different-scope,
mutation and revocation observations verify cross-category invalidation.
Reference two local runs, same Node/Linux environment: **800/800** hits, no status,
quality, calendar or catalogue request during measured cache-hit batches.

| Category         | Cached HTTP p95 | Successful hits |
| ---------------- | --------------: | --------------: |
| Radarr catalogue |  21.28–36.72 ms |             200 |
| Quality list     |  30.88–35.96 ms |             200 |
| Quality detail   |  26.68–28.10 ms |             200 |
| Sonarr calendar  |  27.25–29.62 ms |             200 |

Whole process peak RSS 348 MiB in both expanded local runs; above the 300 MiB
indicative working-memory target. Metadata warm/default-fresh calls are
sequential and have no artificial upstream delay; cached calls are five at
once. Do not interpret that as a calibrated speed comparison or a production
memory guarantee. The result establishes the actual SDK/HTTP cache path and
zero native reads on valid hits, not full ARC-013 acceptance. Health, storage,
formats/folders/tags beyond profile metadata, multi-source shared cache,
release observations and larger real-load profiles remain separate. The
quality job stores the expanded aggregate JSON; no user content or request
body is retained.
