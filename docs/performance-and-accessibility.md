# Recette performance et accessibilité / Performance and accessibility rehearsal

**ARC-023, TST-001, TST-009, UI-012 ; #57.** Ces mesures sont une recette
reproductible, pas une preuve de performance de production. Les objectifs de
dimensionnement restent indicatifs avant étalonnage (RAM, startup, requête
locale p95 et cache p95). Aucun service Arr personnel, réseau extérieur,
indexeur ou téléchargement n'est utilisé.

## Rejouer / Reproduce

Depuis un dépôt cloné à une révision exacte, avec les versions Node/pnpm
épinglées :

```sh
pnpm install --frozen-lockfile
pnpm build
node tests/performance/library-benchmark.mjs --users=1
node tests/performance/library-benchmark.mjs --users=2
node tests/performance/library-benchmark.mjs --users=5
node tests/performance/startup-benchmark.mjs
node apps/server/test/private-catalogue-http-benchmark.mjs
# Optional extended pressure run, not part of the per-PR baseline:
pnpm --filter @arrpilot/server test:catalogue-pressure
pnpm exec playwright install --with-deps chromium firefox webkit
pnpm test:accessibility --workers=2
```

- **Library benchmark** calls compiled verified readers using a fixed synthetic
  transport: 10,000 films, 100 series / 50,000 episodes (10,000 file states
  unknown), only exact allowed GET paths, first and last 20-title pages,
  five independent simulated permits. The script measures fresh-read and
  page-projection latency separately, episode reads, total bytes/GET counts,
  process RSS and CPU. Revocation and one unavailable source are verified
  separately from timing. No HTTP/OAuth/Web UI, real Arr latency, cache or
  five real users are claimed by this service-level scenario.
- **Startup benchmark** creates a fresh migrated disposable database and
  fictitious administrator before starting the timer. Three independent private
  preview processes on loopback; 30 liveness GETs and explicit readiness
  status. RSS after probes is reported if Linux `/proc` is available. Startup
  includes the private CLI process load, excludes migrations and fixture
  initialization, and does not imply active-source, MCP, or production readiness.
- **Private MCP HTTP benchmark** uses the actual loopback listener, SDK client,
  compiled MCP endpoint, consent checks and verified private catalogue readers.
  Five distinct synthetic actors with independent bearer grants and a synthetic
  verifier/store; fixed simulated Arr delay of 10 ms and fresh 5,000/10,000 film
  catalogues. Four bounded batches with 1/2/5 concurrent actors, first/last 20-row
  pages, exactly bounded status + catalogue reads, distinct successful/refused/
  unavailable distributions, bytes, CPU, RSS and event loop. Missing/revoked
  consent must cause no source request. No real OAuth issuer, external API,
  production cache hit or 25/50-user rate test is claimed.
- **Accessibility** uses pinned axe-core/Playwright WCAG 2 A/AA and 2.1 A/AA on
  the actual packaged private preview with fictitious account: login, MFA,
  authenticated dashboard FR/EN, source setup FR. The IDN account fixture tests
  real Tab/Enter login, MFA focus and server-side email canonicalization. Chromium desktop/mobile,
  Firefox and WebKit projects. Responsive width check on each screen; only
  rule IDs and selector locations are retained, no HTML, secrets or screenshots
  from an actual user. Automated checks cannot replace keyboard, screen-reader
  and maintainer acceptance of all workflows.

The benchmark scripts emit aggregate JSON only; numbers are report-only, correctness
assertions fail the run. The dedicated required CI evidence job builds the
release-candidate source, records JSON artifacts for 90 days and runs all four
accessibility projects. No new publishing or deployment permissions.

## Limites / Limits

