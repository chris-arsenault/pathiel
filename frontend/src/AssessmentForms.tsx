import { useState, type FormEvent } from "react";
import { operation } from "./api";
import { useAction } from "./hooks";
import { Panel } from "./components";
import { FormFooter, TextAreaField, TextField } from "./FormFields";
import { formatSaved, splitList, type SaveResp } from "./formUtils";
import type { ContentDetail } from "./types";

const DEFAULT_ANSWER = JSON.stringify(
  {
    type: "rubric",
    criteria: [{ id: "mechanism", description: "Explains the core mechanism", weight: 1 }],
    model_answer: "Write the model answer here.",
  },
  null,
  2
);

const DEFAULT_TARGETS = JSON.stringify(
  [{ item_id: "dl:optimization-dynamics", objective_id: null, dimension: "application" }],
  null,
  2
);

const EMPTY_QUESTION = {
  id: "",
  title: "",
  questionKind: "scenario",
  prompt: "",
  choicesJson: "[]",
  answerJson: DEFAULT_ANSWER,
  targetsJson: DEFAULT_TARGETS,
  explanation: "",
};

function initQuestion(initial?: ContentDetail | null) {
  const doc = initial?.document;
  const data = doc?.data;
  if (!doc || !data || data.type !== "question") {
    return EMPTY_QUESTION;
  }
  return {
    id: doc.id,
    title: doc.title,
    questionKind: data.question_kind,
    prompt: doc.body,
    choicesJson: JSON.stringify(data.choices, null, 2),
    answerJson: data.answer ? JSON.stringify(data.answer, null, 2) : DEFAULT_ANSWER,
    targetsJson: JSON.stringify(data.targets, null, 2),
    explanation: data.explanation ?? "",
  };
}

function buildQuestionPayload(form: typeof EMPTY_QUESTION, initial?: ContentDetail | null) {
  return {
    id: form.id.trim(),
    title: form.title.trim(),
    prompt: form.prompt,
    question_kind: form.questionKind,
    choices: JSON.parse(form.choicesJson),
    answer: JSON.parse(form.answerJson),
    targets: JSON.parse(form.targetsJson),
    explanation: form.explanation,
    expected_revision: initial && initial.document.id === form.id.trim() ? initial.revision : null,
    provider: "web",
  };
}

function QuestionKindSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (val: string) => void;
}) {
  return (
    <label>
      Question kind
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="single_choice">Single choice</option>
        <option value="multiple_choice">Multiple choice</option>
        <option value="short_answer">Short answer</option>
        <option value="mathematical">Mathematical</option>
        <option value="scenario">Scenario</option>
        <option value="explanation">Explanation</option>
        <option value="practical">Practical</option>
      </select>
    </label>
  );
}

export function QuestionForm({ initial }: { initial?: ContentDetail | null }) {
  const [form, setForm] = useState(() => initQuestion(initial));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: keyof typeof EMPTY_QUESTION) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    action.run(
      async () => operation<SaveResp>("save_question", buildQuestionPayload(form, initial)),
      (res) => setSaved(formatSaved(res))
    );
  }

  return (
    <Panel
      title="Question"
      subtitle="Create or revise a reusable question with deterministic or rubric grading."
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField
            label="Question ID"
            required
            placeholder="dl:q-new"
            value={form.id}
            onChange={bind("id")}
          />
          <QuestionKindSelect value={form.questionKind} onChange={bind("questionKind")} />
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextAreaField
          label="Prompt (Markdown / KaTeX)"
          required
          rows={4}
          value={form.prompt}
          onChange={bind("prompt")}
        />
        <TextAreaField
          label="Choices JSON (for choice questions)"
          rows={3}
          value={form.choicesJson}
          onChange={bind("choicesJson")}
        />
        <TextAreaField
          label="Answer key JSON"
          rows={5}
          value={form.answerJson}
          onChange={bind("answerJson")}
        />
        <TextAreaField
          label="Targets JSON"
          rows={3}
          value={form.targetsJson}
          onChange={bind("targetsJson")}
        />
        <TextAreaField
          label="Explanation"
          rows={3}
          value={form.explanation}
          onChange={bind("explanation")}
        />
        <FormFooter
          label="Save question"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}

