# Référence visuelle ArrPilot

Maquette plein écran validée par le mainteneur le 7 décembre 2026 pour UI-011.

Ouvrir [la maquette autonome](./arrpilot.html) dans un navigateur. Toutes les données
sont fictives : aucune API, authentification ou action réelle n'est disponible.

- Sur ordinateur, la navigation reste à gauche et le contenu occupe toute la
  largeur restante, sans largeur maximale, avec des marges intérieures.
- Sur mobile, la navigation passe au-dessus du contenu, sans défilement horizontal.
- La démonstration couvre la vue d'ensemble, les catalogues, la file, les
  instances et la sélection MCP. Une instance inaccessible n'empêche pas la
  consultation des autres ; l'écran distingue une panne d'un état vide.

Cette maquette est une référence de design, pas le client React/Vite final.

## Prototype de sélection MCP

Dans le client web de démonstration, ouvrir **Connexion MCP**. Deux films
homonymes sont distingués par l’année, l’instance et la source fictive. Aucune
sélection n’est faite à la place de l’utilisateur, même s’il ne reste qu’un
résultat après une panne. Une recherche expirée ne propose plus de résultat :
la relance fictive repart sans sélection. La version texte affiche les mêmes
résultats, identifiants et avertissements que le scénario affiché.

**EN:** In the web demo, open **MCP connection**. Year, instance and fictional
source distinguish two films with the same title. No match is preselected,
including when a partial outage leaves only one. An expired search offers
no results; a simulated refresh clears the selection. The text alternative
uses the same results, identifiers and warnings.

Ce jalon couvre la sélection sur données fictives uniquement (MCP-005 ;
une partie de AC-15-02 et AC-15-03). Il ne valide ni une ressource MCP Apps
dans un hôte, ni OAuth, ni une action sur un média. Les captures desktop et
mobile sont disponibles dans les artefacts CI `arrpilot-web-previews-chromium`
et `arrpilot-web-previews-chromium-mobile`.

**EN:** This milestone covers fixture-based selection only. It does not
validate an MCP Apps host resource, OAuth or any media action. Desktop and
mobile screenshots are included in the `arrpilot-web-previews-chromium`
and `arrpilot-web-previews-chromium-mobile` CI artifacts.
