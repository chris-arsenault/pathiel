import { useEffect, useMemo } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Fold, KindIcon } from "./components";
import { useFolds, useToggled, type Toggle } from "./folds";
import { useSession } from "./sessionContext";
import {
  guided,
  materialHref,
  placements,
  type Instruction,
  type InstructionSection,
  type Owner,
  type Placement,
} from "./instruction";
import {
  Background,
  CheckLinks,
  Goals,
  LessonCardCta,
  LessonSequence,
  LessonStepBadge,
  MaterialList,
  type RouteProps,
} from "./RouteParts";

function counted(n: number, one: string) {
  if (n === 0) {
    return "";
  }
  return n + " " + one + (n === 1 ? "" : "s");
}

function coveredConceptIds(
  topic: Owner,
  section: InstructionSection,
  lessons: Placement[],
  data: Instruction
): Set<string> {
  const covered = new Set<string>();
  for (const obj of topic.objectives) {
    if (section.objective_ids.includes(obj.id)) {
      for (const cid of obj.concept_ids ?? []) {
        covered.add(cid);
      }
    }
  }
  const lessonIds = new Set(lessons.map((p) => p.material.item_id));
  for (const link of data.concept_links ?? []) {
    if (link.relation === "teaches" && lessonIds.has(link.source_id)) {
      covered.add(link.target_id);
    }
  }
  return covered;
}

function partitionSectionMaterials(topic: Owner, section: InstructionSection, data: Instruction) {
  const all = section.materials.map((material) => ({ material, topic, section }));
  const lessons = all.filter((p) => guided(p));
  const covered = coveredConceptIds(topic, section, lessons, data);
  const background = all.filter((p) => !guided(p) && p.material.role === "prerequisite");
  const supporting = all.filter(
    (p) =>
      !lessons.includes(p) &&
      !background.includes(p) &&
      !(p.material.role === "reference" && covered.has(p.material.item_id))
  );
  return { all, lessons, background, supporting };
}

function SectionBackseat({
  topic,
  section,
  data,
  background,
  supporting,
  compact = false,
}: RouteProps & { background: Placement[]; supporting: Placement[]; compact?: boolean }) {
  const goalCount = topic.objectives.filter((o) => section.objective_ids.includes(o.id)).length;
  const hasAny =
    goalCount > 0 ||
    section.prerequisites.length > 0 ||
    background.length > 0 ||
    supporting.length > 0;
  if (!hasAny) {
    return null;
  }
  return (
    <div className={compact ? "study-backseat is-compact" : "study-backseat"}>
      <Background topic={topic} section={section} />
      <div className="study-backseat-folds">
        {goalCount > 0 && (
          <Fold label="Objectives & concepts" count={goalCount}>
            <div className="study-goals-list">
              <Goals data={data} topic={topic} ids={section.objective_ids} concepts />
            </div>
          </Fold>
        )}
        <MaterialList data={data} entries={background} label="Prerequisites" folded />
        <MaterialList data={data} entries={supporting} label="Supporting material" folded />
      </div>
    </div>
  );
}

function useSectionHashScroll(domId: string) {
  const location = useLocation();
  useEffect(() => {
    if (location.hash === "#" + domId) {
      document.getElementById(domId)?.scrollIntoView();
    }
  }, [location, domId]);
}

function FlatSectionLesson({
  topic,
  section,
  data,
  lesson,
  stepNumber,
  isNext,
  background,
  supporting,
}: RouteProps & {
  lesson: Placement;
  stepNumber: number;
  isNext: boolean;
  background: Placement[];
  supporting: Placement[];
}) {
  const [params] = useSearchParams();
  const domId = "section-" + section.id;
  useSectionHashScroll(domId);

  const item = data.items[lesson.material.item_id];
  const title = item?.title ?? section.title;
  const studied = data.activity.some(
    (a) => a.item_id === lesson.material.item_id && a.event === "completed"
  );
  const href = materialHref(lesson, params.get("path"));
  const checks = useMemo(
    () => [...new Set([...(item?.assessments ?? []), ...section.assessments])],
    [item?.assessments, section.assessments]
  );
  const cardCls = [
    "route-lesson-card",
    "route-flat-lesson",
    studied ? "is-studied" : "",
    isNext ? "is-next" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <li className={cardCls} id={domId}>
      <div className="flat-lesson-top">
        <LessonStepBadge index={stepNumber - 1} studied={studied} />
        <div className="lesson-card-main">
          <div className="lesson-card-title-row">
            <Link className="lesson-card-title" to={href}>
              {title}
            </Link>
            {!lesson.material.required && <span className="lesson-optional-pill">Optional</span>}
          </div>
          {section.description && <p className="flat-lesson-desc">{section.description}</p>}
          {checks.length > 0 && <CheckLinks data={data} ids={checks} label="Lesson check" />}
        </div>
        <LessonCardCta href={href} studied={studied} isNext={isNext} />
      </div>
      <SectionBackseat
        data={data}
        topic={topic}
        section={section}
        background={background}
        supporting={supporting}
        compact
      />
    </li>
  );
}

type SectionProps = RouteProps & { open: boolean; onToggle: Toggle };

