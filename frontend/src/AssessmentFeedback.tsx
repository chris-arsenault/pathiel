import { useCallback, useState } from "react";
import { LogIn } from "lucide-react";
import { operation } from "./api";
import { useAction } from "./hooks";
import { ErrorMessage, Segmented } from "./components";
import { sourceLabel, verdict } from "./library";
import { evaluateLocalAnswer } from "./localPractice";
import { Markdown } from "./MarkdownView";
import type { AnswerKey, Choice, AttemptDetail, AttemptQuestion, Criterion } from "./types";

function weightedScore(criteria: Criterion[], scores: Record<string, number>): number {
  const total = criteria.reduce((n, c) => n + c.weight, 0);
  const weighted = criteria.reduce((n, c) => n + (scores[c.id] ?? 0) * c.weight, 0);
  return weighted / Math.max(total, Number.EPSILON);
}

const LEVELS = [
  { value: "0", label: "Missed" },
  { value: "0.5", label: "Partly" },
  { value: "1", label: "Met" },
] as const;

function CriterionRow({
  criterion: c,
  score,
  onScore,
}: {
  criterion: Criterion;
  score: number | undefined;
  onScore: (id: string, score: number) => void;
}) {
  const onChange = useCallback((v: string) => onScore(c.id, Number(v)), [c.id, onScore]);
  return (
    <div className="criterion">
      <span>{c.description}</span>
      <Segmented
        label={c.description}
        value={score === undefined ? "" : String(score)}
        options={LEVELS}
        onChange={onChange}
      />
    </div>
  );
}

function SelfEvaluation({
  q,
  attemptId,
  local,
  onUpdated,
}: {
  q: AttemptQuestion;
  attemptId: string;
  local?: boolean;
  onUpdated: (a: AttemptDetail) => void;
}) {
  const criteria = q.answer_key?.type === "rubric" ? q.answer_key.criteria : [];
  const [scores, setScores] = useState<Record<string, number>>({});
  const [reflection, setReflection] = useState("");
  const setScore = useCallback((id: string, score: number) => {
    setScores((s) => ({ ...s, [id]: score }));
  }, []);
  const action = useAction();
  const ready = criteria.every((c) => scores[c.id] !== undefined) && Boolean(reflection.trim());
  const save = () => {
    const payload = {
      score: weightedScore(criteria, scores),
      feedback: reflection,
      criterion_results: criteria.map((c) => ({ criterion_id: c.id, score: scores[c.id] })),
    };
    action.run(
      () =>
        local
          ? Promise.resolve(evaluateLocalAnswer(attemptId, q.question.id, payload))
          : operation<AttemptDetail>("evaluate_answer", {
              attempt_id: attemptId,
              question_id: q.question.id,
              evaluation: { ...payload, source: { kind: "self_assessment" } },
            }),
      onUpdated
    );
  };

  return (
    <div className="self-eval">
      <h4>{q.evaluation ? "Evaluate again" : "Evaluate your answer"}</h4>
      <p className="hint">
        Self-evaluation counts as your own judgement. A tutor can also evaluate it.
      </p>
      {criteria.map((c) => (
        <CriterionRow key={c.id} criterion={c} score={scores[c.id]} onScore={setScore} />
      ))}
      <textarea
        aria-label="Reflection"
        rows={3}
        value={reflection}
        onChange={(e) => setReflection(e.target.value)}
        placeholder="What did you get right? What would you change?"
      />
      <ErrorMessage error={action.error} />
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!ready || action.pending}
        onClick={save}
      >
        Save evaluation
      </button>
    </div>
  );
}

export function Expected({
  answerKey: key,
  choices,
}: {
  answerKey?: AnswerKey;
  choices: Choice[];
}) {
  if (!key) {
    return null;
  }
  if (key.type === "choices") {
    const right = choices.filter((c) => key.ids.includes(c.id));
    return (
      <div className="expected">
        <h4>Answer</h4>
        {right.map((c) => (
          <Markdown key={c.id}>{c.text}</Markdown>
        ))}
      </div>
    );
  }
  if (key.type === "exact") {
    return (
      <div className="expected">
        <h4>Accepted answers</h4>
        <p>{key.accepted.join(" · ")}</p>
      </div>
    );
  }
  return (
    <div className="expected">
      <h4>Model answer</h4>
      <Markdown>{key.model_answer}</Markdown>
      <h4>What a strong answer covers</h4>
      <ul>
        {key.criteria.map((c) => (
          <li key={c.id}>{c.description}</li>
        ))}
      </ul>
    </div>
  );
}

/** The evaluator's feedback, then the question's explanation when it adds something. */
function feedbackTexts(q: AttemptQuestion): string[] {
  const feedback = q.evaluation?.feedback ?? "";
  const explanation = q.explanation ?? "";
  return [...new Set([feedback, explanation])].filter(Boolean);
}

export function AnswerFeedback({
  q,
  attemptId,
  local,
  submitted,
  onUpdated,
}: {
  q: AttemptQuestion;
  attemptId: string;
  local?: boolean;
  submitted: boolean;
  onUpdated: (a: AttemptDetail) => void;
}) {
  const v = verdict(q);
  if (!v) {
    return null;
  }
  return (
    <section className={`feedback v-${v.tone}`} aria-label="Feedback">
      <header className="feedback-head">
        <strong>{v.label}</strong>
        {q.evaluation && <span className="muted">{sourceLabel(q.evaluation.source)}</span>}
      </header>
      {feedbackTexts(q).map((text) => (
        <Markdown key={text}>{text}</Markdown>
      ))}
      <Expected answerKey={q.answer_key} choices={q.question.data.choices} />
      {submitted && q.answer_key?.type === "rubric" && (
        <SelfEvaluation q={q} attemptId={attemptId} local={local} onUpdated={onUpdated} />
      )}
    </section>
  );
}

export function LocalAttemptBanner({
  local,
  anonymous,
  onSignIn,
}: {
  local: boolean;
  anonymous: boolean;
  onSignIn: () => void;
}) {
  if (!local) {
    return null;
  }
  return (
    <div className="banner" role="status">
      <span>Local practice — checked against Pathiel and saved only in this browser.</span>{" "}
      {anonymous && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onSignIn}>
          <LogIn size={14} /> Sign in
        </button>
      )}
    </div>
  );
}

export function DiagnosticSummary({ detail }: { detail: AttemptDetail }) {
  if (detail.attempt.mode !== "diagnostic" || !detail.attempt.submitted_at) {
    return null;
  }
  const missed = detail.questions.filter((q) => q.evaluation !== null && q.evaluation.score < 0.8);
  const pending = detail.questions.filter((q) => q.evaluation === null).length;
  const s = missed.length === 1 ? "" : "s";
  const text =
    missed.length > 0
      ? `${missed.length} question${s} flagged gaps to study before skipping ahead.`
      : "No gaps detected. You can skip the material these questions cover.";
  return (
    <div className={`banner ${missed.length ? "banner-attention" : "banner-ok"}`} role="status">
      {text}
      {pending > 0 &&
        ` ${pending} written answer${pending === 1 ? "" : "s"} still need evaluating.`}
    </div>
  );
}
