import { useState } from "react";
import { displayKind, operation } from "./api";
import { useAction } from "./hooks";
import { Badge, ErrorMessage } from "./components";
import { Markdown } from "./MarkdownView";
import type { AttemptDetail, AttemptQuestion, Criterion } from "./types";

function computeWeightedScore(criteria: Criterion[], scores: Record<string, number>): number {
  const total = criteria.reduce((n, c) => n + c.weight, 0);
  const weighted = criteria.reduce((n, c) => n + (scores[c.id] ?? 0) * c.weight, 0);
  return weighted / Math.max(total, Number.EPSILON);
}

function CriterionSelect({
  criterion,
  value,
  onChange,
}: {
  criterion: Criterion;
  value?: number;
  onChange: (id: string, next: number) => void;
}) {
  return (
    <label className="rubric-criterion">
      <span>
        {criterion.description} <span className="micro">Weight {criterion.weight}</span>
      </span>
      <select
        value={value === undefined ? "" : String(value)}
        onChange={(e) => onChange(criterion.id, Number(e.target.value))}
      >
        <option value="" disabled>
          Evaluate
        </option>
        <option value="0">Not met</option>
        <option value="0.5">Partially met</option>
        <option value="1">Met</option>
      </select>
    </label>
  );
}

function RubricEvaluation({
  question,
  attemptId,
  onUpdated,
}: {
  question: AttemptQuestion;
  attemptId: string;
  onUpdated: (a: AttemptDetail) => void;
}) {
  const key = question.answer_key;
  const criteria = key?.type === "rubric" ? key.criteria : [];
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState("");
  const action = useAction();

  if (key?.type !== "rubric") {
    return null;
  }

  const score = computeWeightedScore(criteria, scores);
  const ready = criteria.every((c) => scores[c.id] !== undefined) && Boolean(feedback.trim());
  const updateScore = (id: string, next: number) => setScores((s) => ({ ...s, [id]: next }));
  const recordReflection = () =>
    action.run(
      () =>
        operation<AttemptDetail>("evaluate_answer", {
          attempt_id: attemptId,
          question_id: question.question.id,
          evaluation: {
            score,
            feedback,
            criterion_results: criteria.map((c) => ({ criterion_id: c.id, score: scores[c.id] })),
            source: { kind: "self_assessment" },
          },
        }),
      onUpdated
    );

  return (
    <details className="rubric-self">
      <summary>
        {question.evaluation ? "Record another self-assessment" : "Self-assess against the rubric"}
      </summary>
      <p className="muted">
        Self-assessment is recorded as personal evidence, not independent demonstration of mastery.
        An external tutor can also evaluate this answer through MCP.
      </p>
      {criteria.map((c) => (
        <CriterionSelect key={c.id} criterion={c} value={scores[c.id]} onChange={updateScore} />
      ))}
      <label>
        Reflection
        <textarea
          rows={3}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="What did you get right? What needs work?"
        />
      </label>
      <ErrorMessage error={action.error} />
      <button
        type="button"
        className="button secondary"
        disabled={!ready || action.pending}
        onClick={recordReflection}
      >
        Record reflection
      </button>
    </details>
  );
}

function ExpectedAnswerDetails({
  q,
  attemptId,
  submitted,
  onUpdated,
}: {
  q: AttemptQuestion;
  attemptId: string;
  submitted: boolean;
  onUpdated: (a: AttemptDetail) => void;
}) {
  const key = q.answer_key;
  if (!key) {
    return null;
  }
  if (key.type === "choices") {
    const matching = q.question.data.choices.filter((c) => key.ids.includes(c.id));
    return (
      <div className="correct-answer">
        <strong>Expected answer</strong>
        {matching.map((c) => (
          <Markdown key={c.id}>{c.text}</Markdown>
        ))}
      </div>
    );
  }
  if (key.type === "exact") {
    return (
      <div className="correct-answer">
        <strong>Accepted answers</strong>
        <ul>
          {key.accepted.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <>
      <div className="correct-answer">
        <h4>Model answer</h4>
        <Markdown>{key.model_answer}</Markdown>
        <h4>Evaluation criteria</h4>
        <ul>
          {key.criteria.map((c) => (
            <li key={c.id}>
              {c.description} <span className="micro">(weight {c.weight})</span>
            </li>
          ))}
        </ul>
      </div>
      {submitted && <RubricEvaluation question={q} attemptId={attemptId} onUpdated={onUpdated} />}
    </>
  );
}

export function DiagnosticSummary({ detail }: { detail: AttemptDetail }) {
  if (detail.attempt.mode !== "diagnostic" || !detail.attempt.submitted_at) {
    return null;
  }
  const missed = detail.questions.filter((q) => q.evaluation !== null && q.evaluation.score < 0.8);
  const pending = detail.questions.filter((q) => q.evaluation === null).length;
  const suffix = missed.length === 1 ? "" : "s";
  const summaryText =
    missed.length > 0
      ? `${missed.length} question${suffix} flagged gaps to study before skipping ahead.`
      : "No deterministic gaps detected; topics you demonstrated can be skipped.";
  return (
    <div className="inline-result" role="status">
      <Badge tone={missed.length === 0 ? "success" : "warning"}>Diagnostic guidance</Badge>{" "}
      {summaryText}
      {pending > 0 ? ` ${pending} open-ended question(s) still await rubric evaluation.` : ""}
    </div>
  );
}

export function AnswerFeedback({
  q,
  attemptId,
  submitted,
  onUpdated,
}: {
  q: AttemptQuestion;
  attemptId: string;
  submitted: boolean;
  onUpdated: (a: AttemptDetail) => void;
}) {
  if (!q.answer_key) {
    return null;
  }
  const showExplanation = Boolean(q.explanation && q.explanation !== q.evaluation?.feedback);
  return (
    <section className="feedback">
      <div className="feedback-header">
        <h3>Answer and feedback</h3>
        {q.evaluation ? (
          <Badge tone={q.evaluation.score >= 0.8 ? "success" : "warning"}>
            {Math.round(q.evaluation.score * 100)}% · {displayKind(q.evaluation.source.kind)}
          </Badge>
        ) : (
          <Badge>Rubric evaluation pending</Badge>
        )}
      </div>
      {q.evaluation && <Markdown>{q.evaluation.feedback}</Markdown>}
      {showExplanation && q.explanation && <Markdown>{q.explanation}</Markdown>}
      <ExpectedAnswerDetails
        q={q}
        attemptId={attemptId}
        submitted={submitted}
        onUpdated={onUpdated}
      />
    </section>
  );
}
