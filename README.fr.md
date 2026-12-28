# ArrPilot

ArrPilot vise à piloter Sonarr et Radarr depuis Claude et ChatGPT, avec un serveur MCP auto-hébergé et une interface web d’administration.

Le projet est un candidat en développement. Aucune release stable de production n’est disponible. La qualification des clients réels Claude/ChatGPT et la recette mainteneur restent distinctes des tests isolés. Pour les commandes développeur et l’état du socle, consulter le [dossier du projet](LIRE_MOI.md) et le [README anglais](README.md).

- [Guide utilisateur français](docs/fr/installation.md) · [English guide](docs/en/installation.md)
- [Cahier des charges](docs/specifications/index.md)
- [Démo locale : partager une source de test en lecture seule](docs/local-demo.md#partager-une-source-de-test-en-lecture-seule)
- [Lots de développement](BACKLOG.md)
- [Feuille de route](ROADMAP.md)
- [Contribuer](CONTRIBUTING.md)
- [Licence MIT](LICENSE)

La documentation bilingue peut être compilée et consultée localement avec
`pnpm docs:build` puis `pnpm docs:preview`. VitePress 2 est épinglé en
préversion comme dépendance de développement, car la branche stable 1.6.4
introduit des vulnérabilités haute et critique via Vite. La publication
GitHub Pages reste désactivée tant que le mainteneur ne l'active pas.