Les valeurs ci-dessus ne sont pas un benchmark k6 d'un serveur déployé. Le
parcours MCP HTTP réel sur loopback est mesuré avec transport simulé ; les
profils de débit 5/10/25/50 utilisateurs sont exercés séparément par le
banc de pression ci-dessous. Scheduler et latences externes restent séparés. Les images natives AMD64/ARM64 et le
catalogue de grande taille sont vérifiés dans la matrice existante ; voir
[la recette de médiathèque](media-library-load-rehearsal.md).
Le lancement Firefox/WebKit dépend de bibliothèques et profils système ; un
échec de lancement local ne vaut pas un test applicatif réussi. La CI installe
les dépendances système sur son runner et ne masque pas un échec.

## Mesure de référence locale / Local reference run (28 Dec 2026)

Node 24.24.0, Linux x64, 9 logical CPUs available, 9,967 MiB reported host memory.
The benchmark does not normalize for other work running on the host.

| Mesure / measurement             |              1 permit |    2 parallel permits |     5 parallel permits |
| -------------------------------- | --------------------: | --------------------: | ---------------------: |
| Fresh 10,000-film catalogue, p95 | 237.44 ms (2 samples) | 338.35 ms (4 samples) | 905.57 ms (10 samples) |
| 20-row page projection, p95      |              19.23 ms |              15.98 ms |               23.63 ms |
| Episode read, p95 / 100 reads    |               5.82 ms |              21.87 ms |               53.91 ms |
| Peak process RSS (high-water)    |               154 MiB |               166 MiB |                340 MiB |

Three cold starts of an already migrated private preview: p95 **2,340.98 ms**,
30 loopback liveness calls p95 **35.56 ms**, process RSS after probes
175.8–192.79 MiB. All readiness statuses remained 503, as expected
for an isolated configuration without active sources. These are aggregate
local measurements, not thresholds met in a deployed product.

Le scénario à cinq permis dépasse les objectifs indicatifs 500 ms et 300 MiB
pour la lecture fraîche complète ; ce signal justifie une investigation ciblée
du streaming et de la concurrence. Le scénario lecteur seul à cinq permis ne suffit pas à conclure sur la latence
d'une page réelle ou le cache. Certains outils MCP utilisent une limite de deux
acteurs mais le parcours catalogue paginé mesuré accepte cinq simultanés ;
les mesures HTTP suivantes documentent cette réalité. Les tests navigateur ont passé les deux
projets Chromium (bureau et mobile), avec cinq écrans vérifiés par projet.
Firefox a refusé le lancement du profil sur cet hôte, WebKit manque de
bibliothèques GTK/Graphene. La CI a validé Chromium et Firefox (3/4), mais
WebKit a bloqué le formulaire avant tout POST : la validation HTML de
l'adresse IDN de test divergeait de la normalisation prévue côté serveur.
La correction utilise un champ texte requis, `inputmode=email`, `maxlength=1024`
(comme le bootstrap), sans modifier les contrôles d'origine, CSP, mot de passe,
MFA ni normalisation serveur. Les deux Chromium et les tests de mot de passe /
inscription TOTP passent localement sur la correction ; la requalification
WebKit/Firefox de cet arbre reste obligatoire. Aucun résultat non exécuté n'est crédité.

### MCP HTTP loopback (synthetic transport)

| Catalogue    | 1 acteur p95 | 2 acteurs p95 | 5 acteurs p95 |
| ------------ | -----------: | ------------: | ------------: |
| 5 000 films  |   137–178 ms |    321–460 ms |    316–595 ms |
| 10 000 films |   140–169 ms |    198–232 ms |    480–596 ms |

Two runs (four batches per scenario and run), 128/128 completed
(4/8/20 per catalogue and run); each successful page caused one status GET and
one catalogue GET, with no additional upstream source request. No refusals or
unavailable results; unauthorized and revoked calls both refused without
upstream access. Peak RSS 377–381 MiB (whole process), p95 event loop 415–475 ms,
6.36–6.59 s total per run. Five-actor fresh requests sometimes exceed the
indicative 500 ms target and both runs exceed the 300 MiB working-memory target
on this host. Results are small-sample measurements, not calibrated service
guarantees. Investigate catalogue-specific concurrency,
event-loop pressure and stream buffering before claiming target compliance.

