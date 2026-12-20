import type { PathConnection } from "./types";

type Connected = { id: string; connections?: PathConnection[] };

/** One entry in a list of paths: a single path, or a sequence with the paths that accompany it. */
export type PathGroup<T> = { steps: { path: T; step: number }[]; related: T[] };

function idsAt(path: Connected, ...positions: PathConnection["position"][]): string[] {
  return (path.connections ?? []).filter((c) => positions.includes(c.position)).map((c) => c.id);
}

/** Every listed path reachable through before and after connections, starting with this one. */
function sequenceOf<T extends Connected>(start: T, byId: Map<string, T>): T[] {
  const found = new Set([start]);
  for (const path of found) {
    for (const id of idsAt(path, "before", "after")) {
      const next = byId.get(id);
      if (next) found.add(next);
    }
  }
  return [...found];
}

/** One more than the longest run of paths before this one. Contradictory links do not loop. */
function stepOf<T extends Connected>(path: T, byId: Map<string, T>, seen: string[] = []): number {
  const earlier = idsAt(path, "before").flatMap((id) => {
    const previous = byId.get(id);
    return previous && !seen.includes(id) ? [stepOf(previous, byId, [...seen, path.id])] : [];
  });
  return 1 + Math.max(0, ...earlier);
}

/**
 * Paths that follow one another become one group in study order. A path with no sequence of its
 * own joins the first sequence it is related to. Relations never join two sequences or two single
 * paths, so loosely related subjects cannot chain into one group. Groups keep the listing's order.
 */
export function groupPaths<T extends Connected>(paths: T[]): PathGroup<T>[] {
  const byId = new Map(paths.map((p) => [p.id, p]));
  const groups: PathGroup<T>[] = [];
  const groupOf = new Map<string, PathGroup<T>>();
  for (const path of paths) {
    if (groupOf.has(path.id)) continue;
    const members = sequenceOf(path, byId);
    const steps = members
      .map((member) => ({ path: member, step: stepOf(member, byId) }))
      .sort((a, b) => a.step - b.step || paths.indexOf(a.path) - paths.indexOf(b.path));
    const group = { steps, related: [] };
    groups.push(group);
    members.forEach((member) => groupOf.set(member.id, group));
  }
  const isSequence = (group: PathGroup<T> | undefined) => (group?.steps.length ?? 0) > 1;
  return groups.filter((group) => {
    if (isSequence(group)) return true;
    const [{ path }] = group.steps;
    const host = idsAt(path, "related")
      .map((id) => groupOf.get(id))
      .find(isSequence);
    host?.related.push(path);
    return !host;
  });
}
