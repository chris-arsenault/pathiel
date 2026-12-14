import { useMemo } from "react";
import { operation } from "./api";
import { useLoad } from "./hooks";
import type {
  ArtifactKind,
  AttemptQuestion,
  ContentKind,
  Dimension,
  PathDetail,
  Summary,
  Understanding,
} from "./types";

/** The service answers `search` in pages of this size. A shorter page is the last one. */
const SEARCH_PAGE = 200;

/** Every published item a search matches, however many pages that takes. */
export async function searchAll(args: Record<string, unknown> = {}): Promise<Summary[]> {
  const found = new Map<string, Summary>();
  let offset = 0;
  for (;;) {
    const page = await operation<Summary[]>("search", { ...args, offset });
    const known = found.size;
    for (const item of page) {
      found.set(item.id, item);
    }
    offset += page.length;
    // A short page is the last one. A page of nothing new means paging is not advancing.
    if (page.length < SEARCH_PAGE || found.size === known) {
      return [...found.values()];
    }
  }
}

/**
 * A cached index of the whole library, used to browse it and to show titles wherever the
 * domain hands the UI a bare identifier.
 */
let cache: Promise<Summary[]> | null = null;
const paths = new Map<string, Promise<PathDetail>>();

export function loadLibrary(): Promise<Summary[]> {
  cache ??= searchAll().catch((err: unknown) => {
    cache = null;
    throw err;
  });
  return cache;
}

/** A path with its topics and what each topic lists, cached while the library index is. */
export function loadPath(id: string): Promise<PathDetail> {
  let found = paths.get(id);
  if (!found) {
    found = operation<PathDetail>("get_path", { id }).catch((err: unknown) => {
      paths.delete(id);
      throw err;
    });
    paths.set(id, found);
  }
  return found;
}

/** Drop the cached index; views that mount afterwards fetch a fresh one. */
export function invalidateLibrary(): void {
  cache = null;
  paths.clear();
}

/** Read the index anew, for a view that must show what was published since the last read. */
export function refreshLibrary(): Promise<Summary[]> {
  invalidateLibrary();
  return loadLibrary();
}

export function humanizeId(id: string): string {
  const tail = id.split(/[:/]/).at(-1) ?? id;
  const words = tail.replaceAll(/[-_.]+/g, " ").trim();
  return words ? words.replace(/^./, (c) => c.toUpperCase()) : id;
}

export function useLibrary() {
  const state = useLoad(loadLibrary, "library");
  return useMemo(() => {
    const items = state.data ?? [];
    const byId = new Map(items.map((s) => [s.id, s]));
    return {
      items,
      loading: state.loading,
      byId,
      titleOf: (id: string | null | undefined) =>
        id ? (byId.get(id)?.title ?? humanizeId(id)) : "",
    };
  }, [state.data, state.loading]);
}

export const KIND_LABEL: Record<ContentKind, string> = {
  path: "Learning path",
  topic: "Topic",
  lesson: "Lesson",
  concept: "Concept",
  term: "Term",
  article: "Article",
  worked_example: "Worked example",
  resource: "Source",
  question: "Question",
  assessment: "Assessment",
  widget: "Widget",
};

export const KIND_PLURAL: Record<ContentKind, string> = {
  path: "Paths",
  topic: "Topics",
  lesson: "Lessons",
  concept: "Concepts",
  term: "Terms",
  article: "Articles",
  worked_example: "Worked examples",
  resource: "Sources",
  question: "Questions",
  assessment: "Assessments",
  widget: "Widgets",
};

export function kindLabel(kind: string): string {
  return KIND_LABEL[kind as ContentKind] ?? kind.replaceAll("_", " ");
}

export type UnderstandingState = Understanding["state"] | "none";

export const STATE_LABEL: Record<UnderstandingState, string> = {
  none: "Not assessed",
  familiar: "Familiar",
  developing: "Developing",
  demonstrated: "Demonstrated",
  review_needed: "Review due",
};

