import { PathChecks } from "./InstructionRoute";
import { GuidanceLinks } from "./GuidanceLinks";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Check, GitBranch, SkipForward } from "lucide-react";
import { itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import {
  Empty,
  ErrorMessage,
  Glyph,
  KindIcon,
  Loading,
  PageHeader,
  Section,
  Segmented,
} from "./components";
import { useCrumbs } from "./crumbs";
import { depthLabel, weakestState, type UnderstandingState } from "./library";
import { Markdown } from "./MarkdownView";
import { Menu } from "./Menu";
import { BeyondPath, LearningOutcomes } from "./PathScope";
import { PathGraph } from "./PathGraph";
import { ProgressMeter, RouteStrip, type StripCell } from "./Progress";
import { useSession } from "./sessionContext";
import type { Branch, OrientData, PathDetail, Summary } from "./types";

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

type TopicStatus = StripCell["status"];

function topicStatus(detail: PathDetail, id: string): TopicStatus {
  const events = detail.activity.filter((a) => a.item_id === id).map((a) => a.event);
  if (events.includes("completed")) {
    return "studied";
  }
  return events.includes("skipped") ? "skipped" : "open";
}

function topicState(detail: PathDetail, id: string): UnderstandingState {
  return weakestState(
    (detail.understanding ?? []).filter((u) => u.target_id === id).map((u) => u.state)
  );
}

const STATUS_LABEL: Record<TopicStatus, string> = {
  studied: "Studied",
  skipped: "Skipped",
  open: "Not started",
};

function StopMarker({ status }: { status: TopicStatus }) {
  return (
    <span className={`stop-marker stop-${status}`} role="img" aria-label={STATUS_LABEL[status]}>
      {status === "studied" && <Check size={11} strokeWidth={3} />}
      {status === "skipped" && <SkipForward size={10} strokeWidth={2.5} />}
    </span>
  );
}

function Stop({ id, detail, next }: { id: string; detail: PathDetail; next: string | undefined }) {
  const topic = detail.topics.find((t) => t.id === id);
  const status = topicStatus(detail, id);
  const state = topicState(detail, id);
  return (
    <li className={`stop stop-${status} ${id === next ? "is-next" : ""}`}>
      <StopMarker status={status} />
      <div className="stop-body">
        <Link
          className="stop-title"
          to={`${itemHref(id)}?path=${encodeURIComponent(detail.document.id)}`}
        >
          {topic?.title ?? id}
        </Link>
        {topic?.summary && <span className="stop-summary">{topic.summary}</span>}
      </div>
      <div className="stop-meta">
        {id === next && <span className="next-label">Up next</span>}
        {state !== "none" && <Glyph state={state} />}
        {topic?.data.depth && <span className="depth">{depthLabel(topic.data.depth)}</span>}
      </div>
    </li>
  );
}

function BranchBlock({
  branch,
  detail,
  personal,
  next,
}: {
  branch: Branch;
  detail: PathDetail;
  personal: boolean;
  next: string | undefined;
}) {
  const title = (id?: string | null) => detail.topics.find((t) => t.id === id)?.title ?? id;
  return (
    <li className={`branch ${personal ? "personal" : ""}`}>
      <div className="branch-head">
        <GitBranch size={15} aria-hidden="true" />
        <span className="branch-title">{branch.title}</span>
        {personal && <span className="personal-label">Your branch</span>}
        {branch.rejoin_topic && (
          <span className="branch-rejoin">rejoins at {title(branch.rejoin_topic)}</span>
        )}
      </div>
      {branch.description && <p className="branch-desc">{branch.description}</p>}
      {personal && branch.compatible === false && (
        <p className="branch-warning">
          The path changed since you added this branch; check its anchors.
        </p>
      )}
      <ol className="route nested">
        {branch.topics.map((id) => (
          <Stop key={id} id={id} detail={detail} next={next} />
        ))}
      </ol>
    </li>
  );
}

function RouteOutline({ detail, next }: { detail: PathDetail; next: string | undefined }) {
  const primary = detail.document.data.primary;
  const all = [
    ...detail.document.data.branches.map((b) => ({ b, personal: false })),
    ...detail.personal_branches.map((b) => ({ b, personal: true })),
  ];
  const anchored = (id: string) => all.filter(({ b }) => b.from_topic === id);
  const floating = all.filter(({ b }) => !b.from_topic || !primary.includes(b.from_topic));
  const branch = ({ b, personal }: (typeof all)[number]) => (
    <BranchBlock key={b.id} branch={b} detail={detail} personal={personal} next={next} />
  );
  return (
    <ol className="route">
      {primary.map((id) => [
        <Stop key={id} id={id} detail={detail} next={next} />,
        ...anchored(id).map(branch),
      ])}
      {floating.map(branch)}
    </ol>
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

const PATH_VIEWS = [
  { value: "route" as const, label: "Outline" },
  { value: "map" as const, label: "Map" },
];

function PathAside({ body, anonymous }: { body: string; anonymous: boolean }) {
  return (
    <aside className="column-side">
      {body && (
        <Section title="About this path">
          <Markdown>{body}</Markdown>
        </Section>
      )}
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
  const [view, setView] = useState<"route" | "map">("route");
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
          <Section
            title="Route"
            actions={
              <Segmented label="Path view" value={view} onChange={setView} options={PATH_VIEWS} />
            }
          >
            {view === "route" ? (
              <RouteOutline detail={detail} next={next} />
            ) : (
              <PathGraph detail={detail} />
            )}
          </Section>
          {path.data.assessments && <PathChecks ids={path.data.assessments} />}
          <BeyondPath detail={detail} />
          <GuidanceLinks links={detail.guidance_backlinks} />
        </div>
        <PathAside body={path.body} anonymous={session.isAnonymous} />
      </div>
    </div>
  );
}
