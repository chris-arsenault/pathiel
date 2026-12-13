import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Builds the pinned v1 Sandbox Runtime Shell into dist/widget-runtime/v1/
 * without touching the main SPA's single assets/index-* entry required by the OG server Lambda.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: "dist/widget-runtime/v1",
    emptyOutDir: true,
    copyPublicDir: false,
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    lib: {
      entry: resolve(import.meta.dirname, "src/widgetRuntime/entry.tsx"),
      formats: ["es"],
      fileName: () => "runtime.js",
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) =>
          assetInfo.names.some((name) => name.endsWith(".css"))
            ? "runtime.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
