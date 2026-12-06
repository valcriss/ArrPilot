# 13 — File d'attente, téléchargements, importations et historique

<a id="dwl-001"></a>

**DWL-001 — Consultation.** Agréger la file des téléchargements visible dans Sonarr/Radarr, avec vue par instance et vue unifiée, sans connexion directe au client de téléchargement. Identifier film/série/épisode/pack, release, instance, état, qualité, date de demande, taille/taille restante, progression, protocole, client et messages natifs si disponibles. Filtres par instance, média, état, erreur, qualité, date ; pagination et tri. Éviter le double comptage des transferts observés dans plusieurs instances lorsque leur identité commune est vérifiable ; sinon présenter séparément et signaler l'incertitude.

<a id="dwl-002"></a>

**DWL-002 — Cycle de vie.** Distinguer commande de recherche, demande de grab acceptée, attente/file, transfert observé, transfert terminé, importation en attente/en cours, disponible (fichier déclaré), échec, bloqué et état inconnu. Une disparition de la file ne prouve ni succès ni échec ; rechercher les événements d'historique et l'état du fichier. Une commande Arr terminée ne garantit pas une release trouvée. États normalisés sans perdre le message natif utile.

<a id="dwl-003"></a>

**DWL-003 — Progression et estimations.** Utiliser les valeurs natives lorsqu'elles existent ; calculer le pourcentage à partir de la taille restante et totale seulement si cohérentes. Vitesse/ETA déclarées ou estimées à partir de plusieurs observations datées, en distinguant la provenance ; si données insuffisantes, indiquer inconnu. Aucun temps de fin inventé. Gérer transferts en attente, en pause signalée ou sans progression, packs et tailles manquantes. La file doit être actualisée ou indiquer la fraîcheur, avec SSE mutualisé pour les utilisateurs web autorisés et actualisation MCP à la demande.

<a id="dwl-004"></a>

**DWL-004 — Détection des blocages.** Seuil initial de stagnation 2 h (chapitre 14), configurable ; ne pas confondre attente normale, pause connue, limitation ou absence de données avec un transfert réellement bloqué. Expliquer messages d'erreur, client/indexeur signalé, espace disque, importation, permissions/dossiers lorsqu'observés. Utiliser moteur de diagnostic et centre d'incidents pour proposer des actions. Les messages Arr restent la source de vérité ; cause non confirmée indiquée comme hypothèse.

<a id="dwl-005"></a>

**DWL-005 — Historique.** Consulter historique natif Arr et historique propre d'ArrPilot (commandes/recherches, demandes, observations, importations, échecs et modifications). Filtres date, type d'événement, média, instance, qualité et résultat ; provenance, identifiant stable de l'événement et date. Relier demande, commande, transfert, importation et fichier lorsque les identifiants le permettent. Éviter les rapprochements incertains par simple égalité de titre. Distinguer historique exhaustif connu et fenêtre partielle de collecte ; pas de reconstruction inventée avant installation.

<a id="dwl-006"></a>

**DWL-006 — Statistiques.** Vue synthétique transferts actifs/en attente/en échec, importations, volumes déclarés, durées et taux de réussite observés, historique des erreurs et activité par instance/période. Les estimations de vitesse et délais sont présentées comme telles. Agrégats historiques selon politique générale 24 mois, événements techniques/incidents selon chapitres 14/17 ; la rétention fine spécifique des observations de téléchargement est à préciser dans le contrat de données. Le cache ne doit jamais servir à confirmer un état d'écriture non vérifié.

<a id="dwl-007"></a>

**DWL-007 — Actions.** V1 : consultation, diagnostic, recherche interactive ou commande de recherche ciblée, demande de grab conforme et explicitement sélectionnée (chapitre 7), suivi des commandes et opérations. Les commandes de gestion directe du client (pause/reprise globale, suppression de transfert, suppression de données ou fichiers, blocage automatique) ne sont pas ajoutées au périmètre sans validation explicite. Aucun accès direct au client ; pas de suppression de média. L'état « en pause » peut être lu, indépendamment de la capacité à le modifier. Les actions potentiellement destructrices ne doivent pas être déduites d'une demande de diagnostic.

<a id="dwl-008"></a>

**DWL-008 — Notifications et cohérence.** Notifier sur demande/configuration les changements importants : transfert démarré, terminé/échoué, importation et disponibilité, stagnation ou résolution. Dédupliquer les observations, utiliser événements Arr si configurés et polling de secours, respecter maintenance et droits. Fréquence d'observation détaillée à établir selon la charge et les capacités, distincte du TTL de la file. Les commandes ne sont pas rejouées après timeout sans réconciliation. Aucun événement de téléchargement n'implique par lui-même une autorisation d'écriture.

<a id="dwl-009"></a>

**DWL-009 — Surface MCP.** `get_download_queue`, `get_history`, consultation du détail d'un transfert et de son historique, recherches/commandes et état (`get_search_status`), importations, statistiques et diagnostics ; regroupement possible. Les opérations de lecture restent consultatives et les actions métier utilisent les outils déjà validés. Les résultats incluent warnings, source et horodatage.

## Validation de chapitre

- **AC-13-01** — Simuler file multi-instances, packs, progression, taille inconnue, pause, importation échouée, transfert disparu et fichier disponible.
- **AC-13-02** — Vérifier calcul de progression et ETA inconnue quand nécessaire, stagnation de 2 h, non-duplication, notifications et suivi après redémarrage.
- **AC-13-03** — Tester historique partiel, source des événements, droits et absence d'accès direct au client.
- **AC-13-04** — Simuler timeout après grab ; aucun double transfert, aucun effacement de fichier ou action de pause non validée.

> Note de consolidation : les textes intégraux de la partie 13 n'ont pas été retrouvés. Consultation, états, blocages, historique, suivi des commandes et statistiques sont étayés par les autres chapitres validés. Fréquence d'observation, rétention spécifique et éventuelles actions sur la file via Arr restent à confirmer ; les exclusions de la V1 et la politique conservatrice priment. Ne pas implémenter d'action destructrice sur cette base.
