# Utiliser ArrPilot en recette

## Catalogue, surveillance et bibliothèque

Lisez le catalogue et les métadonnées de la source choisie, puis sélectionnez exactement le film, la série ou l'épisode. Consultez profils, dossiers et disponibilité avant une écriture. Une préparation ou une revue n'est pas une commande exécutée. Droits, version et cible sélectionnée doivent toujours correspondre lors de la demande.

- Parcourez et recherchez sans télécharger.
- Relisez la configuration d'un ajout de film ou de série avant confirmation explicite.
- Distinguez la surveillance d'épisode/saison d'une recherche.
- Consultez les contenus manquants, la qualité, le calendrier et la bibliothèque avec source et dates d'observation.
- Distinguez une commande ou un transfert remonté d'un fichier importé.

### Rechercher et préparer un ajout sans écrire dans Arr

Avec un compte administrateur, utilisateur ou rôle personnalisé autorisé (`library:read` et `media:search`), ouvrez **Films** ou **Séries**, puis **Rechercher de nouveaux médias**. Choisissez une instance active approuvée et recherchez explicitement par titre/année, TMDB (film), TVDB (série) ou IMDb. La requête peut solliciter le fournisseur de métadonnées de l’instance ; la pagination réutilise la même observation temporaire pendant 30 minutes, sans relancer le fournisseur. Les conflits et exclusions sont signalés ; un résultat vide ne prouve pas l'absence du média.

Vérifiez la présence d’un résultat exact ou préparez son ajout. Un média déjà enregistré reste inchangé. Choisissez le profil, le dossier (libellé seulement), les tags et la politique de surveillance ; pour Sonarr, sélectionnez les saisons, spéciaux et futures saisons, pour Radarr la disponibilité minimale. **Vérifier le plan** relit la configuration et affiche le plan consultatif. Aucun bouton de ce parcours ne confirme l'ajout, ne surveille un média ni ne lance de téléchargement. Les résultats s’effacent lorsque l’instance, la recherche ou l’autorisation change.

## Téléchargements et diagnostic

Les outils intégrés `diagnose_instance`, `diagnose_download` et `get_diagnostic_report` utilisent une source et un contexte de file autorisés. File partielle, historique inaccessible ou observation périmée ne prouvent pas un transfert réussi ; un résultat natif vide ne prouve pas l'absence universelle. Consultez le [guide des diagnostics](https://github.com/valcriss/ArrPilot/blob/main/docs/download-observation-recipe.md).

La capture périodique de rapports et les épisodes d'incidents par transfert masqué seront intégrés seulement après CI et fusion des PR concernées. Consultez la branche et [l'état de recette](/fr/acceptance) plutôt que de présumer leur disponibilité en release.

## Contrôles de sécurité

Une recherche de release reste consultative. La sélection explicite exige la bonne source et le bon candidat avec un droit courant approuvé ; testez l'absence de rejeu après réponse ambiguë. La pause directe du client, l'effacement et la suppression de médias ne font pas partie du périmètre V1.

