import { Link } from "react-router-dom";
import { itemHref } from "./api";
import { depthLabel } from "./library";
import type { Branch, PathDetail } from "./types";

const NODE_W = 236;
const NODE_H = 64;
const NODE_GAP = 26;
const LANE_GAP = 44;
const MARGIN = 24;

function GraphNode({ detail, id, x, y }: { detail: PathDetail; id: string; x: number; y: number }) {
  const topic = detail.topics.find((t) => t.id === id);
  const completed = detail.activity.some((a) => a.item_id === id && a.event === "completed");
  const subtitle = completed ? "Studied" : depthLabel(topic?.data.depth || "topic");
  return (
    <Link to={`${itemHref(id)}?path=${encodeURIComponent(detail.document.id)}`}>
      <g className="graph-node">
        <rect
          x={x}
          y={y}
          width={NODE_W}
          height={NODE_H}
          rx={6}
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

/** Branch-lane map of a path: the primary route on the left, one lane per branch. */
export function PathGraph({ detail }: { detail: PathDetail }) {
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
