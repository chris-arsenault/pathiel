import { useCallback, useEffect } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import { KindIcon } from "./components";
import { useFolds, useToggled, type Toggle } from "./folds";
import { useSession } from "./sessionContext";
import {
  guided,
  materialHref,
  placements,
  type Instruction,
  type Owner,
  type Placement,
} from "./instruction";
import { Background, CheckLinks, Goals, MaterialList, type RouteProps } from "./RouteParts";

function counted(n: number, one: string) {
  if (n === 0) {
    return "";
  }
  return n + " " + one + (n === 1 ? "" : "s");
}

type SectionProps = RouteProps & { open: boolean; onToggle: Toggle };

function StudySection({ topic, section, data, open, onToggle }: SectionProps) {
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
  const toggled = useToggled(section.id, onToggle);
  const background = all.filter((p) => p.material.role === "prerequisite");
  const sequence = all.filter((p) => guided(p) && p.material.required);
  const supporting = all.filter((p) => !sequence.includes(p) && !background.includes(p));
  const contents = [
    counted(sequence.length, "lesson"),
    counted(background.length, "prerequisite"),
    counted(supporting.length, "supporting item"),
    counted(section.assessments.length, "assessment"),
  ].filter(Boolean);
  return (
    <details className="study-section" id={id} open={open} onToggle={toggled}>
      <summary>
        <span className="route-number">{topic.sections.indexOf(section) + 1}</span>
        <h3>{section.title}</h3>
        <ChevronDown size={18} className="route-chevron" aria-hidden="true" />
        {section.description && <span className="route-description">{section.description}</span>}
        <span className="route-contents">
          {contents.join(" · ")}
          {session.isAuthenticated && required.length > 0 && (
            <span className="route-progress">
              Studied {completed.length} of {required.length} required items
            </span>
          )}
        </span>
      </summary>
      <div className="study-body">
        <Goals data={data} topic={topic} ids={section.objective_ids} concepts />
        <Background topic={topic} section={section} />
        <MaterialList data={data} entries={background} label="Prerequisites" />
        <MaterialList data={data} entries={sequence} label="Study in order" />
        <MaterialList data={data} entries={supporting} label="Supporting material" folded />
        <CheckLinks data={data} ids={section.assessments} label="Section assessments" />
      </div>
    </details>
  );
}

/** The next required lesson, stated above the overview so nobody scrolls to find where to go. */
export function NextLesson({ topic, data }: { topic: Owner; data: Instruction }) {
  const [params] = useSearchParams();
  const order = placements(topic).filter((p) => guided(p) && p.material.required);
  const studied = (p: Placement) =>
    data.activity.some((a) => a.item_id === p.material.item_id && a.event === "completed");
  const next = order.find((p) => !studied(p));
  if (!next) {
    return null;
  }
  return (
    <div className="lesson-check-banner">
      <div className="lesson-check-info">
        <KindIcon kind="lesson" size={15} />
        <span>
          Lesson {order.indexOf(next) + 1} of {order.length} ·{" "}
          <strong>{data.items[next.material.item_id]?.title ?? next.material.item_id}</strong>
        </span>
      </div>
      <Link className="btn btn-primary btn-sm" to={materialHref(next, params.get("path"))}>
        {order.some(studied) ? "Continue" : "Start"} <ArrowRight size={14} />
      </Link>
    </div>
  );
}

function hashSection(hash: string) {
  return hash.startsWith("#section-") ? hash.slice("#section-".length) : null;
}

/** The first section with a required item still to study, else the first section. */
function unfinished(topic: Owner, data: Instruction) {
  const done = new Set(data.activity.filter((a) => a.event === "completed").map((a) => a.item_id));
  const next = topic.sections.find((s) =>
    s.materials.some((m) => m.required && !done.has(m.item_id))
  );
  return (next ?? topic.sections[0]).id;
}

export function StudyRoute({ topic, data }: { topic: Owner; data: Instruction }) {
  const target = hashSection(useLocation().hash);
  // A link to a section opens that section; otherwise an untouched route opens where study resumes.
  const { open, toggle, choose } = useFolds(
    `topic:${topic.id}`,
    () => [target ?? unfinished(topic, data)],
    target
  );
  const ids = topic.sections.map((s) => s.id);
  const allOpen = ids.every((id) => open.includes(id));
  const toggleAll = useCallback(() => choose(allOpen ? [] : ids), [allOpen, ids, choose]);
  return (
    <div className="doc-section study-route">
      <div className="route-head">
        <h2>Study route</h2>
        {ids.length > 1 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>
      {topic.sections.map((s) => (
        <StudySection
          key={s.id}
          data={data}
          topic={topic}
          section={s}
          open={open.includes(s.id)}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}
