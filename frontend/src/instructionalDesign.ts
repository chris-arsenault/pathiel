import spec from "./instructionalDesign.spec.json";

/** How one lesson teaches one concept: the author's answers to seven questions. */
export type TeachingIntention = {
  concept_id: string;
  entry_knowledge: string;
  conceptual_transition: string;
  motivation: string;
  teaching_approach: string;
  formal_treatment: string;
  demonstration: string;
  depth_boundary: string;
};
/** A lesson's plan, read by authors only. */
export type InstructionalDesign = { premise: string; concepts: TeachingIntention[] };

/** The question a lesson's premise answers. */
export const PREMISE_QUESTION = spec.premise;

export type Answers = Omit<TeachingIntention, "concept_id">;
export type Question = { field: keyof Answers; label: string; question: string };

/** The seven decisions of a teaching intention. The server checks the same list. */
export const QUESTIONS = spec.questions as Question[];
export const BLANK = Object.fromEntries(QUESTIONS.map((q) => [q.field, ""])) as Answers;

/** A design while it is edited. Answers stay with their concept while it is unpicked. */
export type DesignDraft = { premise: string; answers: Record<string, Answers> };

export function designDraft(design: InstructionalDesign | undefined): DesignDraft {
  const answers: Record<string, Answers> = {};
  for (const { concept_id, ...rest } of design?.concepts ?? []) {
    answers[concept_id] = { ...BLANK, ...rest };
  }
  return { premise: design?.premise ?? "", answers };
}

/** Whether the author has written any of the design for the concepts the lesson teaches. */
export function designStarted(draft: DesignDraft, concepts: string[]): boolean {
  const written = (id: string) =>
    QUESTIONS.some((q) => (draft.answers[id]?.[q.field] ?? "").trim() !== "");
  return draft.premise.trim() !== "" || concepts.some(written);
}

/** The design as it is saved: one teaching intention per taught concept, in the picked order. */
export function designPayload(draft: DesignDraft, concepts: string[]): InstructionalDesign {
  return {
    premise: draft.premise.trim(),
    concepts: concepts.map((concept_id) => ({
      concept_id,
      ...(draft.answers[concept_id] ?? BLANK),
    })),
  };
}