const STATE_RANK: Record<UnderstandingState, number> = {
  review_needed: 0,
  developing: 1,
  familiar: 2,
  demonstrated: 3,
  none: 4,
};

/** The state that most needs attention among several records for one target. */
export function weakestState(states: UnderstandingState[]): UnderstandingState {
  return states.reduce<UnderstandingState>(
    (worst, s) => (STATE_RANK[s] < STATE_RANK[worst] ? s : worst),
    "none"
  );
}

export type TopicStatus = "studied" | "skipped" | "open";

/** Where the reader stands with one topic of a path, from what they have recorded. */
export function topicStatus(detail: PathDetail, id: string): TopicStatus {
  const events = detail.activity.filter((a) => a.item_id === id).map((a) => a.event);
  if (events.includes("completed")) {
    return "studied";
  }
  return events.includes("skipped") ? "skipped" : "open";
}

export const DIFFICULTIES = [
  { value: "foundational", label: "Foundational" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
  { value: "expert", label: "Expert" },
] as const;

export const DIMENSION_LABEL: Record<string, string> = {
  general: "General",
  recognition: "Recognise",
  recall: "Recall",
  explanation: "Explain",
  application: "Apply",
  derivation: "Derive",
  implementation: "Implement",
};

export const OUTCOME_LABEL: Record<string, string> = {
  success: "Succeeded",
  difficulty: "Struggled",
  familiar: "Familiar",
  correction: "Correction",
};

const SOURCE_LABEL: Record<string, string> = {
  self_report: "You",
  self_assessment: "Self-assessed",
  deterministic: "Auto-graded",
  tutor_observation: "Tutor",
  tutor_evaluation: "Tutor",
  tutor: "Tutor",
  import: "Import",
  authoring: "Authoring",
};

/** Who recorded something, in the learner's words: a named assistant, "You", or "Auto-graded". */
export function sourceLabel(source?: { kind?: string; provider?: string | null } | null): string {
  if (!source) {
    return "";
  }
  if (source.provider && source.provider !== "web" && source.provider !== "cli") {
    return source.provider;
  }
  return SOURCE_LABEL[source.kind ?? ""] ?? (source.kind ?? "").replaceAll("_", " ");
}

/** Authored topic depth ("core", "specialization", …) as display text. */
export function depthLabel(depth: string): string {
  const text = depth.replaceAll("_", " ").trim();
  return text ? text.replace(/^./, (c) => c.toUpperCase()) : "";
}

/** Personal note kinds, as the learner sees them. */
export const NOTE_KIND_LABEL: Record<ArtifactKind, string> = {
  note: "Note",
  gotcha: "Gotcha",
  question: "Open question",
  recommendation: "Recommendation",
};

/** Assessment modes, as the learner sees them. */
export const MODE_LABEL: Record<string, string> = {
  diagnostic: "Diagnostic",
  practice: "Practice",
  quiz: "Quiz",
  test: "Test",
  review: "Review session",
};

export type Verdict = { tone: "correct" | "partial" | "incorrect" | "pending"; label: string };

/** The outcome of one answered question, in words. Null while unanswered or not yet revealed. */
export function verdict(q: AttemptQuestion): Verdict | null {
  if (q.evaluation) {
    const s = q.evaluation.score;
    if (s >= 0.8) {
      return { tone: "correct", label: "Correct" };
    }
    return s > 0.2
      ? { tone: "partial", label: `Partly correct (${Math.round(s * 100)}%)` }
      : { tone: "incorrect", label: "Incorrect" };
  }
  return q.answer_key ? { tone: "pending", label: "Awaiting evaluation" } : null;
}

export const DIMENSIONS = Object.entries(DIMENSION_LABEL)
  .filter(([value]) => value !== "general")
  .map(([value, label]) => ({
    value: value as Dimension,
    label,
  }));
export const TARGET_KINDS = ["topic", "concept", "term"];
