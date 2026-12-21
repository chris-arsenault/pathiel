import { createContext, useContext } from "react";
import { getConfig } from "./config";
import { guided, placements, type Instruction, type Placement } from "./instruction";

export type ReadingDocMeta = {
  docId: string;
  topicId: string | null;
  sectionId: string | null;
  pathId: string | null;
  embedded: boolean;
  theme: "light" | "dark";
};

export const ReadingDocContext = createContext<ReadingDocMeta | null>(null);

export function useReadingDoc(): ReadingDocMeta | null {
  return useContext(ReadingDocContext);
}

function parseUrlSafe(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function isLocalhostHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function isVoltafloraUrl(url: URL): boolean {
  const vf = parseUrlSafe(getConfig().voltafloraAppBaseUrl);
  return Boolean(vf && url.origin === vf.origin);
}

function attachLessonParams(url: URL, meta: ReadingDocMeta): void {
  if (url.searchParams.has("lesson")) {
    return;
  }
  url.searchParams.set("lesson", meta.docId);
  if (meta.topicId) {
    url.searchParams.set("topic", meta.topicId);
  }
  if (meta.sectionId) {
    url.searchParams.set("section", meta.sectionId);
  }
  if (meta.pathId) {
    url.searchParams.set("path", meta.pathId);
  }
}

/**
 * When a Pathiel lesson links out to Voltaflora Studio, attach the current lesson
 * coordinates (`?lesson=...`) so Voltaflora automatically opens the companion drawer.
 */
export function enrichVoltafloraUrl(href: string, meta: ReadingDocMeta | null): string {
  if (!meta?.docId) {
    return href;
  }
  const url = parseUrlSafe(href);
  if (!url || !isVoltafloraUrl(url)) {
    return href;
  }
  attachLessonParams(url, meta);
  if (
    typeof window !== "undefined" &&
    isLocalhostHost(window.location.hostname) &&
    !url.searchParams.has("pathielOrigin")
  ) {
    url.searchParams.set("pathielOrigin", window.location.origin);
  }
  return url.toString();
}

export type VoltafloraOpenTarget = {
  slug: string;
  component?: string;
  target?: string;
  workspace?: string;
};

function readParam(url: URL, key: string): string | undefined {
  return url.searchParams.get(key)?.trim() || undefined;
}

/** If a link points to Voltaflora with `?open=<slug>`, return its Seedbank open parameters. */
export function parseVoltafloraOpenTarget(href: string): VoltafloraOpenTarget | null {
  const url = parseUrlSafe(href);
  if (!url || !isVoltafloraUrl(url)) {
    return null;
  }
  const slug = readParam(url, "open");
  if (!slug) {
    return null;
  }
  return {
    slug,
    component: readParam(url, "component"),
    target: readParam(url, "target"),
    workspace: readParam(url, "workspace"),
  };
}

export type VoltafloraHostAction =
  | ({ type: "pathiel:vf-open" } & VoltafloraOpenTarget)
  | { type: "pathiel:vf-workspace"; workspace?: string };

/** Resolves any link pointing to Voltaflora Studio into an in-place drawer postMessage action. */
export function parseVoltafloraHostAction(
  href: string,
  meta: ReadingDocMeta | null
): VoltafloraHostAction | null {
  const url = parseUrlSafe(href);
  if (!url || !isVoltafloraUrl(url)) {
    return null;
  }
  const workspace =
    readParam(url, "workspace") ?? readParam(url, "path") ?? meta?.pathId ?? meta?.docId;
  const open = parseVoltafloraOpenTarget(href);
  if (open) {
    return { type: "pathiel:vf-open", ...open, workspace: open.workspace ?? workspace };
  }
  return { type: "pathiel:vf-workspace", workspace };
}

export function embedLessonHref(
  id: string,
  opts: {
    topicId?: string | null;
    sectionId?: string | null;
    pathId?: string | null;
    theme?: "light" | "dark";
  }
): string {
  const params = new URLSearchParams();
  if (opts.topicId) {
    params.set("topic", opts.topicId);
  }
  if (opts.sectionId) {
    params.set("section", opts.sectionId);
  }
  if (opts.pathId) {
    params.set("path", opts.pathId);
  }
  if (opts.theme && opts.theme !== "light") {
    params.set("theme", opts.theme);
  }
  const query = params.toString();
  const base = `/embed/lesson/${encodeURIComponent(id)}`;
  return query ? `${base}?${query}` : base;
}

export function fullLessonHref(
  id: string,
  opts: {
    topicId?: string | null;
    sectionId?: string | null;
    pathId?: string | null;
  }
): string {
  const params = new URLSearchParams();
  if (opts.topicId) {
    params.set("topic", opts.topicId);
  }
  if (opts.sectionId) {
    params.set("section", opts.sectionId);
  }
  if (opts.pathId) {
    params.set("path", opts.pathId);
  }
  const query = params.toString();
  const base = `/knowledge/${encodeURIComponent(id)}`;
  return query ? `${base}?${query}` : base;
}

export type StepWindow = {
  index: number;
  total: number;
  prev?: Placement;
  next?: Placement;
};

export function resolveStepWindow(
  docId: string,
  topicId: string | null,
  sectionId: string | null,
  data: Instruction | null
): StepWindow | null {
  if (!data) {
    return null;
  }
  const uses = data.owners.flatMap(placements).filter((p) => p.material.item_id === docId);
  const selected = uses.find((p) => p.topic.id === topicId && p.section.id === sectionId);
  const active = selected ?? uses.find(guided);
  if (!active || !guided(active)) {
    return null;
  }
  const order = placements(active.topic).filter(guided);
  const index = order.findIndex(
    (p) => p.section === active.section && p.material === active.material
  );
  if (index < 0) {
    return null;
  }
  const prev = order
    .slice(0, index)
    .reverse()
    .find((p) => p.material.required);
  const next = order.slice(index + 1).find((p) => p.material.required);
  return { index, total: order.length, prev, next };
}

export function postToHost(message: Record<string, unknown>): boolean {
  if (typeof window === "undefined" || !window.parent || window.parent === window) {
    return false;
  }
  window.parent.postMessage(message, "*");
  return true;
}
