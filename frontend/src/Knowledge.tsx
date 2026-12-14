import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigationType, useSearchParams } from "react-router-dom";
import { Search, X } from "lucide-react";
import { itemHref, pathHref } from "./api";
import { useLoad, useParamSetter } from "./hooks";
import { Empty, ErrorMessage, KindIcon, Loading, PageHeader, Tag } from "./components";
import { useCrumbs } from "./crumbs";
import { KIND_PLURAL, kindLabel, loadLibrary, refreshLibrary, searchAll } from "./library";
import { LibraryTree } from "./LibraryTree";
import { KIND_ORDER } from "./libraryTree";
import { useSession } from "./sessionContext";
import type { ContentKind, Summary } from "./types";

function setParam(params: URLSearchParams, key: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) {
    next.set(key, value);
  } else {
    next.delete(key);
  }
  return next;
}

function emptyText(query: string, tag: string, kind: string, canAuthor: boolean): string {
  if (!query && !tag && !kind) {
    return canAuthor
      ? "The library is empty. Add content from Authoring."
      : "The library is empty.";
  }
  const parts = ["Nothing matches"];
  if (query) {
    parts.push(`“${query}”`);
  }
  if (kind) {
    parts.push(`among ${kindLabel(kind).toLowerCase()}s`);
  }
  return `${parts.join(" ")}.`;
}

function ResultRow({ item }: { item: Summary }) {
  const href = item.kind === "path" ? pathHref(item.id) : itemHref(item.id);
  return (
    <li className="row">
      <KindIcon kind={item.kind} />
      <div className="row-main">
        <Link className="row-title" to={href}>
          {item.title}
        </Link>
        {item.summary && <span className="row-sub truncate">{item.summary}</span>}
      </div>
      <span className="row-tags">
        {(item.tags ?? []).slice(0, 3).map((t) => (
          <Tag key={t}>{t}</Tag>
        ))}
      </span>
    </li>
  );
}

function Facets({
  counts,
  total,
  kind,
  onKind,
}: {
  counts: Map<string, number>;
  total: number;
  kind: string;
  onKind: (k: string) => void;
}) {
  const kinds = KIND_ORDER.filter((k) => counts.get(k));
  return (
    <div className="facets" role="group" aria-label="Filter by type">
      <button type="button" aria-pressed={!kind} onClick={() => onKind("")}>
        All <span className="count">{total}</span>
      </button>
      {kinds.map((k) => (
        <button type="button" key={k} aria-pressed={kind === k} onClick={() => onKind(k)}>
          {KIND_PLURAL[k]} <span className="count">{counts.get(k)}</span>
        </button>
      ))}
    </div>
  );
}

function Grouped({ items }: { items: Summary[] }) {
  return (
    <>
      {KIND_ORDER.map((k) => {
        const group = items.filter((i) => i.kind === k);
        if (group.length === 0) {
          return null;
        }
        return (
          <section key={k} className="result-group" aria-label={KIND_PLURAL[k]}>
            <h2 className="group-title">
              {KIND_PLURAL[k]} <span className="count">{group.length}</span>
            </h2>
            <ul className="list">
              {group.map((i) => (
                <ResultRow key={i.id} item={i} />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

/**
 * The search box's text, kept in step with `?q=`: typing updates the URL after a pause, and a
 * query arriving from elsewhere (the global search) replaces the text without fighting the input.
 */
function useLibraryQuery() {
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [seenUrlQuery, setSeenUrlQuery] = useState(urlQuery);
  const committed = useDebounced(query.trim(), 250);
  if (urlQuery !== seenUrlQuery) {
    setSeenUrlQuery(urlQuery);
    if (urlQuery !== committed) {
      setQuery(urlQuery);
    }
  }
  useEffect(() => {
    setParams((prev) => setParam(prev, "q", committed), { replace: true });
  }, [committed, setParams]);
  return { query, setQuery, committed };
}

function TagFilter({ tag, onClear }: { tag: string; onClear: () => void }) {
  if (!tag) {
    return null;
  }
  return (
    <div className="active-filters">
      Tagged <Tag>{tag}</Tag>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>
        <X size={13} /> Clear
      </button>
    </div>
  );
}

function Results({ items, ranked, empty }: { items: Summary[]; ranked: boolean; empty: string }) {
  if (items.length === 0) {
    return <Empty>{empty}</Empty>;
  }
  if (!ranked) {
    return <Grouped items={items} />;
  }
  return (
    <ul className="list">
      {items.map((i) => (
        <ResultRow key={i.id} item={i} />
      ))}
    </ul>
  );
}

function Listing({
  loading,
  tree,
  all,
  shown,
  kind,
  ranked,
  empty,
}: {
  loading: boolean;
  tree: boolean;
  all: Summary[];
  shown: Summary[];
  kind: string;
  ranked: boolean;
  empty: string;
}) {
  if (loading) {
    return <Loading label="Searching" />;
  }
  if (tree) {
    return <LibraryTree items={all} kind={kind as ContentKind | ""} />;
  }
  return <Results items={shown} ranked={ranked} empty={empty} />;
}

function countByKind(items: Summary[]): Map<string, number> {
  const m = new Map<string, number>();
  items.forEach((i) => m.set(i.kind, (m.get(i.kind) ?? 0) + 1));
  return m;
}

export function KnowledgePage() {
  useCrumbs();
  const session = useSession();
  const [params] = useSearchParams();
  const kind = params.get("kind") ?? "";
  const tag = params.get("tag") ?? "";
  const { query, setQuery, committed } = useLibraryQuery();
  const setKind = useParamSetter("kind");
  const setTag = useParamSetter("tag");
  const clearTag = useCallback(() => setTag(""), [setTag]);
  // Without a query the page browses the whole index; with one it lists what matches.
  const browsing = !committed && !tag;
  // Opening the page reads the index anew. Coming back to it keeps the index, and the tree, as left.
  const arriving = useRef(useNavigationType() !== "POP");
  const state = useLoad(() => {
    if (!browsing) {
      return searchAll({ query: committed, tag: tag || null });
    }
    const fresh = arriving.current;
    arriving.current = false;
    return fresh ? refreshLibrary() : loadLibrary();
  }, `search:${committed}:${tag}`);
  const all = useMemo(() => state.data ?? [], [state.data]);
  const counts = useMemo(() => countByKind(all), [all]);
  const shown = kind ? all.filter((i) => i.kind === kind) : all;

  return (
    <div className="page">
      <PageHeader title="Knowledge" />
      <div className="library-search">
        <Search size={17} aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search concepts, lessons, sources…"
          aria-label="Search the library"
        />
      </div>
      <Facets counts={counts} total={all.length} kind={kind} onKind={setKind} />
      <TagFilter tag={tag} onClear={clearTag} />
      <ErrorMessage error={state.error} />
      <Listing
        loading={state.loading}
        tree={browsing && all.length > 0}
        all={all}
        shown={shown}
        kind={kind}
        ranked={Boolean(committed)}
        empty={emptyText(committed, tag, kind, session.canAuthor)}
      />
    </div>
  );
}
