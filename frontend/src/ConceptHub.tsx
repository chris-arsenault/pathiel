import { Link, useSearchParams } from "react-router-dom";
import { itemHref } from "./api";
import { Fold, KindIcon, StateLabel } from "./components";
import { DIMENSION_LABEL } from "./library";
import { useSession } from "./sessionContext";
import { conceptIds, coverageHref, coverageLabel, type ConceptLink } from "./concepts";
import type { Instruction } from "./instruction";
import type { Document } from "./types";

type Props = { id: string; data: Instruction };

function Links({
  label,
  ids,
  data,
  aside = false,
}: {
  label: string;
  ids: string[];
  data: Instruction;
  aside?: boolean;
}) {
  const [params] = useSearchParams();
  const pathId = params.get("path");
  if (!ids.length) {
    return null;
  }
  return (
    <div className="route-links">
      <strong>{label}</strong>
      {[...new Set(ids)].map((id) => (
        <Link
          key={id}
          to={itemHref(id, pathId)}
          target={aside ? "_blank" : undefined}
          rel="noopener"
        >
          {data.items[id]?.title ?? id}
        </Link>
      ))}
    </div>
  );
}

function LessonConcepts({ doc, data }: { doc: Document; data: Instruction }) {
  const own = data.concept_links?.filter((l) => l.source_id === doc.id) ?? [];
  const ids = (role: string) => own.filter((l) => l.relation === role).map((l) => l.target_id);
  const teaches = ids("teaches");
  const assumes = ids("prerequisite");
  const examples = ids("demonstrates");
  const count = new Set([...teaches, ...assumes, ...examples]).size;
  if (count === 0) {
    return null;
  }
  return (
    <Fold label="Concepts in this lesson" count={count}>
      <div className="fold-rows">
        <Links label="Teaches" ids={teaches} data={data} aside />
        <Links label="Assumes" ids={assumes} data={data} aside />
        <Links label="Demonstrates" ids={examples} data={data} />
      </div>
    </Fold>
  );
}

/** The concepts behind one objective, a click away rather than a cloud of links under every line. */
export function ObjectiveConcepts({
  ids = [],
  items,
}: {
  ids?: string[];
  items?: Instruction["items"];
}) {
  const [params] = useSearchParams();
  const pathId = params.get("path");
  if (ids.length === 0) {
    return null;
  }
  return (
    <Fold label="Concepts" count={ids.length}>
      <div className="route-links">
        {ids.map((id) => (
          <Link key={id} to={itemHref(id, pathId)}>
            {items?.[id]?.title ?? id}
          </Link>
        ))}
      </div>
    </Fold>
  );
}

function Coverage({
  edges,
  data,
  resource = false,
}: {
  edges: ConceptLink[];
  data: Instruction;
  resource?: boolean;
}) {
  if (!edges.length) {
    return null;
  }
  return (
    <section className="doc-section">
      <h2>{resource ? "Concepts covered" : "Source passages and lectures"}</h2>
      <ul className="sources">
        {edges.map((l, i) => {
          const id = resource ? l.target_id : l.source_id;
          return (
            <li key={i}>
              <KindIcon kind={resource ? "concept" : "resource"} />
              <div className="row-main">
                <Link className="row-title" to={resource ? itemHref(id) : coverageHref(l)}>
                  {data.items[id]?.title ?? id}
                </Link>
                {l.explanation && <span className="row-sub">{l.explanation}</span>}
              </div>
              <Link to={coverageHref(l)}>{coverageLabel(l)}</Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ConceptSummary({ doc, data }: { doc: Document; data: Instruction | null }) {
  if (!data) {
    return null;
  }
  if (doc.data.type === "resource") {
    const edges =
      data.concept_links?.filter((l) => l.source_id === doc.id && l.relation === "covers") ?? [];
    return <Coverage data={data} edges={edges} resource />;
  }
  if (doc.data.type === "lesson" || doc.data.type === "worked_example") {
    return <LessonConcepts doc={doc} data={data} />;
  }
  return null;
}

function Understanding({ id, data }: Props) {
  const session = useSession();
  if (!session.isAuthenticated) {
    return null;
  }
  const evidence = data.understanding?.filter((u) => u.target_id === id) ?? [];
  return (
    <section className="doc-section">
      <h2>Your understanding</h2>
      {evidence.length ? (
        evidence.map((u) => (
          <div className="route-links" key={u.dimension}>
            {DIMENSION_LABEL[u.dimension]} <StateLabel state={u.state} />
          </div>
        ))
      ) : (
        <StateLabel state="none" />
      )}
    </section>
  );
}

export function ConceptHub({ id, data }: Props) {
  const edges = data.concept_links ?? [];
  const from = edges.filter((l) => l.source_id === id);
  const to = edges.filter((l) => l.target_id === id);
  const sources = (role: string) => to.filter((l) => l.relation === role).map((l) => l.source_id);
  const targets = (role: string) => from.filter((l) => l.relation === role).map((l) => l.target_id);
  const lessons = sources("teaches");
  const practice =
    data.practice?.filter((p) => p.concept_id === id).map((p) => p.assessment_id) ?? [];
  const checks = lessons
    .flatMap((lesson) => data.items[lesson]?.assessments ?? [])
    .filter((check) => !practice.includes(check));
  return (
    <div className="concept-hub">
      <Understanding id={id} data={data} />
      <Links label="Part of" ids={targets("part_of")} data={data} />
      <Links label="Constituent concepts" ids={sources("part_of")} data={data} />
      <Links label="Prerequisites" ids={targets("prerequisite")} data={data} />
      <Links label="Taught in" ids={lessons} data={data} />
      <Links label="Worked examples" ids={sources("demonstrates")} data={data} />
      <Coverage edges={to.filter((l) => l.relation === "covers")} data={data} />
      <Links label="Practice" ids={practice} data={data} />
      <Links label="Lesson checks" ids={checks} data={data} />
      {data.owners.flatMap((o) =>
        o.objectives
          .filter((goal) => goal.concept_ids?.includes(id))
          .map((goal) => (
            <div key={JSON.stringify([o.id, goal.id])} className="route-links">
              <Link to={itemHref(o.id)}>{o.title}</Link>
              {goal.text}
            </div>
          ))
      )}
    </div>
  );
}

export function ConceptRemediation({ id, data, objective }: Props & { objective?: string | null }) {
  const concepts = conceptIds(data, id, objective);
  return concepts.map((concept) => {
    const links =
      data.concept_links?.filter(
        (l) => l.target_id === concept && ["teaches", "demonstrates", "covers"].includes(l.relation)
      ) ?? [];
    if (!links.length && id === concept) {
      return null;
    }
    return (
      <div className="route-links" key={concept}>
        {id !== concept && (
          <Link to={itemHref(concept)}>{data.items[concept]?.title ?? concept}</Link>
        )}
        {links.map((l, i) => (
          <Link key={i} to={coverageHref(l)}>
            {data.items[l.source_id]?.title ?? l.source_id} {coverageLabel(l)}
          </Link>
        ))}
      </div>
    );
  });
}
