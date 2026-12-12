import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, BookMarked, Check, GitBranch, SkipForward } from "lucide-react";
import { attemptHref, displayKind, itemHref, operation, pathHref } from "./api";
import { useAction, useLoad } from "./hooks";
import {
  Badge,
  ContentRow,
  Empty,
  ErrorMessage,
  Loading,
  PageHeading,
  Panel,
  UnderstandingRow,
} from "./components";
import { AnnotationForm, ArtifactCard } from "./Annotations";
import { Markdown, ResourcePlayer } from "./MarkdownView";
import { ContentAside, type ContentTab } from "./ContentAside";
import { ResourcesTab } from "./ContentResources";
import type { AttemptDetail, Context, Summary, TopicData } from "./types";

const TABS: readonly ContentTab[] = ["read", "resources", "notes", "understanding"];

function StartAssessment({ id, title }: { id: string; title: string }) {
  const nav = useNavigate();
  const action = useAction();
  const start = () =>
    action.run(
      () => operation<AttemptDetail>("start_assessment", { id }),
      (d) => nav(attemptHref(d.attempt.id))
    );

  return (
    <div className="assessment-start">
      <div>
        <Link className="row-title" to={itemHref(id)}>
          {title}
        </Link>
        <ErrorMessage error={action.error} />
      </div>
      <button
        type="button"
        className="button secondary small"
        disabled={action.pending}
        onClick={start}
      >
        Begin <ArrowRight size={14} />
      </button>
    </div>
  );
}

function DocumentExtras({
  doc,
  pending,
  onStartAssessment,
}: {
  doc: Context["content"]["document"];
  pending: boolean;
  onStartAssessment: () => void;
}) {
  if (doc.data.type === "term" && doc.data.aliases.length > 0) {
    return (
      <p>
        <strong>Aliases:</strong> {doc.data.aliases.join(", ")}
      </p>
    );
  }
  if (doc.data.type === "resource") {
    return (
      <>
        <div className="micro">
          {doc.data.authors.join(", ")}
          {doc.data.publication ? ` · ${doc.data.publication}` : ""}
        </div>
        <ResourcePlayer resource={doc.data} title={doc.title} />
      </>
    );
  }
  if (doc.data.type === "path") {
    return (
      <Link className="button primary" to={pathHref(doc.id)}>
        <GitBranch size={16} />
        Open curriculum
      </Link>
    );
  }
  if (doc.data.type === "assessment") {
    return (
      <button
        type="button"
        className="button primary"
        disabled={pending}
        onClick={onStartAssessment}
      >
        Start {displayKind(doc.data.mode).toLowerCase()} <ArrowRight size={16} />
      </button>
    );
  }
  return null;
}

function ReadTab({
  ctx,
  topic,
  pending,
  onStartAssessment,
}: {
  ctx: Context;
  topic: TopicData | null;
  pending: boolean;
  onStartAssessment: () => void;
}) {
  const doc = ctx.content.document;
  const related = (target: string) => ctx.related.find((r) => r.id === target);
  const materialItems: Pick<Summary, "id" | "kind" | "title" | "summary">[] = (
    topic?.materials ?? []
  ).map((itemId) => related(itemId) ?? { id: itemId, kind: "lesson", title: itemId, summary: "" });

  return (
    <>
      <Panel className="reading-panel">
        {topic && topic.objectives.length > 0 && (
          <div className="objectives">
            <h2>Learning objectives</h2>
            <ul>
              {topic.objectives.map((o) => (
                <li key={o.id}>{o.text}</li>
              ))}
            </ul>
          </div>
        )}
        {doc.body ? (
          <Markdown>{doc.body}</Markdown>
        ) : (
          <Empty>This entry has no written material yet.</Empty>
        )}
        <DocumentExtras doc={doc} pending={pending} onStartAssessment={onStartAssessment} />
      </Panel>
      {materialItems.length > 0 && (
        <Panel title="Readings and lessons">
          {materialItems.map((item) => (
            <ContentRow key={item.id} item={item} />
          ))}
        </Panel>
      )}
      {topic && topic.assessments.length > 0 && (
        <Panel title="Assess your understanding">
          {topic.assessments.map((assessmentId) => (
            <StartAssessment
              key={assessmentId}
              id={assessmentId}
              title={related(assessmentId)?.title ?? assessmentId}
            />
          ))}
        </Panel>
      )}
    </>
  );
}

function NotesTab({ id, ctx, onReload }: { id: string; ctx: Context; onReload: () => void }) {
  return (
    <>
      <Panel title="Add personal annotation">
        <AnnotationForm targetId={id} onSaved={onReload} />
      </Panel>
      <Panel title="Personal notes and tutor outcomes">
        {ctx.annotations.length > 0 ? (
          ctx.annotations.map((a) => <ArtifactCard key={a.id} item={a} onChange={onReload} />)
        ) : (
          <Empty>No personal annotations for this entry.</Empty>
        )}
      </Panel>
    </>
  );
}