### Banc de pression séparé / Separate pressure profiles

The optional TST-009 pressure benchmark runs the actual compiled MCP loopback
listener in a separate child process, excluding the paced load driver's memory
and CPU. The listener still contains the deterministic simulated Arr response
buffer and a synthetic verifier/consent store. Unlike the SDK baseline above,
the driver uses stateless MCP JSON-RPC over real HTTP. It offers 5 actors at
5 requests/s, 10 at 20/s, 25 at 50/s, and 50 at 100/s, for five seconds per
profile, with fresh 5,000/10,000-film catalogues and a separate warmed exact
observation-cache run on 10,000 films. Each actor has at most one outstanding
request. Busy slots, actual attempted/completed rates, authorization refusals,
unavailable results and transport errors are reported separately, with no
automatic retries. The stress profile respects the actual 32-grant capacity
and two concurrent upstream reads; it must not pretend every virtual actor was
approved. The separate listener RSS before/peak/after, CPU and p95 event loop
are emitted per profile. Its measured memory may retain heap from previous
profiles, and is not the RSS of a deployed production application.

A Linux operator can optionally constrain the processes to two available CPU
IDs, for example `taskset -c 0,1 node apps/server/test/private-catalogue-pressure-benchmark.mjs`,
after inspecting the allowed CPU affinity. Use `--baseline=5000` or
`--baseline=10000` to run just the fresh 5-actor/5-request-per-second scenario
in a new listener process, without the prior high-water memory of stress.
A run with fewer users or busy
request slots is not a pass against the indicative throughput target. Revoked
and unconsented actors must receive no structured result and cause zero upstream
reads; cache hits must not trigger status or catalogue reads. The benchmark is
report-only and not an additional per-PR CI lane or a production load test.

Reference run, 28 December 2026: Node 24.24.0, Linux x64, affinity restricted
to two logical CPUs, simulated 10 ms source delay, same listener reused
across the full pressure sequence. Fresh 5,000/5 and 10,000/5 completed
25/25 in the five-second scenarios (p95 226.64 ms and 159.46 ms,
peak 265 and 382 MiB respectively). The 10,000-film **isolated** fresh
baseline completed 25/25, p95 169.77 ms, listener idle 103 MiB, peak
313 MiB; unlike the full sequence it did not retain the prior stress heap.
Thus the indicative 300 MiB target is not yet demonstrated at 10,000 films.

| 10,000 films / mode | Offered actors / req/s | Granted actors | Completed / scheduled | p95 completed | Busy slots | Refusals | Upstream GETs (catalogue) |
| ------------------- | ---------------------: | -------------: | --------------------: | ------------: | ---------: | -------: | ------------------------: |
| Fresh               |                  10/20 |             10 |                61/100 |     937.55 ms |         39 |        0 |                        61 |
| Fresh               |                  25/50 |             25 |                86/250 |    2065.52 ms |        164 |        0 |                        86 |
| Fresh               |                 50/100 |             32 |                88/500 |    2503.78 ms |        363 |       49 |                        88 |
| Warm observation    |                    5/5 |              5 |                 25/25 |      22.30 ms |          0 |        0 |                         0 |
| Warm observation    |                  10/20 |             10 |               100/100 |       7.75 ms |          0 |        0 |                         0 |
| Warm observation    |                  25/50 |             25 |               250/250 |       7.80 ms |          0 |        0 |                         0 |
| Warm observation    |                 50/100 |             32 |               320/500 |       5.83 ms |          0 |      180 |                         0 |

All unconsented/revoked controls refused without upstream access; max two
fresh upstream exchanges; warm cache made zero upstream GETs in all four
profiles. Fresh 10,000/50 peak listener RSS was 394 MiB; the warm run retained
380–381 MiB after the preceding pressure sequence. The throughput/working
memory targets remain report-only and open; the warm results are scoped,
explicitly non-current observations, not proof of fresh-query performance.

