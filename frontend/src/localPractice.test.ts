import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiAuthMode } from "./api";
import {
  evaluateLocalAnswer,
  getLocalAttempt,
  isLocalAttemptId,
  listLocalAttempts,
  recordLocalAnswer,
  startLocalAssessment,
  submitLocalAssessment,
} from "./localPractice";

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const PRACTICE_PREVIEW = {
  assessment: { id: "dl:prac", revision: 1, title: "MoE Practice", summary: "", mode: "practice" },
  questions: [
    {
      question: {
        id: "dl:q1",
        title: "Q1",
        summary: "",
        body: "Prompt",
        tags: [],
        links: [],
        data: {
          type: "question",
          question_kind: "single_choice",
          choices: [{ id: "a", text: "A" }],
        },
      },
      revision: 2,
      answer: null,
      evaluation: null,
    },
  ],
};

const PRACTICE_CHECK = {
  question_id: "dl:q1",
  revision: 2,
  answer: "a",
  evaluation: {
    id: "eval-1",
    score: 1,
    feedback: "Correct!",
    criterion_results: [],
    source: { kind: "deterministic" },
    created_at: "2026-12-13T00:00:00Z",
  },
  answer_key: { type: "choices", ids: ["a"] },
  explanation: "Correct!",
};

const QUIZ_PREVIEW = {
  assessment: { id: "dl:quiz", revision: 1, title: "MoE Quiz", summary: "", mode: "quiz" },
  questions: [
    {
      question: {
        id: "dl:q-rubric",
        title: "Derive",
        summary: "",
        body: "Explain routing.",
        tags: [],
        links: [],
        data: { type: "question", question_kind: "explanation", choices: [] },
      },
      revision: 1,
      answer: null,
      evaluation: null,
    },
  ],
};

const RUBRIC_CHECK = {
  targets: [{ item_id: "dl:concept", dimension: "application" }],
  question_id: "dl:q-rubric",
  revision: 1,
  answer: "My answer",
  evaluation: null,
  answer_key: {
    type: "rubric",
    criteria: [{ id: "c1", description: "Covers routing", weight: 1 }],
    model_answer: "Model answer",
  },
  explanation: "Key distinction.",
};

describe("local practice assessments", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setApiAuthMode("anonymous");
  });

  afterEach(() => {
    setApiAuthMode("local");
    vi.restoreAllMocks();
  });

  it("starts, checks immediately in practice mode, and stores progress locally", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(PRACTICE_PREVIEW))
      .mockResolvedValueOnce(jsonResponse(PRACTICE_CHECK));
    vi.stubGlobal("fetch", fetchMock);

    const started = await startLocalAssessment("dl:prac");
    expect(isLocalAttemptId(started.attempt.id)).toBe(true);
    expect(started.questions[0]?.answer_key).toBeUndefined();
    expect(listLocalAttempts()).toHaveLength(1);

    const checked = await recordLocalAnswer(started.attempt.id, "dl:q1", "a");
    expect(checked.questions[0]?.evaluation?.score).toBe(1);
    expect(checked.questions[0]?.answer_key?.type).toBe("choices");
    expect(getLocalAttempt(started.attempt.id)?.questions[0]?.answer).toBe("a");
  });

  it("defers checking in quiz mode until submit and supports local rubric self-evaluation", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(QUIZ_PREVIEW))
      .mockResolvedValueOnce(jsonResponse(RUBRIC_CHECK));
    vi.stubGlobal("fetch", fetchMock);

    const started = await startLocalAssessment("dl:quiz");
    const saved = await recordLocalAnswer(started.attempt.id, "dl:q-rubric", "My answer");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(saved.questions[0]?.answer_key).toBeUndefined();
    expect(saved.questions[0]?.question.data.targets).toBeUndefined();

    const submitted = await submitLocalAssessment(started.attempt.id);
    expect(submitted.attempt.submitted_at).toBeTruthy();
    expect(submitted.questions[0]?.answer_key?.type).toBe("rubric");
    expect(submitted.questions[0]?.question.data.targets).toEqual(RUBRIC_CHECK.targets);

    const evaluated = evaluateLocalAnswer(started.attempt.id, "dl:q-rubric", {
      score: 1,
      feedback: "Covered routing well.",
      criterion_results: [{ criterion_id: "c1", score: 1 }],
    });
    expect(evaluated.questions[0]?.evaluation?.score).toBe(1);
    expect(evaluated.questions[0]?.evaluation?.source.kind).toBe("self_assessment");
  });
});
