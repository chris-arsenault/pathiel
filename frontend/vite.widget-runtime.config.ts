import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The dev server reads the standalone files from dist/widget-runtime/v1/.
 * The production build emits the same files under a hashed /assets/ URL.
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
      formats: ["iife"],
      name: "PathielWidgetRuntime",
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
