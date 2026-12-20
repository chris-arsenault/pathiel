import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { contentApi, itemHref, pathHref } from "./api";
import { ErrorMessage, Fold, KindIcon, Loading } from "./components";
import { useFolds, useToggled, type Toggle } from "./folds";
import { useLoad } from "./hooks";
import { depthLabel, KIND_PLURAL, loadPath } from "./library";
import {
  byKind,
  collections,
  kindCounts,
  routeTopics,
  topicItemIds,
  unlisted,
  type Collection,
  type KindGroup,
} from "./libraryTree";
import { groupPaths } from "./pathGroups";
import type { ContentKind, PathDetail, Summary } from "./types";

/** A kind's list starts open when it is short enough to read at a glance. */
const GLANCE = 8;

type Folds = { open: string[]; toggle: Toggle };

function Leaves({ items }: { items: Summary[] }) {
  return (
    <ul className="tree-leaves">
      {items.map((i) => (
        <li key={i.id}>
          <KindIcon kind={i.kind} size={14} />
          <Link to={i.kind === "path" ? pathHref(i.id) : itemHref(i.id)}>{i.title}</Link>
          {i.summary && <span className="tree-note">{i.summary}</span>}
        </li>
      ))}
    </ul>
  );
}

function KindGroups({ groups }: { groups: KindGroup[] }) {
  return (
    <div className="tree-kinds">
      {groups.map((g) => (
        <Fold
          key={g.kind}
          label={KIND_PLURAL[g.kind]}
          count={g.items.length}
          open={g.items.length <= GLANCE}
        >
          <Leaves items={g.items} />
        </Fold>
      ))}
    </div>
  );
}

/** One expandable row. Its children mount only while it is open, so closed branches cost nothing. */
function Node({
  id,
  folds,
  className = "",
  head,
  children,
}: {
  id: string;
  folds: Folds;
  className?: string;
  head: React.ReactNode;
  children: React.ReactNode;
}) {
  const open = folds.open.includes(id);
  const toggled = useToggled(id, folds.toggle);
  return (
    <details className={`tree-node ${className}`} open={open} onToggle={toggled}>
      <summary>
        <ChevronRight size={15} className="tree-chevron" aria-hidden="true" />
        {head}
      </summary>
      {open && <div className="tree-children">{children}</div>}
    </details>
  );
}

function TopicNode({
  topic,
  path,
  byId,
  folds,
}: {
  topic: PathDetail["topics"][number];
  path: string;
  byId: Map<string, Summary>;
  folds: Folds;
}) {
  const items = topicItemIds(topic.data).flatMap((id) => byId.get(id) ?? []);
  const groups = byKind(items);
  const head = (
    <>
      <KindIcon kind="topic" size={15} />
      <span className="tree-text">
        <Link to={`${itemHref(topic.id)}?path=${encodeURIComponent(path)}`}>{topic.title}</Link>
        <span className="tree-meta">
          {[depthLabel(topic.data.depth), kindCounts(groups)].filter(Boolean).join(" · ")}
        </span>
      </span>
    </>
  );
  return (
    <Node id={`${path}/${topic.id}`} folds={folds} head={head}>
      {groups.length > 0 ? (
        <KindGroups groups={groups} />
      ) : (
        <p className="tree-empty">This topic lists nothing yet.</p>
      )}
    </Node>
  );
}

/** A collection's paths with their topics in study order, then whatever no topic lists. */
function Routes({
  collection,
  byId,
  folds,
}: {
  collection: Collection;
  byId: Map<string, Summary>;
  folds: Folds;
}) {
  const ids = collection.paths.map((p) => p.id);
  const state = useLoad(() => Promise.all(ids.map(loadPath)), `tree:${ids.join(",")}`);
  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load this collection."} />;
  }
  const ordered = groupPaths(
    state.data.map((detail) => ({
      id: detail.document.id,
      connections: detail.connections,
      detail,
    }))
  ).flatMap((g) => [...g.steps.map((s) => s.path.detail), ...g.related.map((p) => p.detail)]);
  const rest = byKind(unlisted(collection, state.data));
  return (
    <>
      {ordered.map((path) => (
        <div className="tree-path" key={path.document.id}>
          <div className="tree-path-head">
            <KindIcon kind="path" size={14} />
            <span>Learning path</span>
            <Link to={pathHref(path.document.id)}>{path.document.title}</Link>
          </div>
          {routeTopics(path).map((t) => (
            <TopicNode key={t.id} topic={t} path={path.document.id} byId={byId} folds={folds} />
          ))}
        </div>
      ))}
      {rest.length > 0 && (
        <Node
          id={`${collection.id}/unlisted`}
          folds={folds}
          head={
            <span className="tree-text">
              <span>Not listed under a topic</span>
              <span className="tree-meta">{kindCounts(rest)}</span>
            </span>
          }
        >
          <KindGroups groups={rest} />
        </Node>
      )}
    </>
  );
}

function CollectionNode({
  collection,
  kind,
  byId,
  folds,
}: {
  collection: Collection;
  kind: string;
  byId: Map<string, Summary>;
  folds: Folds;
}) {
  const shown = kind ? collection.items.filter((i) => i.kind === kind) : collection.items;
  const head = (
    <span className="tree-text">
      <span className="tree-title">{collection.title}</span>
      <span className="tree-meta">{kindCounts(byKind(shown, kind ? [] : ["path"]))}</span>
    </span>
  );
  let children = <Leaves items={shown} />;
  if (!kind) {
    children =
      collection.paths.length > 0 ? (
        <Routes collection={collection} byId={byId} folds={folds} />
      ) : (
        <KindGroups groups={byKind(shown)} />
      );
  }
  return (
    <Node id={collection.id} folds={folds} className="tree-collection" head={head}>
      {children}
    </Node>
  );
}

/**
 * The library as a tree: collections, then each path's topics in study order, then what a topic
 * lists. With a kind chosen, each collection opens straight onto its items of that kind.
 */
export function LibraryTree({ items, kind }: { items: Summary[]; kind: ContentKind | "" }) {
  const packages = useLoad(() => contentApi.packages().catch(() => []), "packages");
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const groups = useMemo(
    () =>
      collections(items, packages.data ?? []).filter(
        (c) => !kind || c.items.some((i) => i.kind === kind)
      ),
    [items, packages.data, kind]
  );
  // What the reader opened stays open as they change kind. A lone collection opens by itself.
  const lone = groups.length === 1 ? groups[0].id : null;
  const folds = useFolds("knowledge", () => [], lone);
  return (
    <div className="tree">
      {groups.map((c) => (
        <CollectionNode key={c.id} collection={c} kind={kind} byId={byId} folds={folds} />
      ))}
    </div>
  );
}
