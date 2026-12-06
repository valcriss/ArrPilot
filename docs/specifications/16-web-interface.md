# 16 — Interface web, expérience utilisateur et design system

<a id="ui-001"></a>

**UI-001 — Identité.** Interface d'administration professionnelle et médiathèque, inspiration Linear (densité/navigation), Plex (affiches), Grafana (supervision), Radarr (organisation). Éviter style IA générique : pas d'empilement systématique de cartes, coins excessifs, gradients, titres démesurés, espaces vides. Palette bleu ardoise, thèmes clair/sombre/auto, accent bleu, couleurs fonctionnelles et contraste. Proposition de tokens : sombre fond `#111827`, surface `#1e293b`, bord `#334155`, texte `#f8fafc`, secondaire `#94a3b8` ; clair `#f1f5f9`, `#ffffff`, `#dce2e8`, `#172033`, `#64748b` ; accent `#2563eb`, succès `#16a34a`, avertissement `#d97706`, erreur `#dc2626`, à adapter pour WCAG. Inter ou système, Lucide, radius 4–8 px, ombres discrètes, animations fonctionnelles. Logo boussole/navigation, SVG/favicon/carré/monochrome et MCP. Palette/logo définitifs après prototype validé.

<a id="ui-002"></a>

**UI-002 — Navigation.** Sidebar desktop rétractable, barre supérieure recherche/notifications/compte, fil d'Ariane, titre/filtres/actions, contenu et panneau latéral contextuel. Sections : général (dashboard, calendrier, activité, notifications) ; médiathèque (films, séries, listes, manquants, qualité, objectifs) ; supervision (santé, diagnostics, incidents, automatisations) ; administration (instances, utilisateurs, MCP, sauvegardes, audit, paramètres, centre sécurité). Menu selon permissions mais backend protège routes même masquées. Recherche globale `Ctrl/Cmd+K` : médias locaux, historique, pages, incidents, instances et listes, navigation clavier et action distincte vers catalogue.

<a id="ui-003"></a>

**UI-003 — Dashboard et médiathèque.** Widgets affichables/masquables/réordonnables : statistiques, téléchargements, sorties, manquants, qualité, santé, incidents, objectifs, activité, stockage, séries en cours, stats MCP ; préférences persistantes et reset, alternative clavier au drag-and-drop. Vue affiches/liste/tableau mémorisée. Tableaux compacts, tri/filtres, pagination serveur, colonnes configurables/redimensionnables, en-tête fixe, multisélection, actions contextuelles, export, densité et clavier ; virtualisation si nécessaire. Fiches rapides en panneau, pages détaillées séries/diagnostics/configuration, modales pour actions importantes web ; préserver filtres, scroll et sélection lors de retour.

<a id="ui-004"></a>

**UI-004 — Administration.** Liste instances, état et défaut, assistant configuration et onglets connexion/défauts/profils/formats/permissions/santé/historique ; secrets masqués. Assistant premier démarrage : bienvenue, premier admin, première instance, défauts, MCP et finalisation ; étapes restantes sous authentification après bootstrap, SMTP/backup/autres instances facultatifs. Gestion comptes, invitations, rôles, matrice permissions, sessions, MFA, grants et révocation, historique. Page « Mes assistants connectés » avec client, date autorisation/dernière utilisation, scopes, révocation indépendante et guide de connexion. Centre sécurité et audit réservés selon droits.

<a id="ui-005"></a>

**UI-005 — Automatisations et notifications.** Centre unique des règles (surveillance temporaire/conditionnelle, recherches manquants/qualité, digests, objectifs et maintenance), statut, échéance, historique, modifier/suspendre/supprimer selon droits ; vue globale administrateur. Centre notifications avec compteur non lues, filtres catégorie/gravité/instance/période, marquer lu individuellement/tout, états vides. Liens vers l'objet autorisé, contrôle des droits même après création de notification.

<a id="ui-006"></a>

**UI-006 — Paramètres.** Personnels : thème/densité/sidebar/langue/fuseau/format dates, vues/filtres, instances/profils/dossiers/surveillance préférés, genres, notifications, iCal, sécurité/MFA/passkeys, connexions MCP et sessions. Synchronisés SQLite ; petits états de présentation locaux facultatifs. Installation : nom/URL/langue, sécurité, OAuth/MCP, SMTP, webhooks, quotas/scheduler, seuils, backups/rétention, logs/audit, apparence, version/licences. Aide contextuelle et défauts ; séparer paramètres d'environnement nécessitant redémarrage.

<a id="ui-007"></a>