Exploratory V8 setting (not a deployment default): the same isolated
10,000-film / 5-actor fresh scenario with
`node --max-old-space-size=192 ... --baseline=10000` and two-CPU affinity
completed 25/25, p95 418 ms, peak listener RSS 242 MiB, end heap used/total
87/178 MiB and reported V8 total heap limit 384 MiB. This was an exploratory
run while other local work was active, not a controlled comparison or proof
of the full application under a Docker cgroup. The memory/latency trade-off
needs representative workload and packaged runtime verification before
changing defaults.

A second full two-CPU run confirmed the same behavior: warm 25/50 completed
250/250 (p95 36.88 ms), warm 50/100 completed 320/500 with 180 consent
refusals (p95 9.76 ms), zero upstream reads for both. Fresh 10,000/25
completed 75/250 (p95 2245.13 ms), fresh 10,000/50 completed 87/500
(p95 2337.93 ms), peak listener RSS 398–399 MiB. This repeat is indicative
of saturation, not a calibrated absolute throughput ceiling.

A full repeat using experimental `--max-old-space-size=192` (two CPUs,
total V8 heap limit 384 MiB) also completed the correctness checks:
maximum listener RSS across all 12 profiles **290 MiB** (including its
synthetic response buffer and accumulated high-water), idle 106 MiB.
Fresh 5,000/5 and 10,000/5 were 25/25, p95 111.53 and 101.80 ms,
peak 237 and 284 MiB. Fresh 10,000/25 and 50 remained saturated:
68/250 (p95 2799.96 ms) and 79/500 (p95 2816.57 ms); lower memory
did not make the high-rate fresh profiles meet demand. Warm 25/50
completed 250/250 p95 7.38 ms and warm 50/100 completed 320/500,
p95 6.36 ms, 180 consent refusals; zero upstream GETs in both.
No production Node flag or Compose setting has been changed. Before
adopting a heap limit, exercise the full packaged app under the actual
512 MiB cgroup, scheduler, OAuth/SQLite, exports and recovery; verify
both memory and throughput and consider separate lightweight/standard
deployment profiles if the evidence supports them.

### Additional packaged and heap observations

The optional `pnpm --filter @arrpilot/server test:heap-qualification` runs
fixed, disposable compiled test entrypoints in five separate Node processes:
real Web 2FA/OAuth SDK consent over pinned TLS, SQLite monitoring scheduler and
recovery, 10,000-film / 50,000-episode SDK/export load, and TLS trust/bounds.
It defaults to exploratory old-space 192 MiB, with `--heap-limit=default`
available for comparison. On Linux it samples RSS and process VmHWM; the
measurement includes same-process synthetic fixtures and clients and excludes
subprocesses, so it is not the memory footprint of a deployed application.
Only aggregate test counts, timings, observed memory and failures are emitted.
The existing startup benchmark also accepts `--heap-limit=192` for its
migrated local preview child, without changing production or CI defaults.

The private-kit Docker operator smoke additionally records optional
`arrpilot-private-kit-resource-snapshot-v1` aggregate JSON at setup, MCP and
Web read stages. It checks the exact disposable project, image, nonprivileged
read-only runtime and local host-network fixture before reading only numeric
cgroup/process counters. Container cgroup peak includes in-container clients;
a separately observed Node process RSS/VmHWM is distinguished. The reader
rejects host-wide cgroup namespaces and leaves unavailable/unsupported
counters unknown. It never changes limits, views a user container, or logs
environment, arguments, identifiers or paths. Packaged measurements must be
reviewed alongside actual configured limits; a rehearsal without a 512 MiB
cgroup does not validate the proposed production resource envelope.

A controlled parser micro-benchmark on one available CPU alternated the
existing typed-array iterator and indexed byte access on 2,651,679 bytes /
10,000 synthetic objects, 30 measured samples per variant after six warm-up
pairs. The projected row count and terminal identity matched: median
47.89 → 33.82 ms; p95 104.18 → 56.96 ms. Only traversal of each typed-array
view changed; exact UTF-8/JSON, row/depth/total-byte bounds, duplicate IDs and
abort handling are unchanged. This isolates parser cost, not complete
catalogue or production performance.

