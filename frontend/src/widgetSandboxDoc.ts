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
  const base = `${safeOrigin}/widget-runtime/${safeRuntime}`;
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
    `<script type="module" src="${jsHref}"></script>`,
    "</body>",
    "</html>",
  ].join("");
}
