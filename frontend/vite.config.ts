import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { voltaflora } from "voltaflora/vite";

// CloudFront routes /assets/* to static storage and caches each URL for a year.
// Emit the standalone shell with a content hash and pass its URL to the host.
function widgetRuntimeAssets(): Plugin {
  let base = "";
  const files = new Map<string, string | Uint8Array>();
  return {
    name: "pathiel-widget-runtime-assets",
    apply: "build",
    async config() {
      const result = await build({
        configFile: resolve(import.meta.dirname, "vite.widget-runtime.config.ts"),
        build: { write: false },
      });
      for (const output of [result].flat()) {
        if (!("output" in output)) {
          throw new Error("Widget runtime build did not return assets");
        }
        for (const file of output.output) {
          files.set(file.fileName, file.type === "chunk" ? file.code : file.source);
        }
      }
      const hash = createHash("sha256");
      for (const source of files.values()) {
        hash.update(source);
      }
      base = "assets/widget-runtime/v1/" + hash.digest("hex").slice(0, 16);
      return { define: { "import.meta.env.WIDGET_RUNTIME_BASE": JSON.stringify("/" + base) } };
    },
    buildStart() {
      for (const [name, source] of files) {
        this.emitFile({ type: "asset", fileName: base + "/" + name, source });
      }
    },
  };
}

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
  plugins: [voltaflora(), react(), widgetRuntimeAssets(), serveWidgetRuntimeInDev()],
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
