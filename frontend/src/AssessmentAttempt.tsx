import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import { displayKind, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { Badge, Empty, ErrorMessage, Loading, PageHeading, Panel } from "./components";
import { Markdown } from "./MarkdownView";
import { AnswerFeedback, DiagnosticSummary } from "./AssessmentFeedback";
import type { Answer, Attempt, AttemptDetail, AttemptQuestion } from "./types";

function selectedChoices(value: Answer): string[] {
  if (Array.isArray(value)) {
    return value;
  }
  return typeof value === "string" && value ? [value] : [];
}

function toggleChoice(selected: string[], choiceId: string, multi: boolean): Answer {
  if (!multi) {
    return choiceId;
  }
  if (selected.includes(choiceId)) {
    return selected.filter((x) => x !== choiceId);
  }
  return [...selected, choiceId];
}

function AnswerEditor({
  question,
  value,
  onChange,
  disabled,
}: {
  question: AttemptQuestion;
  value: Answer;
  onChange: (a: Answer) => void;
  disabled: boolean;
}) {
  const data = question.question.data;
  if (data.question_kind === "single_choice" || data.question_kind === "multiple_choice") {
    const multi = data.question_kind === "multiple_choice";
    const selected = selectedChoices(value);
    return (
      <fieldset className="choices" disabled={disabled}>
        <legend className="sr-only">{multi ? "Select all that apply" : "Select one answer"}</legend>
        {data.choices.map((c) => {
          const inputId = `choice-${question.question.id}-${c.id}`;
          return (
            <label
              key={c.id}
              htmlFor={inputId}
              className={`choice ${selected.includes(c.id) ? "selected" : ""}`}
            >
              <input
                id={inputId}
                type={multi ? "checkbox" : "radio"}
                name={question.question.id}
                checked={selected.includes(c.id)}
                onChange={() => onChange(toggleChoice(selected, c.id, multi))}
              />
              <span className="sr-only">{c.id}</span>
              <div>
                <Markdown>{c.text}</Markdown>
              </div>
            </label>
          );
        })}
      </fieldset>
    );
  }
  return (
    <label className="answer-editor">
      Your answer
      <textarea
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        rows={data.question_kind === "short_answer" ? 4 : 9}
        placeholder="Explain your reasoning. Markdown and mathematical notation are supported."
        disabled={disabled}
      />
    </label>
  );
}

function isAnswerFilled(value: Answer): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value.trim());
}

