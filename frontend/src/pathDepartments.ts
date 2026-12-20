import { humanizeId } from "./library";
import { groupPaths, type PathGroup } from "./pathGroups";
import type { PackageSummary, PathConnection } from "./types";

type Listed = { id: string; connections?: PathConnection[] };

/** Paths listed together under one name, the way a university lists its departments' courses. */
export type Department<T> = { name: string; groups: PathGroup<T>[] };

/** The name an author gave a collection, else its identifier in words. */
function collectionName(id: string | undefined, packages: PackageSummary[]): string {
  if (!id) {
    return "Other paths";
  }
  const authored = packages.find((p) => p.id === id)?.title;
  return authored && authored !== id ? authored : humanizeId(id);
}

function joinNames(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
}

/**
 * Each group of paths, a sequence with its related paths or a single path, belongs to the
 * department named by the collections its paths come from. Groups that come to the same name
 * share a department. Departments are listed by name.
 */
export function departmentsOf<T extends Listed>(
  paths: T[],
  collectionOf: Map<string, string>,
  packages: PackageSummary[]
): Department<T>[] {
  const byName = new Map<string, PathGroup<T>[]>();
  for (const group of groupPaths(paths)) {
    const members = [...group.steps.map((s) => s.path), ...group.related];
    const name = joinNames([
      ...new Set(members.map((p) => collectionName(collectionOf.get(p.id), packages))),
    ]);
    byName.set(name, [...(byName.get(name) ?? []), group]);
  }
  return [...byName]
    .map(([name, groups]) => ({ name, groups }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