À lire : [parcours privés et commandes](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md), [compatibilité native](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

## Objectifs personnels de qualité (sélection exacte)

Dans le panneau **Visionnage déclaré** d'une source active, ouvrez **Objectifs personnels de qualité** et lisez vos objectifs. Avec un compte autorisé à modifier ses préférences, composez une sélection d'identifiants exacts (film Radarr ou épisode Sonarr) de cette source, choisissez un critère et éventuellement une échéance, puis confirmez. L'objectif ne change aucun profil Arr et ne lance aucune recherche, aucun téléchargement. Les cibles sont des copies dans les sources, pas des œuvres uniques.

- **Fichier déclaré** : présence exacte remontée par Arr, pas de contrôle du disque.
- **Qualité cible configurée** : qualité autorisée, cutoff configuré et score minimal connu ; le seuil effectif lorsque les upgrades sont désactivés ne remplace pas l'objectif.
- **Qualité et score cibles configurés** : inclut aussi le score cible configuré des formats personnalisés.

Utilisez **Évaluer cet objectif** pour enregistrer une nouvelle observation explicitement confirmée. Atteints, non atteints, inconnus et profils modifiés sont comptés séparément sur le dénominateur de toute la sélection. Un profil modifié impose une nouvelle revue ; il n'est pas silencieusement substitué. Vous pouvez mettre en pause, reprendre ou supprimer le seul objectif local. Après une réponse incertaine, relisez la liste avant de recréer une fiche.

Le bouton **Gérer mes fiches locales** affiche uniquement les en-têtes de vos objectifs personnels, même après révocation d’une source. Vous pouvez mettre la fiche en pause ou la supprimer sans accéder aux anciens détails média.

La première tranche couvre 1 à 25 identités explicites et la consultation Web par source ; le MCP permet une sélection de sources autorisées. Les groupes natifs bornés et listes de films sont décrits ci-dessous. Le centre interne borné est décrit ci-dessous ; la recette client réelle et les canaux externes restent à qualifier.

**Groupes natifs bornés.** Choisissez une série Sonarr entière, une collection connue localement dans Radarr, une petite instance Radarr ou votre propre liste personnelle de films dans une source Radarr autorisée, puis prévisualisez la composition connue complète (1 à 25 identités exactes). Un groupe vide, non identifié, non enregistré ou trop grand ne devient pas un objectif partiel. Une collection représente les membres connus de cette instance, pas un catalogue externe exhaustif. Confirmez explicitement la sélection. La composition est vérifiée avant et après chaque évaluation manuelle ou planifiée ; un changement constaté suspend l'évaluation sans agrandir silencieusement les cibles. L'ancienne progression devient historique ; créez un nouvel objectif confirmé pour adopter la composition modifiée. Pour une liste personnelle de films, choisissez « Préparer un objectif pour cette liste » dans vos listes personnelles, ou renseignez son identifiant. Les listes appartenant à un autre compte, les listes mixtes dans le mode mono-source et les films non résolus sont refusés. Renommer ou réordonner la liste ne change pas sa composition. Modifier ou supprimer la liste ne supprime pas l'objectif historique. Une petite instance Sonarr ou une liste personnelle de séries Sonarr peut aussi servir de groupe (25 séries et 25 épisodes connus au maximum). La prévisualisation contient les paires d'identifiants natifs et TVDB, y compris les séries sans épisode connu ; elles font partie de la composition confirmée. Pour une liste mixte personnelle, dans la section Radarr choisissez explicitement une source Sonarr associée et sélectionnez « Ma liste mixte (films et séries) ». Les deux sources doivent rester accessibles et chaque catégorie doit avoir au moins une cible connue. La composition complète est vérifiée des deux côtés (25 médias de liste et 25 cibles au maximum) ; aucune sélection partielle ni source de repli. La confirmation indique les deux sources et le manifeste Sonarr. Le retrait d'un membre, même une série sans épisode, impose un nouvel objectif. La liste des objectifs dans les deux sources sélectionnées permet ensuite de les gérer.

**Conseil consultatif.** La recommandation affichée dépend de la dernière progression enregistrée (évaluer, examiner les inconnus ou les cibles non atteintes, revoir le profil ou la composition, objectif atteint lors de l'observation). Aucun conseil ne prouve qu'une commande native serait admissible, et aucune recherche ni écriture n'est lancée.

**Évaluation périodique optionnelle.** Si l’administrateur démarre le serveur privé avec `ARRPILOT_QUALITY_GOAL_SCHEDULER=1` et des sources actives épinglées, le bouton **Planification de cet objectif** affiche l’état et la prochaine échéance. Chaque objectif nécessite un accord persistant explicite (quotidien ou hebdomadaire), indépendant de la création et de la session OAuth/Web ; désactivez-le à tout moment. Aucune recherche, écriture ou téléchargement Arr. La boucle ne traite qu’un objectif à la fois, sans rattrapage en rafale. Pause, modification de profil, révocation/retour de droit, changement de source et restauration imposent un nouvel accord ; la reprise du seul objectif ne réactive pas le planificateur. Les résultats restent dans l’objectif personnel et aucun message externe n’est émis par cette tranche. Les droits et activations actuels restent nécessaires ; aucun historique de qualité ou preuve physique n'est inventé. Pour adopter un nouveau profil, créez un nouvel objectif explicite : réactiver l’ancien calendrier ne change pas le critère épinglé.

**Notifications internes des objectifs.** Dans les préférences de notification d’un objectif, activez explicitement le canal interne. Le planificateur produit un avis pour un nouvel objectif atteint, un profil modifié ou une composition de groupe modifiée observés, sans rattrapage historique. La section « Notifications de mes objectifs » de la zone notifications affiche uniquement vos avis avec droits courants et permet de les marquer lus. Pas d’envoi externe ni de notification à un autre compte.

**Vue d’ensemble Web de production.** Le panneau « Journal de mes commandes » permet de voir uniquement les reçus de votre compte sur l’activation actuelle de l’instance autorisée, avec filtre par type et pagination. Le résumé couvre les 30 derniers jours. Une acceptation par l'adaptateur ou une fin de commande signalée par Arr ne prouve ni le transfert ni la présence du fichier. Aucun bouton de relance ou de rapprochement.

Le panneau « Notifications internes » affiche, selon les permissions exactes, la santé, les téléchargements ou l'agenda d'une instance choisie. Sélectionnez une période et une catégorie ; les événements conservés qui correspondent à vos préférences internes sont paginés (30 par page et 10 pages au maximum). Le compteur non lu porte sur cette catégorie et cette période. Une boîte vide ne prouve pas l'absence d'incidents. Cette vue est en lecture seule : pas de marquage, de changement de préférence, de notification système/sécurité ni d’envoi externe.

**Centre de notifications.** Sélectionnez 1 à 16 sources actives dans ce panneau, puis une période glissante. Les 20 dernières notifications internes visibles mêlent les observations des sources et vos propres objectifs accessibles. Les compteurs non lus des sources suivent la période choisie, ceux des objectifs couvrent leur rétention de 366 jours. Une troncature invite à consulter les vues détaillées. Marquez uniquement un avis sélectionné comme lu ; aucun envoi externe, alerte système/sécurité ou changement dans Arr. Une permission retirée rend la vue indisponible.

**Agenda des sources actives.** Dans la configuration des instances, ouvrez ce panneau et choisissez une source Sonarr et une source Radarr actives. Sélectionnez 1 à 31 jours UTC, un type d’événement, un état de fichier et, si souhaité, le suivi exact (surveillé, non surveillé ou inconnu). Les compteurs décrivent les événements filtrés de toute la période, avant pagination, pas des œuvres distinctes ni la diffusion réelle. Une source inaccessible est indiquée comme indisponible, jamais comme zéro. L’export ponctuel .ics (2 Mio maximum) exige deux sources toujours lisibles et reprend les filtres sélectionnés. Aucun abonnement ni écriture Arr n’est déclenché.
