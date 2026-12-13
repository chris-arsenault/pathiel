/** Compact study progress: a thin bar plus the count it encodes. Activity, not mastery. */
export function ProgressMeter({ done, total }: { done: number; total: number }) {
  const width = 72;
  const filled = total > 0 ? Math.round((Math.min(done, total) / total) * width) : 0;
  return (
    <span className="meter">
      <svg width={width} height="4" viewBox={`0 0 ${width} 4`} aria-hidden="true">
        <rect width={width} height="4" rx="2" className="meter-track" />
        <rect width={filled} height="4" rx="2" className="meter-fill" />
      </svg>
      <span className="meter-text">
        {done} of {total} studied
      </span>
    </span>
  );
}

export type StripCell = { id: string; title: string; status: "studied" | "skipped" | "open" };

/** One cell per topic in route order, so position and gaps are visible at a glance. */
export function RouteStrip({ cells, label }: { cells: StripCell[]; label: string }) {
  const studied = cells.filter((c) => c.status === "studied").length;
  return (
    <div
      className="route-strip"
      role="img"
      aria-label={`${label}: ${studied} of ${cells.length} studied`}
    >
      {cells.map((c) => (
        <span key={c.id} className={`strip-cell strip-${c.status}`} />
      ))}
    </div>
  );
}
