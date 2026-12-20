import { ConceptHub, ConceptSummary } from "./ConceptHub";
import { useInstruction, type Instruction } from "./instruction";
import { InstructionRoute } from "./InstructionRoute";
import { useMemo } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, ExternalLink } from "lucide-react";
import { attemptHref, itemHref, operation, pathHref } from "./api";
import { useAction, useLoad } from "./hooks";
import { Empty, ErrorMessage, Fold, Loading } from "./components";
import { useCrumbs } from "./crumbs";
import { kindLabel, KIND_PLURAL } from "./library";
import { Markdown, ResourcePlayer } from "./MarkdownView";
import { ContentAside } from "./ContentAside";
import { ContentHeader, type StudyMark } from "./ContentHeader";
import { Sources } from "./ContentResources";
import { Checks, LessonCheckBar, Materials, Objectives, PathPosition } from "./ContentSections";
import { PinnedWidgetProvider } from "./PinnedWidgetDock";
import { ReadingDocContext, type ReadingDocMeta } from "./readingDocContext";
import { WidgetInspector } from "./WidgetPreview";
import { startLocalAssessment } from "./localPractice";
import { useSession } from "./sessionContext";
import { useStudyMarks } from "./useStudyMarks";
import type {
  AttemptDetail,
  Context,
  ContentKind,
  Document,
  PathDetail,
  RevisionProvenance,
  TopicData,
} from "./types";

function provenanceText(revision: number, p?: RevisionProvenance): string {
  let by = "";
  if (p?.provider) {
    by = `by ${p.provider}`;
  } else if (p?.kind === "import") {
    by = "imported";
  }
  return [`Revision ${revision}`, by].filter(Boolean).join(" · ");
}

function StartAssessment({ id, mode }: { id: string; mode: string }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const pathId = params.get("path");
  const action = useAction();
  const session = useSession();
  const start = () =>
    action.run(
      () =>
        session.isAnonymous
          ? startLocalAssessment(id)
          : operation<AttemptDetail>("start_assessment", { id }),
      (d) => nav(attemptHref(d.attempt.id, pathId))
    );
  return (
    <div className="doc-section">
      <button type="button" className="btn btn-primary" disabled={action.pending} onClick={start}>
        {session.isAnonymous ? `Practice ${mode} locally` : `Start ${mode}`}{" "}
        <ArrowRight size={15} />
      </button>
      <ErrorMessage error={action.error} />
    </div>
  );
}

function KindExtras({ ctx }: { ctx: Context }) {
  const [params] = useSearchParams();
  const doc = ctx.content.document;
  if (doc.data.type === "resource") {
    const data = doc.data;
    return (
      <div className="doc-section resource-meta">
        <p className="source-cite">
          {[data.authors.join(", "), data.publication].filter(Boolean).join(" · ")}
        </p>
        <ResourcePlayer
          resource={data}
          title={doc.title}
          start={Number(params.get("start")) || undefined}
          end={Number(params.get("end")) || undefined}
        />
        <a className="btn btn-secondary" href={data.url} target="_blank" rel="noopener noreferrer">
          Open original <ExternalLink size={14} />
        </a>
      </div>
    );
  }
  if (doc.data.type === "assessment") {
    return <StartAssessment id={doc.id} mode={doc.data.mode} />;
  }
  if (doc.data.type === "widget") {
    return <WidgetInspector doc={doc} data={doc.data} />;
  }
  return null;
}

function usePathContext(pathId: string | null) {
  return useLoad(
    () => (pathId ? operation<PathDetail>("get_path", { id: pathId }) : Promise.resolve(null)),
    `path-context:${pathId ?? ""}`
  );
}

function resolveParentTopicCrumb(
  doc: Document | undefined,
  path: PathDetail,
  parentTopicId: string | null,
  parentSectionId: string | null
) {
  if (!parentTopicId || parentTopicId === doc?.id) {
    return undefined;
  }
  const parentTopic = path.topics.find((t) => t.id === parentTopicId);
  if (!parentTopic) {
    return undefined;
  }
  const baseHref = itemHref(parentTopic.id, path.document.id);
  const hash = parentSectionId ? `#section-${parentSectionId}` : "";
  return { label: parentTopic.title, to: baseHref + hash };
}

function itemCrumbs(
  doc: Document | undefined,
  path: PathDetail | null,
  parentTopicId: string | null,
  parentSectionId: string | null
) {
  if (path) {
    return [
      { label: path.document.title, to: pathHref(path.document.id) },
      resolveParentTopicCrumb(doc, path, parentTopicId, parentSectionId),
      doc && { label: doc.title },
    ];
  }
  return [
    { label: "Knowledge", to: "/knowledge" },
    doc && {
      label: KIND_PLURAL[doc.data.type as ContentKind],
      to: `/knowledge?kind=${doc.data.type}`,
    },
    doc && { label: doc.title },
  ];
}

function ReadingBody({ document, topic }: { document: Document; topic: TopicData | null }) {
  if (document.body) {
    return <Markdown>{document.body}</Markdown>;
  }
  if (topic || document.data.type === "widget" || document.data.type === "assessment") {
    return null;
  }
  return <Empty>This {kindLabel(document.data.type).toLowerCase()} has no text yet.</Empty>;
}