The parser result was repeated with a richer 4,769,467-byte payload
containing escaped Unicode titles and nested media streams: 30 alternating
samples per variant, median 154.30 → 101.39 ms and p95 305.82 → 119.15 ms,
same 10,000 rows and terminal title. A full two-CPU pressure repeat of the
indexed parser with the exploratory 192 MiB old-space setting retained the
same correctness and negative controls and reported peak listener RSS
263 MiB; 10,000-film fresh 25/50 completed 83/250 (p95 2234.04 ms),
fresh 50/100 completed 86/500 (p95 2750.23 ms), and warmed 25/50 completed
250/250 p95 17.16 ms, warmed 50/100 completed 320/500 p95 21.45 ms with
180 consent refusals; zero upstream GETs in both cached profiles. The
repeat used a different two-core affinity while other local tests were
active; it is not a controlled end-to-end before/after comparison. Fresh
stress remains saturated despite the local parser improvement.

Three cold starts of an already migrated private preview with exploratory
old-space 192 MiB and two available CPUs completed (p95 1715.19 ms,
30 liveness calls p95 75.47 ms; observed process HWM 181.94–185.39 MiB);
readiness remained 503 without configured sources. An initial integrated
heap qualification completed 13 targeted tests, including Web/OAuth (2),
SQLite scheduler/recovery (6), SDK scale/export (1), and pinned TLS (4).
The combined Web/OAuth test process, including its in-process fixture
servers and clients, reached observed RSS/HWM 497.53 MiB despite the
heap setting. These are exploratory observations, not evidence that a
packaged 512 MiB runtime or idle-memory target is achieved.

With the indexed parser and default (unconstrained local) V8 heap on the
same two logical CPU affinity used for the indexed 192 MiB experiment,
the full correctness run also passed. Fresh 10,000/5 completed 25/25
(p95 99.94 ms), 10,000/25 completed 92/250 (p95 1710.78 ms) and
10,000/50 completed 96/500 (p95 2162.72 ms); peak listener RSS 423 MiB.
Warmed 25/50 completed 250/250 p95 36.20 ms and 50/100 completed
320/500 p95 18.09 ms, zero upstream reads. The experiments were on a
shared host with other activity and are not an isolated comparison of
heap flags. They motivate packaged resource evidence, not a change to
the default setting.

The separate-process heap rehearsal at 192 MiB old-space also passed
all 13 selected compiled tests on two CPUs: Web/2FA/OAuth SDK 1/1,
SQLite Web consent over HTTPS 1/1, scheduler/recovery 6/6,
library scale/export 1/1, pinned TLS boundaries 4/4. The observed
test-process VmHWM values were respectively 419.07, 403.76, 396.38,
335.11 and 438.24 MiB. The processes include synthetic service and
client fixtures and some tests start separate helpers. The results
confirm functional correctness under an exploratory GC setting, not
that the production application is constrained to 300 MiB or that its
container remains within 512 MiB.

The five-process default-heap repetition passed the same 13 tests
on two CPUs. Observed test-process high-water marks (MiB) were
816.02 / 762.43 / 615.59 / 492.16 / 830.89; elapsed times for the
five scenarios were about 71 / 43 / 28 / 7 / 151 s, compared with
88 / 58 / 34 / 9 / 224 s in the separate 192 MiB old-space run.
These two experiments were on different CPU affinities of a shared host:
they suggest a material latency/memory trade-off and support collecting
the actual isolated Docker main-process and cgroup counters before any
default heap tuning. They do not demonstrate a production memory limit.

After the indexed traversal change, the complete compiled CI-mode
TLS suite passed 17/17 (230.79 s on a two-CPU affinity), including
the real library-scale SDK, scheduler/recovery and pinned TLS controls.
The full Vitest suite passed 1,875/1,875 tests (339 files), with the
additional nonzero byte-offset regression. No disabled gate or
production heap configuration was introduced.

