# Acceptance and known limits

The [requirements](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/index.md), [traceability matrix](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/traceability.md) and [acceptance checklist](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/acceptance-criteria.md) remain the source of truth. This guide is not an acceptance certificate. Verify the exact current revision rather than inferring completion from a green build or an estimate.

| Journey                   | Evidence needed before stable                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Installation              | Native AMD64/ARM64 images, exact digests, anonymous pull and isolated startup, migration and restoration.                        |
| Source administration     | MFA, disjoint source grants, TLS refusal, revocation; no secret exposure.                                                        |
| Reads and writes          | Explicit target, profile and grant, no unintended search, no duplicate write on timeout; verified native results.                |
| Downloads                 | Separate receipt, transfer, import and reported file; partial evidence remains partial. No real grab qualification inferred.     |
| Diagnostics               | Source and media findings, exact queue/history context, conditions and recommendations; observed state separate from hypothesis. |
| Clients                   | Real Claude and ChatGPT OAuth plus read and confirmation flows; SDK fixture is not client acceptance.                            |
| Performance and interface | Reproducible large library benchmark, desktop/mobile, accessibility and cross-browser evidence.                                  |
| Release                   | Maintainer's explicit agreement, versioned docs and migration, scan/digests, private preproduction validation.                   |

Track open qualification work: [#28 clients](https://github.com/valcriss/ArrPilot/issues/28), [#33 release selection](https://github.com/valcriss/ArrPilot/issues/33), [#48 diagnosis](https://github.com/valcriss/ArrPilot/issues/48), [#49 incidents](https://github.com/valcriss/ArrPilot/issues/49), [#56–58 finalization](https://github.com/valcriss/ArrPilot/issues/58). Never mark criteria complete without the correct evidence and actual maintainer validation.

See the [reproducible performance and accessibility rehearsal](https://github.com/valcriss/ArrPilot/blob/main/docs/performance-and-accessibility.md) for precise fixture scope and limits. Automated a11y checks do not replace manual keyboard/screen-reader acceptance.
