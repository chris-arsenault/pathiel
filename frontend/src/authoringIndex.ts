import { useMemo } from "react";
import { contentApi } from "./api";
import { useLoad } from "./hooks";
import type { Document, LinkRef } from "./types";

export type IndexEntry = { document: Document; revision: number | null; collection: string };
export type Collection = { id: string; title: string; namespace: string };

/** Every authored item, answer keys included, from the authoring export of each collection. */
async function loadIndex(): Promise<{ entries: IndexEntry[]; collections: Collection[] }> {
  const packages = await contentApi.packages();
  const exports = await Promise.all(packages.map((p) => contentApi.export(p.id)));
  const entries = exports.flatMap((pkg) =>
    pkg.entries.map((e) => ({
      document: e.document,
      revision: e.expected_revision ?? null,
      collection: pkg.id,
    }))
  );
  const collections = exports.map((pkg) => {
    const first = pkg.entries[0]?.document.id ?? "";
    const namespace = first.includes(":") ? first.split(":")[0] : pkg.id;
    return { id: pkg.id, title: pkg.title, namespace };
  });
  return { entries, collections };
}

export function useStudioIndex() {
  const state = useLoad(loadIndex, "studio-index");
  return useMemo(() => {
    const entries = state.data?.entries ?? [];
    const byId = new Map(entries.map((e) => [e.document.id, e]));
    const options = entries.map((e) => ({
      id: e.document.id,
      title: e.document.title,
      kind: e.document.data.type,
    }));
    return {
      loading: state.loading,
      refreshing: state.refreshing,
      error: state.error,
      entries,
      byId,
      options,
      collections: state.data?.collections ?? [],
      reload: state.reload,
    };
  }, [state.data, state.loading, state.refreshing, state.error, state.reload]);
}

export type StudioIndex = ReturnType<typeof useStudioIndex>;

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join("-")
    .slice(0, 80);
}

/** `base`, or `base-2`, `base-3`… whichever is not already taken. */
export function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

/** A stable identifier for a new item: the collection's namespace plus a slug of its title. */
export function proposeId(namespace: string, title: string, taken: Set<string>): string {
  return uniqueId(`${namespace}:${slugify(title) || "untitled"}`, taken);
}

/** Links the form does not manage are carried through unchanged on save. */
export function keepLinks(links: LinkRef[] | undefined, managed: string[]): LinkRef[] {
  return (links ?? []).filter((l) => !managed.includes(l.relation));
}

export function linkTargets(links: LinkRef[] | undefined, relation: string): string[] {
  return (links ?? []).filter((l) => l.relation === relation).map((l) => l.target_id);
}

export function splitList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