## Native packaged resource observations (isolated CI, 28 December 2026)

The exact merged [PR #727](https://github.com/valcriss/ArrPilot/pull/727)
recorded cgroup v2 counters from the disposable private-kit container on
both architectures. The [AMD64 job](https://github.com/valcriss/ArrPilot/actions/runs/52402178895/job/162093142740)
and [ARM64 job](https://github.com/valcriss/ArrPilot/actions/runs/52402178895/job/162093142985)
passed, including all six report-only snapshots. The values below are
rounded MiB, and are not measurements of a restricted production container.

| Stage | AMD64 current | AMD64 peak | ARM64 current | ARM64 peak |
| ----- | ------------: | ---------: | ------------: | ---------: |
| Setup |           263 |        359 |           263 |        357 |
| MCP   |           635 |        743 |           623 |        730 |
| Web   |           558 |        717 |           523 |        681 |

All six samples reported zero cgroup OOM kills. No finite Docker memory
limit or CPU quota was reported. The cgroup peak includes in-container
test clients, caches and other fixture activity; Node RSS/HWM was unknown
in all six samples. In particular, MCP/Web peaks above 512 MiB mean the
512 MiB target remains unqualified, not that the Node process alone
reached those peaks.

The original process observation recognized `comm=node`; a local Node
24 process was observed with `comm=MainThread`, so that condition can
miss a genuine Node executable. The revised test-only observer verifies
private PID mode from the same exact container identity, then identifies
one direct PID-1 child with the expected runtime UID and executable
basename, regardless of thread name. It excludes other processes and
refuses ambiguous or inaccessible executable evidence; it never emits
PIDs, executable paths, command lines or environment data. Mocked shell
and identity tests cover the alternative thread name, multiple child
processes, inaccessible identity and host/shared PID namespaces. Native
Docker proof of individual Node HWM remains required. No runtime heap,
CPU or memory configuration is changed.

### Separate Node measurement in native CI (29 December 2026)

The amended observer in [#728](https://github.com/valcriss/ArrPilot/pull/728)
received both the individual Node and cgroup counters in all six stages
of the isolated [AMD64](https://github.com/valcriss/ArrPilot/actions/runs/52405589282/job/162104615383)
and [ARM64](https://github.com/valcriss/ArrPilot/actions/runs/52405589282/job/162104615807)
Docker jobs. Rounded peaks (MiB):

| Stage | AMD64 Node HWM | AMD64 cgroup peak | ARM64 Node HWM | ARM64 cgroup peak |
| ----- | -------------: | ----------------: | -------------: | ----------------: |
| Setup |            362 |               405 |            324 |               364 |
| MCP   |            693 |               747 |            682 |               730 |
| Web   |            647 |               692 |            609 |               648 |

No finite memory or CPU quota was reported; all cgroup OOM kill counters
were zero. Node alone exceeded 512 MiB at MCP and Web stages in both
unconstrained trials. These are isolated functional fixture workloads,
not load tests against a constrained production installation. The
observations justify controlled resource qualification, not an immediate
production heap setting or an assertion that the 512 MiB limit is met.

### CI critical-path experiment (no change to test semantics)

The complete existing OAuth fixture suite took about 749 seconds in the
successful #726 Foundation job. Two local attempts to split the scenarios
into concurrent processes on one machine were not reliable (25/26 and
22/26 passed, respectively), despite isolated callback ports and strict
scenario accounting. A targeted repeat of the first failure passed; no
production deadline, admission rule or assertion was relaxed, and this
intra-runner sharding experiment was not adopted.

The proposed alternative moves the **unchanged full serial OAuth suite**
to an independent runner. The existing pre/post startup commands remain
in Foundation; the local `test:startup` command still runs all three in
order. The explicit `ci-gate` requires success from both jobs and retains
all previous required jobs. Both use a frozen installation and full build.
Any speed benefit must be measured from the exact resulting CI run; it
is not established by the local experiment.
