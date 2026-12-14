import { operation } from "./api";
import type {
  Answer,
  AssessmentPreview,
  Attempt,
  AttemptDetail,
  AttemptQuestion,
  PracticeCheckResult,
} from "./types";

const STORAGE_KEY = "pathiel.local_attempts.v1";
const LOCAL_PREFIX = "local-";
const MAX_STORED = 25;

export function isLocalAttemptId(id: string): boolean {
  return id.startsWith(LOCAL_PREFIX);
}

function readAll(): AttemptDetail[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AttemptDetail[]) : [];
  } catch {
    return [];
  }
}

function writeAll(items: AttemptDetail[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_STORED)));
  } catch {
    // Ignore storage quota errors in private browsing; in-memory state still works.
  }
}

function saveDetail(detail: AttemptDetail): AttemptDetail {
  const rest = readAll().filter((x) => x.attempt.id !== detail.attempt.id);
  writeAll([detail, ...rest]);
  return detail;
}

function makeLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${LOCAL_PREFIX}${crypto.randomUUID()}`;
  }
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${LOCAL_PREFIX}${Date.now()}-${hex}`;
}

export function listLocalAttempts(): Attempt[] {
  return readAll().map((d) => d.attempt);
}

export function getLocalAttempt(id: string): AttemptDetail | null {
  return readAll().find((d) => d.attempt.id === id) ?? null;
}

export async function startLocalAssessment(assessmentId: string): Promise<AttemptDetail> {
  const preview = await operation<AssessmentPreview>("preview_assessment", { id: assessmentId });
  const detail: AttemptDetail = {
    attempt: {
      id: makeLocalId(),
      assessment_id: preview.assessment.id,
      assessment_revision: preview.assessment.revision,
      mode: preview.assessment.mode,
      started_at: new Date().toISOString(),
      submitted_at: null,
      title: preview.assessment.title,
      local: true,
    },
    questions: preview.questions,
  };
  return saveDetail(detail);
}

function applyCheck(q: AttemptQuestion, res: PracticeCheckResult): AttemptQuestion {
  return {
    ...q,
    question: {
      ...q.question,
      data: { ...q.question.data, targets: res.targets ?? q.question.data.targets },
    },
    answer: res.answer,
    evaluation: res.evaluation,
    answer_key: res.answer_key,
    explanation: res.explanation,
  };
}

export async function recordLocalAnswer(
  attemptId: string,
  questionId: string,
  answer: Answer
): Promise<AttemptDetail> {
  const detail = getLocalAttempt(attemptId);
  if (!detail) {
    throw new Error("Local practice attempt not found.");
  }
  if (detail.attempt.submitted_at) {
    throw new Error("This practice attempt has already been submitted.");
  }
  const target = detail.questions.find((q) => q.question.id === questionId);
  if (!target) {
    throw new Error("Question not found in attempt.");
  }
  const immediate = detail.attempt.mode === "practice" || detail.attempt.mode === "review";
  if (immediate && target.answer !== null) {
    throw new Error("This practice answer is already checked.");
  }
  const updatedQuestion: AttemptQuestion = immediate
    ? applyCheck(
        target,
        await operation<PracticeCheckResult>("check_practice_answer", {
          question_id: questionId,
          question_revision: target.revision,
          answer,
        })
      )
    : { ...target, answer };

  return saveDetail({
    ...detail,
    questions: detail.questions.map((q) => (q.question.id === questionId ? updatedQuestion : q)),
  });
}

export async function submitLocalAssessment(attemptId: string): Promise<AttemptDetail> {
  const detail = getLocalAttempt(attemptId);
  if (!detail) {
    throw new Error("Local practice attempt not found.");
  }
  if (detail.attempt.submitted_at) {
    return detail;
  }
  const checked = await Promise.all(
    detail.questions.map(async (q) => {
      if (q.answer === null || q.answer_key) {
        return q;
      }
      const res = await operation<PracticeCheckResult>("check_practice_answer", {
        question_id: q.question.id,
        question_revision: q.revision,
        answer: q.answer,
      });
      return applyCheck(q, res);
    })
  );
  return saveDetail({
    attempt: { ...detail.attempt, submitted_at: new Date().toISOString() },
    questions: checked,
  });
}

export function evaluateLocalAnswer(
  attemptId: string,
  questionId: string,
  input: { score: number; feedback: string; criterion_results: unknown }
): AttemptDetail {
  const detail = getLocalAttempt(attemptId);
  if (!detail) {
    throw new Error("Local practice attempt not found.");
  }
  const evaluation = {
    id: makeLocalId(),
    score: input.score,
    feedback: input.feedback,
    criterion_results: input.criterion_results,
    source: { kind: "self_assessment" },
    created_at: new Date().toISOString(),
  };
  return saveDetail({
    ...detail,
    questions: detail.questions.map((q) =>
      q.question.id === questionId ? { ...q, evaluation } : q
    ),
  });
}