function extraMaterials(topic: TopicData) {
  const ids = new Set(topic.sections?.flatMap((s) => s.materials.map((m) => m.item_id)));
  return {
    ...topic,
    materials: topic.materials.filter((id) => !ids.has(id)),
    resources: topic.resources.filter((r) => !ids.has(r.resource_id)),
  };
}
/**
 * What follows a topic's overview and route. Without sections the materials are the route, so
 * they come before the assessments. With sections, whatever no section placed is the remainder.
 */
function TopicTail({ ctx, topic }: { ctx: Context; topic: TopicData }) {
  const checks = <Checks ctx={ctx} assessmentIds={topic.assessments} />;
  if (!topic.sections?.length) {
    return (
      <>
        <Materials ctx={ctx} topic={topic} />
        {checks}
        <Sources ctx={ctx} topic={topic} folded={topic.materials.length > 0} />
      </>
    );
  }
  const extra = extraMaterials(topic);
  const count = extra.materials.length + extra.resources.length;
  return (
    <>
      {checks}
      {count > 0 && (
        <Fold label="Further watching, reading & materials" count={count}>
          <div className="fold-sections">
            <Materials ctx={ctx} topic={extra} />
            <Sources ctx={ctx} topic={extra} />
          </div>
        </Fold>
      )}
    </>
  );
}

const EMPTY_ROUTE: Instruction = { owners: [], items: {}, activity: [] };

function ReadingContext({ ctx, topic }: { ctx: Context; topic: TopicData | null }) {
  const doc = ctx.content.document;
  const route = useInstruction([doc.id]);
  if (doc.data.type === "assessment" && route.loading) {
    return <Loading />;
  }
  return (
    <>
      <ErrorMessage error={route.error} />
      <InstructionRoute doc={doc} data={route.data ?? EMPTY_ROUTE}>
        <ConceptSummary doc={doc} data={route.data} />
        <ReadingBody document={doc} topic={topic} />
        <KindExtras ctx={ctx} />
        {doc.data.type === "concept" && route.data && <ConceptHub id={doc.id} data={route.data} />}
      </InstructionRoute>
      {topic && <Objectives ctx={ctx} topic={topic} items={route.data?.items} />}
    </>
  );
}

function Reading({ ctx, path }: { ctx: Context; path: PathDetail | null }) {
  const document = ctx.content.document;
  const topic = document.data.type === "topic" ? document.data : null;
  const lessonAssessments =
    document.data.type === "lesson" ? (document.data.assessments ?? []) : [];
  return (
    <article className="reading">
      {lessonAssessments.length > 0 && (
        <LessonCheckBar ctx={ctx} assessmentIds={lessonAssessments} />
      )}
      <ReadingContext ctx={ctx} topic={topic} />
      {lessonAssessments.length > 0 && <Checks ctx={ctx} assessmentIds={lessonAssessments} />}
      {topic && <TopicTail ctx={ctx} topic={topic} />}
      {path && <PathPosition path={path} topicId={document.id} />}
      <footer className="doc-footer">
        {provenanceText(ctx.content.revision, ctx.content.provenance)}
      </footer>
    </article>
  );
}

function ContentView({
  ctx,
  path,
  readingMeta,
  pending,
  error,
  onMark,
  onReload,
}: {
  ctx: Context;
  path: PathDetail | null;
  readingMeta: ReadingDocMeta;
  pending: boolean;
  error: string | null;
  onMark: (event: StudyMark) => void;
  onReload: () => void;
}) {
  const document = ctx.content.document;
  if (document.data.type === "path") {
    return <Navigate to={pathHref(document.id)} replace />;
  }
  const topic = document.data.type === "topic" ? document.data : null;
  return (
    <ReadingDocContext.Provider value={readingMeta}>
      <PinnedWidgetProvider key={document.id} className="page page-reading">
        <ContentHeader
          ctx={ctx}
          topic={topic}
          pathId={readingMeta.pathId}
          pathTitle={path?.document.title}
          pending={pending}
          onMark={onMark}
        />
        <ErrorMessage error={error} />
        <div className="reading-layout">
          <Reading ctx={ctx} path={path} />
          <ContentAside ctx={ctx} topic={topic} onReload={onReload} />
        </div>
      </PinnedWidgetProvider>
    </ReadingDocContext.Provider>
  );
}

export function ContentPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const session = useSession();
  const pathId = params.get("path");
  const parentTopicId = params.get("topic");
  const parentSectionId = params.get("section");
  const state = useLoad(
    () => operation<Context>("read", { id, include_personal: true }),
    `context:${id}:${session.role}`
  );
  const path = usePathContext(pathId).data ?? null;
  const study = useStudyMarks(id, pathId, state.reload, session.isAuthenticated);
  const docId = state.data?.content.document.id ?? id;
  useCrumbs(...itemCrumbs(state.data?.content.document, path, parentTopicId, parentSectionId));
  const readingMeta = useMemo<ReadingDocMeta>(
    () => ({
      docId,
      topicId: parentTopicId,
      sectionId: parentSectionId,
      pathId,
      embedded: false,
      theme: "light",
    }),
    [docId, parentSectionId, parentTopicId, pathId]
  );

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load this item."} />;
  }
  return (
    <ContentView
      ctx={state.data}
      path={path}
      readingMeta={readingMeta}
      pending={study.pending}
      error={study.error}
      onMark={study.mark}
      onReload={state.reload}
    />
  );
}