function QuestionActions({
  locked,
  canSave,
  saveLabel,
  hasAnswer,
  hasNext,
  disableNext,
  onSave,
  onNext,
}: {
  locked: boolean;
  canSave: boolean;
  saveLabel: string;
  hasAnswer: boolean;
  hasNext: boolean;
  disableNext: boolean;
  onSave: () => void;
  onNext: () => void;
}) {
  return (
    <div className="actions">
      {!locked && (
        <button type="button" className="button primary" disabled={!canSave} onClick={onSave}>
          {saveLabel}
        </button>
      )}
      {hasAnswer && (
        <span className="micro success">
          <CheckCircle2 size={14} /> Answer recorded
        </span>
      )}
      {hasNext && (
        <button type="button" className="button secondary" disabled={disableNext} onClick={onNext}>
          Next <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}

function workspaceFlags(attempt: Attempt, q: AttemptQuestion, value: Answer, pending: boolean) {
  const submitted = Boolean(attempt.submitted_at);
  const immediateMode = attempt.mode === "practice" || attempt.mode === "review";
  const locked = submitted || (immediateMode && q.answer !== null);
  const changed = JSON.stringify(value) !== JSON.stringify(q.answer);
  return {
    submitted,
    locked,
    canSave: isAnswerFilled(value) && changed && !pending,
    saveLabel: immediateMode ? "Check answer" : "Save answer",
    disableNext: (!locked && changed) || q.answer === null,
  };
}

function QuestionWorkspace({
  q,
  index,
  count,
  attempt,
  onUpdated,
  onNext,
}: {
  q: AttemptQuestion;
  index: number;
  count: number;
  attempt: Attempt;
  onUpdated: (a: AttemptDetail) => void;
  onNext: () => void;
}) {
  const defaultEmpty: Answer = q.question.data.question_kind === "multiple_choice" ? [] : "";
  const [value, setValue] = useState<Answer>(q.answer ?? defaultEmpty);
  const action = useAction();
  const flags = workspaceFlags(attempt, q, value, action.pending);

  const save = useCallback(() => {
    action.run(
      () =>
        operation<AttemptDetail>("record_answer", {
          attempt_id: attempt.id,
          question_id: q.question.id,
          answer: value,
        }),
      onUpdated
    );
  }, [action, attempt.id, onUpdated, q.question.id, value]);

  return (
    <Panel className="question-panel">
      <div className="question-header">
        <div className="eyebrow">
          Question {index + 1} of {count}
        </div>
        <Badge>{displayKind(q.question.data.question_kind)}</Badge>
      </div>
      <h2>{q.question.title}</h2>
      <Markdown>{q.question.body}</Markdown>
      <AnswerEditor
        question={q}
        value={value}
        onChange={setValue}
        disabled={flags.locked || action.pending}
      />
      <ErrorMessage error={action.error} />
      <QuestionActions
        locked={flags.locked}
        canSave={flags.canSave}
        saveLabel={flags.saveLabel}
        hasAnswer={q.answer !== null}
        hasNext={index < count - 1}
        disableNext={flags.disableNext}
        onSave={save}
        onNext={onNext}
      />
      <AnswerFeedback
        q={q}
        attemptId={attempt.id}
        submitted={flags.submitted}
        onUpdated={onUpdated}
      />
      <div className="micro">Content revision {q.revision}</div>
    </Panel>
  );
}

function AttemptSidebar({
  detail,
  index,
  pending,
  onSelect,
  onSubmit,
}: {
  detail: AttemptDetail;
  index: number;
  pending: boolean;
  onSelect: (idx: number) => void;
  onSubmit: () => void;
}) {
  const count = detail.questions.length;
  const answered = detail.questions.filter((q) => q.answer !== null).length;
  const evaluated = detail.questions.filter((q) => q.evaluation !== null);
  const average = evaluated.length
    ? evaluated.reduce((s, q) => s + (q.evaluation?.score ?? 0), 0) / evaluated.length
    : null;

  return (
    <aside>
      <Panel title="Questions">
        <div className="progress-caption">
          <span>
            {answered} of {count} answered
          </span>
        </div>
        <progress max={Math.max(count, 1)} value={answered} />
        <div className="question-nav">
          {detail.questions.map((x, i) => (
            <button
              type="button"
              className={`${i === index ? "active" : ""} ${x.answer !== null ? "answered" : ""}`}
              key={x.question.id}
              onClick={() => onSelect(i)}
            >
              <span>{i + 1}</span>
              <span>{x.question.title}</span>
              {x.answer !== null && <CheckCircle2 size={14} />}
            </button>
          ))}
        </div>
        {!detail.attempt.submitted_at && (
          <button
            type="button"
            className="button primary full-width"
            disabled={answered !== count || pending}
            onClick={onSubmit}
          >
            Submit assessment
          </button>
        )}
        {detail.attempt.submitted_at && (
          <div className="result-summary">
            <strong>{average === null ? "Pending" : `${Math.round(average * 100)}%`}</strong>
            <span>
              Across {evaluated.length} evaluated of {count} questions
            </span>
          </div>
        )}
      </Panel>
    </aside>
  );
}

function AttemptMain({
  detail,
  index,
  onUpdated,
  onPrev,
  onNext,
}: {
  detail: AttemptDetail;
  index: number;
  onUpdated: (a: AttemptDetail) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const count = detail.questions.length;
  const current = detail.questions[Math.min(index, count - 1)];
  if (!current) {
    return <Empty>No questions in this attempt.</Empty>;
  }
  return (
    <>
      <QuestionWorkspace
        key={current.question.id}
        q={current}
        index={index}
        count={count}
        attempt={detail.attempt}
        onUpdated={onUpdated}
        onNext={onNext}
      />
      <div className="pagination">
        <button type="button" className="button secondary" disabled={index === 0} onClick={onPrev}>
          <ChevronLeft size={16} /> Previous
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={index === count - 1}
          onClick={onNext}
        >
          Next <ChevronRight size={16} />
        </button>
      </div>
    </>
  );
}

export function AttemptPage() {
  const { id = "" } = useParams();
  const state = useLoad(
    () => operation<AttemptDetail>("get_assessment", { attempt_id: id }),
    `attempt:${id}`
  );
  const [index, setIndex] = useState(0);
  const action = useAction();

  const handleSubmit = useCallback(() => {
    action.run(
      () => operation<AttemptDetail>("submit_assessment", { attempt_id: id }),
      state.setData
    );
  }, [action, id, state.setData]);

  const count = state.data?.questions.length ?? 0;
  const handlePrev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);
  const handleNext = useCallback(
    () => setIndex((i) => Math.min(i + 1, Math.max(count - 1, 0))),
    [count]
  );

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Attempt unavailable"} />;
  }

  const submitted = Boolean(state.data.attempt.submitted_at);
  const headingTitle =
    state.data.attempt.title || (submitted ? "Assessment results" : "Assessment attempt");
  return (
    <>
      <div className="breadcrumbs">
        <Link to="/assessments">Assessments</Link>
        <span>/</span>
        <span>{headingTitle}</span>
      </div>
      <PageHeading
        eyebrow={displayKind(state.data.attempt.mode)}
        title={headingTitle}
        description={
          submitted
            ? "Review feedback and identify concepts that require more work."
            : "Work through the questions. Save your own reasoning before reviewing explanations."
        }
      />
      <DiagnosticSummary detail={state.data} />
      <ErrorMessage error={action.error} />
      <div className="attempt-layout">
        <AttemptSidebar
          detail={state.data}
          index={index}
          pending={action.pending}
          onSelect={setIndex}
          onSubmit={handleSubmit}
        />
        <div className="grow">
          <AttemptMain
            detail={state.data}
            index={index}
            onUpdated={state.setData}
            onPrev={handlePrev}
            onNext={handleNext}
          />
        </div>
      </div>
    </>
  );
}
