import { useMemo } from "react";
import { formatNumber } from "./math";

export type PlotPoint = { x: number; y: number };

export type PlotSeries = {
  id: string;
  label?: string;
  points: PlotPoint[];
  kind?: "line" | "scatter";
  dashed?: boolean;
};

export type PlotGuide = {
  value: number;
  label?: string;
};

export type PlotMarker = {
  x: number;
  y: number;
  label?: string;
};

export type Plot2DProps = {
  series: PlotSeries[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  xLabel?: string;
  yLabel?: string;
  xLines?: PlotGuide[];
  yLines?: PlotGuide[];
  markers?: PlotMarker[];
  height?: number;
};

type Bounds = { xMin: number; xMax: number; yMin: number; yMax: number };

const VIEW_W = 560;
const PAD = { top: 18, right: 20, bottom: 38, left: 52 };

function safeRange(min: number, max: number): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 1];
  }
  if (min === max) {
    const pad = min === 0 ? 1 : Math.abs(min) * 0.2;
    return [min - pad, max + pad];
  }
  return [min, max];
}

function collectCoordinates(
  series: PlotSeries[],
  markers: PlotMarker[] | undefined
): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of series) {
    for (const p of s.points) {
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
        xs.push(p.x);
        ys.push(p.y);
      }
    }
  }
  for (const m of markers ?? []) {
    if (Number.isFinite(m.x) && Number.isFinite(m.y)) {
      xs.push(m.x);
      ys.push(m.y);
    }
  }
  return { xs, ys };
}

function computeBounds(
  series: PlotSeries[],
  markers: PlotMarker[] | undefined,
  xDomain?: [number, number],
  yDomain?: [number, number]
): Bounds {
  const { xs, ys } = collectCoordinates(series, markers);
  const [xMin, xMax] = xDomain ?? safeRange(Math.min(...xs), Math.max(...xs));
  const [yMin, yMax] = yDomain ?? safeRange(Math.min(...ys), Math.max(...ys));
  return { xMin, xMax, yMin, yMax };
}

function ticks(min: number, max: number, count = 5): number[] {
  const step = (max - min) / (count - 1);
  return Array.from({ length: count }, (_, i) => min + i * step);
}

function polylinePath(
  points: PlotPoint[],
  sx: (x: number) => number,
  sy: (y: number) => number
): string {
  const segments: string[] = [];
  let penDown = false;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      penDown = false;
      continue;
    }
    const cmd = penDown ? "L" : "M";
    segments.push(`${cmd}${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`);
    penDown = true;
  }
  return segments.join(" ");
}

function SeriesLayer({
  series,
  sx,
  sy,
}: {
  series: PlotSeries[];
  sx: (x: number) => number;
  sy: (y: number) => number;
}) {
  return (
    <>
      {series.map((s, idx) => {
        const cls = `pw-series-${idx % 6}`;
        if (s.kind === "scatter") {
          return (
            <g key={s.id} className={cls}>
              {s.points
                .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
                .map((p, i) => (
                  <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={3.5} className="pw-plot-dot" />
                ))}
            </g>
          );
        }
        return (
          <path
            key={s.id}
            d={polylinePath(s.points, sx, sy)}
            className={`pw-plot-line ${cls}${s.dashed ? " pw-plot-dashed" : ""}`}
          />
        );
      })}
    </>
  );
}

function GuidesLayer({
  xLines,
  yLines,
  markers,
  innerH,
  innerW,
  sx,
  sy,
}: {
  xLines?: PlotGuide[];
  yLines?: PlotGuide[];
  markers?: PlotMarker[];
  innerH: number;
  innerW: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
}) {
  return (
    <>
      {xLines?.map((g, i) => (
        <g key={`x-${i}`}>
          <line
            x1={sx(g.value)}
            x2={sx(g.value)}
            y1={PAD.top}
            y2={PAD.top + innerH}
            className="pw-plot-guide"
          />
          {g.label && (
            <text x={sx(g.value) + 4} y={PAD.top + 12} className="pw-plot-guide-label">
              {g.label}
            </text>
          )}
        </g>
      ))}
      {yLines?.map((g, i) => (
        <g key={`y-${i}`}>
          <line
            x1={PAD.left}
            x2={PAD.left + innerW}
            y1={sy(g.value)}
            y2={sy(g.value)}
            className="pw-plot-guide"
          />
          {g.label && (
            <text x={PAD.left + 6} y={sy(g.value) - 4} className="pw-plot-guide-label">
              {g.label}
            </text>
          )}
        </g>
      ))}
      {markers?.map((m, i) => (
        <g key={`m-${i}`} className="pw-plot-marker">
          <circle cx={sx(m.x)} cy={sy(m.y)} r={5} />
          {m.label && (
            <text x={sx(m.x) + 8} y={sy(m.y) + 4}>
              {m.label}
            </text>
          )}
        </g>
      ))}
    </>
  );
}

