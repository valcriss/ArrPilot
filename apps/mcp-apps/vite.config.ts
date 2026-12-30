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
    mode === "quality"
      ? {
          outDir: `dist/${mode}-build`,
          rollupOptions: { input: `${mode}.html` },
        }
      : {}),
  },
}));
