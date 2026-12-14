import { PathChecks } from "./InstructionRoute";
import { GuidanceLinks } from "./GuidanceLinks";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import {
  Empty,
  ErrorMessage,
  Fold,
  Glyph,
  KindIcon,
  Loading,
  PageHeader,
  Section,
} from "./components";
import { useCrumbs } from "./crumbs";
import { topicStatus } from "./library";
import { splitSections } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";
import { Menu } from "./Menu";
import { BeyondPath, LearningOutcomes } from "./PathScope";
import { PathRoute, StopMarker } from "./PathRoute";
import { ProgressMeter, RouteStrip, type StripCell } from "./Progress";
import { useSession } from "./sessionContext";
import type { OrientData, PathDetail, Summary } from "./types";

export function PathsPage() {
  useCrumbs();
  const session = useSession();
  const state = useLoad(
    () =>
      Promise.all([
        operation<Summary[]>("search", { kind: "path" }),
        operation<OrientData>("orient"),
      ]),
    `paths:${session.role}`
  );
  if (state.loading) {
    return <Loading />;
  }
  const [paths, orient] = state.data ?? [[], null];
  const progress = new Map((orient?.paths ?? []).map((p) => [p.id, p]));

  return (
    <div className="page">
      <PageHeader title="Learning paths" />
      <ErrorMessage error={state.error} />
      {paths.length > 0 ? (
        <ul className="list">
          {paths.map((p) => {
            const prog = progress.get(p.id);
            return (
              <li key={p.id} className="row tall">
                <KindIcon kind="path" />
                <div className="row-main">
                  <Link className="row-title" to={pathHref(p.id)}>
                    {p.title}
                  </Link>
                  {p.summary && <span className="row-sub">{p.summary}</span>}
                  {prog?.next_topic && (
                    <span className="row-sub">
                      {session.isAnonymous ? "Starts with" : "Next"}: {prog.next_topic.title}
                    </span>
                  )}
                </div>
                {prog &&
                  (session.isAnonymous ? (
                    <span className="row-meta">
                      {prog.total_topics} {prog.total_topics === 1 ? "topic" : "topics"}
                    </span>
                  ) : (
                    <ProgressMeter done={prog.completed_topics} total={prog.total_topics} />
                  ))}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty action={session.canAuthor ? <Link to="/authoring">Open authoring</Link> : undefined}>
          {session.canAuthor
            ? "No learning paths yet. Create one or import a collection."
            : "No learning paths published yet."}
        </Empty>
      )}
    </div>
  );
}

function routeCells(detail: PathDetail): StripCell[] {
  const ids = [
    ...detail.document.data.primary,
    ...detail.document.data.branches.flatMap((b) => b.topics),
  ];
  return [...new Set(ids)].map((id) => ({
    id,
    title: detail.topics.find((t) => t.id === id)?.title ?? id,
    status: topicStatus(detail, id),
  }));
}

function PathActions({
  detail,
  next,
  canAuthor,
  anonymous,
}: {
  detail: PathDetail;
  next: string | undefined;
  canAuthor: boolean;
  anonymous: boolean;
}) {
  const nav = useNavigate();
  const pathParam = encodeURIComponent(detail.document.id);
  const menu = useMemo(
    () => [
      { label: "Add a branch…", onSelect: () => nav(`/authoring?new=branch&path=${pathParam}`) },
      { label: "Edit path", onSelect: () => nav(`/authoring?edit=${pathParam}`) },
    ],
    [nav, pathParam]
  );
  const path = detail.document;
  const nextTitle = detail.topics.find((t) => t.id === next)?.title;
  return (
    <>
      {next && (
        <Link
          className="btn btn-primary"
          to={`${itemHref(next)}?path=${encodeURIComponent(path.id)}`}
        >
          {anonymous ? "Start with" : "Continue with"} {nextTitle} <ArrowRight size={15} />
        </Link>
      )}
      {canAuthor && <Menu label="Path actions" items={menu} />}
    </>
  );
}

/**
 * A path's own text, beside its route. Its sections fold under their headings, because they
 * tend to walk the same topics the route already shows.
 */
export function PathAbout({ body }: { body: string }) {
  const { lead, sections } = useMemo(() => splitSections(body), [body]);
  return (
    <Section title="About this path" className="about">
      {lead && <Markdown>{lead}</Markdown>}
      {sections.map((s, i) => (
        <Fold key={`${i}:${s.title}`} label={s.title} open={i === 0 && !lead}>
          <Markdown>{s.content}</Markdown>
        </Fold>
      ))}
    </Section>
  );
}

function PathAside({ body, anonymous }: { body: string; anonymous: boolean }) {
  return (
    <aside className="column-side">
      {body && <PathAbout body={body} />}
      {!anonymous && (
        <Section title="Legend">
          <ul className="legend">
            <li>
              <StopMarker status="studied" /> Studied
            </li>
            <li>
              <StopMarker status="skipped" /> Skipped
            </li>
            <li>
              <Glyph state="developing" /> Understanding from your evidence
            </li>
          </ul>
        </Section>
      )}
    </aside>
  );
}

export function PathPage() {
  const { id = "" } = useParams();
  const session = useSession();
  const state = useLoad(
    () => operation<PathDetail>("get_path", { id }),
    `path:${id}:${session.role}`
  );
  useCrumbs(
    { label: "Learning paths", to: "/paths" },
    state.data && { label: state.data.document.title }
  );

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load this path."} />;
  }
  const detail = state.data;
  const path = detail.document;
  const cells = routeCells(detail);
  const next = path.data.primary.find((t) => topicStatus(detail, t) === "open");
  const studied = cells.filter((c) => c.status === "studied").length;

  return (
    <div className="page page-wide">
      <header className="doc-header">
        <div className="doc-header-main">
          <h1 className="doc-title">{path.title}</h1>
          {path.data.goal && (
            <div className="doc-lede">
              <Markdown>{path.data.goal}</Markdown>
            </div>
          )}
          {!session.isAnonymous && (
            <div className="path-progress">
              <RouteStrip cells={cells} label={path.title} />
              <span className="muted">
                {studied} of {cells.length} topics studied
              </span>
            </div>
          )}
        </div>
        <div className="doc-actions">
          <PathActions
            detail={detail}
            next={next}
            canAuthor={session.canAuthor}
            anonymous={session.isAnonymous}
          />
        </div>
      </header>
      <div className="columns">
        <div className="column-main">
          <LearningOutcomes path={path.data} />
          <PathRoute detail={detail} next={next} />
          {path.data.assessments && <PathChecks ids={path.data.assessments} />}
          <BeyondPath detail={detail} />
          <GuidanceLinks links={detail.guidance_backlinks} />
        </div>
        <PathAside body={path.body} anonymous={session.isAnonymous} />
      </div>
    </div>
  );
}
