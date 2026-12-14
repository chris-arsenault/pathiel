import { humanizeId, kindLabel, KIND_PLURAL } from "./library";
import type { ContentKind, PackageSummary, PathDetail, Summary, TopicData } from "./types";

/** The order kinds are read in wherever the library is browsed. */
export const KIND_ORDER: ContentKind[] = [
  "topic",
  "lesson",
  "worked_example",
  "concept",
  "term",
  "article",
  "widget",
  "resource",
  "assessment",
  "path",
];

export type Collection = { id: string; title: string; items: Summary[]; paths: Summary[] };
export type KindGroup = { kind: ContentKind; items: Summary[] };

/**
 * A collection is named by its author. Where the only name on record is its identifier, the
 * path it holds says what it is about.
 */
function collectionTitle(id: string, paths: Summary[], packages: PackageSummary[]): string {
  const authored = packages.find((p) => p.id === id)?.title;
  if (authored && authored !== id) {
    return authored;
  }
  return paths.length === 1 ? paths[0].title : humanizeId(id);
}

/** The library as its collections, each holding every item published in it. */
export function collections(items: Summary[], packages: PackageSummary[]): Collection[] {
  const byId = new Map<string, Summary[]>();
  for (const item of items) {
    const id = item.package_id ?? "";
    byId.set(id, [...(byId.get(id) ?? []), item]);
  }
  return [...byId]
    .map(([id, members]) => {
      const paths = members.filter((i) => i.kind === "path");
      return { id, title: collectionTitle(id, paths, packages), items: members, paths };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Items in reading order of kind, leaving out the kinds a caller shows elsewhere. */
export function byKind(items: Summary[], skip: ContentKind[] = []): KindGroup[] {
  return KIND_ORDER.filter((k) => !skip.includes(k))
    .map((kind) => ({ kind, items: items.filter((i) => i.kind === kind) }))
    .filter((g) => g.items.length > 0);
}

/** "18 topics · 26 lessons · 1 article" */
export function kindCounts(groups: KindGroup[]): string {
  return groups
    .map((g) => {
      const name = g.items.length === 1 ? kindLabel(g.kind) : KIND_PLURAL[g.kind];
      return g.items.length + " " + name.toLowerCase();
    })
    .join(" · ");
}

/** Everything a topic lists: its materials, section materials, sources, assessments and concepts. */
export function topicItemIds(topic: TopicData): string[] {
  const sections = topic.sections ?? [];
  return [
    ...new Set([
      ...topic.materials,
      ...sections.flatMap((s) => s.materials.map((m) => m.item_id)),
      ...topic.objectives.flatMap((o) => o.concept_ids ?? []),
      ...topic.resources.map((r) => r.resource_id),
      ...topic.assessments,
      ...sections.flatMap((s) => s.assessments),
    ]),
  ];
}

/** A path's topics in study order: the primary route, then each branch. */
export function routeTopics(path: PathDetail): PathDetail["topics"] {
  const order = [
    ...path.document.data.primary,
    ...path.document.data.branches.flatMap((b) => b.topics),
  ];
  return [...new Set(order)].flatMap((id) => path.topics.find((t) => t.id === id) ?? []);
}

/** What a collection publishes that none of its paths' topics lists, so nothing is unreachable. */
export function unlisted(collection: Collection, paths: PathDetail[]): Summary[] {
  const listed = new Set(
    paths.flatMap((p) => p.topics.flatMap((t) => [t.id, ...topicItemIds(t.data)]))
  );
  return collection.items.filter((i) => i.kind !== "path" && !listed.has(i.id));
}
