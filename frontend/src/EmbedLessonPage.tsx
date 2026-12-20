import { useCallback, useEffect, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, ClipboardCheck, ExternalLink } from "lucide-react";
import { itemHref, operation } from "./api";
import { Empty, ErrorMessage, Loading } from "./components";
import { useLoad } from "./hooks";
import { useInstruction, type Instruction, type Placement } from "./instruction";
import { kindLabel } from "./library";
import { Markdown } from "./MarkdownView";
import {
  embedLessonHref,
  fullLessonHref,
  postToHost,
  ReadingDocContext,
  resolveStepWindow,
  type ReadingDocMeta,
  type StepWindow,
} from "./readingDocContext";
import { useSession } from "./sessionContext";
import type { Context } from "./types";
import { useStudyMarks } from "./useStudyMarks";

function EmbedTopBar({
  ctx,
  step,
  fullUrl,
  pending,
  onStudied,
}: {
  ctx: Context;
  step: StepWindow | null;
  fullUrl: string;
  pending: boolean;
  onStudied: () => void;
}) {
  const session = useSession();
  const doc = ctx.content.document;
  const studied = ctx.profile.activity.some((a) => a.event === "completed");
  const canStudy =
    session.isAuthenticated && !["assessment", "question", "widget"].includes(doc.data.type);

  return (
    <header className="embed-topbar">
      <span className="embed-step-pill">
        {step ? `Lesson ${step.index + 1} of ${step.total}` : kindLabel(doc.data.type)}
      </span>
      <div className="embed-topbar-actions">
        {canStudy &&
          (studied ? (
            <span className="embed-studied" role="status">
              <Check size={13} aria-hidden="true" /> Studied
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={pending}
              onClick={onStudied}
            >
              <Check size={13} aria-hidden="true" /> Mark studied
            </button>
          ))}
        <a
          className="btn btn-secondary btn-sm"
          href={fullUrl}
          target="_blank"
          rel="noreferrer noopener"
          title="Open full lesson in Pathiel"
        >
          Pathiel <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>
    </header>
  );
}

