import { useCallback } from "react";
import type { StudioIndex } from "./authoringIndex";
import { TextAreaField } from "./FormFields";
import {
  BLANK,
  PREMISE_QUESTION,
  QUESTIONS,
  type Answers,
  type DesignDraft,
  type Question,
} from "./instructionalDesign";

function AnswerField({
  concept,
  question,
  value,
  required,
  onAnswer,
}: {
  concept: string;
  question: Question;
  value: string;
  required: boolean;
  onAnswer: (concept: string, field: keyof Answers, next: string) => void;
}) {
  const change = useCallback(
    (next: string) => onAnswer(concept, question.field, next),
    [concept, question.field, onAnswer]
  );
  return (
    <TextAreaField
      label={question.label}
      hint={question.question}
      rows={2}
      required={required}
      value={value}
      onChange={change}
    />
  );
}

/**
 * What a lesson is for and how it teaches each concept. Authors decide this before writing the
 * text; learners never see it.
 */
export function InstructionalDesignEditor({
  draft,
  concepts,
  index,
  required,
  onChange,
}: {
  draft: DesignDraft;
  concepts: string[];
  index: StudioIndex;
  required: boolean;
  onChange: (next: DesignDraft) => void;
}) {
  const setPremise = useCallback(
    (premise: string) => onChange({ ...draft, premise }),
    [draft, onChange]
  );
  const setAnswer = useCallback(
    (concept: string, field: keyof Answers, next: string) =>
      onChange({
        ...draft,
        answers: {
          ...draft.answers,
          [concept]: { ...(draft.answers[concept] ?? BLANK), [field]: next },
        },
      }),
    [draft, onChange]
  );
  return (
    <fieldset className="field design-editor">
      <legend className="field-label">Instructional design</legend>
      <p className="hint">
        For authors only. Decide this before writing the text, then read the finished lesson against
        it. Learners never see it.
        {!required && " This lesson was published without one: add it when you revise the text."}
      </p>
      <TextAreaField
        label="Premise"
        hint={PREMISE_QUESTION}
        rows={2}
        required={required}
        value={draft.premise}
        onChange={setPremise}
      />
      {concepts.length === 0 && (
        <p className="hint">
          Pick the concepts this lesson teaches. Each one gets its teaching intention here.
        </p>
      )}
      {concepts.map((id) => (
        <fieldset key={id} className="design-intention">
          <legend>How this lesson teaches {index.byId.get(id)?.document.title ?? id}</legend>
          {QUESTIONS.map((q) => (
            <AnswerField
              key={q.field}
              concept={id}
              question={q}
              value={draft.answers[id]?.[q.field] ?? ""}
              required={required}
              onAnswer={setAnswer}
            />
          ))}
        </fieldset>
      ))}
    </fieldset>
  );
}
