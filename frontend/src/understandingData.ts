import { weakestState, type UnderstandingState } from "./library";
import type { Understanding } from "./types";

export type UnderstandingGroup = {
  targetId: string;
  title: string;
  state: UnderstandingState;
  records: Understanding[];
};

export function groupByTarget(records: Understanding[]): UnderstandingGroup[] {
  const groups = new Map<string, UnderstandingGroup>();
  for (const r of records) {
    const g = groups.get(r.target_id) ?? {
      targetId: r.target_id,
      title: r.title,
      state: "none",
      records: [],
    };
    g.records.push(r);
    g.state = weakestState([g.state, r.state]);
    groups.set(r.target_id, g);
  }
  return [...groups.values()];
}
