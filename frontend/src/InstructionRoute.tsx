import { type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorMessage, Fold } from "./components";
import {
  alignedIds,
  assessmentScopes,
  guided,
  materialHref,
  placements,
  sectionHref,
  useInstruction,
  type Instruction,
  type Placement,
} from "./instruction";
import { Background, CheckLinks, Goals, MaterialList } from "./RouteParts";
import { NextLesson, StudyRoute } from "./StudyRoute";
import type { Document } from "./types";

export function PathChecks({ ids }: { ids: string[] }) {
  const state = useInstruction(ids);
  if (!state.data) {
    return <ErrorMessage error={state.error} />;
  }
  return <CheckLinks data={state.data} ids={ids} label="Path assessments" />;
}

function LessonGuide({ current, data }: { current: Placement; data: Instruction }) {
  const { topic, section, material } = current;
  const [params] = useSearchParams();
  const path = params.get("path");
  const order = placements(topic).filter(guided);
  const index = order.findIndex((p) => p.section === section && p.material === material);
  const supports = placements(topic).filter(
    (p) =>
      p.section === section &&
      !guided(p) &&
      (!p.material.lesson_id || p.material.lesson_id === material.item_id)
  );
  const goalIds = alignedIds(current);
  const goalCount = topic.objectives.filter((o) => goalIds.includes(o.id)).length;
  const extraCount =
    goalCount + section.prerequisites.length + supports.length + section.assessments.length;

  return (
    <section className="lesson-context">
      <div className="lesson-context-bar">
        <div className="route-links">
          <Link to={sectionHref(topic, section, path)}>
            {topic.title} / {section.title}
          </Link>
          <span className="lesson-step-pill">
            Lesson {index + 1} of {order.length}
          </span>
        </div>
        {extraCount > 0 && (
          <Fold
            label="Goals & supporting material"
            count={goalCount || supports.length || undefined}
          >
            <div className="lesson-context-drawer">
              <Goals data={data} topic={topic} ids={goalIds} />
              <Background topic={topic} section={section} aside />
              <MaterialList
                data={data}
                entries={supports.filter((p) => p.material.role === "prerequisite")}
                label="Prerequisites"
                aside
              />
              <MaterialList
                data={data}
                entries={supports.filter((p) => p.material.role !== "prerequisite")}
                label="Alongside this lesson"
                aside
              />
              <CheckLinks data={data} ids={section.assessments} label="Section assessments" />
            </div>
          </Fold>
        )}
      </div>
    </section>
  );
}

function Navigation({ current, data }: { current: Placement; data: Instruction }) {
  const [params] = useSearchParams();
  const path = params.get("path");
  const order = placements(current.topic).filter(guided);
  const i = order.findIndex(
    (p) => p.material === current.material && p.section === current.section
  );
  const prev = order
    .slice(0, i)
    .reverse()
    .find((p) => p.material.required);
  const next = order.slice(i + 1).find((p) => p.material.required);
  const link = (p: Placement | undefined, label: string) =>
    p ? (
      <Link className="pos-link" to={materialHref(p, path)}>
        <span>
          <small>{label}</small>
          {data.items[p.material.item_id]?.title}
        </span>
      </Link>
    ) : (
      <Link to={sectionHref(current.topic, current.section, path)}>Topic route</Link>
    );
  if (!prev && !next) {
    return null;
  }
  return (
    <nav className="path-position" aria-label="Study order">
      {link(prev, "Previous")}
      {link(next, "Next")}
    </nav>
  );
}

function ContextLinks({ uses, data }: { uses: Placement[]; data: Instruction }) {
  if (!uses.length) {
    return null;
  }
  return (
    <section className="doc-section">
      <h2>In the curriculum</h2>
      {uses.map((p) => (
        <div
          className="route-links"
          key={JSON.stringify([p.topic.id, p.section.id, p.material.lesson_id])}
        >
          <Link to={sectionHref(p.topic, p.section)}>
            {p.topic.title} / {p.section.title}
          </Link>
          {p.material.role}
          {p.material.lesson_id && (
            <Link
              to={materialHref({
                ...p,
                material: { ...p.material, item_id: p.material.lesson_id },
              })}
            >
              {data.items[p.material.lesson_id]?.title}
            </Link>
          )}
          {guided(p) && <Link to={materialHref(p)}>Study here</Link>}
        </div>
      ))}
    </section>
  );
}

function AssessmentScope({ data, id }: { data: Instruction; id: string }) {
  const scopes = assessmentScopes(data, id);
  return (
    <div className="doc-section">
      <h2>Assessment scope</h2>
      {scopes.length
        ? scopes.map((s) => (
            <Link key={s.href} to={s.href}>
              {s.label}
            </Link>
          ))
        : "Standalone assessment"}
    </div>
  );
}

type RouteContent = { doc: Document; data: Instruction; children: ReactNode };

export function InstructionRoute({ doc, data, children }: RouteContent) {
  if (doc.data.type === "topic") {
    const topic = data.owners.find((o) => o.id === doc.id);
    return (
      <>
        {topic && <NextLesson topic={topic} data={data} />}
        {children}
        {topic && topic.sections.length > 0 && (
          <StudyRoute key={topic.id} topic={topic} data={data} />
        )}
      </>
    );
  }
  if (doc.data.type === "assessment" && data.items[doc.id]) {
    return (
      <>
        <AssessmentScope data={data} id={doc.id} />
        {children}
      </>
    );
  }
  return (
    <MaterialContext doc={doc} data={data}>
      {children}
    </MaterialContext>
  );
}

function MaterialContext({ doc, data, children }: RouteContent) {
  const [params] = useSearchParams();
  const uses = data.owners.flatMap(placements).filter((p) => p.material.item_id === doc.id);
  const selected = uses.find(
    (p) => p.topic.id === params.get("topic") && p.section.id === params.get("section")
  );
  const active = selected ?? uses.find(guided);
  const current = active && guided(active) ? active : null;
  return (
    <>
      {current && <LessonGuide current={current} data={data} />}
      <ContextLinks uses={uses.filter((p) => p !== current)} data={data} />
      {children}
      {current && <Navigation current={current} data={data} />}
    </>
  );
}