const EMPTY_ASSESSMENT = { id: "", title: "", mode: "quiz", summary: "", questions: "" };

function initAssessment(initial?: ContentDetail | null) {
  const doc = initial?.document;
  const data = doc?.data;
  if (!doc || !data || data.type !== "assessment") {
    return EMPTY_ASSESSMENT;
  }
  return {
    id: doc.id,
    title: doc.title,
    mode: data.mode,
    summary: doc.summary,
    questions: data.questions.join(", "),
  };
}

export function AssessmentForm({ initial }: { initial?: ContentDetail | null }) {
  const [form, setForm] = useState(() => initAssessment(initial));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: keyof typeof EMPTY_ASSESSMENT) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    const rev = initial && initial.document.id === form.id.trim() ? initial.revision : null;
    action.run(
      () =>
        operation<SaveResp>("save_assessment", {
          id: form.id.trim(),
          title: form.title.trim(),
          mode: form.mode,
          summary: form.summary,
          questions: splitList(form.questions),
          expected_revision: rev,
          provider: "web",
        }),
      (res) => setSaved(formatSaved(res))
    );
  }

  return (
    <Panel title="Assessment" subtitle="Compose an ordered assessment from published question IDs.">
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField
            label="Assessment ID"
            required
            placeholder="dl:assess-new"
            value={form.id}
            onChange={bind("id")}
          />
          <label>
            Mode
            <select value={form.mode} onChange={(e) => bind("mode")(e.target.value)}>
              <option value="diagnostic">Diagnostic</option>
              <option value="practice">Practice</option>
              <option value="quiz">Quiz</option>
              <option value="test">Test</option>
              <option value="review">Review</option>
            </select>
          </label>
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextField label="Summary" value={form.summary} onChange={bind("summary")} />
        <TextAreaField
          label="Question IDs (comma or newline separated)"
          required
          rows={3}
          value={form.questions}
          onChange={bind("questions")}
        />
        <FormFooter
          label="Save assessment"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}

const EMPTY_BRANCH = {
  pathId: "dl:advanced-path",
  scope: "personal",
  branchId: "",
  title: "",
  description: "",
  fromTopic: "",
  rejoinTopic: "",
  topics: "",
};

function buildBranchPayload(form: typeof EMPTY_BRANCH) {
  return {
    path_id: form.pathId.trim(),
    scope: form.scope,
    branch_id: form.branchId.trim(),
    title: form.title.trim(),
    description: form.description,
    from_topic: form.fromTopic.trim() || null,
    rejoin_topic: form.rejoinTopic.trim() || null,
    topics: splitList(form.topics),
    provider: "web",
  };
}

export function BranchForm({ initialPathId }: { initialPathId?: string }) {
  const [form, setForm] = useState(() => ({
    ...EMPTY_BRANCH,
    pathId: initialPathId || EMPTY_BRANCH.pathId,
  }));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: keyof typeof EMPTY_BRANCH) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    action.run(
      () => operation("save_branch", buildBranchPayload(form)),
      () => setSaved(`Saved ${form.scope} branch "${form.title.trim()}" on ${form.pathId.trim()}`)
    );
  }

  return (
    <Panel
      title="Add or update branch"
      subtitle="Attach a personal or canonical branch directly to a learning path."
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField label="Path ID" required value={form.pathId} onChange={bind("pathId")} />
          <label>
            Scope
            <select value={form.scope} onChange={(e) => bind("scope")(e.target.value)}>
              <option value="personal">Personal (my trajectory)</option>
              <option value="canonical">Canonical (shared path)</option>
            </select>
          </label>
          <TextField
            label="Branch ID"
            required
            placeholder="my-branch"
            value={form.branchId}
            onChange={bind("branchId")}
          />
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextField label="Description" value={form.description} onChange={bind("description")} />
        <div className="form-row">
          <TextField
            label="From topic (optional)"
            value={form.fromTopic}
            onChange={bind("fromTopic")}
          />
          <TextField
            label="Rejoin topic (optional)"
            value={form.rejoinTopic}
            onChange={bind("rejoinTopic")}
          />
        </div>
        <TextAreaField
          label="Branch topic IDs (comma or newline separated)"
          required
          rows={3}
          value={form.topics}
          onChange={bind("topics")}
        />
        <FormFooter
          label="Save branch"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}
