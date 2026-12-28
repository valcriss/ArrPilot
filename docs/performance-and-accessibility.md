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
- **Accessibility** uses pinned axe-core/Playwright WCAG 2 A/AA and 2.1 A/AA on
  the actual packaged private preview with fictitious account: login, MFA,
  authenticated dashboard FR/EN, source setup FR. Chromium desktop/mobile,
  Firefox and WebKit projects. Responsive width check on each screen; only
  rule IDs and selector locations are retained, no HTML, secrets or screenshots
  from an actual user. Automated checks cannot replace keyboard, screen-reader
  and maintainer acceptance of all workflows.

Both scripts emit aggregate JSON only; numbers are report-only, correctness
assertions fail the run. The dedicated required CI evidence job builds the
release-candidate source, records JSON artifacts for 90 days and runs all four
accessibility projects. No new publishing or deployment permissions.

## Limites / Limits

Les valeurs ci-dessus ne sont pas un benchmark k6 d'un serveur déployé. Les
profils de charge réels HTTP/MCP, cache, 25/50 utilisateurs, scheduler et
latences externes restent séparés. Les images natives AMD64/ARM64 et le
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
du streaming et de la concurrence. La lecture MCP privée borne déjà deux acteurs actifs simultanément : le profil à deux permis est plus proche de ce plafond, sans mesurer pour autant l’endpoint HTTP/OAuth réel. Le scénario à cinq permis ne suffit pas à conclure sur la latence
d'une page réelle ou le cache. Les tests navigateur ont passé les deux
projets Chromium (bureau et mobile), avec cinq écrans vérifiés par projet.
Firefox a refusé le lancement du profil sur cet hôte, WebKit manque de
bibliothèques GTK/Graphene ; le job CI multi-navigateurs doit les qualifier.
Aucun résultat non exécuté n'est crédité.