**UI-007 — Responsive et PWA.** <640 px : une colonne et navigation mobile ; 640–1023 tablette ; 1024–1439 desktop ; >=1440 espace élargi. Toutes les fonctions admin restent accessibles ; listes compactes si tableau trop large. PWA installable desktop/Android/iPhone selon navigateur, manifest/icône/standalone, cache uniquement ressources statiques, écran hors connexion explicite. Pas de données authentifiées ou secrets en cache persistant, pas de consultation hors ligne complète, push natif ultérieur, pas d'app stores V1.

<a id="ui-008"></a>

**UI-008 — États et formulaires.** Chargement/squelette, vide, aucun résultat, erreur, instance indisponible, résultats partiels et fraîcheur, sans bloquer toute la page. Labels visibles, champs requis, validation client et serveur, erreurs proches des champs, valeurs par défaut, bouton inactif pendant exécution, avertissement modifications non enregistrées, feedback discret. Confirmations uniquement dans le web pour actions web sensibles ; jamais imposer une approbation web aux demandes MCP. Navigation accessible et contrôles de droits côté serveur.

<a id="ui-009"></a>

**UI-009 — Accessibilité et internationalisation.** Objectif WCAG 2.2 AA : contraste, navigation clavier, focus, lecteurs d'écran, labels, pas de couleur seule pour état, zoom 200 %, `prefers-reduced-motion`, alternatives graphiques, drag-and-drop au clavier, cibles tactiles. Contrôles axe-core et vérifications manuelles, sans prétendre qu'un test automatique suffit. Français/anglais UI, messages, diagnostics, emails, notifications, MCP Apps, setup et documentation utilisateur ; i18next/React, textes interface dans catalogues, formats selon locale ; données métier/noms propres non traduits arbitrairement.

<a id="ui-010"></a>

**UI-010 — Stack et composants.** React, TypeScript, Vite, React Router, TanStack Query/Table, Tailwind CSS, Radix UI (base accessible non stylisée), Lucide React, Apache ECharts, React Hook Form, Zod, i18next, Storybook, Vitest/Playwright. Choisir versions compatibles au démarrage. `packages/ui/tokens`, components/buttons/inputs/tables/dialogs/navigation/charts/notifications, media/movie-card/series-card/season-selector/release-table, layouts et stories. Partager avec MCP Apps une variante compacte. Storybook couvre états, variantes, erreurs, disabled, thèmes et responsive. `DESIGN.md` référencé dans `AGENTS.md` impose tokens, espacements, typographie, composants existants, pas de dégradés/emoji de navigation/arrondis excessifs, accessibilité et tests visuels. Aucun changement arbitraire d'identité visuelle par un agent.

<a id="ui-011"></a>

**UI-011 — Prototype obligatoire.** Phase 1 avec données fictives et adaptateur simulé : dashboard, films, séries, queue, admin instances, connexion MCP, supervision, mobile et MCP App recherche. Validation personnelle du mainteneur avant généralisation des écrans ; prototype réutilisable en production. Captures réelles et références visuelles approuvées, pas de maquettes présentées comme implémentation.
<a id="ui-012"></a>

**UI-012 — Performance et confidentialité.** Objectifs mesurés : LCP <2,5 s, INP <200 ms, CLS <0,1, JS initial compressé ~300 Ko max, routes et graphiques lazy, affiches progressives, pagination/virtualisation, SSE mutualisé pour téléchargements. Séparer latence externe et front. Pas de publicité, Google Analytics, polices distantes, CDN obligatoire ou télémétrie externe obligatoire ; rapports d'erreur externes facultatifs désactivés, ressources locales. Affiches via sources autorisées/proxy contrôlé, cache borné ; ne jamais transmettre les secrets Arr au navigateur.

<a id="ui-013"></a>

**UI-013 — Tests.** Tests React, Storybook, Playwright, snapshots visuels reproductibles, accessibilité, thèmes, responsive, langues, droits, performance et MCP Apps simulées. Chromium, Firefox, WebKit ; données fictives, polices/environnement stables, changement de référence justifié. Les tests de parcours doivent couvrir les erreurs et états partiels, pas seulement captures idéales.

## Validation de chapitre

- **AC-16-01** — Prototype validé, navigation cohérente desktop/tablette/mobile, modes bibliothèque et préférences conservées.
- **AC-16-02** — Grande bibliothèque (10 000 films) fluide avec pagination ; résultat partiel et erreurs explicites.
- **AC-16-03** — Tester premier admin, permissions, révocation OAuth, formulaires, PWA sans cache sensible, thèmes/langues et clavier.
- **AC-16-04** — Toute modification significative respecte DESIGN.md et références visuelles ; vérifier l'absence de validation web supplémentaire des opérations MCP.
