import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, GitBranch, SkipForward } from "lucide-react";
import { itemHref } from "./api";
import { Glyph, Section, Segmented } from "./components";
import { useFolds, useToggled, type Toggle } from "./folds";
import {
  depthLabel,
  topicStatus,
  weakestState,
  type TopicStatus,
  type UnderstandingState,
} from "./library";
import { PathGraph } from "./PathGraph";
import type { Branch, PathDetail } from "./types";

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

export function StopMarker({ status }: { status: TopicStatus }) {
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

type Folds = { open: string[]; toggle: Toggle };

/** A closed branch says what it is, how long it runs and where it rejoins the core route. */
function BranchBlock({
  branch,
  detail,
  personal,
  next,
  folds,
}: {
  branch: Branch;
  detail: PathDetail;
  personal: boolean;
  next: string | undefined;
  folds: Folds;
}) {
  const title = (id?: string | null) => detail.topics.find((t) => t.id === id)?.title ?? id;
  const toggled = useToggled(branch.id, folds.toggle);
  const studied = branch.topics.filter((id) => topicStatus(detail, id) === "studied").length;
  const facts = [
    branch.topics.length + (branch.topics.length === 1 ? " topic" : " topics"),
    studied > 0 && studied + " studied",
    branch.rejoin_topic && "rejoins at " + title(branch.rejoin_topic),
  ].filter(Boolean);
  return (
    <li className={`branch ${personal ? "personal" : ""}`}>
      <details open={folds.open.includes(branch.id)} onToggle={toggled}>
        <summary className="branch-head">
          <GitBranch size={15} aria-hidden="true" />
          <span className="branch-text">
            <span className="branch-title">
              {branch.title}
              {personal && <span className="personal-label">Your branch</span>}
            </span>
            <span className="branch-rejoin">{facts.join(" · ")}</span>
            {branch.description && <span className="branch-desc">{branch.description}</span>}
          </span>
          <ChevronDown size={16} className="branch-chevron" aria-hidden="true" />
        </summary>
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
      </details>
    </li>
  );
}

type Placed = { b: Branch; personal: boolean };

function branches(detail: PathDetail): Placed[] {
  return [
    ...detail.document.data.branches.map((b) => ({ b, personal: false })),
    ...detail.personal_branches.map((b) => ({ b, personal: true })),
  ];
}

function RouteOutline({
  detail,
  next,
  folds,
}: {
  detail: PathDetail;
  next: string | undefined;
  folds: Folds;
}) {
  const primary = detail.document.data.primary;
  const all = branches(detail);
  const anchored = (id: string) => all.filter(({ b }) => b.from_topic === id);
  const floating = all.filter(({ b }) => !b.from_topic || !primary.includes(b.from_topic));
  const branch = ({ b, personal }: Placed) => (
    <BranchBlock
      key={b.id}
      branch={b}
      detail={detail}
      personal={personal}
      next={next}
      folds={folds}
    />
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

const PATH_VIEWS = [
  { value: "route" as const, label: "Outline" },
  { value: "map" as const, label: "Map" },
];

/**
 * The route as an outline or a map. The outline shows the core sequence with each branch
 * closed, except the reader's own branches and any branch they have already started.
 */
export function PathRoute({ detail, next }: { detail: PathDetail; next: string | undefined }) {
  const [view, setView] = useState<"route" | "map">("route");
  const all = branches(detail);
  const ids = all.map(({ b }) => b.id);
  const folds = useFolds(`path:${detail.document.id}`, () =>
    all
      .filter(
        ({ b, personal }) => personal || b.topics.some((id) => topicStatus(detail, id) !== "open")
      )
      .map(({ b }) => b.id)
  );
  const allOpen = ids.every((id) => folds.open.includes(id));
  const { choose } = folds;
  const toggleAll = useCallback(() => choose(allOpen ? [] : ids), [allOpen, ids, choose]);
  return (
    <Section
      title="Route"
      actions={
        <>
          {view === "route" && ids.length > 1 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
              {allOpen ? "Collapse branches" : "Expand branches"}
            </button>
          )}
          <Segmented label="Path view" value={view} onChange={setView} options={PATH_VIEWS} />
        </>
      }
    >
      {view === "route" ? (
        <RouteOutline detail={detail} next={next} folds={folds} />
      ) : (
        <PathGraph detail={detail} />
      )}
    </Section>
  );
}