function StudySection({ topic, section, data, open, onToggle }: SectionProps) {
  const { all, lessons, background, supporting } = partitionSectionMaterials(topic, section, data);
  const required = [
    ...new Set(all.filter((p) => p.material.required).map((p) => p.material.item_id)),
  ];
  const completed = required.filter((id) =>
    data.activity.some((a) => a.item_id === id && a.event === "completed")
  );
  const session = useSession();
  const domId = "section-" + section.id;
  useSectionHashScroll(domId);
  const toggled = useToggled(section.id, onToggle);
  const contents = [
    counted(lessons.length, "lesson"),
    counted(section.assessments.length, "assessment"),
    counted(background.length, "prerequisite"),
    counted(supporting.length, "supporting item"),
  ].filter(Boolean);
  return (
    <details className="study-section" id={domId} open={open} onToggle={toggled}>
      <summary>
        <span className="route-number">{topic.sections.indexOf(section) + 1}</span>
        <div className="study-summary-head">
          <h3>{section.title}</h3>
          <span className="route-contents">
            {contents.join(" · ")}
            {session.isAuthenticated && required.length > 0 && (
              <span className="route-progress">
                · {completed.length}/{required.length} studied
              </span>
            )}
          </span>
        </div>
        <ChevronDown size={17} className="route-chevron" aria-hidden="true" />
        {section.description && <span className="route-description">{section.description}</span>}
      </summary>
      <div className="study-body">
        <LessonSequence data={data} entries={lessons} />
        <CheckLinks data={data} ids={section.assessments} label="Section assessments" />
        <SectionBackseat
          data={data}
          topic={topic}
          section={section}
          background={background}
          supporting={supporting}
        />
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
    <div className="lesson-check-banner next-lesson-banner">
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

/** The first collapsible section with a required item still to study, else the first collapsible one. */
function unfinished(sections: InstructionSection[], data: Instruction) {
  if (sections.length === 0) {
    return "";
  }
  const done = new Set(data.activity.filter((a) => a.event === "completed").map((a) => a.item_id));
  const next = sections.find((s) => s.materials.some((m) => m.required && !done.has(m.item_id)));
  return (next ?? sections[0]).id;
}

function lessonCountSummary(topic: Owner): string {
  const all = placements(topic).filter(guided);
  if (all.length === 0) {
    return "";
  }
  const core = all.filter((p) => p.material.required).length;
  const optional = all.length - core;
  if (optional > 0 && core > 0) {
    return `${core} core · ${optional} optional`;
  }
  return String(all.length);
}

type PreparedSection = ReturnType<typeof partitionSectionMaterials> & {
  section: InstructionSection;
};

function StudyRouteItems({
  prepared,
  topic,
  data,
  nextLessonId,
  open,
  onToggle,
}: {
  prepared: PreparedSection[];
  topic: Owner;
  data: Instruction;
  nextLessonId: string | undefined;
  open: string[];
  onToggle: Toggle;
}) {
  if (prepared.every((p) => p.lessons.length === 1)) {
    return (
      <ol className="route-lessons">
        {prepared.map(({ section, lessons, background, supporting }, idx) => (
          <FlatSectionLesson
            key={section.id}
            data={data}
            topic={topic}
            section={section}
            lesson={lessons[0]}
            stepNumber={idx + 1}
            isNext={lessons[0].material.item_id === nextLessonId}
            background={background}
            supporting={supporting}
          />
        ))}
      </ol>
    );
  }
  return (
    <>
      {prepared.map(({ section, lessons, background, supporting }, idx) =>
        lessons.length === 1 ? (
          <ol className="route-lessons route-inline-flat" key={section.id}>
            <FlatSectionLesson
              data={data}
              topic={topic}
              section={section}
              lesson={lessons[0]}
              stepNumber={idx + 1}
              isNext={lessons[0].material.item_id === nextLessonId}
              background={background}
              supporting={supporting}
            />
          </ol>
        ) : (
          <StudySection
            key={section.id}
            data={data}
            topic={topic}
            section={section}
            open={open.includes(section.id)}
            onToggle={onToggle}
          />
        )
      )}
    </>
  );
}

export function StudyRoute({ topic, data }: { topic: Owner; data: Instruction }) {
  const target = hashSection(useLocation().hash);
  const prepared = topic.sections.map((section) => ({
    section,
    ...partitionSectionMaterials(topic, section, data),
  }));
  const groupedSections = prepared.filter((p) => p.lessons.length !== 1).map((p) => p.section);
  const groupedIds = groupedSections.map((s) => s.id);
  const targetGroup = target && groupedIds.includes(target) ? target : null;
  const { open, toggle, choose } = useFolds(
    `topic:${topic.id}`,
    () => {
      const def = targetGroup ?? unfinished(groupedSections, data);
      return def ? [def] : [];
    },
    targetGroup
  );
  const allOpen = groupedIds.length > 0 && groupedIds.every((id) => open.includes(id));
  const summary = lessonCountSummary(topic);
  const nextLessonId = placements(topic).find(
    (p) =>
      guided(p) &&
      p.material.required &&
      !data.activity.some((a) => a.item_id === p.material.item_id && a.event === "completed")
  )?.material.item_id;

  return (
    <div className="doc-section study-route">
      <div className="route-head">
        <h2>
          {summary ? "Lessons in this topic" : "Study route"}
          {summary && <span className="count">{summary}</span>}
        </h2>
        {groupedIds.length > 1 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => choose(allOpen ? [] : groupedIds)}
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>
      <StudyRouteItems
        prepared={prepared}
        topic={topic}
        data={data}
        nextLessonId={nextLessonId}
        open={open}
        onToggle={toggle}
      />
    </div>
  );
}
