import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Check, ClipboardCheck } from "lucide-react";
import { itemHref } from "./api";
import { Fold, KindIcon, StateLabel } from "./components";
import { ObjectiveConcepts } from "./ConceptHub";
import { SourceItem } from "./ContentResources";
import { kindLabel, weakestState } from "./library";
import { useSession } from "./sessionContext";
import {
  guided,
  materialHref,
  sectionHref,
  type Instruction,
  type InstructionSection,
  type Owner,
  type Placement,
} from "./instruction";

export type RouteProps = { data: Instruction; topic: Owner; section: InstructionSection };

export function Goals({
  data,
  topic,
  ids,
  concepts = false,
}: {
  data: Instruction;
  topic: Owner;
  ids: string[];
  concepts?: boolean;
}) {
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
          {concepts && <ObjectiveConcepts ids={o.concept_ids} items={data.items} />}
        </div>
      );
    });
}

export function Background({
  topic,
  section,
  aside,
}: Pick<RouteProps, "topic" | "section"> & { aside?: boolean }) {
  const [params] = useSearchParams();
  if (!section.prerequisites.length) {
    return null;
  }
  return (
    <div className="route-links route-background">
      <span>Suggested background:</span>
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

export function CheckLinks({
  data,
  ids,
  label,
}: {
  data: Instruction;
  ids: string[];
  label: string;
}) {
  const [params] = useSearchParams();
  const pathId = params.get("path");
  if (!ids.length) {
    return null;
  }
  return (
    <div className="route-links route-checks">
      <ClipboardCheck size={14} aria-hidden="true" />
      <span>{label}:</span>
      {ids.map((id) => (
        <Link key={id} to={itemHref(id, pathId)}>
          {data.items[id]?.title ?? id}
        </Link>
      ))}
    </div>
  );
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

function formatLessonCardMeta(kind: string, required: boolean): string {
  const parts = [kind !== "lesson" ? kindLabel(kind) : "", !required ? "Optional" : ""].filter(
    Boolean
  );
  return parts.join(" · ");
}

export function LessonCardCta({
  href,
  studied,
  isNext,
}: {
  href: string;
  studied: boolean;
  isNext: boolean;
}) {
  const cls = isNext ? "lesson-card-cta is-primary" : "lesson-card-cta";
  if (studied) {
    return (
      <Link className={cls} to={href}>
        Review
      </Link>
    );
  }
  return (
    <Link className={cls} to={href}>
      Open <ArrowRight size={13} aria-hidden="true" />
    </Link>
  );
}

export function LessonStepBadge({ index, studied }: { index: number; studied: boolean }) {
  const cls = studied ? "lesson-step-badge is-studied" : "lesson-step-badge";
  const label = studied ? `Lesson ${index + 1}, studied` : `Lesson ${index + 1}`;
  return (
    <span className={cls} aria-label={label}>
      {studied ? <Check size={13} strokeWidth={2.8} /> : index + 1}
    </span>
  );
}

function buildLessonCardClass(studied: boolean, isNext: boolean): string {
  return ["route-lesson-card", studied ? "is-studied" : "", isNext ? "is-next" : ""]
    .filter(Boolean)
    .join(" ");
}

function LessonStepCard({
  p,
  index,
  data,
  isNext,
}: {
  p: Placement;
  index: number;
  data: Instruction;
  isNext: boolean;
}) {
  const [params] = useSearchParams();
  const item = data.items[p.material.item_id];
  const title = item?.title ?? p.material.item_id;
  const studied = data.activity.some(
    (a) => a.item_id === p.material.item_id && a.event === "completed"
  );
  const checks = lessonChecks(p, data);
  const href = materialHref(p, params.get("path"));
  const meta = formatLessonCardMeta(item?.kind ?? "lesson", p.material.required);

  return (
    <li className={buildLessonCardClass(studied, isNext)}>
      <LessonStepBadge index={index} studied={studied} />
      <div className="lesson-card-main">
        <div className="lesson-card-title-row">
          <Link className="lesson-card-title" to={href}>
            {title}
          </Link>
          {meta && <span className="lesson-card-meta">{meta}</span>}
        </div>
        {checks && <CheckLinks data={data} ids={checks} label="Lesson check" />}
      </div>
      <LessonCardCta href={href} studied={studied} isNext={isNext} />
    </li>
  );
}

/** Primary lesson spine of a study section: prominent, numbered lesson rows front and center. */
export function LessonSequence({ data, entries }: { data: Instruction; entries: Placement[] }) {
  if (!entries.length) {
    return null;
  }
  const firstUnfinishedIdx = entries.findIndex(
    (p) =>
      p.material.required &&
      !data.activity.some((a) => a.item_id === p.material.item_id && a.event === "completed")
  );
  return (
    <ol className="route-lessons">
      {entries.map((p, idx) => (
        <LessonStepCard
          key={JSON.stringify([p.material.lesson_id, p.material.item_id])}
          p={p}
          index={idx}
          data={data}
          isNext={idx === firstUnfinishedIdx}
        />
      ))}
    </ol>
  );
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
      <KindIcon kind={item?.kind ?? "lesson"} size={14} />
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

export function MaterialList({
  data,
  entries,
  label,
  aside = false,
  folded = false,
}: {
  data: Instruction;
  entries: Placement[];
  label: string;
  aside?: boolean;
  folded?: boolean;
}) {
  if (!entries.length) {
    return null;
  }
  const list = (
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
  );
  if (folded) {
    return (
      <Fold label={label} count={entries.length}>
        {list}
      </Fold>
    );
  }
  return (
    <div>
      <h4>{label}</h4>
      {list}
    </div>
  );
}
