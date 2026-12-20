import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, ClipboardCheck } from "lucide-react";
import { attemptHref, itemHref, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { DateText, ErrorMessage, Fold, KindIcon, StateLabel, Tag } from "./components";
import { ObjectiveConcepts } from "./ConceptHub";
import { kindLabel, MODE_LABEL, useLibrary, weakestState } from "./library";
import { listLocalAttempts, startLocalAssessment } from "./localPractice";
import { useSession } from "./sessionContext";
import type { Attempt, AttemptDetail, Context, PathDetail, TopicData } from "./types";

/**
 * A topic's objectives. A sectioned topic states each objective inside the section that
 * serves it, so this list holds only the objectives no section has claimed.
 */
export function Objectives({
  ctx,
  topic,
  items,
}: {
  ctx: Context;
  topic: TopicData;
  items?: import("./instruction").Instruction["items"];
}) {
  const session = useSession();
  const placed = new Set(topic.sections?.flatMap((s) => s.objective_ids));
  const objectives = topic.objectives.filter((o) => !placed.has(o.id));
  if (objectives.length === 0) {
    return null;
  }
  return (
    <section className="doc-section objectives" aria-labelledby="objectives-heading">
      <h2 id="objectives-heading">{placed.size > 0 ? "Other objectives" : "Objectives"}</h2>
      <ul>
        {objectives.map((o) => {
          const states = ctx.profile.understanding
            .filter((u) => u.objective_id === o.id)
            .map((u) => u.state);
          return (
            <li key={o.id}>
              <div className="row-main">
                <span className="objective-text">{o.text}</span>
                <ObjectiveConcepts ids={o.concept_ids} items={items} />
              </div>
              {session.isAuthenticated && <StateLabel state={weakestState(states)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MaterialItemRow({
  id,
  item,
  tags,
  pathId,
}: {
  id: string;
  item: { title?: string; summary?: string; kind?: string } | undefined;
  tags: string[];
  pathId: string | null;
}) {
  return (
    <li>
      <KindIcon kind={item?.kind ?? "lesson"} />
      <div className="row-main">
        <Link className="row-title" to={itemHref(id, pathId)}>
          {item?.title ?? id}
        </Link>
        {item?.summary && <span className="row-sub">{item.summary}</span>}
        {tags.length > 0 && (
          <span className="material-tags">
            {tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </span>
        )}
      </div>
      <span className="row-meta">{kindLabel(item?.kind ?? "")}</span>
    </li>
  );
}

function MaterialTagBar({
  availableTags,
  activeTag,
  totalCount,
  onSelectTag,
}: {
  availableTags: string[];
  activeTag: string;
  totalCount: number;
  onSelectTag: (tag: string) => void;
}) {
  if (availableTags.length === 0) {
    return null;
  }
  return (
    <div className="tag-filter-row" role="group" aria-label="Filter materials by tag">
      <button
        type="button"
        className={`tag-filter${activeTag === "" ? " active" : ""}`}
        aria-pressed={activeTag === ""}
        onClick={() => onSelectTag("")}
      >
        All ({totalCount})
      </button>
      {availableTags.map((tag) => (
        <button
          key={tag}
          type="button"
          className={`tag-filter${activeTag === tag ? " active" : ""}`}
          aria-pressed={activeTag === tag}
          onClick={() => onSelectTag(tag)}
        >
          {tag}
        </button>
      ))}
    </div>
  );
}

export function Materials({ ctx, topic }: { ctx: Context; topic: TopicData }) {
  const { byId } = useLibrary();
  const [params] = useSearchParams();
  const pathId = params.get("path");
  const [selectedTag, setSelectedTag] = useState("");
  const entries = useMemo(
    () =>
      topic.materials.map((id) => {
        const item = ctx.related.find((r) => r.id === id) ?? byId.get(id);
        return { id, item, tags: item?.tags ?? [] };
      }),
    [byId, ctx.related, topic.materials]
  );
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const entry of entries) {
      for (const tag of entry.tags) {
        set.add(tag);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [entries]);

  if (topic.materials.length === 0) {
    return null;
  }
  const activeTag = availableTags.includes(selectedTag) ? selectedTag : "";
  const visible = activeTag ? entries.filter((e) => e.tags.includes(activeTag)) : entries;
  const isLessonKind = (k?: string) => ["lesson", "worked_example"].includes(k ?? "lesson");
  const primaryLessons = visible.filter((e) => isLessonKind(e.item?.kind));
  const lead = primaryLessons.length > 0 ? primaryLessons : visible;
  const rest = primaryLessons.length > 0 ? visible.filter((e) => !isLessonKind(e.item?.kind)) : [];

  return (
    <section className="doc-section" aria-labelledby="materials-heading">
      <h2 id="materials-heading">{primaryLessons.length > 0 ? "Lessons" : "Study materials"}</h2>
      <MaterialTagBar
        availableTags={availableTags}
        activeTag={activeTag}
        totalCount={entries.length}
        onSelectTag={setSelectedTag}
      />
      <ol className="materials">
        {lead.map(({ id, item, tags }) => (
          <MaterialItemRow key={id} id={id} item={item} tags={tags} pathId={pathId} />
        ))}
      </ol>
      {rest.length > 0 && (
        <Fold label="Concepts & supporting material" count={rest.length}>
          <ol className="materials">
            {rest.map(({ id, item, tags }) => (
              <MaterialItemRow key={id} id={id} item={item} tags={tags} pathId={pathId} />
            ))}
          </ol>
        </Fold>
      )}
    </section>
  );
}

function checkFallbackStatus(hasOpen: boolean, anonymous: boolean): string {
  if (hasOpen) {
    return "In progress";
  }
  return anonymous ? "Local practice" : "Not taken yet";
}

function checkButtonLabel(hasLast: boolean, anonymous: boolean): string {
  if (hasLast) {
    return "Retake";
  }
  return anonymous ? "Practice" : "Start";
}

function CheckRow({
  id,
  title,
  attempts,
  anonymous,
}: {
  id: string;
  title: string;
  attempts: Attempt[];
  anonymous: boolean;
}) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const pathId = params.get("path");
  const action = useAction();
  const mine = attempts.filter((a) => a.assessment_id === id);
  const open = mine.find((a) => !a.submitted_at);
  const last = mine.find((a) => a.submitted_at);
  const start = useCallback(() => {
    action.run(
      () =>
        anonymous ? startLocalAssessment(id) : operation<AttemptDetail>("start_assessment", { id }),
      (d) => nav(attemptHref(d.attempt.id, pathId))
    );
  }, [action, anonymous, id, nav, pathId]);
  return (
    <li>
      <KindIcon kind="assessment" />
      <div className="row-main">
        <Link className="row-title" to={itemHref(id, pathId)}>
          {title}
        </Link>
        <span className="row-sub">
          {last?.submitted_at ? (
            <>
              {MODE_LABEL[last.mode]} · last taken <DateText value={last.submitted_at} />
            </>
          ) : (
            checkFallbackStatus(Boolean(open), anonymous)
          )}
        </span>
        <ErrorMessage error={action.error} />
      </div>
      {open ? (
        <Link className="btn btn-secondary btn-sm" to={attemptHref(open.id, pathId)}>
          Resume
        </Link>
      ) : (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={action.pending}
          onClick={start}
        >
          {checkButtonLabel(Boolean(last), anonymous)}
        </button>
      )}
    </li>
  );
}

export function Checks({ ctx, assessmentIds }: { ctx: Context; assessmentIds: string[] }) {
  const session = useSession();
  const attempts = useLoad(
    () =>
      session.isAnonymous
        ? Promise.resolve(listLocalAttempts())
        : operation<Attempt[]>("list_attempts"),
    `attempts:${session.role}`
  );
  const taken = useMemo(() => attempts.data ?? [], [attempts.data]);
  if (assessmentIds.length === 0) {
    return null;
  }
  const title = (id: string) => ctx.related.find((r) => r.id === id)?.title ?? id;
  return (
    <section className="doc-section" aria-labelledby="checks-heading">
      <h2 id="checks-heading">
        {ctx.content.document.data.type === "lesson" ? "Lesson" : "Topic"} assessments
      </h2>
      <ul className="materials">
        {assessmentIds.map((id) => (
          <CheckRow
            key={id}
            id={id}
            title={title(id)}
            attempts={taken}
            anonymous={session.isAnonymous}
          />
        ))}
      </ul>
    </section>
  );
}

/** Direct check bar shown above a lesson so learners can validate before or after studying. */
export function LessonCheckBar({ ctx, assessmentIds }: { ctx: Context; assessmentIds: string[] }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const pathId = params.get("path");
  const action = useAction();
  const session = useSession();
  const primaryId = assessmentIds[0] ?? "";
  const primaryTitle = ctx.related.find((r) => r.id === primaryId)?.title ?? "Check understanding";

  const start = useCallback(() => {
    if (!primaryId) {
      return;
    }
    action.run(
      () =>
        session.isAnonymous
          ? startLocalAssessment(primaryId)
          : operation<AttemptDetail>("start_assessment", { id: primaryId }),
      (d) => nav(attemptHref(d.attempt.id, pathId))
    );
  }, [action, nav, pathId, primaryId, session.isAnonymous]);

  if (!primaryId) {
    return null;
  }
  return (
    <div className="lesson-check-banner">
      <div className="lesson-check-info">
        <ClipboardCheck size={15} aria-hidden="true" />
        <span>
          Lesson check · <strong>{primaryTitle}</strong>.
        </span>
      </div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={action.pending}
        onClick={start}
      >
        {session.isAnonymous ? "Practice check" : "Jump to check"} <ArrowRight size={14} />
      </button>
      <ErrorMessage error={action.error} />
    </div>
  );
}

/** Previous and next topic on the path the learner arrived from, so a tangent never loses the route. */
export function PathPosition({ path, topicId }: { path: PathDetail; topicId: string }) {
  const order = [
    ...path.document.data.primary,
    ...path.document.data.branches.flatMap((b) => b.topics),
    ...path.personal_branches.flatMap((b) => b.topics),
  ];
  const index = order.indexOf(topicId);
  if (index < 0) {
    return null;
  }
  const title = (id: string) => path.topics.find((t) => t.id === id)?.title ?? id;
  const href = (id: string) => `${itemHref(id)}?path=${encodeURIComponent(path.document.id)}`;
  const prev = order[index - 1];
  const next = order[index + 1];
  return (
    <nav className="path-position" aria-label="Position in path">
      {prev ? (
        <Link to={href(prev)} className="pos-link">
          <ArrowLeft size={15} />
          <span>
            <small>Previous</small>
            {title(prev)}
          </span>
        </Link>
      ) : (
        <span />
      )}
      <span className="pos-count">
        {index + 1} of {order.length}
      </span>
      {next ? (
        <Link to={href(next)} className="pos-link next">
          <span>
            <small>Next</small>
            {title(next)}
          </span>
          <ArrowRight size={15} />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
