import { operation } from "./api";
import { useLoad } from "./hooks";
import { weakestState, type UnderstandingState } from "./library";
import type { ContentDetail, Understanding } from "./types";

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

/** Objective text for each `target:objective` pair, read from the topics that define them. */
export function useObjectiveTexts(records: Understanding[]): Map<string, string> {
  const targets = [
    ...new Set(records.filter((r) => r.objective_id).map((r) => r.target_id)),
  ].sort();
  const state = useLoad(
    () =>
      Promise.all(
        targets.map((id) =>
          operation<{ content: ContentDetail }>("read", { id, include_personal: false })
            .then((r) => r.content)
            .catch(() => null)
        )
      ),
    `objectives:${targets.join(",")}`
  );
  const texts = new Map<string, string>();
  for (const detail of state.data ?? []) {
    const data = detail?.document.data;
    if (detail && data?.type === "topic") {
      data.objectives.forEach((o) => texts.set(`${detail.document.id}:${o.id}`, o.text));
    }
  }
  return texts;
}
