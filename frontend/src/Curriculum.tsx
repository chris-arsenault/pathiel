import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, ChevronDown, GitBranch, List, Network } from "lucide-react";
import { displayKind, itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import { Badge, Empty, ErrorMessage, Loading, PageHeading, Panel, StatusIcon } from "./components";
import { Markdown } from "./MarkdownView";
import type { Branch, PathDetail, Summary } from "./types";

export function PathsPage() {
  const state = useLoad(() => operation<Summary[]>("search", { kind: "path" }), "paths");
  const paths = state.data ?? [];

  return (
    <>
      <PageHeading
        eyebrow="Curriculum"
        title="Learning paths"
        description="Structured routes through the knowledge library. Follow the main path, take a specialization, or revisit foundations."
      />
      <ErrorMessage error={state.error} />
      {state.loading && <Loading />}
      {!state.loading && paths.length > 0 && (
        <div className="path-cards">
          {paths.map((p) => (
            <Link key={p.id} to={pathHref(p.id)} className="path-card">
              <div className="path-card-mark">
                <GitBranch size={28} />
              </div>
              <div className="eyebrow">Learning path</div>
              <h2>{p.title}</h2>
              <p>{p.summary}</p>
              <div className="text-link">
                Open curriculum <ArrowRight size={16} />
              </div>
            </Link>
          ))}
        </div>
      )}
      {!state.loading && paths.length === 0 && (
        <Empty>
          No learning paths yet. Create one directly or bulk-import a collection in the authoring
          workspace.
        </Empty>
      )}
    </>
  );
}

function topicUnderstandingState(detail: PathDetail, id: string): string | null {
  const entries = (detail.understanding ?? []).filter((u) => u.target_id === id);
  if (entries.length === 0) {
    return null;
  }
  if (entries.some((u) => u.state === "review_needed")) {
    return "review_needed";
  }
  if (entries.some((u) => u.state === "developing")) {
    return "developing";
  }
  if (entries.some((u) => u.state === "demonstrated")) {
    return "demonstrated";
  }
  return "familiar";
}

function understandingBadgeTone(state: string | null): string {
  if (state === "demonstrated") {
    return "success";
  }
  if (state === "developing" || state === "review_needed") {
    return "warning";
  }
  return "";
}

function TopicLine({ id, detail, pathId }: { id: string; detail: PathDetail; pathId: string }) {
  const topic = detail.topics.find((t) => t.id === id);
  const status = detail.activity.find((a) => a.item_id === id)?.event;
  const understanding = topicUnderstandingState(detail, id);
  if (!topic) {
    return <div className="error-message">Missing topic: {id}</div>;
  }
  const uTone = understandingBadgeTone(understanding);
  return (
    <Link className="topic-line" to={`${itemHref(id)}?path=${encodeURIComponent(pathId)}`}>
      <StatusIcon status={status} />
      <div className="topic-line-body">
        <div className="row-title">{topic.title}</div>
        <p>{topic.summary}</p>
      </div>
      <div className="right-stack">
        <Badge>{displayKind(topic.data.depth || "topic")}</Badge>
        {understanding && <Badge tone={uTone}>{displayKind(understanding)}</Badge>}
        {status === "skipped" && <span className="micro">Skipped</span>}
      </div>
      <ArrowRight size={16} />
    </Link>
  );
}

function BranchOutline({
  branch,
  detail,
  personal,
}: {
  branch: Branch;
  detail: PathDetail;
  personal: boolean;
}) {
  const title = (id?: string | null) => detail.topics.find((t) => t.id === id)?.title ?? id;
  const meta =
    [
      branch.from_topic ? `From ${title(branch.from_topic)}` : null,
      branch.rejoin_topic ? `Rejoins ${title(branch.rejoin_topic)}` : null,
      personal ? "Personal branch" : null,
    ]
      .filter(Boolean)
      .join(" · ") || "Specialization";

  return (
    <details className="branch-outline" open>
      <summary>
        <GitBranch size={18} />
        <div>
          <strong>{branch.title}</strong>
          <div className="micro">{meta}</div>
        </div>
        {personal && branch.compatible === false && (
          <Badge tone="warning">Canonical path changed</Badge>
        )}
        <ChevronDown size={15} />
      </summary>
      {branch.description && <p className="branch-description">{branch.description}</p>}
      {branch.topics.map((id) => (
        <TopicLine key={id} id={id} detail={detail} pathId={detail.document.id} />
      ))}
    </details>
  );
}

const NODE_W = 236;
const NODE_H = 64;
const NODE_GAP = 26;
const LANE_GAP = 44;
const MARGIN = 24;

function GraphNode({ detail, id, x, y }: { detail: PathDetail; id: string; x: number; y: number }) {
  const topic = detail.topics.find((t) => t.id === id);
  const completed = detail.activity.some((a) => a.item_id === id && a.event === "completed");
  const subtitle = completed ? "Completed" : topic?.data.depth || "Topic";
  return (
    <Link to={`${itemHref(id)}?path=${encodeURIComponent(detail.document.id)}`}>
      <g className="graph-node">
        <rect
          x={x}
          y={y}
          width={NODE_W}
          height={NODE_H}
          rx={9}
          className={completed ? "graph-box completed" : "graph-box"}
        />
        <foreignObject x={x + 12} y={y + 8} width={NODE_W - 24} height={NODE_H - 16}>
          <div className="graph-node-text">{topic?.title ?? id}</div>
          <div className="graph-node-sub">{subtitle}</div>
        </foreignObject>
      </g>
    </Link>
  );
}

function BranchLane({
  branch,
  laneIndex,
  detail,
  primaryPositions,
}: {
  branch: Branch;
  laneIndex: number;
  detail: PathDetail;
  primaryPositions: Map<string, { x: number; y: number }>;
}) {
  const x = MARGIN + (laneIndex + 1) * (NODE_W + LANE_GAP);
  const start = primaryPositions.get(branch.from_topic ?? "");
  const y = (start?.y ?? MARGIN + 38) + NODE_H + NODE_GAP;
  const rejoin = primaryPositions.get(branch.rejoin_topic ?? "");
  const endY = y + (branch.topics.length - 1) * (NODE_H + NODE_GAP);
  const label = branch.title.length > 30 ? `${branch.title.slice(0, 29)}…` : branch.title;

  return (
    <g>
      <text x={x} y={Math.max(MARGIN + 15, y - 15)} className="graph-label">
        {label}
      </text>
      {start && (
        <path
          d={`M${start.x + NODE_W} ${start.y + NODE_H / 2} H${x + NODE_W / 2} V${y - 3}`}
          className="graph-edge branch-edge"
          markerEnd="url(#graph-arrow)"
        />
      )}
      {branch.topics.map((id, i) => {
        const yy = y + i * (NODE_H + NODE_GAP);
        return (
          <g key={`${branch.id}-${id}`}>
            {i > 0 && (
              <path
                d={`M${x + NODE_W / 2} ${yy - NODE_GAP} V${yy - 3}`}
                className="graph-edge"
                markerEnd="url(#graph-arrow)"
              />
            )}
            <GraphNode detail={detail} id={id} x={x} y={yy} />
          </g>
        );
      })}
      {rejoin && branch.topics.length > 0 && (
        <path
          d={`M${x} ${endY + NODE_H / 2} H${rejoin.x + NODE_W + 12} V${rejoin.y + NODE_H / 2} H${rejoin.x + NODE_W + 3}`}
          className="graph-edge branch-edge"
          markerEnd="url(#graph-arrow)"
        />
      )}
    </g>
  );
}

function Graph({ detail }: { detail: PathDetail }) {
  const primary = detail.document.data.primary;
  const branches = [...detail.document.data.branches, ...detail.personal_branches];
  const width = Math.max(320, (branches.length + 1) * (NODE_W + LANE_GAP) + MARGIN * 2 - LANE_GAP);
  const maxRows = Math.max(
    primary.length,
    ...branches.map((b) => Math.max(0, primary.indexOf(b.from_topic ?? "")) + b.topics.length + 2)
  );
  const height = Math.max(200, (maxRows + 1) * (NODE_H + NODE_GAP) + MARGIN * 2);
  const primaryPositions = new Map(
    primary.map((id, i) => [id, { x: MARGIN, y: MARGIN + 38 + i * (NODE_H + NODE_GAP) }])
  );

  return (
    <div className="graph-scroll">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label="Learning path branch diagram"
      >
        <defs>
          <marker id="graph-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
            <path d="M0 0 L6 3 L0 6" className="graph-arrow" />
          </marker>
        </defs>
        <text x={MARGIN} y={MARGIN + 15} className="graph-label">
          Primary path
        </text>
        {primary.map((id, i) => {
          const pos = primaryPositions.get(id)!;
          return (
            <g key={id}>
              {i > 0 && (
                <path
                  d={`M${pos.x + NODE_W / 2} ${pos.y - NODE_GAP} V${pos.y - 3}`}
                  className="graph-edge"
                  markerEnd="url(#graph-arrow)"
                />
              )}
              <GraphNode detail={detail} id={id} x={pos.x} y={pos.y} />
            </g>
          );
        })}
        {branches.map((branch, j) => (
          <BranchLane
            key={branch.id}
            branch={branch}
            laneIndex={j}
            detail={detail}
            primaryPositions={primaryPositions}
          />
        ))}
      </svg>
    </div>
  );
}

function PathCurriculumView({
  detail,
  view,
  onViewChange,
}: {
  detail: PathDetail;
  view: "outline" | "graph";
  onViewChange: (next: "outline" | "graph") => void;
}) {
  const path = detail.document;
  return (
    <>
      <div className="section-toolbar">
        <h2>Curriculum</h2>
        <div className="tabs">
          <button
            type="button"
            className={view === "outline" ? "active" : ""}
            onClick={() => onViewChange("outline")}
          >
            <List size={16} />
            Outline
          </button>
          <button
            type="button"
            className={view === "graph" ? "active" : ""}
            onClick={() => onViewChange("graph")}
          >
            <Network size={16} />
            Graph
          </button>
        </div>
      </div>
      {view === "graph" ? (
        <Panel>
          <Graph detail={detail} />
        </Panel>
      ) : (
        <>
          <Panel title="Primary route" subtitle="Recommended sequence, not a locked progression">
            {path.data.primary.map((t) => (
              <TopicLine key={t} id={t} detail={detail} pathId={path.id} />
            ))}
          </Panel>
          <div className="branch-grid">
            {path.data.branches.map((b) => (
              <BranchOutline key={b.id} branch={b} detail={detail} personal={false} />
            ))}
            {detail.personal_branches.map((b) => (
              <BranchOutline key={b.id} branch={b} detail={detail} personal />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function PathPage() {
  const { id = "" } = useParams();
  const state = useLoad(() => operation<PathDetail>("get_path", { id }), `path:${id}`);
  const [view, setView] = useState<"outline" | "graph">("outline");

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Path unavailable"} />;
  }

  const detail = state.data;
  const path = detail.document;
  const ids = new Set(detail.topics.map((t) => t.id));
  const complete = detail.activity.filter(
    (a) => a.event === "completed" && ids.has(a.item_id)
  ).length;
  const next = path.data.primary.find(
    (t) =>
      !detail.activity.some((a) => a.item_id === t && ["completed", "skipped"].includes(a.event))
  );

  return (
    <>
      <div className="breadcrumbs">
        <Link to="/paths">Learning paths</Link>
        <span>/</span>
        <span>{path.title}</span>
      </div>
      <PageHeading
        eyebrow="Learning path"
        title={path.title}
        description={path.summary}
        actions={
          <div className="button-row">
            <Link className="button" to={`/authoring?edit=${encodeURIComponent(path.id)}`}>
              <GitBranch size={16} /> Add branch
            </Link>
            {next && (
              <Link
                className="button primary"
                to={`${itemHref(next)}?path=${encodeURIComponent(path.id)}`}
              >
                Continue <ArrowRight size={16} />
              </Link>
            )}
          </div>
        }
      />
      <Panel className="goal-panel">
        <div className="eyebrow">Learning objective</div>
        <Markdown>{path.data.goal}</Markdown>
        <div className="progress-caption">
          <span>
            {complete} of {ids.size} topics completed
          </span>
          <span className="muted">Activity, not mastery</span>
        </div>
        <progress value={complete} max={Math.max(1, ids.size)} />
      </Panel>
      <PathCurriculumView detail={detail} view={view} onViewChange={setView} />
      {path.body && (
        <Panel title="About this path">
          <Markdown>{path.body}</Markdown>
        </Panel>
      )}
    </>
  );
}
