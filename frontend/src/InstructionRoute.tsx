import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import { itemHref } from "./api";
import { ErrorMessage, KindIcon, StateLabel } from "./components";
import { SourceItem } from "./ContentResources";
import { kindLabel, weakestState } from "./library";
import { useSession } from "./sessionContext";
import {
  alignedIds,
  assessmentScopes,
  guided,
  materialHref,
  placements,
  sectionHref,
  useInstruction,
  type Instruction,
  type InstructionSection,
  type Owner,
  type Placement,
} from "./instruction";
import type { Document } from "./types";

type RouteProps = { data: Instruction; topic: Owner; section: InstructionSection };

function Goals({ data, topic, ids }: { data: Instruction; topic: Owner; ids: string[] }) {
  const session = useSession();
  return topic.objectives
    .filter((o) => ids.includes(o.id))
    .map((o) => {
      const records =
        data.understanding?.filter((u) => u.target_id === topic.id && u.objective_id === o.id) ??
        [];
      return (
        <div className="route-goal" key={o.id}>
          <span>{o.text}</span>
          {session.isAuthenticated && (
            <StateLabel state={weakestState(records.map((r) => r.state))} />
          )}
        </div>
      );
    });
}

function Background({
  topic,
  section,
  aside,
}: Pick<RouteProps, "topic" | "section"> & { aside?: boolean }) {
  const [params] = useSearchParams();
  if (!section.prerequisites.length) {
    return null;
  }
  return (
    <div className="route-links">
      Suggested background
      {topic.sections
        .filter((s) => section.prerequisites.includes(s.id))
        .map((s) => (
          <Link
            key={s.id}
            target={aside ? "_blank" : undefined}
            rel="noopener"
            to={sectionHref(topic, s, params.get("path"))}
          >
            {s.title}
          </Link>
        ))}
    </div>
  );
}

function CheckLinks({ data, ids, label }: { data: Instruction; ids: string[]; label: string }) {
  if (!ids.length) {
    return null;
  }
  return (
    <div className="route-links">
      <ClipboardCheck size={15} />
      {label}
      {ids.map((id) => (
        <Link key={id} to={itemHref(id)}>
          {data.items[id]?.title ?? id}
        </Link>
      ))}
    </div>
  );
}

export function PathChecks({ ids }: { ids: string[] }) {
  const state = useInstruction(ids);
  if (!state.data) {
    return <ErrorMessage error={state.error} />;
  }
  return <CheckLinks data={state.data} ids={ids} label="Path assessments" />;
}

function materialLabel(p: Placement, data: Instruction) {
  const { material: m } = p;
  const role =
    m.role === "instruction" ? kindLabel(data.items[m.item_id]?.kind ?? "lesson") : m.role;
  const parent = m.lesson_id && data.items[m.lesson_id]?.title;
  const event = data.activity.find((a) => a.item_id === m.item_id)?.event;
  const status = event === "completed" ? "Studied" : event;
  return [role, m.required ? "Required" : "Supplementary", parent && "For " + parent, status]
    .filter(Boolean)
    .join(" · ");
}

function lessonChecks(p: Placement, data: Instruction) {
  return guided(p) ? data.items[p.material.item_id]?.assessments : undefined;
}

function MaterialRow({ p, data, aside }: { p: Placement; data: Instruction; aside: boolean }) {
  const [params] = useSearchParams();
  const { material: m, topic } = p;
  const item = data.items[m.item_id];
  const title = item?.title ?? m.item_id;
  const sources = topic.resources.filter((r) => r.resource_id === m.item_id);
  const label = materialLabel(p, data);
  const target = aside ? "_blank" : undefined;
  const checks = lessonChecks(p, data);
  if (sources.length) {
    return sources.map((source, i) => (
      <SourceItem key={i} use={source} fallbackTitle={title} label={label} target={target} />
    ));
  }
  return (
    <li>
      <KindIcon kind={item?.kind ?? "lesson"} />
      <div className="row-main">
        <Link
          className="row-title"
          to={materialHref(p, params.get("path"))}
          target={target}
          rel="noopener"
        >
          {title} {aside && <ArrowUpRight size={13} aria-label="Opens in new tab" />}
        </Link>
        <span className="route-meta">{label}</span>
        {checks && <CheckLinks data={data} ids={checks} label="Lesson checks" />}
      </div>
    </li>
  );
}

function MaterialList({
  data,
  entries,
  label,
  aside = false,
}: {
  data: Instruction;
  entries: Placement[];
  label: string;
  aside?: boolean;
}) {
  if (!entries.length) {
    return null;
  }
  return (
    <div>
      <h4>{label}</h4>
      <ol className="sources">
        {entries.map((p) => (
          <MaterialRow
            key={JSON.stringify([p.material.lesson_id, p.material.item_id])}
            data={data}
            p={p}
            aside={aside}
          />
        ))}
      </ol>
    </div>
  );
}

function StudySection({ topic, section, data }: RouteProps) {
  const all = section.materials.map((material) => ({ material, topic, section }));
  const required = [
    ...new Set(all.filter((p) => p.material.required).map((p) => p.material.item_id)),
  ];
  const completed = required.filter((id) =>
    data.activity.some((a) => a.item_id === id && a.event === "completed")
  );
  const session = useSession();
  const location = useLocation();
  const id = "section-" + section.id;
  useEffect(() => {
    if (location.hash === "#" + id) {
      document.getElementById(id)?.scrollIntoView();
    }
  }, [location, id]);
  const background = all.filter((p) => p.material.role === "prerequisite");
  const sequence = all.filter((p) => guided(p) && p.material.required);
  const supporting = all.filter((p) => !sequence.includes(p) && !background.includes(p));
  return (
    <section className="study-section" id={id}>
      <header>
        <span className="route-number">{topic.sections.indexOf(section) + 1}</span>
        <h3>{section.title}</h3>
        {session.isAuthenticated && required.length > 0 && (
          <span className="route-progress">
            Studied {completed.length} of {required.length} required items
          </span>
        )}
      </header>
      {section.description && <p>{section.description}</p>}
      <Goals data={data} topic={topic} ids={section.objective_ids} />
      <Background topic={topic} section={section} />
      <MaterialList data={data} entries={background} label="Prerequisites" />
      <MaterialList data={data} entries={sequence} label="Study in order" />
      <MaterialList data={data} entries={supporting} label="Supporting material" />
      <CheckLinks data={data} ids={section.assessments} label="Section assessments" />
    </section>
  );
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
  return (
    <section className="lesson-context">
      <div className="route-links">
        <Link to={sectionHref(topic, section, path)}>
          {topic.title} / {section.title}
        </Link>
        <span>
          Step {index + 1} of {order.length}
        </span>
      </div>
      <Goals data={data} topic={topic} ids={alignedIds(current)} />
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
        {children}
        {topic && topic.sections.length > 0 && (
          <div className="doc-section study-route">
            <h2>Study route</h2>
            {topic.sections.map((s) => (
              <StudySection key={s.id} data={data} topic={topic} section={s} />
            ))}
          </div>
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
