import { defineConfig } from "vite";
export default defineConfig(({ mode }) => ({
  build: {
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    sourcemap: false,
    ...(mode === "calendar" ||
    mode === "diagnostics" ||
    mode === "queue" ||
    mode === "health" ||
    mode === "wanted" ||
    mode === "quality" ||
    mode === "lists" ||
    mode === "movie-lookup" ||
    mode === "series-lookup" ||
    mode === "releases" ||
    mode === "movie-preparation" ||
    mode === "series-preparation"
      ? {
          outDir: `dist/${mode}-build`,
          rollupOptions: { input: `${mode}.html` },
        }
      : {}),
  },
}));