function UnderstandingTab({ ctx }: { ctx: Context }) {
  return (
    <Panel
      title="Learning evidence"
      subtitle="Your recorded understanding, separate from reading activity"
    >
      {ctx.profile.understanding.length > 0 ? (
        ctx.profile.understanding.map((u) => (
          <UnderstandingRow
            key={`${u.target_id}-${u.objective_id ?? ""}-${u.dimension}`}
            item={u}
          />
        ))
      ) : (
        <Empty>
          No understanding evidence yet. Try an assessment or discuss this topic with a tutor.
        </Empty>
      )}
      <div className="evidence-list">
        {ctx.profile.evidence.map((e) => (
          <div key={e.id} className="evidence-item">
            <Badge>{displayKind(e.outcome)}</Badge>
            <span>{e.detail}</span>
            <span className="micro">{e.source.provider ?? displayKind(e.source.kind)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ContentActions({
  isTopic,
  completed,
  pending,
  onMark,
}: {
  isTopic: boolean;
  completed: boolean;
  pending: boolean;
  onMark: (event: string) => void;
}) {
  return (
    <div className="actions">
      <button
        type="button"
        className="button secondary"
        disabled={pending}
        onClick={() => onMark("bookmarked")}
      >
        <BookMarked size={15} />
        Bookmark
      </button>
      {isTopic && (
        <>
          <button
            type="button"
            className="button quiet"
            disabled={pending}
            onClick={() => onMark("skipped")}
          >
            <SkipForward size={15} />
            Skip
          </button>
          <button
            type="button"
            className="button primary"
            disabled={pending}
            onClick={() => onMark("completed")}
          >
            <Check size={15} />
            {completed ? "Completed" : "Mark studied"}
          </button>
        </>
      )}
    </div>
  );
}

function ContentHeader({
  ctx,
  topic,
  path,
  pending,
  onMark,
}: {
  ctx: Context;
  topic: TopicData | null;
  path: string | null;
  pending: boolean;
  onMark: (event: string) => void;
}) {
  const doc = ctx.content.document;
  const lastCompletion = ctx.profile.activity.find(
    (a) => a.event === "completed" || a.event === "skipped"
  );
  return (
    <>
      <div className="breadcrumbs">
        <Link to={path ? pathHref(path) : "/knowledge"}>
          {path ? "Learning path" : "Knowledge"}
        </Link>
        <span>/</span>
        <span>{doc.title}</span>
      </div>
      <PageHeading
        eyebrow={displayKind(doc.data.type)}
        title={doc.title}
        description={doc.summary}
        actions={
          <ContentActions
            isTopic={Boolean(topic)}
            completed={lastCompletion?.event === "completed"}
            pending={pending}
            onMark={onMark}
          />
        }
      />
      <div className="tag-row">
        {topic?.depth && <Badge>{displayKind(topic.depth)}</Badge>}
        {doc.tags.map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
        <span className="micro">Revision {ctx.content.revision}</span>
        {lastCompletion && <Badge tone="success">{displayKind(lastCompletion.event)}</Badge>}
      </div>
    </>
  );
}

function ContentMainTabs({
  id,
  ctx,
  topic,
  tab,
  pending,
  onSelectTab,
  onStartAssessment,
  onReload,
}: {
  id: string;
  ctx: Context;
  topic: TopicData | null;
  tab: ContentTab;
  pending: boolean;
  onSelectTab: (next: ContentTab) => void;
  onStartAssessment: () => void;
  onReload: () => void;
}) {
  return (
    <div className="reading-main">
      <div className="tabs reading-tabs">
        {TABS.map((v) => (
          <button
            type="button"
            key={v}
            className={tab === v ? "active" : ""}
            onClick={() => onSelectTab(v)}
          >
            {displayKind(v)}
            {v === "notes" ? ` (${ctx.annotations.length})` : ""}
          </button>
        ))}
      </div>
      {tab === "read" && (
        <ReadTab ctx={ctx} topic={topic} pending={pending} onStartAssessment={onStartAssessment} />
      )}
      {tab === "resources" && <ResourcesTab ctx={ctx} topic={topic} />}
      {tab === "notes" && <NotesTab id={id} ctx={ctx} onReload={onReload} />}
      {tab === "understanding" && <UnderstandingTab ctx={ctx} />}
    </div>
  );
}

export function ContentPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const path = params.get("path");
  const state = useLoad(() => operation<Context>("get_learning_context", { id }), `context:${id}`);
  const action = useAction();
  const nav = useNavigate();
  const [tabState, setTabState] = useState<{ itemId: string; tab: ContentTab }>({
    itemId: id,
    tab: "read",
  });
  const tab: ContentTab = tabState.itemId === id ? tabState.tab : "read";
  const setTab = useCallback((next: ContentTab) => setTabState({ itemId: id, tab: next }), [id]);

  useEffect(() => {
    operation("record_activity", { id, event: "opened", path_id: path }).catch(() => undefined);
  }, [id, path]);

  const startAssessment = useCallback(() => {
    action.run(
      () => operation<AttemptDetail>("start_assessment", { id }),
      (d) => nav(attemptHref(d.attempt.id))
    );
  }, [action, id, nav]);

  const mark = useCallback(
    (event: string) => {
      action.run(() => operation("record_activity", { id, event, path_id: path }), state.reload);
    },
    [action, id, path, state.reload]
  );

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Content unavailable"} />;
  }

  const ctx = state.data;
  const topic = ctx.content.document.data.type === "topic" ? ctx.content.document.data : null;

  return (
    <>
      <ContentHeader ctx={ctx} topic={topic} path={path} pending={action.pending} onMark={mark} />
      <ErrorMessage error={action.error} />
      <div className="reading-layout">
        <ContentMainTabs
          id={id}
          ctx={ctx}
          topic={topic}
          tab={tab}
          pending={action.pending}
          onSelectTab={setTab}
          onStartAssessment={startAssessment}
          onReload={state.reload}
        />
        <ContentAside ctx={ctx} topic={topic} tab={tab} onSelectTab={setTab} />
      </div>
    </>
  );
}
