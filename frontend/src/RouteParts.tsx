import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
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

export function CheckLinks({
  data,
  ids,
  label,
}: {
  data: Instruction;
  ids: string[];
  label: string;
}) {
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
