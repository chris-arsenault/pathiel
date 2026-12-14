import { InstructionFeedback } from "./InstructionFeedback";
import { useCallback, useState } from "react";
import { useParams } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { DateText, Empty, ErrorMessage, Loading, PageHeader } from "./components";
import { useCrumbs } from "./crumbs";
import { Markdown } from "./MarkdownView";
import { AnswerFeedback, DiagnosticSummary, LocalAttemptBanner } from "./AssessmentFeedback";
import { MODE_LABEL, verdict } from "./library";
import {
  getLocalAttempt,
  isLocalAttemptId,
  recordLocalAnswer,
  submitLocalAssessment,
} from "./localPractice";
import { useSession } from "./sessionContext";
import type { Answer, Attempt, AttemptDetail, AttemptQuestion } from "./types";

const QUESTION_KIND: Record<string, string> = {
  single_choice: "Choose one",
  multiple_choice: "Choose all that apply",
  short_answer: "Short answer",
  mathematical: "Derivation",
  scenario: "Scenario",
  explanation: "Explanation",
  practical: "Practical exercise",
};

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
  return selected.includes(choiceId)
    ? selected.filter((x) => x !== choiceId)
    : [...selected, choiceId];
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
        <legend className="sr-only">{QUESTION_KIND[data.question_kind]}</legend>
        {data.choices.map((c) => (
          <label key={c.id} className={`choice ${selected.includes(c.id) ? "selected" : ""}`}>
            <input
              type={multi ? "checkbox" : "radio"}
              name={question.question.id}
              checked={selected.includes(c.id)}
              onChange={() => onChange(toggleChoice(selected, c.id, multi))}
            />
            <Markdown>{c.text}</Markdown>
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <textarea
      className="answer"
      aria-label="Your answer"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
      rows={data.question_kind === "short_answer" ? 3 : 10}
      placeholder="Write your reasoning. Markdown and $math$ are supported."
      disabled={disabled}
    />
  );
}

function isAnswerFilled(value: Answer): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value.trim());
}

function flagsFor(attempt: Attempt, q: AttemptQuestion, value: Answer, pending: boolean) {
  const submitted = Boolean(attempt.submitted_at);
  const immediate = attempt.mode === "practice" || attempt.mode === "review";
  const locked = submitted || (immediate && q.answer !== null);
  const changed = JSON.stringify(value) !== JSON.stringify(q.answer);
  return {
    submitted,
    locked,
    changed,
    canSave: isAnswerFilled(value) && changed && !pending,
    saveLabel: immediate ? "Check answer" : "Save answer",
  };
}

function SaveState({
  label,
  canSave,
  changed,
  answered,
  onSave,
}: {
  label: string;
  canSave: boolean;
  changed: boolean;
  answered: boolean;
  onSave: () => void;
}) {
  let note = null;
  if (answered) {
    note = changed ? (
      <span className="saved-note">Unsaved changes</span>
    ) : (
      <span className="saved-note">
        <Check size={14} /> Saved
      </span>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-primary" disabled={!canSave} onClick={onSave}>
        {label}
      </button>
      {note}
    </>
  );
}

function Stepper({
  index,
  count,
  onMove,
}: {
  index: number;
  count: number;
  onMove: (delta: number) => void;
}) {
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ChevronLeft size={15} /> Previous
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        Next <ChevronRight size={15} />
      </button>
    </>
  );
}

function SubmitButton({
  detail,
  pending,
  onSubmit,
}: {
  detail: AttemptDetail;
  pending: boolean;
  onSubmit: () => void;
}) {
  if (detail.attempt.submitted_at) {
    return null;
  }
  const count = detail.questions.length;
  const answered = detail.questions.filter((q) => q.answer !== null).length;
  return (
    <button
      type="button"
      className="btn btn-primary"
      disabled={answered !== count || pending}
      onClick={onSubmit}
    >
      {answered === count ? "Submit" : `Answer all ${count} to submit`}
    </button>
  );
}

