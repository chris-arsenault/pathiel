import { ConceptRemediation } from "./ConceptHub";
import { Link } from "react-router-dom";
import { itemHref } from "./api";
import { ErrorMessage } from "./components";
import { DIMENSION_LABEL } from "./library";
import {
  alignedMaterials,
  alignedIds,
  materialHref,
  objectiveText,
  sectionHref,
  useInstruction,
  type Instruction,
  type Placement,
} from "./instruction";
import type { AttemptDetail, Target } from "./types";

function destinations(data: Instruction, p: Placement, id: string) {
  const { topic, section, material } = p;
  const links = [{ href: sectionHref(topic, section), title: section.title }];
  if (id !== material.item_id) {
    links.push({
      href: materialHref(p),
      title: data.items[material.item_id]?.title ?? material.item_id,
    });
  } else {
    const goals = alignedIds(p);
    const lessons = section.materials.filter(
      (m) => m.role === "instruction" && !m.lesson_id && m.item_id !== id
    );
    for (const lesson of lessons) {
      const belongs = material.lesson_id
        ? material.lesson_id === lesson.item_id
        : !goals.length || alignedIds({ ...p, material: lesson }).some((id) => goals.includes(id));
      if (belongs) {
        links.push({
          href: materialHref({ ...p, material: lesson }),
          title: data.items[lesson.item_id]?.title ?? lesson.item_id,
        });
      }
    }
  }
  return links;
}

export function StudyLinks({
  data,
  id,
  objective,
}: {
  data: Instruction | null;
  id: string;
  objective?: string | null;
}) {
  if (!data) {
    return null;
  }
  const matches = alignedMaterials(data, id, objective);
  const links = new Map(
    matches.flatMap((p) => destinations(data, p, id)).map((l) => [l.href, l.title])
  );

  return (
    <>
      <ConceptRemediation data={data} id={id} objective={objective} />
      {links.size > 0 && (
        <div className="route-links">
          {[...links].map(([href, title]) => (
            <Link key={href} to={href}>
              {title}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

type Result = { target: Target; strong: number; missed: number; pending: number; self: number };

function results(detail: AttemptDetail) {
  const groups = new Map<string, Result>();
  for (const q of detail.questions) {
    for (const target of q.question.data.targets ?? []) {
      const key = JSON.stringify([target.item_id, target.objective_id, target.dimension]);
      const row = groups.get(key) ?? { target, strong: 0, missed: 0, pending: 0, self: 0 };
      if (!q.evaluation) {
        row.pending++;
      } else if (q.evaluation.score < 0.8) {
        row.missed++;
      } else if (q.evaluation.source.kind === "self_assessment") {
        row.self++;
      } else {
        row.strong++;
      }
      groups.set(key, row);
    }
  }
  return [...groups];
}

function resultLabel(row: Result) {
  return [
    row.strong && row.strong + " strong",
    row.missed && row.missed + " to review",
    row.self && row.self + " self-rated",
    row.pending && row.pending + " ungraded",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function InstructionFeedback({ detail }: { detail: AttemptDetail }) {
  const rows = results(detail);
  const state = useInstruction(rows.map(([, r]) => r.target.item_id));
  if (!rows.length) {
    return null;
  }
  const data = state.data;
  return (
    <section className="doc-section route-results">
      <h2>Results by objective</h2>
      <ErrorMessage error={state.error} />
      {rows.map(([key, row]) => {
        const { item_id: id, objective_id: objective, dimension } = row.target;
        const label =
          objectiveText(data, id, objective) ?? objective ?? data?.items[id]?.title ?? id;
        return (
          <div className="route-result" key={key}>
            <div className="row-main">
              <Link to={itemHref(id)}>{label}</Link>
              <StudyLinks data={data} id={id} objective={objective} />
            </div>
            <span>
              {DIMENSION_LABEL[dimension]} · {resultLabel(row)}
            </span>
          </div>
        );
      })}
    </section>
  );
}
