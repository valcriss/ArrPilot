# Annexe B — Paramètres de référence et valeurs initiales

Ce tableau sert de référence aux agents chargés de créer les schémas de configuration et fixtures. Les valeurs par défaut sont configurables lorsque la spécification le prévoit. Ne pas confondre objectifs mesurables, seuils métier, TTL et durées de rétention. Les chapitres normatifs priment si un cas nécessite une distinction supplémentaire.

## Authentification et sécurité

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| Mot de passe | 12–128 caractères, Argon2id | AUTH-004 |
| MFA | Obligatoire administrateurs, facultatif autres | AUTH-004 |
| Session web inactive | 24 h | AUTH-005 |
| Session prolongée | 30 jours maximum | AUTH-005 |
| Invitation | 48 h | AUTH-006 |
| Réinitialisation | 30 min, usage unique | AUTH-006 |
| Échecs de connexion | 5 sur 15 min, limitation configurable | AUTH-006 |
| Réinitialisations | 3/h/compte | AUTH-006 |
| Access token | 15 min | AUTH-008 |
| Refresh token | 90 jours glissants, rotation | AUTH-008 |
| Chiffrement secrets | AES-256-GCM, clé externe 32 octets | SEC-004 |
| TLS public | 1.2+, 1.3 privilégié | SEC-007 |

## Recherche, pagination, quotas et automatisations

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| Catalogue — page | 10, maximum 30 | MOV-002, SER-001 |
| Synopsis | 500 caractères | MOV-002 |
| Session catalogue | 30 min | MCP-004 |
| Session release | 15 min | REL-005 |
| Préparation opération | 15 min | MCP-004 |
| Releases — page | 10, maximum 30 | REL-005 |
| Bibliothèque — page | 20, maximum 100 | LIB-002 |
| Ajout films groupé | 50 | MOV-007 |
| Ajout séries groupé | 20 | SER-007 |
| Surveillance groupée | 100 | MON-003 |
| Recherche interactive groupée | 10 contenus | REL-007 |
| Recherche manquants groupée | 50, sous-limite interactive 10 | MIS-006 |
| Recherche planifiée manquants | 10/exécution, 50/jour, 24 h/contenu, 1 simultanée/instance | MIS-007 |
| Recherches interactives simultanées | 2/utilisateur, 3/instance | REL-007 |
| Appels MCP | 120/min/utilisateur | MCP-007 |
| Écritures MCP | 20/min/utilisateur | MCP-007 |
| Requête MCP max | 256 Ko | MCP-007 |
| Réponse structurée max | 512 Ko | MCP-007 |
| Timeout standard | 30 s | MCP-007 |
| Timeout recherche | 90 s | REL-007 |
| Contrôle échéance monitoring | 1 min | MON-004 |
| Contrôle condition monitoring | 15 min | MON-004 |
| Annulation changement monitoring | 30 jours, sous conditions | MON-006 |
| Horizon calendrier | 365 jours | CAL-007 |
| Horizon iCal | 30/90/180/365 jours | CAL-006 |
| Contrôle changement dates | 1 h | CAL-007 |
| Contrôle nouveaux fichiers | 5 min | CAL-007 |
| Début de semaine | Lundi | CAL-004 |

## Cache et supervision

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| TTL version/capacités | 1 h | ARC-013 |
| TTL profils/formats/dossiers/tags | 5 min | ARC-013 |
| TTL bibliothèque/statistiques/disque consultatif | 60 s | ARC-013 |
| TTL santé | 30 s | ARC-013 |
| TTL calendrier | 5 min | ARC-013 |
| Permissions | Invalidation immédiate | AUTH-003 |
| File d'attente | Instantané récent/actualisation ; fréquence fine à confirmer | DWL-008 |
| Collecte connectivité/auth/latence/santé | 60 s | HLT-002 |
| Collecte stockage/profils | 5 min | HLT-002 |
| Contrôle version installée | 1 h | HLT-002 |
| Contrôle mises à jour | 24 h | HLT-002 |
| Diagnostic santé rapide | 1 h | HLT-002 |
| Diagnostic santé approfondi | 24 h | HLT-002 |
| Panne confirmée | 3 échecs consécutifs (erreurs explicites immédiatement) | HLT-003 |
| Latence endpoints légers | <200 ms excellent ; 200–500 normal ; 500 ms–2 s ralentissement ; 2–5 s dégradé ; >5 s avertissement important | HLT-002 |
| Disque faible/critique | <10 % / <5 % | HLT-009 |
| Sauvegarde absente | >48 h si activée | HLT-009 |
| Transfert stagnant | 2 h, contexte pris en compte | DWL-004 |
| Erreurs MCP inhabituelles | >10 %/15 min, minimum d'observations | HLT-009 |

