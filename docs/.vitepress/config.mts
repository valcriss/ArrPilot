import { defineConfig } from "vitepress";
import { readdirSync } from "node:fs";

// Existing engineering recipes remain versioned in the repository. The
// bilingual public guide is a deliberately curated static surface.
const sourceDirectory = new URL("../", import.meta.url);
const srcExclude = readdirSync(sourceDirectory, { withFileTypes: true })
  .filter(
    (e) =>
      e.name !== "index.md" &&
      e.name !== "en" &&
      e.name !== "fr" &&
      !e.name.startsWith("."),
  )
  .map((e) => (e.isDirectory() ? e.name + "/**" : e.name));
const en = [
  { text: "Installation", link: "/installation" },
  { text: "Administration", link: "/administration" },
  { text: "Use ArrPilot", link: "/user-guide" },
  { text: "MCP clients", link: "/mcp" },
  { text: "Troubleshooting", link: "/troubleshooting" },
  { text: "Acceptance and limits", link: "/acceptance" },
];
const fr = [
  { text: "Installation", link: "/fr/installation" },
  { text: "Administration", link: "/fr/administration" },
  { text: "Utiliser ArrPilot", link: "/fr/user-guide" },
  { text: "Clients MCP", link: "/fr/mcp" },
  { text: "Dépannage", link: "/fr/troubleshooting" },
  { text: "Recette et limites", link: "/fr/acceptance" },
];
export default defineConfig({
  title: "ArrPilot",
  description: "Self-hosted Sonarr and Radarr Web and MCP guide",
  base: "/ArrPilot/",
  srcExclude,
  rewrites: { "en/:page.md": ":page.md" },
  ignoreDeadLinks: false,
  lastUpdated: true,
  cleanUrls: false,
  themeConfig: {
    search: { provider: "local" },
    socialLinks: [
      { icon: "github", link: "https://github.com/valcriss/ArrPilot" },
    ],
    footer: {
      message:
        "Development documentation • No stable production release is claimed.",
      copyright: "MIT · ArrPilot",
    },
  },
  locales: {
    root: {
      label: "English",
      lang: "en-US",
      themeConfig: {
        nav: [
          { text: "Guide", link: "/installation" },
          { text: "Acceptance", link: "/acceptance" },
        ],
        sidebar: en,
      },
    },
    fr: {
      label: "Français",
      lang: "fr-FR",
      link: "/fr/",
      description: "Guide Web et MCP auto-hébergé pour Sonarr et Radarr",
      themeConfig: {
        nav: [
          { text: "Guide", link: "/fr/installation" },
          { text: "Recette", link: "/fr/acceptance" },
        ],
        sidebar: fr,
        docFooter: { prev: "Précédent", next: "Suivant" },
        outline: { label: "Sur cette page" },
        lastUpdated: { text: "Mise à jour" },
        footer: {
          message:
            "Documentation de développement • aucune release stable de production annoncée.",
          copyright: "MIT · ArrPilot",
        },
      },
    },
  },
});
