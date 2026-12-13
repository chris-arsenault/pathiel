import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function serveWidgetRuntimeInDev(): Plugin {
  return {
    name: "pathiel-widget-runtime-dev",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (!path?.startsWith("/widget-runtime/v1/")) {
          next();
          return;
        }
        const rel = path.slice("/widget-runtime/v1/".length);
        if (rel.includes("..") || !/^[A-Za-z0-9._/-]+$/.test(rel)) {
          res.statusCode = 400;
          res.end("Invalid runtime path");
          return;
        }
        const file = resolve(import.meta.dirname, "dist/widget-runtime/v1", rel);
        if (!existsSync(file)) {
          res.statusCode = 404;
          res.end("Run pnpm run build:widget-runtime to build widget-runtime/v1");
          return;
        }
        res.setHeader(
          "Content-Type",
          rel.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8"
        );
        res.end(readFileSync(file));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveWidgetRuntimeInDev()],
  build: {
    rollupOptions: {
      output: {
        // The OG server shell loads exactly one assets/index-*.js and assets/index-*.css;
        // name every other chunk so it can never match that pattern.
        chunkFileNames: "assets/chunk-[name]-[hash].js",
      },
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": { target: "http://127.0.0.1:8080", changeOrigin: true },
      "/health": { target: "http://127.0.0.1:8080", changeOrigin: true },
    },
  },
});
