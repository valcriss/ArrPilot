# Reference catalogue evidence (ARC-023 / TST-009)

This report is a reproducible synthetic qualification, not evidence of installed production readiness, real Arr network connectivity or real client load. No user media, tokens, source secrets or production configuration are used.

## Reproduce the workloads

Build the pinned workspace, then run:

```bash
bash tests/performance/run-reference-catalogue.sh ./reference-results
```

Local executions are labelled **unconstrained**. The official CI qualification launches a clean listener process inside a fresh cgroup v2 per profile and repetition. It verifies a two-CPU quota, 512 MiB memory maximum and zero swap before Node starts. The HTTP driver and fictional Arr dataset remain outside the listener's accounting group. The CI-only wrapper creates and removes only its private temporary qualification groups. It does not modify production settings or a shared cgroup's limits.

Three repetitions each: 5,000 movie rows fresh, warmed cache and mixed fresh (500 Sonarr series × 100 episode positions, 50,000 total); separate 10,000 movie rows fresh and warmed cache. Five distinct synthetic actors, five paced logical requests per second, ten seconds per profile. Mixed logical requests alternate exact film catalogue pages with an exact Sonarr series page and authorized episode reference; the latter includes the two client RPCs in the measured latency. No complete 50,000-episode payload is sent to a client. Each result records attempted/completed/refused/unavailable, p50/p95/p99, actual sample count, peak and ending listener RSS, CPU and event-loop delay, source reads/bytes/concurrency, and (where enforced) kernel cgroup current/peak memory and memory events. The fixture supplies a fixed 10 ms synthetic upstream delay; it is not a measurement of actual network latency.

The unconsented, revoked and other-user episode-reference negative controls must perform zero upstream reads. The same-user episode reference must work. Mixed runs must complete positive reads of both families. No retry, threshold adjustment, scope widening or change to the bounded catalogue and read admission is part of this harness.

## Interpret the results

The report compares p95 targets of 500 ms fresh and 100 ms cached and routine listener RSS of 300 MiB. At least 20 successful samples **per independent repetition and operation** are required for an assessed target. The aggregate reports min/median/max p95; a local unconstrained result cannot claim a reference target met. Fresh and warmed-cache profiles use independent processes to avoid inherited V8 high-water and cache allocations, and the kernel memory peak is separate from listener RSS. The idle 150 MiB target is separately recorded.

Initial unconstrained mixed smoke (2 Jan 2027, Node 24.24.0, pre-separate-profile refinement): 50/50 fresh movie p95 244.61 ms, 50/50 warmed p95 21.88 ms, mixed 25/25 movie p95 123.53 ms and 25/25 Sonarr series+episode p95 94.05 ms. Listener RSS peaks 306/317/371 MiB: memory is above the routine target in this local sample. Three independent reference repetitions, official enforced cgroup, installed startup, accessibility and real client/source acceptance remain separate checks.

## Independent local baseline (15 profiles, three repetitions each)

The refined bench runs fresh, cached, and mixed profiles in separate processes, eliminating cumulative memory high-water bias from the first exploratory smoke. All 15 profiles completed, including the positive same-user and negative cross-user episode-read controls. Measurements below are **local, unconstrained** (no cgroup); p95 is reported as min / median / max across three repetitions, not a reference-enforced target verdict.

| Synthetic workload   |             p95 film (ms) | p95 series + episode (ms) | Listener peak RSS (MiB) |
| -------------------- | ------------------------: | ------------------------: | ----------------------: |
| 5k fresh             |  131.46 / 156.04 / 572.60 |                         — |         303 / 307 / 308 |
| 5k cached            |     35.59 / 42.64 / 50.65 |                         — |         185 / 188 / 188 |
| 5k + 50k mixed fresh |  159.70 / 195.40 / 226.62 |   99.17 / 126.09 / 145.12 |         256 / 282 / 283 |
| 10k fresh            | 233.46 / 407.56 / 1096.70 |                         — |         341 / 367 / 375 |
| 10k cached           |     46.12 / 51.92 / 84.97 |                         — |         208 / 219 / 226 |

Idle listener RSS across the independent runs: 102–111 MiB. Fresh film profiles show variable latency and peak memory above 300 MiB, particularly at 10,000 rows. Cached and mixed profiles perform better in the independent-process design than the cumulative exploratory run. Optimize only against comparable workload samples; preserve the current limits and exact authorization.

## Controlled local allocation experiment (not retained)

A candidate removed the extra cloned row array and per-item flatMap allocation in the common page projection. The existing projection and source-reader tests plus frozen-input combined facet regression passed 84/84, and the complete 15-sample benchmark was repeated against its rebuilt server. Results were mixed: at 10k fresh movie p95 median 407.56 → 240.75 ms and worst repetition 1096.70 → 346.67 ms, but RSS median stayed 367 MiB and worst peak 375 → 386 MiB. At 5k fresh the median p95 worsened from 156.04 → 337.38 ms and RSS peak 308 → 319 MiB. Because the memory target was not improved consistently, the production code change was reverted. No product optimization is included in this evidence lot. The next measurement should constrain the listener before choosing an optimization and use profiles to locate actual retained allocations rather than relaxing read bounds or access checks.

## Installed production startup (separate from readiness/recipe)

The reference wrapper also runs three independent installed-production binary samples. It migrates a fresh synthetic SQLite fixture, initializes installation preferences, administrator and MFA outside the timer, verifies the database, copies it into an isolated lease directory, then starts the compiled production binary (no Arr source or MCP configured). It times only process start to loopback live health 200; it verifies the process owns its startup lease, the migration ledger remains byte-equivalent in values, the lease is released after graceful shutdown, and forged direct proxy/login and direct MCP requests remain refused. The deliberately unassessed readiness endpoint must stay 503.

Local uncapped three single-process samples (Node 24.24.0): live in **2.00 / 2.20 / 2.30 seconds** (min/median/max), sampled RSS 252–253 MiB. No migration occurred during the timer. The 15-second target is an observation until verified under the 2 CPU / 512 MiB reference envelope, not a live installed deployment or readiness acceptance. The reference summary separates installed startup evidence from catalogue latency and memory.
