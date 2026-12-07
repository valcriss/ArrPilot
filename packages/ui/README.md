# Composants communs / Shared UI

`@arrpilot/ui` exporte les boutons, badges d'état et panneaux React ainsi que
les couleurs et le focus dans `@arrpilot/ui/styles.css`. Le consommateur donne
les libellés traduits. Le badge affiche toujours du texte en plus de la couleur.

Run `pnpm --filter @arrpilot/web storybook` to explore mock components on
localhost. The stories cover light and dark themes, disabled controls and empty
or partial data, with an accessibility panel. Run
`pnpm --filter @arrpilot/web build:storybook` to generate the static catalogue.
It is separate from the application build and does not connect to Arr services.
