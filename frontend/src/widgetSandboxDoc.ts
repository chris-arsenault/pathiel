function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function normalizeOrigin(origin: string): string {
  if (/^https?:\/\/[^/\s"'<>]+$/i.test(origin)) {
    return origin;
  }
  return "";
}

export function buildWidgetCsp(origin: string): string {
  const safeOrigin = normalizeOrigin(origin);
  const srcPrefix = safeOrigin ? `${safeOrigin} ` : "";
  return [
    "default-src 'none'",
    `script-src ${srcPrefix}blob:`,
    `style-src ${srcPrefix}'unsafe-inline'`,
    "img-src data: blob:",
    `font-src ${srcPrefix}data:`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "object-src 'none'",
  ].join("; ");
}

export function buildWidgetSrcdoc({
  token,
  runtime,
  origin,
}: {
  token: string;
  runtime: string;
  origin: string;
}): string {
  const safeOrigin = normalizeOrigin(origin);
  const safeRuntime = /^[a-z0-9_-]+$/i.test(runtime) ? runtime : "v1";
  const builtRuntime = safeRuntime === "v1" ? import.meta.env.WIDGET_RUNTIME_BASE : undefined;
  const path = builtRuntime ?? `/widget-runtime/${safeRuntime}`;
  const base = safeOrigin + path;
  const cssHref = escapeAttr(`${base}/runtime.css`);
  const jsHref = escapeAttr(`${base}/runtime.js`);
  const csp = escapeAttr(buildWidgetCsp(safeOrigin));
  const safeToken = escapeAttr(token);
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    `<meta name="pathiel-widget-token" content="${safeToken}">`,
    `<link rel="stylesheet" href="${cssHref}">`,
    "</head>",
    "<body>",
    '<div id="widget-root"></div>',
    // The opaque frame loads a classic standalone script. Authored modules still run from blobs.
    `<script defer src="${jsHref}"></script>`,
    "</body>",
    "</html>",
  ].join("");
}
