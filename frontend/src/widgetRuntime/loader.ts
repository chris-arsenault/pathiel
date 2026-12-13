import type { ComponentType } from "react";

export type RuntimeShimUrls = {
  react: string;
  jsxRuntime: string;
  widget: string;
  revokeAll: () => void;
};

export type WidgetComponent = ComponentType<{
  props: Record<string, unknown>;
  resetKey: number;
}>;

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED_EXPORTS = new Set(["default", "class", "function", "var", "let", "const", "return"]);

function buildShimSource(
  slot: "react" | "jsxRuntime" | "widget",
  mod: Record<string, unknown>
): string {
  const lines = [`const __m = window.__PATHIEL_V1__.${slot};`];
  for (const key of Object.keys(mod)) {
    if (IDENTIFIER_RE.test(key) && !RESERVED_EXPORTS.has(key)) {
      lines.push(`export const ${key} = __m.${key};`);
    }
  }
  if ("default" in mod) {
    lines.push("export default __m.default;");
  } else {
    lines.push("export default __m;");
  }
  return lines.join("\n");
}

function makeModuleBlobUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
}

export function createRuntimeShimUrls(modules: {
  react: Record<string, unknown>;
  jsxRuntime: Record<string, unknown>;
  widget: Record<string, unknown>;
}): RuntimeShimUrls {
  const react = makeModuleBlobUrl(buildShimSource("react", modules.react));
  const jsxRuntime = makeModuleBlobUrl(buildShimSource("jsxRuntime", modules.jsxRuntime));
  const widget = makeModuleBlobUrl(buildShimSource("widget", modules.widget));
  return {
    react,
    jsxRuntime,
    widget,
    revokeAll: () => {
      URL.revokeObjectURL(react);
      URL.revokeObjectURL(jsxRuntime);
      URL.revokeObjectURL(widget);
    },
  };
}

function resolveAllowedSpecifier(specifier: string, urls: RuntimeShimUrls): string {
  if (specifier === "react") {
    return urls.react;
  }
  if (specifier === "react/jsx-runtime") {
    return urls.jsxRuntime;
  }
  if (specifier === "@pathiel/widget") {
    return urls.widget;
  }
  throw new Error(`Disallowed widget import '${specifier}'`);
}

function rewriteImportStatement(stmt: string, urls: RuntimeShimUrls): string {
  const quoteIdx = Math.max(stmt.lastIndexOf('"'), stmt.lastIndexOf("'"));
  if (quoteIdx <= 0) {
    return stmt;
  }
  const quote = stmt[quoteIdx];
  const openIdx = stmt.lastIndexOf(quote, quoteIdx - 1);
  if (openIdx < 0) {
    return stmt;
  }
  const before = stmt.slice(0, openIdx).trimEnd();
  if (!before.endsWith("from") && before !== "import") {
    return stmt;
  }
  const specifier = stmt.slice(openIdx + 1, quoteIdx);
  const mapped = resolveAllowedSpecifier(specifier, urls);
  return `${stmt.slice(0, openIdx + 1)}${mapped}${stmt.slice(quoteIdx)}`;
}

function isImportStart(trimmed: string): boolean {
  return trimmed.startsWith("import ") || trimmed.startsWith("import{");
}

function isImportEnd(trimmed: string): boolean {
  return trimmed.includes(";") || trimmed.endsWith('"') || trimmed.endsWith("'");
}

/**
 * Rewrite top-level ES module import specifiers emitted by `oxc` to the pre-registered
 * in-memory `blob:` shim URLs. Any unexpected specifier fails closed at load time.
 */
export function rewriteWidgetImports(code: string, urls: RuntimeShimUrls): string {
  const out: string[] = [];
  let pending = "";

  for (const line of code.split("\n")) {
    const trimmed = line.trimStart();
    if (pending) {
      pending = `${pending}\n${line}`;
      if (isImportEnd(trimmed)) {
        out.push(rewriteImportStatement(pending, urls));
        pending = "";
      }
      continue;
    }
    if (!isImportStart(trimmed)) {
      out.push(line);
      continue;
    }
    if (isImportEnd(trimmed)) {
      out.push(rewriteImportStatement(line, urls));
    } else {
      pending = line;
    }
  }
  if (pending) {
    out.push(rewriteImportStatement(pending, urls));
  }
  return out.join("\n");
}

export async function loadWidgetComponent(
  code: string,
  urls: RuntimeShimUrls
): Promise<WidgetComponent> {
  const rewritten = rewriteWidgetImports(code, urls);
  const blobUrl = makeModuleBlobUrl(rewritten);
  try {
    const mod = (await import(/* @vite-ignore */ blobUrl)) as { default?: unknown };
    if (typeof mod.default !== "function") {
      throw new Error("Widget module must export a default React component function.");
    }
    return mod.default as WidgetComponent;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
