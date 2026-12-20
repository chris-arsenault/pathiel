import { topicStatus } from "./library";
import type { Branch, PathDetail } from "./types";

/** Stops sit a fixed distance apart, so a longer line is a longer course. */
const STEP = 28;
/** Branch stops sit this far apart. A gap a branch spans widens until its stops fit. */
const BRANCH_STEP = 18;
const R = 5.5;
const BRANCH_R = 4;
const Y = 8;
const LANE = 15;
const PAD = R + 3;

type Status = ReturnType<typeof topicStatus>;
type Stop = { id: string; x: number; y: number; r: number; status: Status };
type Span = { from: number; back: number; lane: number };

function titleOf(detail: PathDetail, id: string) {
  return detail.topics.find((t) => t.id === id)?.title ?? id;
}

/** Where a branch leaves and rejoins the main route. An open end runs past the last stop. */
function endsOf(branch: Branch, primary: string[]): [number, number | null] {
  const from = branch.from_topic ? primary.indexOf(branch.from_topic) : 0;
  const back = branch.rejoin_topic ? primary.indexOf(branch.rejoin_topic) : -1;
  return [Math.max(0, from), back > from ? back : null];
}

/** Stop positions on the main route, with each gap wide enough for the branches across it. */
function mainStops(primary: string[], branches: Branch[]): number[] {
  const gaps = primary.slice(1).map(() => STEP);
  for (const b of branches) {
    const [from, back] = endsOf(b, primary);
    if (back === null) continue;
    const each = ((b.topics.length + 1) * BRANCH_STEP) / (back - from);
    for (let g = from; g < back; g += 1) gaps[g] = Math.max(gaps[g], each);
  }
  return primary.map((_, i) => PAD + gaps.slice(0, i).reduce((a, b) => a + b, 0));
}

/** A branch takes the first lane no earlier branch uses over the same stretch of the route. */
function laneOf(spans: Span[], from: number, back: number) {
  let lane = 0;
  while (spans.some((s) => s.lane === lane && s.from <= back && from <= s.back)) lane += 1;
  return lane;
}

function branchShape(xa: number, xb: number | null, count: number, lane: number) {
  const y = Y + LANE * (lane + 1);
  const gap = xb === null ? BRANCH_STEP : (xb - xa) / (count + 1);
  const dots = Array.from({ length: count }, (_, i) => xa + gap * (i + 1));
  const end = xb ?? dots[dots.length - 1];
  const down = `M ${xa} ${Y} C ${xa} ${y}, ${xa} ${y}, ${xa + 7} ${y}`;
  const line =
    xb === null
      ? `${down} L ${end} ${y}`
      : `${down} L ${xb - 7} ${y} C ${xb} ${y}, ${xb} ${y}, ${xb} ${Y}`;
  return { line, dots, y, end };
}

function routeLabel(primary: number, stops: Stop[]) {
  const branched = stops.length - primary;
  const studied = stops.filter((s) => s.status === "studied").length;
  return `${primary} topics on the main route${
    branched > 0 ? ` and ${branched} on branches` : ""
  }, ${studied} studied`;
}

/**
 * The lane below the route that each branch runs in. Shorter branches take the upper lanes, so
 * the drop of a longer branch never crosses one of them.
 */
function assignLanes(branches: Branch[], primary: string[]): Map<Branch, number> {
  const far = primary.length + Math.max(0, ...branches.map((b) => b.topics.length));
  const reach = (b: Branch): [number, number] => {
    const [from, back] = endsOf(b, primary);
    return [from, back ?? far];
  };
  const length = (b: Branch) => reach(b)[1] - reach(b)[0];
  const spans: Span[] = [];
  const lanes = new Map<Branch, number>();
  for (const b of [...branches].sort((x, y) => length(x) - length(y))) {
    const [from, back] = reach(b);
    const lane = laneOf(spans, from, back);
    spans.push({ from, back, lane });
    lanes.set(b, lane);
  }
  return lanes;
}

/**
 * A path drawn as its route: one stop per topic on the main line, branches as dashed loops
 * below it. Studied stops are filled, and the next stop has a ring.
 */
export function RouteLine({ detail, next }: { detail: PathDetail; next?: string }) {
  const { primary, branches } = detail.document.data;
  const xs = mainStops(primary, branches);
  const status = (id: string) => topicStatus(detail, id);
  const stops: Stop[] = primary.map((id, i) => ({ id, x: xs[i], y: Y, r: R, status: status(id) }));
  const lanes = assignLanes(branches, primary);
  const loops = branches.map((b) => {
    const [from, back] = endsOf(b, primary);
    const lane = lanes.get(b) ?? 0;
    const shape = branchShape(xs[from], back === null ? null : xs[back], b.topics.length, lane);
    shape.dots.forEach((x, i) =>
      stops.push({ id: b.topics[i], x, y: shape.y, r: BRANCH_R, status: status(b.topics[i]) })
    );
    return { id: b.id, ...shape };
  });
  const open = primary.findIndex((id) => status(id) === "open");
  const reached = open === -1 ? xs.length - 1 : open;
  const width = Math.max(...stops.map((s) => s.x), ...loops.map((l) => l.end)) + PAD;
  const height = Math.max(...stops.map((s) => s.y)) + PAD;
  return (
    <svg
      className="route-line"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={routeLabel(primary.length, stops)}
    >
      {loops.map((l) => (
        <path key={l.id} d={l.line} className="route-branch" />
      ))}
      <line x1={xs[0]} x2={xs[xs.length - 1]} y1={Y} y2={Y} className="route-track" />
      {reached > 0 && <line x1={xs[0]} x2={xs[reached]} y1={Y} y2={Y} className="route-done" />}
      {stops.map((s) => (
        <circle
          key={s.id}
          cx={s.x}
          cy={s.y}
          r={s.r}
          className={`route-stop route-${s.status} ${s.id === next ? "route-next" : ""}`}
        >
          <title>{titleOf(detail, s.id)}</title>
        </circle>
      ))}
    </svg>
  );
}