function QuestionWorkspace({
  q,
  index,
  count,
  attempt,
  onUpdated,
  onMove,
}: {
  q: AttemptQuestion;
  index: number;
  count: number;
  attempt: Attempt;
  onUpdated: (a: AttemptDetail) => void;
  onMove: (delta: number) => void;
}) {
  const empty: Answer = q.question.data.question_kind === "multiple_choice" ? [] : "";
  const [value, setValue] = useState<Answer>(q.answer ?? empty);
  const action = useAction();
  const f = flagsFor(attempt, q, value, action.pending);
  const save = useCallback(() => {
    action.run(
      () =>
        attempt.local || isLocalAttemptId(attempt.id)
          ? recordLocalAnswer(attempt.id, q.question.id, value)
          : operation<AttemptDetail>("record_answer", {
              attempt_id: attempt.id,
              question_id: q.question.id,
              answer: value,
            }),
      onUpdated
    );
  }, [action, attempt.id, attempt.local, onUpdated, q.question.id, value]);

  return (
    <section className="question" aria-labelledby="question-title">
      <div className="question-kicker">
        Question {index + 1} of {count} · {QUESTION_KIND[q.question.data.question_kind]}
      </div>
      <h2 id="question-title" className="question-title">
        {q.question.title}
      </h2>
      <Markdown>{q.question.body}</Markdown>
      <AnswerEditor
        question={q}
        value={value}
        onChange={setValue}
        disabled={f.locked || action.pending}
      />
      <ErrorMessage error={action.error} />
      <div className="question-bar">
        {!f.locked && (
          <SaveState
            label={f.saveLabel}
            canSave={f.canSave}
            changed={f.changed}
            answered={q.answer !== null}
            onSave={save}
          />
        )}
        <span className="grow" />
        <Stepper index={index} count={count} onMove={onMove} />
      </div>
      <AnswerFeedback
        q={q}
        attemptId={attempt.id}
        local={Boolean(attempt.local || isLocalAttemptId(attempt.id))}
        submitted={f.submitted}
        onUpdated={onUpdated}
      />
    </section>
  );
}

function QuestionNav({
  detail,
  index,
  onSelect,
}: {
  detail: AttemptDetail;
  index: number;
  onSelect: (i: number) => void;
}) {
  return (
    <nav className="question-nav" aria-label="Questions">
      <ol>
        {detail.questions.map((x, i) => {
          const v = verdict(x);
          return (
            <li key={x.question.id}>
              <button
                type="button"
                aria-current={i === index ? "step" : undefined}
                onClick={() => onSelect(i)}
              >
                <span
                  className={["qn-mark", x.answer !== null && "answered", v && `v-${v.tone}`]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {i + 1}
                </span>
                <span className="truncate">{x.question.title}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function AttemptMeta({ detail }: { detail: AttemptDetail }) {
  const answered = detail.questions.filter((q) => q.answer !== null).length;
  const mode = MODE_LABEL[detail.attempt.mode];
  if (detail.attempt.submitted_at) {
    return (
      <>
        {mode} · submitted <DateText value={detail.attempt.submitted_at} />
      </>
    );
  }
  return (
    <>
      {mode} · {answered} of {detail.questions.length} answered
    </>
  );
}

function attemptTitle(detail: AttemptDetail | null): string {
  return detail?.attempt.title || "Review session";
}

function useStepper(count: number) {
  const [index, setIndex] = useState(0);
  const move = useCallback(
    (d: number) => setIndex((i) => Math.max(0, Math.min(count - 1, i + d))),
    [count]
  );
  return { index, setIndex, move };
}

function loadAttempt(id: string): Promise<AttemptDetail> {
  if (!isLocalAttemptId(id)) {
    return operation<AttemptDetail>("get_attempt", { attempt_id: id });
  }
  const found = getLocalAttempt(id);
  if (!found) {
    return Promise.reject(new Error("This local practice attempt isn’t in this browser."));
  }
  return Promise.resolve(found);
}

export function AttemptPage() {
  const { id = "" } = useParams();
  const session = useSession();
  const local = isLocalAttemptId(id);
  const state = useLoad(() => loadAttempt(id), `attempt:${id}`);
  const title = attemptTitle(state.data);
  useCrumbs({ label: "Assessments", to: "/assessments" }, state.data && { label: title });
  const count = state.data?.questions.length ?? 0;
  const { index, setIndex, move } = useStepper(count);
  const action = useAction();
  const submit = useCallback(() => {
    action.run(
      () =>
        local
          ? submitLocalAssessment(id)
          : operation<AttemptDetail>("submit_assessment", { attempt_id: id }),
      state.setData
    );
  }, [action, id, local, state.setData]);

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load this attempt."} />;
  }
  const detail = state.data;
  const current = detail.questions[Math.min(index, count - 1)];

  return (
    <div className="page page-wide">
      <PageHeader
        title={title}
        meta={<AttemptMeta detail={detail} />}
        actions={<SubmitButton detail={detail} pending={action.pending} onSubmit={submit} />}
      />
      <LocalAttemptBanner local={local} anonymous={session.isAnonymous} onSignIn={session.signIn} />
      <DiagnosticSummary detail={detail} />
      {detail.attempt.submitted_at && <InstructionFeedback detail={detail} />}
      <ErrorMessage error={action.error} />
      <div className="attempt">
        <QuestionNav detail={detail} index={index} onSelect={setIndex} />
        {current ? (
          <QuestionWorkspace
            key={current.question.id}
            q={current}
            index={index}
            count={count}
            attempt={detail.attempt}
            onUpdated={state.setData}
            onMove={move}
          />
        ) : (
          <Empty>This attempt has no questions.</Empty>
        )}
      </div>
    </div>
  );
}