## Rétention

| Donnée | Valeur initiale | Référence |
|---|---|---|
| Mesures détaillées | 7 jours | HLT-011 |
| Agrégats horaires | 90 jours | HLT-011 |
| Statistiques quotidiennes / MCP agrégées | 24 mois | HLT-011 |
| Indisponibilités, versions, incidents | 12 mois | HLT-011 |
| Historique jobs | 90 jours | HLT-011 |
| Historique sauvegardes | 12 mois | HLT-011 |
| Changements calendrier | 12 mois | CAL-007 |
| Tentatives recherches manquants | 12 mois | MIS-008 |
| Audit, historique OAuth et sécurité | 12 mois | SEC-018 |
| Échecs auth détaillés | 90 jours | SEC-018 |
| Logs techniques | 30 jours objectif, rotation 10 Mo × 5 distincte | SEC-013, SEC-018 |
| Sauvegardes | 03 h, 7 quotidiennes / 4 hebdomadaires / 6 mensuelles | HLT-007 |
| Données personnelles | Jusqu'à suppression, sous réserve audit | SEC-017 |

## Déploiement, tests et performance

| Paramètre | Valeur initiale / objectif | Référence |
|---|---|---|
| Architecture officielle | linux/amd64, linux/arm64 | DEP-001 |
| UID/GID image | 10001/10001 | DEP-003 |
| Port interne | 8080, 0.0.0.0 | DEP-003 |
| Port hôte par défaut | 127.0.0.1:8080 | DEP-003 |
| Mémoire Compose par défaut | 512m | DEP-002 |
| CPU Compose par défaut | 2 vCPU | DEP-002 |
| tmpfs | /tmp 64m (exemple) | DEP-002 |
| Healthcheck | 30 s / 5 s timeout / 3 retries / start period 60 s | DEP-002 |
| Arrêt gracieux | 60 s | ARC-020 |
| RAM repos / courante | <150 / <300 Mo si possible | ARC-023 |
| Image compressée | <300 Mo | ARC-023 |
| Démarrage sans migration | <15 s | ARC-023 |
| p95 cache / métier local | <100 / <500 ms | ARC-023 |
| LCP / INP / CLS | <2,5 s / <200 ms / <0,1 | UI-012 |
| JS initial compressé | Environ 300 Ko max | UI-012 |
| Couverture lignes / branches | 85 % / 80 % global | TST-002 |
| Couverture sécurité | 95 % | TST-002 |
| Couverture métier/scheduler | 90 % | TST-002 |
| Couverture adaptateurs/MCP | 85 % | TST-002 |
| Couverture infrastructure | 80 % | TST-002 |
| Couverture frontend | 75 % | TST-002 |
| Retries tests | 0 local, 1 CI ; flaky obligatoire bloquant | TST-006 |
| Durées CI indicatives | rapide 3 min, PR 10 min, approfondie 20 min, release 25 min | CICD-009 |
| Tags Git | MAJOR.MINOR.PATCH sans v ni suffixe | CICD-004 |
| Tag Docker latest | Stable >=1.0.0, jamais rétrograde | CICD-006 |

Les valeurs précises non récupérées pour les chapitres 10–13 sont listées dans l'annexe A ; elles ne sont pas inventées dans ce tableau.
