# Composants communs / Shared UI

`@arrpilot/ui` exporte les boutons, badges d'état et panneaux React ainsi que
les couleurs et le focus dans `@arrpilot/ui/styles.css`. Le consommateur donne
les libellés traduits. Le badge affiche toujours du texte en plus de la couleur.

Run `pnpm --filter @arrpilot/web storybook` to explore mock components on
localhost. The stories cover light and dark themes, disabled controls and empty
or partial data, with an accessibility panel. Run
`pnpm --filter @arrpilot/web build:storybook` to generate the static catalogue.
It is separate from the application build and does not connect to Arr services.

Le catalogue réutilise la feuille de style Web effective (pas de jeu de tokens
parallèle). Les tableaux et la sélection MCP reposent sur les mêmes composants
que le prototype, exclusivement avec des données synthétiques. Les états de
lecture, l'intention concernant une série, les résultats vides/partiels et la
sélection ambiguë sont disponibles en français et en anglais, avec les deux
thèmes. Les contrôles sont interactifs mais ne contactent aucune API.

Build the catalogue before running its browser checks:

```sh
pnpm --filter @arrpilot/web build:storybook
pnpm test:accessibility storybook.spec.mjs
```

The checks exercise the static story pages, keyboard selection and filtering,
narrow and desktop viewports and WCAG automated rules. They block non-static
requests. They neither certify full WCAG compliance nor replace review of
the visual references by the maintainer.
