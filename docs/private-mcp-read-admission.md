# Admission des lectures MCP privées / Private MCP read admission

ARC-023, SEC-009, ARC-015 ; #14, #57. A paginated catalogue response projects
at most 20 titles but an exact fresh Radarr observation can materialize up to
10,000 films. Consequently the catalogue now shares the existing private MCP
read admission with episode, queue, diagnostic and other guarded operations:

- **Two active operations**, at most one per actor. Existing interactive tools
  preserve immediate refusal when the permit is unavailable.
- Catalogue reads may wait in a small FIFO of **eight distinct actors**. A
  duplicate actor cannot reserve another slot. A full queue or an expired or
  cancelled request fails closed, without partial rows. Existing six-second
  MCP deadline is not extended. No retry or native write is introduced.
- Pending catalogue readers acquire a permit synchronously upon a slot's
  release, ahead of later immediate admissions. Consent, source revision,
  session and request cancellation are revalidated before the first source
  request and again by the existing reader and outer admission. A revoked or
  cancelled waiter never initiates a source request.
- The permit is released in a `finally` path for success, failure and
  cancellation. Nothing about queue position, actor identity or source is
  exposed in refused tool responses. No change to the Web route's existing
  two-active-reader/429 contract, source proof, OAuth grants or native API.

## Rehearsal / Recette · 28 December 2026

The actual loopback MCP SDK/HTTP catalogue benchmark from #710 was run on
this isolated candidate with five synthetic grants, simulated Arr (10 ms
fixed upstream delay), 5,000/10,000 films, 4 batches at 1/2/5 actors. This is a
local measurement, not a production/user-rate guarantee; the underlying
software baseline differs from #710 and the host was not load-isolated.

| Scenario       | Completed / requests | Max concurrent simulated streams |    p95 |
| -------------- | -------------------: | -------------------------------: | -----: |
| 5k / 1 actor   |                4 / 4 |                                1 | 161 ms |
| 5k / 2 actors  |                8 / 8 |                                2 | 344 ms |
| 5k / 5 actors  |              20 / 20 |                                2 | 345 ms |
| 10k / 1 actor  |                4 / 4 |                                1 | 271 ms |
| 10k / 2 actors |                8 / 8 |                                2 | 267 ms |
| 10k / 5 actors |              20 / 20 |                                2 | 891 ms |

64/64 completed, no false partial success, no upstream call with absent or
revoked consent. Peak RSS 362 MiB and p95 event loop 261 ms for the whole
process. Restricting simultaneous streams trades queue latency for a hard
concurrency bound; this does **not** meet ARC-023's indicative memory or
worst-profile latency goals. Without the FIFO, a first capacity experiment
refused 22/64 requests. The bounded waiting policy avoids those refusals in
this sample without increasing upstream stream concurrency. Cache p95 and
larger real rate profiles remain unqualified. The separate cache work must
retain exact authorization, revision, invalidation on writes and visible
freshness; do not silently reuse a previously observed page as a fresh read.