function EmbedAssessments({
  ctx,
  routeData,
  pathId,
}: {
  ctx: Context;
  routeData: Instruction | null;
  pathId: string | null;
}) {
  const doc = ctx.content.document;
  const ids = doc.data.type === "lesson" ? (doc.data.assessments ?? []) : [];
  if (!ids.length) {
    return null;
  }
  return (
    <div className="embed-checks">
      {ids.map((id) => (
        <a
          key={id}
          className="btn btn-secondary btn-sm"
          href={itemHref(id, pathId)}
          target="_blank"
          rel="noreferrer noopener"
        >
          <ClipboardCheck size={14} aria-hidden="true" />
          <span>{routeData?.items[id]?.title ?? "Lesson check"}</span>
          <ExternalLink size={12} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

function EmbedStepLink({
  placement,
  direction,
  title,
  pathId,
  theme,
}: {
  placement: Placement;
  direction: "prev" | "next";
  title: string;
  pathId: string | null;
  theme: "light" | "dark";
}) {
  const href = embedLessonHref(placement.material.item_id, {
    topicId: placement.topic.id,
    sectionId: placement.section.id,
    pathId,
    theme,
  });
  return (
    <Link className={direction === "next" ? "embed-nav-link is-next" : "embed-nav-link"} to={href}>
      {direction === "prev" && <ChevronLeft size={15} aria-hidden="true" />}
      <span>
        <small>{direction === "prev" ? "Previous" : "Next"}</small>
        {title}
      </span>
      {direction === "next" && <ChevronRight size={15} aria-hidden="true" />}
    </Link>
  );
}

function stepTitle(data: Instruction | null, itemId: string, fallback: string): string {
  return data?.items[itemId]?.title ?? fallback;
}

function EmbedStepNav({
  step,
  data,
  pathId,
  theme,
}: {
  step: StepWindow | null;
  data: Instruction | null;
  pathId: string | null;
  theme: "light" | "dark";
}) {
  if (!step) {
    return null;
  }
  const { prev, next } = step;
  if (!prev && !next) {
    return null;
  }
  return (
    <nav className="embed-nav" aria-label="Lesson order">
      {prev ? (
        <EmbedStepLink
          placement={prev}
          direction="prev"
          title={stepTitle(data, prev.material.item_id, "Previous lesson")}
          pathId={pathId}
          theme={theme}
        />
      ) : (
        <span />
      )}
      {next && (
        <EmbedStepLink
          placement={next}
          direction="next"
          title={stepTitle(data, next.material.item_id, "Next lesson")}
          pathId={pathId}
          theme={theme}
        />
      )}
    </nav>
  );
}

function useEmbedShellEffects(
  theme: "light" | "dark",
  doc: { id: string; title: string } | undefined,
  ids: { id: string; topicId: string | null; sectionId: string | null; pathId: string | null }
) {
  useEffect(() => {
    document.documentElement.classList.toggle("embed-lesson-dark", theme === "dark");
    return () => {
      document.documentElement.classList.remove("embed-lesson-dark");
    };
  }, [theme]);

  useEffect(() => {
    if (typeof window.scrollTo === "function") {
      window.scrollTo(0, 0);
    }
  }, [ids.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        postToHost({ type: "pathiel:vf-dismiss-spotlight" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!doc) {
      return;
    }
    postToHost({
      type: "pathiel:lesson-changed",
      id: doc.id,
      title: doc.title,
      topic: ids.topicId,
      section: ids.sectionId,
      path: ids.pathId,
    });
  }, [doc, ids.pathId, ids.sectionId, ids.topicId]);
}

function EmbedLessonArticle({
  ctx,
  routeData,
  readingMeta,
  pending,
  error,
  onStudied,
}: {
  ctx: Context;
  routeData: Instruction | null;
  readingMeta: ReadingDocMeta;
  pending: boolean;
  error: string | null;
  onStudied: () => void;
}) {
  const doc = ctx.content.document;
  const step = resolveStepWindow(doc.id, readingMeta.topicId, readingMeta.sectionId, routeData);
  const fullUrl = fullLessonHref(doc.id, {
    topicId: readingMeta.topicId,
    sectionId: readingMeta.sectionId,
    pathId: readingMeta.pathId,
  });

  return (
    <>
      <EmbedTopBar
        ctx={ctx}
        step={step}
        fullUrl={fullUrl}
        pending={pending}
        onStudied={onStudied}
      />
      <ErrorMessage error={error} />
      <article className="embed-reading">
        <h1 className="embed-title">{doc.title}</h1>
        {doc.summary && <p className="embed-lede">{doc.summary}</p>}
        <EmbedAssessments ctx={ctx} routeData={routeData} pathId={readingMeta.pathId} />
        <ReadingDocContext.Provider value={readingMeta}>
          {doc.body ? (
            <Markdown>{doc.body}</Markdown>
          ) : (
            <Empty>This {kindLabel(doc.data.type).toLowerCase()} has no text yet.</Empty>
          )}
        </ReadingDocContext.Provider>
        <EmbedStepNav
          step={step}
          data={routeData}
          pathId={readingMeta.pathId}
          theme={readingMeta.theme}
        />
      </article>
    </>
  );
}

function readEmbedParams(params: URLSearchParams): {
  topicId: string | null;
  sectionId: string | null;
  pathId: string | null;
  theme: "light" | "dark";
} {
  return {
    topicId: params.get("topic"),
    sectionId: params.get("section"),
    pathId: params.get("path"),
    theme: params.get("theme") === "dark" ? "dark" : "light",
  };
}

function EmbedLessonStateBody({
  loading,
  ctx,
  loadError,
  routeData,
  readingMeta,
  pending,
  studyError,
  onStudied,
}: {
  loading: boolean;
  ctx: Context | null;
  loadError: string | null;
  routeData: Instruction | null;
  readingMeta: ReadingDocMeta;
  pending: boolean;
  studyError: string | null;
  onStudied: () => void;
}) {
  if (loading) {
    return <Loading />;
  }
  if (!ctx) {
    return (
      <div className="embed-reading">
        <ErrorMessage error={loadError ?? "Couldn’t load this lesson."} />
      </div>
    );
  }
  return (
    <EmbedLessonArticle
      ctx={ctx}
      routeData={routeData}
      readingMeta={readingMeta}
      pending={pending}
      error={studyError}
      onStudied={onStudied}
    />
  );
}

export function EmbedLessonPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const session = useSession();
  const { topicId, sectionId, pathId, theme } = readEmbedParams(params);
  const ready = session.status !== "loading";
  const state = useLoad(
    () =>
      ready ? operation<Context>("read", { id, include_personal: true }) : Promise.resolve(null),
    `embed-context:${id}:${session.role}:${ready}`
  );
  const route = useInstruction(ready ? [id] : []);
  const study = useStudyMarks(id, pathId, state.reload, ready && session.isAuthenticated);
  const doc = state.data?.content.document;
  useEmbedShellEffects(theme, doc, { id, topicId, sectionId, pathId });

  const markStudied = useCallback(() => study.mark("completed"), [study]);
  const docId = doc?.id ?? id;
  const readingMeta = useMemo<ReadingDocMeta>(
    () => ({ docId, topicId, sectionId, pathId, embedded: true, theme }),
    [docId, pathId, sectionId, theme, topicId]
  );

  return (
    <div className={theme === "dark" ? "embed-lesson-shell is-dark" : "embed-lesson-shell"}>
      <EmbedLessonStateBody
        loading={!ready || state.loading}
        ctx={state.data}
        loadError={state.error}
        routeData={route.data}
        readingMeta={readingMeta}
        pending={study.pending}
        studyError={study.error}
        onStudied={markStudied}
      />
    </div>
  );
}
