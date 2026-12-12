import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { displayKind, operation } from "./api";
import { useLoad } from "./hooks";
import { ContentRow, Empty, ErrorMessage, Loading, PageHeading, Panel } from "./components";
import type { Summary } from "./types";

const KINDS = [
  "",
  "topic",
  "lesson",
  "concept",
  "term",
  "article",
  "worked_example",
  "resource",
  "assessment",
];

function updateQueryParams(prev: URLSearchParams, query: string, kind: string): URLSearchParams {
  const next = new URLSearchParams(prev);
  if (query) {
    next.set("q", query);
  } else {
    next.delete("q");
  }
  if (kind) {
    next.set("kind", kind);
  } else {
    next.delete("kind");
  }
  return next;
}

export function KnowledgePage() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [kind, setKind] = useState(params.get("kind") ?? "");
  const [committed, setCommitted] = useState(query);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCommitted(query);
      setParams((prev) => updateQueryParams(prev, query, kind), { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [query, kind, setParams]);

  const state = useLoad(
    () => operation<Summary[]>("search_knowledge", { query: committed, kind: kind || null }),
    `search:${committed}:${kind}`
  );
  const results = state.data ?? [];

  return (
    <>
      <PageHeading
        eyebrow="Reference library"
        title="Knowledge"
        description="Search the internal body of knowledge, course material, terminology, papers and external resources."
      />
      <div className="search-toolbar">
        <div className="search-input">
          <Search size={20} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search concepts, papers, lessons…"
            aria-label="Search knowledge"
          />
        </div>
        <select aria-label="Content type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k ? displayKind(k) : "All content types"}
            </option>
          ))}
        </select>
      </div>
      <ErrorMessage error={state.error} />
      {state.loading ? (
        <Loading />
      ) : (
        <Panel
          title={committed ? `Results for “${committed}”` : "Browse knowledge"}
          subtitle={`${results.length} results`}
        >
          {results.length > 0 ? (
            results.map((item) => <ContentRow key={item.id} item={item} />)
          ) : (
            <Empty>No matching content. Try another query or import a package.</Empty>
          )}
        </Panel>
      )}
    </>
  );
}