function AxesLayer({
  xTicks,
  yTicks,
  innerW,
  innerH,
  viewH,
  xLabel,
  yLabel,
  sx,
  sy,
}: {
  xTicks: number[];
  yTicks: number[];
  innerW: number;
  innerH: number;
  viewH: number;
  xLabel?: string;
  yLabel?: string;
  sx: (x: number) => number;
  sy: (y: number) => number;
}) {
  return (
    <>
      {xTicks.map((t, i) => (
        <g key={`gx-${i}`}>
          <line x1={sx(t)} x2={sx(t)} y1={PAD.top} y2={PAD.top + innerH} className="pw-grid" />
          <text x={sx(t)} y={PAD.top + innerH + 16} textAnchor="middle" className="pw-tick">
            {formatNumber(t, 2)}
          </text>
        </g>
      ))}
      {yTicks.map((t, i) => (
        <g key={`gy-${i}`}>
          <line x1={PAD.left} x2={PAD.left + innerW} y1={sy(t)} y2={sy(t)} className="pw-grid" />
          <text x={PAD.left - 8} y={sy(t) + 4} textAnchor="end" className="pw-tick">
            {formatNumber(t, 2)}
          </text>
        </g>
      ))}
      <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} className="pw-plot-frame" />
      {xLabel && (
        <text x={PAD.left + innerW / 2} y={viewH - 4} textAnchor="middle" className="pw-axis">
          {xLabel}
        </text>
      )}
      {yLabel && (
        <text
          x={14}
          y={PAD.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${PAD.top + innerH / 2})`}
          className="pw-axis"
        >
          {yLabel}
        </text>
      )}
    </>
  );
}

export function Plot2D({
  series,
  xDomain,
  yDomain,
  xLabel,
  yLabel,
  xLines,
  yLines,
  markers,
  height = 240,
}: Plot2DProps) {
  const viewH = Math.max(160, Math.min(600, Math.round(height)));
  const innerW = VIEW_W - PAD.left - PAD.right;
  const innerH = viewH - PAD.top - PAD.bottom;

  const { xTicks, yTicks, sx, sy } = useMemo(() => {
    const b = computeBounds(series, markers, xDomain, yDomain);
    return {
      xTicks: ticks(b.xMin, b.xMax),
      yTicks: ticks(b.yMin, b.yMax),
      sx: (x: number) => PAD.left + ((x - b.xMin) / (b.xMax - b.xMin)) * innerW,
      sy: (y: number) => PAD.top + innerH - ((y - b.yMin) / (b.yMax - b.yMin)) * innerH,
    };
  }, [series, markers, xDomain, yDomain, innerW, innerH]);

  const labeled = series.filter((s) => s.label);
  const aria = xLabel || yLabel ? `Plot of ${yLabel ?? "y"} vs ${xLabel ?? "x"}` : "2D plot";

  return (
    <figure className="pw-plot">
      <svg viewBox={`0 0 ${VIEW_W} ${viewH}`} className="pw-plot-svg" role="img" aria-label={aria}>
        <AxesLayer
          xTicks={xTicks}
          yTicks={yTicks}
          innerW={innerW}
          innerH={innerH}
          viewH={viewH}
          xLabel={xLabel}
          yLabel={yLabel}
          sx={sx}
          sy={sy}
        />
        <GuidesLayer
          xLines={xLines}
          yLines={yLines}
          markers={markers}
          innerH={innerH}
          innerW={innerW}
          sx={sx}
          sy={sy}
        />
        <SeriesLayer series={series} sx={sx} sy={sy} />
      </svg>
      {labeled.length > 0 && (
        <figcaption className="pw-legend">
          {labeled.map((s, idx) => (
            <span key={s.id} className={`pw-legend-item pw-series-${idx % 6}`}>
              <span className="pw-swatch" aria-hidden="true" />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
